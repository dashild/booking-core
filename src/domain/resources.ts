import { randomUUID } from "node:crypto";
import type {
  BookingSource,
  Prisma,
  PrismaClient,
  Resource,
  ResourceKind,
} from "@prisma/client";

import { prisma } from "../lib/prisma";
import { enqueueBookingNotification } from "../lib/booking-notifications";
import {
  AUDIT_EVENT_TYPES,
  resolveAuditActor,
  writeAuditEvent,
  type AuditActorInput,
} from "./audit";
import { BookingError } from "./booking-error";
import { bookingStatusesFor } from "./booking-foundation";
import type { BookingDisplayStatus } from "./booking-status-view";
import { resolveBookingPolicy } from "./booking-policy";
import { fitsSharedCapacity } from "./capacity";
import { resolveEffectiveService } from "./catalog";
import { isExclusionViolation } from "./db-errors";
import { createBookingBeneficiaryInTx, type ThirdPartyBeneficiaryInput } from "./public-booking-extensions";
import { expireExpiredHolds } from "./holds";
import { hashIdempotencyRequest, IDEMPOTENCY_TTL_MS } from "./idempotency";
import { lockOccupancyScopes } from "./locks";
import { requireUserPermission } from "./rbac";
import { loadEffectiveScheduleWindows } from "./h3-schedules";
import { dateInTimeZone, nextLocalDate } from "./time";

type DbClient = Prisma.TransactionClient | PrismaClient;

export interface ResourceRequirementRecord {
  id: string;
  resourceId: string | null;
  groupId: string | null;
  quantity: number;
  variantId: string | null;
}

export interface ResourceAllocationResult {
  exclusiveIds: string[];
  sharedIds: string[];
  resources: Array<{ resourceId: string; kind: ResourceKind; quantity: number }>;
}

function resourceKind(kind: string): ResourceKind {
  return kind === "shared" ? "shared" : "exclusive";
}

