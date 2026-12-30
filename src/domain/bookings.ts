import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { BookingSource, Prisma, PrismaClient } from "@prisma/client";

import { prisma } from "../lib/prisma";
import { enqueueBookingNotification } from "../lib/booking-notifications";
import { AUDIT_EVENT_TYPES, writeAuditEvent, type AuditActorInput } from "./audit";
import { calculateAvailabilityForStaff } from "./availability-engine";
import { resolveEffectiveBookingPolicy } from "./booking-policy";
import { expireExpiredPendingBookings } from "./booking-lifecycle";
import type { AvailabilitySettings, Slot } from "./availability";
import {
  bookingStatusesFor,
  createBookingFoundation,
} from "./booking-foundation";
import type { BookingDisplayStatus } from "./booking-status-view";
import {
  assertEmailNotBlockedForOnlineBooking,
  isCustomerOnlineBlocked,
} from "./customer-contacts";
import { isExclusionViolation } from "./db-errors";
import { resolveStaffService } from "./effective-service";
import { expireExpiredHolds } from "./holds";
import { hashIdempotencyRequest, IDEMPOTENCY_TTL_MS } from "./idempotency";
import { lockOccupancyScopes } from "./locks";
import { allocateResourcesForBookingItem } from "./resources";
import {
  createBookingBeneficiaryInTx,
  type ThirdPartyBeneficiaryInput,
} from "./public-booking-extensions";
import { BookingError } from "./booking-error";
import { dateInTimeZone, dayBounds, nextLocalDate } from "./time";

export { BookingError };
export { dayBounds, nextLocalDate };

const bookingActorSchema = z.object({
  type: z.enum(["customer", "admin", "staff", "system"]),
  userId: z.string().max(64).optional(),
  channel: z.enum(["web", "panel", "public", "system", "api"]).optional(),
});

const createBookingSchema = z.object({
  customerId: z.string().min(1).max(64),
  staffId: z.string().min(1).max(64),
  serviceId: z.string().min(1).max(64),
  variantId: z.string().trim().min(1).max(64).nullable().optional(),
  startsAt: z.date(),
  source: z.enum(["online", "manual", "phone", "whatsapp", "walk_in"]).default("manual"),
  customerNotes: z.string().trim().max(2000).nullable().optional().transform((value) => value || null),
  internalNotes: z.string().trim().max(2000).nullable().optional().transform((value) => value || null),
  guestVerificationRequired: z.boolean().optional(),
  actor: bookingActorSchema.optional(),
  idempotencyKey: z.string().trim().min(8).max(128).optional(),
  beneficiary: z
    .object({
      firstName: z.string().trim().max(120).optional(),
      lastName: z.string().trim().max(120).optional(),
      email: z.string().trim().max(254).optional(),
      phone: z.string().trim().max(40).optional(),
    })
    .optional(),
});

export type CreateBookingInput = z.input<typeof createBookingSchema>;

export function availabilitySettingsFrom(
  settings: {
    timezone: string;
    slotMinutes: number;
    minLeadMinutes: number;
    maxLeadDays: number;
    gapMinutes: number;
  } | null,
): AvailabilitySettings {
  return {
    timezone: settings?.timezone ?? "Europe/Madrid",
    slotMinutes: settings?.slotMinutes ?? 15,
    minLeadMinutes: settings?.minLeadMinutes ?? 60,
    maxLeadDays: settings?.maxLeadDays ?? 30,
    gapMinutes: settings?.gapMinutes ?? 0,
  };
}

type DbClient = Prisma.TransactionClient | PrismaClient;

/**
 * Computes availability for one staff member and service using the shared
 * availability engine (effective StaffService values, allocations, envelopes,
 * holds, closures). Callers must serialize writes on the Staff row inside a
 * transaction before creating/moving a booking.
 */