export async function loadRequirementsForService(
  db: DbClient,
  input: { serviceId: string; variantId?: string | null },
): Promise<ResourceRequirementRecord[]> {
  return db.serviceResourceRequirement.findMany({
    where: {
      serviceId: input.serviceId,
      OR: [
        { variantId: null },
        ...(input.variantId ? [{ variantId: input.variantId }] : []),
      ],
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: {
      id: true,
      resourceId: true,
      groupId: true,
      quantity: true,
      variantId: true,
    },
  });
}

export async function candidateResourcesForRequirement(
  db: DbClient,
  requirement: ResourceRequirementRecord,
): Promise<Resource[]> {
  if (requirement.resourceId) {
    const resource = await db.resource.findUnique({
      where: { id: requirement.resourceId },
    });
    return resource && resource.active && !resource.archivedAt ? [resource] : [];
  }
  if (!requirement.groupId) return [];
  const members = await db.resourceGroupMember.findMany({
    where: {
      groupId: requirement.groupId,
      resource: { active: true, archivedAt: null },
      group: { active: true, archivedAt: null },
    },
    include: { resource: true },
    orderBy: [{ resource: { displayOrder: "asc" } }, { resourceId: "asc" }],
  });
  return members.map((member) => member.resource).slice(0, 50);
}

export async function lockCandidateResourcesForService(
  tx: Prisma.TransactionClient,
  input: { serviceId: string; variantId?: string | null },
) {
  const requirements = await loadRequirementsForService(tx, input);
  if (requirements.length > 10) {
    throw new BookingError("Demasiados requisitos de recursos.", "invalid");
  }
  const ids = new Set<string>();
  for (const requirement of requirements) {
    const candidates = await candidateResourcesForRequirement(tx, requirement);
    for (const resource of candidates) ids.add(resource.id);
  }
  if (ids.size > 50) {
    throw new BookingError("Demasiados recursos candidatos.", "invalid");
  }
  if (ids.size > 0) {
    await lockOccupancyScopes(
      tx,
      [...ids].sort().map((id) => ({ type: "Resource" as const, id })),
    );
  }
  return requirements;
}

async function resourceHasBlock(
  tx: DbClient,
  resourceId: string,
  startsAt: Date,
  endsAt: Date,
): Promise<boolean> {
  const block = await tx.resourceBlock.findFirst({
    where: {
      resourceId,
      startsAt: { lt: endsAt },
      endsAt: { gt: startsAt },
    },
    select: { id: true },
  });
  return Boolean(block);
}

async function assertResourceSchedule(
  tx: DbClient,
  resourceId: string,
  timezone: string,
  from: Date,
  to: Date,
) {
  let date = dateInTimeZone(from, timezone);
  const lastDate = dateInTimeZone(new Date(to.getTime() - 1), timezone);
  const collected: Array<{ start: number; end: number }> = [];
  for (let guard = 0; guard < 14; guard += 1) {
    const windows = await loadEffectiveScheduleWindows(tx, {
      date,
      timezone,
      resourceId,
    });
    collected.push(
      ...windows.map((window) => ({
        start: window.start.getTime(),
        end: window.end.getTime(),
      })),
    );
    if (date >= lastDate) break;
    date = nextLocalDate(date);
  }
  const fits = collected.some(
    (window) =>
      window.start <= from.getTime() && window.end >= to.getTime(),
  );
  if (!fits) {
    throw new BookingError(
      "El recurso no tiene horario efectivo para ese intervalo.",
      "unavailable",
    );
  }
}

async function tryAllocateExclusive(
  tx: Prisma.TransactionClient,
  resource: Resource,
  input: {
    bookingId: string;
    bookingItemId: string | null;
    occupiedFrom: Date;
    occupiedUntil: Date;
    quantity: number;
  },
): Promise<boolean> {
  if (input.quantity !== 1) {
    throw new BookingError(
      "Un recurso exclusivo no admite cantidad mayor que 1.",
      "invalid",
    );
  }
  if (await resourceHasBlock(tx, resource.id, input.occupiedFrom, input.occupiedUntil)) {
    return false;
  }
  const busy = await tx.resourceExclusiveAllocation.findFirst({
    where: {
      resourceId: resource.id,
      releasedAt: null,
      occupiedFrom: { lt: input.occupiedUntil },
      occupiedUntil: { gt: input.occupiedFrom },
    },
    select: { id: true },
  });
  if (busy) return false;
  const sharedBusy = await tx.resourceSharedUsage.findFirst({
    where: {
      resourceId: resource.id,
      releasedAt: null,
      startsAt: { lt: input.occupiedUntil },
      endsAt: { gt: input.occupiedFrom },
    },
    select: { id: true },
  });
  if (sharedBusy) return false;
  await tx.resourceExclusiveAllocation.create({
    data: {
      resourceId: resource.id,
      bookingId: input.bookingId,
      bookingItemId: input.bookingItemId,
      occupiedFrom: input.occupiedFrom,
      occupiedUntil: input.occupiedUntil,
      createdAt: input.occupiedFrom,
      updatedAt: input.occupiedFrom,
    },
  });
  return true;
}

async function tryAllocateShared(
  tx: Prisma.TransactionClient,
  resource: Resource,
  input: {
    bookingId: string;
    bookingItemId: string | null;
    startsAt: Date;
    endsAt: Date;
    quantity: number;
  },
): Promise<boolean> {
  if (input.quantity <= 0 || input.quantity > resource.capacity) return false;
  if (await resourceHasBlock(tx, resource.id, input.startsAt, input.endsAt)) {
    return false;
  }
  const exclusiveBusy = await tx.resourceExclusiveAllocation.findFirst({
    where: {
      resourceId: resource.id,
      releasedAt: null,
      occupiedFrom: { lt: input.endsAt },
      occupiedUntil: { gt: input.startsAt },
    },
    select: { id: true },
  });
  if (exclusiveBusy) return false;
  const usages = await tx.resourceSharedUsage.findMany({
    where: {
      resourceId: resource.id,
      releasedAt: null,
      startsAt: { lt: input.endsAt },
      endsAt: { gt: input.startsAt },
    },
    select: { startsAt: true, endsAt: true, quantity: true },
  });
  const fits = fitsSharedCapacity({
    existing: usages.map((usage) => ({
      start: usage.startsAt,
      end: usage.endsAt,
      quantity: usage.quantity,
    })),
    candidate: {
      start: input.startsAt,
      end: input.endsAt,
      quantity: input.quantity,
    },
    capacity: resource.capacity,
  });
  if (!fits) return false;
  await tx.resourceSharedUsage.create({
    data: {
      resourceId: resource.id,
      bookingId: input.bookingId,
      bookingItemId: input.bookingItemId,
      startsAt: input.startsAt,
      endsAt: input.endsAt,
      quantity: input.quantity,
      createdAt: input.startsAt,
      updatedAt: input.startsAt,
    },
  });
  return true;
}

/**
 * Asigna los recursos requeridos por un servicio/variante bajo locks de
 * recurso. Exclusivos: sin solape (GiST como respaldo). Compartidos: máximo
 * simultáneo por barrido de eventos (never intersecciones sumadas).
 */
export async function allocateResourcesForBookingItem(
  tx: Prisma.TransactionClient,
  input: {
    bookingId: string;
    bookingItemId: string | null;
    serviceId: string;
    variantId?: string | null;
    occupiedFrom: Date;
    occupiedUntil: Date;
    timezone: string;
    actor?: AuditActorInput;
  },
): Promise<ResourceAllocationResult> {
  const requirements = await lockCandidateResourcesForService(tx, {
    serviceId: input.serviceId,
    variantId: input.variantId ?? null,
  });
  if (requirements.length === 0) {
    return { exclusiveIds: [], sharedIds: [], resources: [] };
  }
  const exclusiveIds: string[] = [];
  const sharedIds: string[] = [];
  const resources: ResourceAllocationResult["resources"] = [];
  try {
    for (const requirement of requirements) {
      const candidates = await candidateResourcesForRequirement(tx, requirement);
      if (candidates.length === 0) {
        throw new BookingError("No hay recursos disponibles para el servicio.", "unavailable");
      }
      const quantity = requirement.quantity;
      if (quantity <= 0) {
        throw new BookingError("Cantidad de recurso no válida.", "invalid");
      }
      if (requirement.groupId) {
        let selected = 0;
        for (const resource of candidates) {
          if (selected >= quantity) break;
          const kind = resourceKind(resource.kind);
          const ok =
            kind === "exclusive"
              ? await tryAllocateExclusive(tx, resource, {
                  bookingId: input.bookingId,
                  bookingItemId: input.bookingItemId,
                  occupiedFrom: input.occupiedFrom,
                  occupiedUntil: input.occupiedUntil,
                  quantity: 1,
                })
              : await tryAllocateShared(tx, resource, {
                  bookingId: input.bookingId,
                  bookingItemId: input.bookingItemId,
                  startsAt: input.occupiedFrom,
                  endsAt: input.occupiedUntil,
                  quantity: 1,
                });
          if (ok) {
            selected += 1;
            if (kind === "exclusive") exclusiveIds.push(resource.id);
            else sharedIds.push(resource.id);
            resources.push({ resourceId: resource.id, kind, quantity: 1 });
          }
        }
        if (selected < quantity) {
          throw new BookingError(
            "No hay suficientes recursos del grupo disponibles.",
            "unavailable",
          );
        }
        continue;
      }
      let selected = false;
      for (const resource of candidates) {
        const kind = resourceKind(resource.kind);
        if (kind === "exclusive") {
          if (quantity !== 1) {
            throw new BookingError(
              "Un recurso exclusivo no admite cantidad mayor que 1.",
              "invalid",
            );
          }
          selected = await tryAllocateExclusive(tx, resource, {
            bookingId: input.bookingId,
            bookingItemId: input.bookingItemId,
            occupiedFrom: input.occupiedFrom,
            occupiedUntil: input.occupiedUntil,
            quantity: 1,
          });
        } else {
          selected = await tryAllocateShared(tx, resource, {
            bookingId: input.bookingId,
            bookingItemId: input.bookingItemId,
            startsAt: input.occupiedFrom,
            endsAt: input.occupiedUntil,
            quantity,
          });
        }
        if (selected) {
          if (kind === "exclusive") exclusiveIds.push(resource.id);
          else sharedIds.push(resource.id);
          resources.push({ resourceId: resource.id, kind, quantity });
          break;
        }
      }
      if (!selected) {
        throw new BookingError(
          kindLabel(requirement) === "shared"
            ? "La capacidad compartida del recurso está llena."
            : "El recurso exclusivo está ocupado.",
          "unavailable",
        );
      }
    }
    for (const resource of resources) {
      await assertResourceSchedule(
        tx,
        resource.resourceId,
        input.timezone,
        input.occupiedFrom,
        input.occupiedUntil,
      );
    }
  } catch (error) {
    if (isExclusionViolation(error)) {
      throw new BookingError("El recurso exclusivo acaba de ocuparse.", "conflict");
    }
    throw error;
  }
  if (input.actor) {
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.resourceAllocated,
      entityType: "Booking",
      entityId: input.bookingId,
      bookingId: input.bookingId,
      actor: input.actor,
      reason: "Recursos asignados a la reserva",
      newValues: {
        resourceId: resources.map((entry) => entry.resourceId).join(","),
        resourceIds: resources.map((entry) => entry.resourceId),
      },
      customerVisible: false,
    });
  }
  return { exclusiveIds, sharedIds, resources };
}

function kindLabel(requirement: ResourceRequirementRecord): string {
  // Usado solo para el mensaje de error; el tipo real se comprueba al asignar.
  return requirement.groupId ? "shared" : "resource";
}

export async function releaseResourcesForBooking(
  tx: DbClient,
  input: {
    bookingId: string;
    bookingItemId?: string | null;
    now: Date;
    reason: string;
  },
): Promise<void> {
  const whereItem = input.bookingItemId
    ? { bookingItemId: input.bookingItemId }
    : {};
  await tx.resourceExclusiveAllocation.updateMany({
    where: { bookingId: input.bookingId, ...whereItem, releasedAt: null },
    data: { releasedAt: input.now, releaseReason: input.reason },
  });
  await tx.resourceSharedUsage.updateMany({
    where: { bookingId: input.bookingId, ...whereItem, releasedAt: null },
    data: { releasedAt: input.now, releaseReason: input.reason },
  });
}

export async function createResourceBlock(input: {
  resourceId: string;
  kind?: "block" | "maintenance";
  startsAt: Date;
  endsAt: Date;
  reason?: string | null;
  actorUserId: string;
}) {
  if (
    Number.isNaN(input.startsAt.getTime()) ||
    Number.isNaN(input.endsAt.getTime()) ||
    input.startsAt >= input.endsAt
  ) {
    throw new BookingError("Rango de bloqueo de recurso no válido.", "invalid");
  }
  return prisma.$transaction(async (tx) => {
    await requireUserPermission(tx, input.actorUserId, "availability.manage");
    const row = await tx.resourceBlock.create({
      data: {
        resourceId: input.resourceId,
        kind: input.kind ?? "block",
        startsAt: input.startsAt,
        endsAt: input.endsAt,
        reason: input.reason?.trim().slice(0, 500) || null,
      },
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.resourceBlocked,
      entityType: "Resource",
      entityId: input.resourceId,
      actor: await resolveAuditActor(tx, {
        actorUserId: input.actorUserId,
        channel: "panel",
      }),
      reason: input.reason?.trim() || "Recurso bloqueado",
      newValues: {
        resourceId: input.resourceId,
        startsAt: input.startsAt,
        endsAt: input.endsAt,
      },
    });
    return row;
  });
}