export async function calculateSlotsForStaff(
  db: DbClient,
  input: {
    date: string;
    variantId?: string | null;
    service: {
      id: string;
      durationMinutes: number;
      bufferBeforeMinutes?: number;
      bufferAfterMinutes?: number;
    };
    staffId: string;
    settings: AvailabilitySettings;
    now: Date;
    excludeBookingId?: string;
    onlyBookableOnline?: boolean;
  },
): Promise<Slot[]> {
  return calculateAvailabilityForStaff(db, {
    date: input.date,
    serviceId: input.service.id,
    service: input.service,
    staffIds: [input.staffId],
    settings: input.settings,
    now: input.now,
    ...(input.excludeBookingId ? { excludeBookingId: input.excludeBookingId } : {}),
    ...(input.onlyBookableOnline !== undefined
      ? { onlyBookableOnline: input.onlyBookableOnline }
      : {}),
  });
}

export async function createBooking(rawInput: CreateBookingInput, now = new Date()) {
  await expireExpiredPendingBookings(prisma, now);
  const parsed = createBookingSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new BookingError(parsed.error.issues[0]?.message ?? "Datos de reserva no válidos.", "invalid");
  }
  const input = parsed.data;

  let booking: Awaited<ReturnType<typeof prisma.booking.create>> & {
    beneficiaryToken?: string;
    beneficiaryId?: string;
    beneficiaryExpiresAt?: Date;
  };
  try {
    booking = await prisma.$transaction(async (tx) => {
      const idempotencyKey = input.idempotencyKey ?? null;
      const requestHash = idempotencyKey
        ? hashIdempotencyRequest({
            customerId: input.customerId,
            staffId: input.staffId,
            serviceId: input.serviceId,
            variantId: input.variantId ?? null,
            startsAt: input.startsAt.toISOString(),
            source: input.source,
            guestVerificationRequired: input.guestVerificationRequired ?? false,
            customerNotes: input.customerNotes ?? null,
            internalNotes: input.internalNotes ?? null,
          })
        : null;
      if (idempotencyKey) {
        const existing = await tx.idempotencyRecord.findUnique({
          where: {
            scope_key: { scope: "booking.create", key: idempotencyKey },
          },
          select: { requestHash: true, resultJson: true },
        });
        if (existing) {
          if (existing.requestHash !== requestHash) {
            throw new BookingError(
              "La clave de idempotencia ya se usó con datos distintos.",
              "conflict",
            );
          }
          const result = existing.resultJson as { bookingId?: string } | null;
          if (!result?.bookingId) {
            throw new BookingError("Resultado idempotente no disponible.", "conflict");
          }
          const existingBooking = await tx.booking.findUnique({
            where: { id: result.bookingId },
          });
          if (!existingBooking) {
            throw new BookingError("Reserva idempotente no encontrada.", "conflict");
          }
          return existingBooking;
        }
      }

      // Canonical scope lock order: Staff/Resource/... before Booking/Item/Hold/Allocation.
      const locked = await lockOccupancyScopes(tx, [
        { type: "Staff", id: input.staffId },
      ]);
      if (locked === 0) throw new BookingError("El profesional no existe.", "invalid");
      await expireExpiredHolds(tx, now);

      const settings = await tx.businessSettings.findUnique({ where: { id: 1 } });
      const resolved = await resolveStaffService(tx, {
        staffId: input.staffId,
        serviceId: input.serviceId,
        variantId: input.variantId ?? null,
      });
      if (!resolved) throw new BookingError("El servicio no está disponible.", "invalid");
      const { service, staff, effective, variant } = resolved;
      if (input.variantId && !variant) {
        throw new BookingError("La variante no está disponible.", "invalid");
      }
      if (!service.active || service.archivedAt) {
        throw new BookingError("El servicio no está disponible.", "invalid");
      }
      if (!staff || !staff.active || staff.archivedAt) {
        throw new BookingError("El profesional no está disponible.", "invalid");
      }
      if (!resolved.staffService) {
        throw new BookingError("El profesional no realiza ese servicio.", "unavailable");
      }
      if (!effective.enabled) {
        throw new BookingError("El profesional no está disponible para ese servicio.", "unavailable");
      }
      if (input.source === "online" && !effective.bookableOnline) {
        throw new BookingError("El servicio no está disponible para reservas online.", "unavailable");
      }
      if (input.source === "online" && !staff.publiclyBookable) {
        throw new BookingError(
          "El profesional no está disponible para reservas online.",
          "unavailable",
        );
      }
      const customer = await tx.customer.findUnique({ where: { id: input.customerId } });
      if (!customer || !customer.active) throw new BookingError("El cliente no está activo.", "invalid");
      if (input.source === "online" && isCustomerOnlineBlocked(customer, now)) {
        throw new BookingError(
          "El cliente no puede realizar nuevas reservas online. Contacta con el negocio.",
          "unavailable",
        );
      }
      if (input.source === "online") {
        // Defensa en profundidad: una ficha nueva de invitado no debe saltarse
        // el bloqueo online de otra ficha activa con el mismo correo. Los
        // contactos viven solo en CustomerContact (Customer.phone/email no
        // existen en el modelo definitivo).
        const emailContacts = await tx.customerContact.findMany({
          where: { customerId: customer.id, type: "email" },
          select: { value: true },
        });
        for (const email of [
          ...new Set(emailContacts.map((contact) => contact.value)),
        ]) {
          await assertEmailNotBlockedForOnlineBooking(tx, email, now);
        }
      }

      const availabilitySettings = availabilitySettingsFrom(settings);
      const date = dateInTimeZone(input.startsAt, availabilitySettings.timezone);
      const slots = await calculateSlotsForStaff(tx, {
        date,
        variantId: input.variantId ?? null,
        service: {
          id: service.id,
          durationMinutes: effective.durationMinutes,
          bufferBeforeMinutes: effective.bufferBeforeMinutes,
          bufferAfterMinutes: effective.bufferAfterMinutes,
        },
        staffId: staff.id,
        settings: availabilitySettings,
        now,
        onlyBookableOnline: input.source === "online",
      });

      const slot = slots.find(
        (entry) =>
          entry.staffId === input.staffId &&
          entry.startsAt.getTime() === input.startsAt.getTime(),
      );
      if (!slot) {
        throw new BookingError("La franja seleccionada ya no está disponible.", "unavailable");
      }

      const bookingStatus: BookingDisplayStatus = input.guestVerificationRequired
        ? "pending"
        : settings?.autoConfirm
          ? "confirmed"
          : "pending";
      const statuses = bookingStatusesFor(bookingStatus);
      const currency = settings?.currency ?? "EUR";
      const gapMinutes = availabilitySettings.gapMinutes;
      const policySnapshot = resolveEffectiveBookingPolicy({
        settings,
        overrides: [
          service.policyOverrides,
          resolved.staffService?.policyOverrides,
        ],
      });
      const pendingExpiresAt =
        bookingStatus === "pending"
          ? new Date(
              now.getTime() +
                (settings?.pendingExpiryMinutes ?? 30) * 60_000,
            )
          : null;
      const actorUser = input.actor?.userId
        ? await tx.user.findUnique({
            where: { id: input.actor.userId },
            select: { id: true, role: true },
          })
        : null;
      const actorUserId = actorUser?.id ?? null;
      const auditActor: AuditActorInput = {
        type: input.actor?.type ?? "system",
        userId: actorUserId,
        role:
          actorUser?.role ??
          (input.actor?.type === "customer" ? "customer" : null),
        channel:
          input.actor?.channel ??
          (input.actor?.type === "admin"
            ? "panel"
            : input.actor?.type === "customer"
              ? input.source === "online"
                ? "public"
                : "web"
              : "system"),
      };
      const created = await tx.booking.create({
        data: {
          reference: `BK-${randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase()}`,
          customerId: input.customerId,
          priceCents: effective.priceCents,
          commercialStatus: statuses.commercialStatus,
          fulfillmentStatus: statuses.fulfillmentStatus,
          currency,
          policySnapshot: policySnapshot as unknown as Prisma.InputJsonValue,
          pendingExpiresAt,
          version: 1,
          idempotencyKey: idempotencyKey ?? undefined,
          guestVerificationRequired: input.guestVerificationRequired ?? false,
          source: input.source as BookingSource,
          customerNotes: input.customerNotes,
          internalNotes: input.internalNotes,
          createdByUserId: actorUserId,
        },
      });
      const foundation = await createBookingFoundation(tx, {
        bookingId: created.id,
        service: {
          id: service.id,
          name: service.name,
          durationMinutes: effective.durationMinutes,
          priceCents: effective.priceCents,
        },
        variant: variant ? { id: variant.id, name: variant.name } : null,
        staff: {
          id: staff.id,
          firstName: staff.firstName,
          lastName: staff.lastName,
        },
        startsAt: slot.startsAt,
        endsAt: slot.endsAt,
        occupiedFrom: slot.occupiedFrom,
        allocationUntil: slot.allocationUntil,
        occupiedUntil: slot.occupiedUntil,
        bufferBeforeMinutes: effective.bufferBeforeMinutes,
        bufferAfterMinutes: effective.bufferAfterMinutes,
        gapMinutes,
        currency,
        policySnapshot: policySnapshot as unknown as Prisma.InputJsonValue,
        status: bookingStatus,
        now,
      });
      // The legacy/manual/public single-item path must allocate required
      // resources too (exclusive GiST, shared capacity sweep and resource
      // schedule checks); otherwise resource requirements would be skipped.
      await allocateResourcesForBookingItem(tx, {
        bookingId: created.id,
        bookingItemId: foundation.itemId,
        serviceId: service.id,
        variantId: input.variantId ?? null,
        occupiedFrom: slot.occupiedFrom,
        occupiedUntil: slot.allocationUntil,
        timezone: availabilitySettings.timezone,
        actor: auditActor,
      });
      const createdReason =
        input.actor?.type === "customer"
          ? "Reserva creada por el cliente"
          : "Reserva creada";
      await tx.bookingEvent.create({
        data: {
          bookingId: created.id,
          type: "created",
          actor: input.actor?.type ?? "system",
          actorUserId: actorUserId,
          toStartsAt: slot.startsAt,
          reason: createdReason,
        },
      });
      await writeAuditEvent(tx, {
        eventType: AUDIT_EVENT_TYPES.bookingCreated,
        entityType: "Booking",
        entityId: created.id,
        bookingId: created.id,
        actor: auditActor,
        reason: createdReason,
        newValues: {
          status: bookingStatus,
          commercialStatus: created.commercialStatus,
          fulfillmentStatus: created.fulfillmentStatus,
          startsAt: slot.startsAt,
          endsAt: slot.endsAt,
          occupiedUntil: slot.occupiedUntil,
          durationMinutes: effective.durationMinutes,
          priceCents: created.priceCents,
          variantId: input.variantId ?? null,
          bufferAfterMinutes: effective.bufferAfterMinutes,
          gapMinutes,
          version: created.version,
          currency: created.currency,
          staffId: input.staffId,
          serviceId: input.serviceId,
          customerId: input.customerId,
          source: created.source,
        },
        customerVisible: true,
        createdAt: now,
      });
      // BC-SEC-05: reserva + evento + outbox se confirman en la misma transacción.
      let beneficiaryMeta:
        | { beneficiaryId: string; token: string; expiresAt: Date }
        | null = null;
      if (input.beneficiary) {
        beneficiaryMeta = await createBookingBeneficiaryInTx(tx, {
          bookingId: created.id,
          beneficiary: input.beneficiary as ThirdPartyBeneficiaryInput,
          auditActor,
          now,
        });
      }
      await enqueueBookingNotification(tx, created.id, "booking_created", { now });
      if (idempotencyKey && requestHash) {
        await tx.idempotencyRecord.create({
          data: {
            scope: "booking.create",
            key: idempotencyKey,
            actorKey: input.actor?.userId ?? null,
            requestHash,
            resultJson: { bookingId: created.id },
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
    });
  } catch (error) {
    if (error instanceof BookingError) throw error;
    if (isExclusionViolation(error)) {
      throw new BookingError("La franja acaba de ocuparse. Elige otra hora.", "conflict");
    }
    if (
      (error as { code?: string }).code === "P2002" &&
      input.idempotencyKey
    ) {
      const existing = await prisma.booking.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
      });
      if (existing) return existing;
    }
    throw error;
  }
  return booking;
}