export async function getResourceAvailability(input: {
  resourceId: string;
  startsAt: Date;
  endsAt: Date;
  quantity?: number;
}) {
  const resource = await prisma.resource.findUnique({
    where: { id: input.resourceId },
  });
  if (!resource) return { available: false as const, reason: "not_found" };
  if (!resource.active || resource.archivedAt) {
    return { available: false as const, reason: "inactive" };
  }
  const quantity = input.quantity ?? 1;
  if (quantity <= 0) return { available: false as const, reason: "invalid_quantity" };
  const [block, exclusive, shared] = await Promise.all([
    prisma.resourceBlock.findFirst({
      where: {
        resourceId: resource.id,
        startsAt: { lt: input.endsAt },
        endsAt: { gt: input.startsAt },
      },
      select: { id: true },
    }),
    prisma.resourceExclusiveAllocation.findFirst({
      where: {
        resourceId: resource.id,
        releasedAt: null,
        occupiedFrom: { lt: input.endsAt },
        occupiedUntil: { gt: input.startsAt },
      },
      select: { id: true },
    }),
    prisma.resourceSharedUsage.findMany({
      where: {
        resourceId: resource.id,
        releasedAt: null,
        startsAt: { lt: input.endsAt },
        endsAt: { gt: input.startsAt },
      },
      select: { startsAt: true, endsAt: true, quantity: true },
    }),
  ]);
  if (block) return { available: false as const, reason: "blocked" };
  if (resource.kind === "exclusive") {
    if (quantity !== 1) return { available: false as const, reason: "exclusive_quantity" };
    return exclusive
      ? { available: false as const, reason: "occupied" }
      : { available: true as const };
  }
  if (exclusive) return { available: false as const, reason: "occupied" };
  const fits = fitsSharedCapacity({
    existing: shared.map((usage) => ({
      start: usage.startsAt,
      end: usage.endsAt,
      quantity: usage.quantity,
    })),
    candidate: { start: input.startsAt, end: input.endsAt, quantity },
    capacity: resource.capacity,
  });
  return fits
    ? { available: true as const }
    : { available: false as const, reason: "capacity" };
}

function serviceSnapshot(
  service: {
    priceCents: number;
    durationMinutes: number;
    bufferBeforeMinutes: number;
    bufferAfterMinutes: number;
    bookableOnline: boolean | null;
    active: boolean;
    archivedAt: Date | null;
  },
  variant: {
    priceCents: number | null;
    durationMinutes: number | null;
    bufferBeforeMinutes: number | null;
    bufferAfterMinutes: number | null;
    active: boolean;
    archivedAt: Date | null;
  } | null,
) {
  return resolveEffectiveService({
    service: {
      priceCents: service.priceCents,
      durationMinutes: service.durationMinutes,
      bufferBeforeMinutes: service.bufferBeforeMinutes,
      bufferAfterMinutes: service.bufferAfterMinutes,
      bookableOnline: service.bookableOnline ?? true,
      active: service.active,
      archivedAt: service.archivedAt,
    },
    variant,
  });
}

/** Reserva sin profesional: el recurso (exclusivo/compartido) es la ocupación. */
export interface CreateResourceOnlyBookingInput {
  customerId: string;
  serviceId: string;
  variantId?: string | null;
  startsAt: Date;
  source?: BookingSource;
  customerNotes?: string | null;
  internalNotes?: string | null;
  guestVerificationRequired?: boolean;
  idempotencyKey?: string | null;
  seriesId?: string | null;
  occurrenceKey?: string | null;
  actor?: AuditActorInput;
  beneficiary?: ThirdPartyBeneficiaryInput | null;
  now?: Date;
}

export async function createResourceOnlyBooking(
  input: CreateResourceOnlyBookingInput,
) {
  try {
    return await prisma.$transaction((tx) =>
      createResourceOnlyBookingInTx(tx, input),
    );
  } catch (error) {
    if (error instanceof BookingError) throw error;
    if (isExclusionViolation(error)) {
      throw new BookingError(
        "La franja acaba de ocuparse. Vuelve a intentarlo.",
        "conflict",
      );
    }
    throw error;
  }
}

export async function createResourceOnlyBookingInTx(
  tx: Prisma.TransactionClient,
  input: CreateResourceOnlyBookingInput,
) {
  const now = input.now ?? new Date();
  const source = input.source ?? "manual";
  {
    const requestHash = input.idempotencyKey
      ? hashIdempotencyRequest({
          customerId: input.customerId,
          serviceId: input.serviceId,
          variantId: input.variantId ?? null,
          startsAt: input.startsAt.toISOString(),
          source,
        })
      : null;
    if (input.idempotencyKey) {
      const existing = await tx.idempotencyRecord.findUnique({
        where: {
          scope_key: { scope: "booking.resource", key: input.idempotencyKey },
        },
        select: { requestHash: true, resultJson: true },
      });
      if (existing) {
        if (existing.requestHash !== requestHash) {
          throw new BookingError(
            "La clave de idempotencia ya se usó con otros datos.",
            "conflict",
          );
        }
        const id = (existing.resultJson as { bookingId?: string } | null)
          ?.bookingId;
        const booking = id ? await tx.booking.findUnique({ where: { id } }) : null;
        if (!booking) throw new BookingError("Reserva no encontrada.", "conflict");
        return booking;
      }
    }
    await expireExpiredHolds(tx, now);
    const service = await tx.service.findUnique({
      where: { id: input.serviceId },
      select: {
        id: true,
        name: true,
        priceCents: true,
        durationMinutes: true,
        bufferAfterMinutes: true,
        bufferBeforeMinutes: true,
        active: true,
        bookableOnline: true,
        archivedAt: true,
        policyOverrides: true,
      },
    });
    if (!service || !service.active || service.archivedAt) {
      throw new BookingError("El servicio no está disponible.", "unavailable");
    }
    const variant = input.variantId
      ? await tx.serviceVariant.findFirst({
          where: { id: input.variantId, serviceId: service.id, active: true, archivedAt: null },
          select: {
            id: true,
            name: true,
            priceCents: true,
            durationMinutes: true,
            bufferBeforeMinutes: true,
            bufferAfterMinutes: true,
            active: true,
            archivedAt: true,
          },
        })
      : null;
    if (input.variantId && !variant) {
      throw new BookingError("Variante no disponible.", "unavailable");
    }
    const effective = serviceSnapshot(service, variant);
    if (!effective.enabled) {
      throw new BookingError("El servicio no está disponible.", "unavailable");
    }
    if (source === "online" && !effective.bookableOnline) {
      throw new BookingError("El servicio no se puede reservar online.", "unavailable");
    }
    const settings = await tx.businessSettings.findUnique({ where: { id: 1 } });
    const timezone = settings?.timezone ?? "Europe/Madrid";
    const customer = await tx.customer.findUnique({
      where: { id: input.customerId },
      select: { id: true, active: true },
    });
    if (!customer || !customer.active) {
      throw new BookingError("El cliente no está activo.", "invalid");
    }
    const startsAt = input.startsAt;
    if (Number.isNaN(startsAt.getTime())) {
      throw new BookingError("Fecha no válida.", "invalid");
    }
    const endsAt = new Date(startsAt.getTime() + effective.durationMinutes * 60_000);
    const occupiedFrom = new Date(startsAt.getTime() - effective.bufferBeforeMinutes * 60_000);
    const occupiedUntil = new Date(
      endsAt.getTime() +
        (effective.bufferAfterMinutes + (settings?.gapMinutes ?? 0)) * 60_000,
    );
    if (startsAt.getTime() < now.getTime() + (settings?.minLeadMinutes ?? 0) * 60_000) {
      throw new BookingError("La franja no cumple la antelación mínima.", "unavailable");
    }
    const requirements = await loadRequirementsForService(tx, {
      serviceId: service.id,
      variantId: variant?.id ?? null,
    });
    await lockCandidateResourcesForService(tx, {
      serviceId: service.id,
      variantId: variant?.id ?? null,
    });
    const bookingId = randomUUID();
    const status: BookingDisplayStatus =
      source === "online" &&
      settings?.autoConfirm &&
      !input.guestVerificationRequired
        ? "confirmed"
        : "pending";
    const statuses = bookingStatusesFor(status);
    const policy = resolveBookingPolicy({
      settings: {
        allowCancellation: settings?.allowCancellation ?? false,
        allowRescheduling: settings?.allowRescheduling ?? false,
        cancellationMinutes: settings?.cancellationMinutes ?? 1440,
        reschedulingMinutes: settings?.reschedulingMinutes ?? 1440,
      },
      overrides: [service.policyOverrides],
    });
    const currency = settings?.currency ?? "EUR";
    const gapMinutes = settings?.gapMinutes ?? 0;
    const created = await tx.booking.create({
      data: {
        id: bookingId,
        reference: `BK-${randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase()}`,
        customerId: customer.id,
        priceCents: effective.priceCents,
        commercialStatus: statuses.commercialStatus,
        fulfillmentStatus: statuses.fulfillmentStatus,
        currency,
        policySnapshot: policy as unknown as Prisma.InputJsonValue,
        pendingExpiresAt:
          status === "pending"
            ? new Date(now.getTime() + (settings?.pendingExpiryMinutes ?? 30) * 60_000)
            : null,
        version: 1,
        source,
        customerNotes: input.customerNotes ?? null,
        internalNotes: input.internalNotes ?? null,
        seriesId: input.seriesId ?? null,
        occurrenceKey: input.occurrenceKey ?? null,
        createdByUserId: input.actor?.userId ?? null,
      },
    });
    const item = await tx.bookingItem.create({
      data: {
        bookingId: bookingId,
        serviceId: service.id,
        variantId: variant?.id ?? null,
        staffId: null,
        order: 1,
        startsAt,
        endsAt,
        originalStartsAt: startsAt,
        originalEndsAt: endsAt,
        durationMinutes: effective.durationMinutes,
        bufferBeforeMinutes: effective.bufferBeforeMinutes,
        bufferAfterMinutes: effective.bufferAfterMinutes,
        gapMinutes,
        priceCents: effective.priceCents,
        currency,
        serviceNameSnapshot: variant
          ? `${service.name} · ${variant.name}`
          : service.name,
        staffNameSnapshot: null,
        policySnapshot: policy as unknown as Prisma.InputJsonValue,
        fulfillment: "scheduled",
        version: 1,
        createdAt: now,
        updatedAt: now,
      },
      select: { id: true },
    });
    await tx.bookingEnvelope.create({
      data: {
        bookingId: bookingId,
        staffId: null,
        envelopeFrom: occupiedFrom,
        envelopeUntil: occupiedUntil,
        gapMinutes,
        createdAt: now,
        updatedAt: now,
      },
    });
    if (requirements.length > 0) {
      await allocateResourcesForBookingItem(tx, {
        bookingId,
        bookingItemId: item.id,
        serviceId: service.id,
        variantId: variant?.id ?? null,
        occupiedFrom,
        occupiedUntil,
        timezone,
        actor: input.actor,
      });
    }
    const auditActor =
      input.actor ??
      (await resolveAuditActor(tx, { actorUserId: null, actorType: "system", channel: "panel" }));
    await tx.bookingEvent.create({
      data: {
        bookingId,
        type: "created",
        actor: auditActor.type,
        actorUserId: auditActor.userId ?? null,
        toStartsAt: startsAt,
        reason: "Reserva de recurso creada",
        createdAt: now,
      },
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.bookingCreated,
      entityType: "Booking",
      entityId: bookingId,
      bookingId,
      actor: auditActor,
      reason: "Reserva de recurso creada",
      newValues: {
        status,
        commercialStatus: created.commercialStatus,
        fulfillmentStatus: created.fulfillmentStatus,
        startsAt,
        endsAt,
        occupiedUntil,
        priceCents: created.priceCents,
        durationMinutes: effective.durationMinutes,
        serviceId: service.id,
        variantId: variant?.id ?? null,
        customerId: customer.id,
      },
      customerVisible: true,
      createdAt: now,
    });
    let beneficiaryMeta:
      | { beneficiaryId: string; token: string; expiresAt: Date }
      | null = null;
    if (input.beneficiary) {
      beneficiaryMeta = await createBookingBeneficiaryInTx(tx, {
        bookingId,
        beneficiary: input.beneficiary,
        auditActor,
        now,
      });
    }
    await enqueueBookingNotification(tx, bookingId, "booking_created", { now });
    if (input.idempotencyKey && requestHash) {
      await tx.idempotencyRecord.create({
        data: {
          scope: "booking.resource",
          key: input.idempotencyKey,
          actorKey: input.actor?.userId ?? null,
          requestHash,
          resultJson: { bookingId },
          expiresAt: new Date(now.getTime() + IDEMPOTENCY_TTL_MS),
        },
      });
    }
    return {
      ...created,
      ...(beneficiaryMeta
        ? {
            beneficiaryToken: beneficiaryMeta.token,
            beneficiaryId: beneficiaryMeta.beneficiaryId,
            beneficiaryExpiresAt: beneficiaryMeta.expiresAt,
          }
        : {}),
    };
  }
}

export async function createResourceAdmin(input: {
  actorUserId: string;
  name: string;
  slug: string;
  kind?: "exclusive" | "shared";
  capacity?: number;
  description?: string | null;
  visibleToCustomer?: boolean;
}) {
  const name = input.name.trim().slice(0, 160);
  const slug = input.slug.trim().toLowerCase();
  if (!name || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    throw new BookingError("Nombre o slug de recurso no válidos.", "invalid");
  }
  const kind = input.kind ?? "exclusive";
  const capacity = input.capacity ?? 1;
  if (!Number.isInteger(capacity) || capacity < 1) {
    throw new BookingError("Capacidad de recurso no válida.", "invalid");
  }
  if (kind === "exclusive" && capacity !== 1) {
    throw new BookingError(
      "Un recurso exclusivo debe tener capacidad 1.",
      "invalid",
    );
  }
  return prisma.$transaction(async (tx) => {
    await requireUserPermission(tx, input.actorUserId, "availability.manage");
    const row = await tx.resource.create({
      data: {
        name,
        slug,
        kind,
        capacity,
        description: input.description?.trim().slice(0, 1000) || null,
        visibleToCustomer: input.visibleToCustomer ?? false,
      },
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.resourceCreated,
      entityType: "Resource",
      entityId: row.id,
      actor: await resolveAuditActor(tx, {
        actorUserId: input.actorUserId,
        channel: "panel",
      }),
      reason: "Recurso creado",
      newValues: {
        name: row.name,
        slug: row.slug,
        kind: row.kind,
        capacity: row.capacity,
      },
    });
    return row;
  });
}

export async function saveServiceResourceRequirement(input: {
  actorUserId: string;
  serviceId: string;
  resourceId?: string | null;
  groupId?: string | null;
  variantId?: string | null;
  quantity?: number;
}) {
  const quantity = input.quantity ?? 1;
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 100) {
    throw new BookingError("Cantidad de recurso no válida.", "invalid");
  }
  if (Boolean(input.resourceId) === Boolean(input.groupId)) {
    throw new BookingError(
      "Indica un recurso o un grupo de recursos, pero no ambos.",
      "invalid",
    );
  }
  return prisma.$transaction(async (tx) => {
    await requireUserPermission(tx, input.actorUserId, "availability.manage");
    const service = await tx.service.findUnique({
      where: { id: input.serviceId },
      select: { id: true },
    });
    if (!service) throw new BookingError("Servicio no encontrado.", "invalid");
    if (input.variantId) {
      const variant = await tx.serviceVariant.findFirst({
        where: { id: input.variantId, serviceId: service.id },
        select: { id: true },
      });
      if (!variant) throw new BookingError("Variante no válida.", "invalid");
    }
    if (input.resourceId) {
      const resource = await tx.resource.findUnique({
        where: { id: input.resourceId },
        select: { id: true },
      });
      if (!resource) throw new BookingError("Recurso no encontrado.", "invalid");
    }
    if (input.groupId) {
      const group = await tx.resourceGroup.findUnique({
        where: { id: input.groupId },
        select: { id: true },
      });
      if (!group) throw new BookingError("Grupo de recursos no encontrado.", "invalid");
    }
    const row = await tx.serviceResourceRequirement.create({
      data: {
        serviceId: service.id,
        resourceId: input.resourceId ?? null,
        groupId: input.groupId ?? null,
        variantId: input.variantId ?? null,
        quantity,
      },
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.resourceUpdated,
      entityType: "ServiceResourceRequirement",
      entityId: row.id,
      actor: await resolveAuditActor(tx, {
        actorUserId: input.actorUserId,
        channel: "panel",
      }),
      reason: "Requisito de recurso del servicio creado",
      newValues: {
        serviceId: row.serviceId,
        resourceId: row.resourceId,
        groupId: row.groupId,
        variantId: row.variantId,
        quantity: row.quantity,
      },
    });
    return row;
  });
}

export async function saveResourceAdmin(input: {
  actorUserId: string;
  id?: string | null;
  name: string;
  slug: string;
  description?: string | null;
  kind?: "exclusive" | "shared";
  capacity?: number;
  active?: boolean;
  displayOrder?: number;
  visibleToCustomer?: boolean;
}) {
  const name = input.name.trim().slice(0, 160);
  const slug = input.slug.trim().toLowerCase();
  if (!name || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    throw new BookingError("Nombre o slug de recurso no válidos.", "invalid");
  }
  const kind = input.kind ?? "exclusive";
  const capacity = input.capacity ?? 1;
  const displayOrder = input.displayOrder ?? 0;
  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 100000) {
    throw new BookingError("Capacidad de recurso no válida.", "invalid");
  }
  if (kind === "exclusive" && capacity !== 1) {
    throw new BookingError(
      "Un recurso exclusivo debe tener capacidad 1.",
      "invalid",
    );
  }
  if (!Number.isInteger(displayOrder) || displayOrder < 0 || displayOrder > 10000) {
    throw new BookingError("Orden de recurso no válido.", "invalid");
  }
  const active = input.active ?? true;
  return prisma.$transaction(async (tx) => {
    await requireUserPermission(tx, input.actorUserId, "availability.manage");
    const existing = input.id
      ? await tx.resource.findUnique({ where: { id: input.id } })
      : null;
    if (input.id && !existing) {
      throw new BookingError("Recurso no encontrado.", "invalid");
    }
    const data = {
      name,
      slug,
      description: input.description?.trim().slice(0, 1000) || null,
      kind,
      capacity,
      active,
      archivedAt: active ? null : existing?.archivedAt ?? new Date(),
      displayOrder,
      visibleToCustomer: input.visibleToCustomer ?? existing?.visibleToCustomer ?? false,
    };
    const row = existing
      ? await tx.resource.update({ where: { id: existing.id }, data })
      : await tx.resource.create({ data });
    await writeAuditEvent(tx, {
      eventType: existing
        ? AUDIT_EVENT_TYPES.resourceUpdated
        : AUDIT_EVENT_TYPES.resourceCreated,
      entityType: "Resource",
      entityId: row.id,
      actor: await resolveAuditActor(tx, {
        actorUserId: input.actorUserId,
        channel: "panel",
      }),
      reason: existing ? "Recurso actualizado" : "Recurso creado",
      oldValues: existing
        ? {
            name: existing.name,
            slug: existing.slug,
            kind: existing.kind,
            capacity: existing.capacity,
            active: existing.active,
            displayOrder: existing.displayOrder,
            visibleToCustomer: existing.visibleToCustomer,
          }
        : undefined,
      newValues: {
        name: row.name,
        slug: row.slug,
        kind: row.kind,
        capacity: row.capacity,
        active: row.active,
        displayOrder: row.displayOrder,
        visibleToCustomer: row.visibleToCustomer,
      },
    });
    return row;
  });
}

export async function archiveResourceAdmin(input: {
  actorUserId: string;
  id: string;
}) {
  return prisma.$transaction(async (tx) => {
    await requireUserPermission(tx, input.actorUserId, "availability.manage");
    const existing = await tx.resource.findUnique({ where: { id: input.id } });
    if (!existing) throw new BookingError("Recurso no encontrado.", "invalid");
    const row = await tx.resource.update({
      where: { id: existing.id },
      data: { active: false, archivedAt: existing.archivedAt ?? new Date() },
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.resourceUpdated,
      entityType: "Resource",
      entityId: row.id,
      actor: await resolveAuditActor(tx, {
        actorUserId: input.actorUserId,
        channel: "panel",
      }),
      reason: "Recurso archivado",
      oldValues: { active: existing.active },
      newValues: { active: false },
    });
    return row;
  });
}

export async function saveResourceGroupAdmin(input: {
  actorUserId: string;
  id?: string | null;
  name: string;
  slug: string;
  description?: string | null;
  active?: boolean;
  displayOrder?: number;
  memberIds: readonly string[];
}) {
  const name = input.name.trim().slice(0, 160);
  const slug = input.slug.trim().toLowerCase();
  if (!name || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    throw new BookingError("Nombre o slug de grupo no válidos.", "invalid");
  }
  const displayOrder = input.displayOrder ?? 0;
  if (!Number.isInteger(displayOrder) || displayOrder < 0 || displayOrder > 10000) {
    throw new BookingError("Orden de grupo no válido.", "invalid");
  }
  const memberIds = [...new Set(input.memberIds.map((id) => id.trim()).filter(Boolean))];
  const active = input.active ?? true;
  return prisma.$transaction(async (tx) => {
    await requireUserPermission(tx, input.actorUserId, "availability.manage");
    const existing = input.id
      ? await tx.resourceGroup.findUnique({
          where: { id: input.id },
          include: { members: true },
        })
      : null;
    if (input.id && !existing) {
      throw new BookingError("Grupo de recursos no encontrado.", "invalid");
    }
    if (memberIds.length > 0) {
      const found = await tx.resource.findMany({
        where: { id: { in: memberIds } },
        select: { id: true },
      });
      if (found.length !== memberIds.length) {
        throw new BookingError("Algún recurso del grupo no existe.", "invalid");
      }
    }
    const data = {
      name,
      slug,
      description: input.description?.trim().slice(0, 1000) || null,
      active,
      archivedAt: active ? null : existing?.archivedAt ?? new Date(),
      displayOrder,
    };
    const row = existing
      ? await tx.resourceGroup.update({ where: { id: existing.id }, data })
      : await tx.resourceGroup.create({ data });
    await tx.resourceGroupMember.deleteMany({ where: { groupId: row.id } });
    if (memberIds.length > 0) {
      await tx.resourceGroupMember.createMany({
        data: memberIds.map((resourceId) => ({ groupId: row.id, resourceId })),
      });
    }
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.resourceUpdated,
      entityType: "ResourceGroup",
      entityId: row.id,
      actor: await resolveAuditActor(tx, {
        actorUserId: input.actorUserId,
        channel: "panel",
      }),
      reason: existing ? "Grupo de recursos actualizado" : "Grupo de recursos creado",
      oldValues: existing
        ? {
            name: existing.name,
            slug: existing.slug,
            active: existing.active,
            memberCount: existing.members.length,
          }
        : undefined,
      newValues: {
        name: row.name,
        slug: row.slug,
        active: row.active,
        displayOrder: row.displayOrder,
        memberCount: memberIds.length,
      },
    });
    return row;
  });
}

export async function deleteServiceResourceRequirementAdmin(input: {
  actorUserId: string;
  id: string;
}) {
  return prisma.$transaction(async (tx) => {
    await requireUserPermission(tx, input.actorUserId, "availability.manage");
    const existing = await tx.serviceResourceRequirement.findUnique({
      where: { id: input.id },
    });
    if (!existing) throw new BookingError("Requisito de recurso no encontrado.", "invalid");
    await tx.serviceResourceRequirement.delete({ where: { id: existing.id } });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.resourceUpdated,
      entityType: "ServiceResourceRequirement",
      entityId: existing.id,
      actor: await resolveAuditActor(tx, {
        actorUserId: input.actorUserId,
        channel: "panel",
      }),
      reason: "Requisito de recurso eliminado",
      oldValues: {
        serviceId: existing.serviceId,
        variantId: existing.variantId,
        resourceId: existing.resourceId,
        groupId: existing.groupId,
        quantity: existing.quantity,
      },
    });
    return existing;
  });
}

export async function deleteResourceBlockAdmin(input: {
  actorUserId: string;
  id: string;
}) {
  return prisma.$transaction(async (tx) => {
    await requireUserPermission(tx, input.actorUserId, "availability.manage");
    const existing = await tx.resourceBlock.findUnique({ where: { id: input.id } });
    if (!existing) throw new BookingError("Bloqueo de recurso no encontrado.", "invalid");
    await tx.resourceBlock.delete({ where: { id: existing.id } });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.resourceUpdated,
      entityType: "ResourceBlock",
      entityId: existing.id,
      actor: await resolveAuditActor(tx, {
        actorUserId: input.actorUserId,
        channel: "panel",
      }),
      reason: "Bloqueo de recurso eliminado",
      oldValues: {
        resourceId: existing.resourceId,
        kind: existing.kind,
        startsAt: existing.startsAt,
        endsAt: existing.endsAt,
      },
    });
    return existing;
  });
}
