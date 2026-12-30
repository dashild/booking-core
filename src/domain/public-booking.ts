import { Temporal } from "@js-temporal/polyfill";
import type { Prisma, PrismaClient } from "@prisma/client";

import { prisma } from "../lib/prisma";
import type { AuditActorInput } from "./audit";
import { assertQuoteAvailability, buildBookingQuote, confirmBookingQuoteInTx, type BookingQuote, type BookingQuoteRequest, type QuoteItemRequest } from "./booking-quote";
import { BookingError } from "./booking-error";
import { assertEmailNotBlockedForOnlineBooking, isCustomerOnlineBlocked } from "./customer-contacts";
import { resolveStaffService } from "./effective-service";
import { loadEffectiveScheduleWindows } from "./h3-schedules";
import { dateInTimeZone } from "./time";
import { candidateResourcesForRequirement, getResourceAvailability, loadRequirementsForService } from "./resources";
import type { Slot } from "./availability";
import type { ThirdPartyBeneficiaryInput } from "./public-booking-extensions";

type DbClient = Prisma.TransactionClient | PrismaClient;

export interface PublicQuoteSelection {
  packId?: string | null;
  items?: readonly QuoteItemRequest[] | null;
}

interface PublicSelectionLine {
  serviceId: string;
  variantId: string | null;
}

async function selectionLines(
  db: DbClient,
  selection: PublicQuoteSelection,
): Promise<PublicSelectionLine[]> {
  if (selection.packId) {
    const pack = await db.pack.findFirst({
      where: { id: selection.packId, active: true, archivedAt: null },
      select: {
        items: {
          orderBy: [{ order: "asc" }, { id: "asc" }],
          select: { serviceId: true, variantId: true },
        },
      },
    });
    if (!pack || pack.items.length === 0) {
      throw new BookingError("El pack no está disponible.", "unavailable");
    }
    return pack.items.map((item) => ({
      serviceId: item.serviceId,
      variantId: item.variantId,
    }));
  }
  const items = selection.items ?? [];
  if (items.length === 0) {
    throw new BookingError("Selecciona al menos un servicio.", "invalid");
  }
  // Expandimos cantidades para validar cada unidad con el profesional.
  const lines: PublicSelectionLine[] = [];
  for (const item of items) {
    const quantity = item.quantity ?? 1;
    if (!Number.isInteger(quantity) || quantity < 1) {
      throw new BookingError("Cantidad de servicio no válida.", "invalid");
    }
    for (let index = 0; index < quantity; index += 1) {
      lines.push({ serviceId: item.serviceId, variantId: item.variantId ?? null });
    }
  }
  return lines;
}

export async function listPublicQuoteEligibleStaff(
  db: DbClient,
  selection: PublicQuoteSelection,
): Promise<Array<{ id: string; firstName: string; lastName: string }>> {
  const lines = await selectionLines(db, selection);
  const serviceIds = [...new Set(lines.map((line) => line.serviceId))];
  if (serviceIds.length === 0) return [];
  const staff = await db.staff.findMany({
    where: {
      active: true,
      publiclyBookable: true,
      archivedAt: null,
      staffServices: {
        some: { serviceId: { in: serviceIds }, enabled: true, archivedAt: null },
      },
    },
    orderBy: [{ displayOrder: "asc" }, { firstName: "asc" }],
    select: { id: true, firstName: true, lastName: true },
  });
  const eligible: Array<{ id: string; firstName: string; lastName: string }> = [];
  for (const member of staff) {
    let ok = true;
    for (const line of lines) {
      const resolved = await resolveStaffService(db, {
        staffId: member.id,
        serviceId: line.serviceId,
        variantId: line.variantId,
      });
      if (
        !resolved ||
        !resolved.staffService ||
        !resolved.effective.enabled ||
        !resolved.effective.bookableOnline ||
        (line.variantId && !resolved.variant)
      ) {
        ok = false;
        break;
      }
    }
    if (ok) eligible.push(member);
  }
  return eligible;
}

async function resourcesAvailableForQuote(
  db: DbClient,
  quote: BookingQuote,
): Promise<boolean> {
  for (const line of quote.lines) {
    const requirements = await loadRequirementsForService(db, {
      serviceId: line.serviceId,
      variantId: line.variantId,
    });
    for (const requirement of requirements) {
      const candidates = await candidateResourcesForRequirement(db, requirement);
      let fits = false;
      for (const resource of candidates) {
        const availability = await getResourceAvailability({
          resourceId: resource.id,
          startsAt: new Date(line.occupiedFrom),
          endsAt: new Date(line.allocationUntil),
          quantity: requirement.quantity,
        });
        if (availability.available) {
          fits = true;
          break;
        }
      }
      if (!fits) return false;
    }
  }
  return true;
}

export async function assertPublicQuoteEligibility(
  db: DbClient,
  request: BookingQuoteRequest,
  now = new Date(),
  options: { allowGuests: boolean; allowRegistered: boolean; onlineBooking: boolean },
): Promise<void> {
  if (!options.onlineBooking) {
    throw new BookingError(
      "Las reservas online no están disponibles en este momento.",
      "unavailable",
    );
  }
  if (request.source !== "online") {
    throw new BookingError("La reserva pública debe tener origen online.", "invalid");
  }
  const settings = await db.businessSettings.findUnique({ where: { id: 1 } });
  const staff = await db.staff.findUnique({
    where: { id: request.staffId },
    select: { id: true, active: true, publiclyBookable: true, archivedAt: true },
  });
  if (!staff || !staff.active || staff.archivedAt || !staff.publiclyBookable) {
    throw new BookingError("El profesional no está disponible para reservas online.", "unavailable");
  }
  const lines = await selectionLines(db, {
    packId: request.packId ?? null,
    items: request.items ?? null,
  });
  for (const line of lines) {
    const resolved = await resolveStaffService(db, {
      staffId: request.staffId,
      serviceId: line.serviceId,
      variantId: line.variantId,
    });
    if (!resolved || !resolved.staffService) {
      throw new BookingError(
        "El profesional no está disponible para ese servicio.",
        "unavailable",
      );
    }
    if (line.variantId && !resolved.variant) {
      throw new BookingError("La variante no está disponible.", "unavailable");
    }
    if (!resolved.effective.enabled) {
      throw new BookingError("El profesional no está disponible para ese servicio.", "unavailable");
    }
    if (!resolved.effective.bookableOnline) {
      throw new BookingError(
        "El servicio no está disponible para reservas online.",
        "unavailable",
      );
    }
  }
  const customer = await db.customer.findUnique({
    where: { id: request.customerId },
    select: {
      id: true,
      active: true,
      onlineBookingBlocked: true,
      onlineBookingBlockedUntil: true,
      contacts: { where: { type: "email" }, select: { value: true } },
    },
  });
  if (!customer || !customer.active) {
    throw new BookingError("El cliente no está activo.", "invalid");
  }
  if (isCustomerOnlineBlocked(customer, now)) {
    throw new BookingError(
      "El cliente no puede realizar nuevas reservas online. Contacta con el negocio.",
      "unavailable",
    );
  }
  for (const contact of customer.contacts) {
    await assertEmailNotBlockedForOnlineBooking(db, contact.value, now);
  }
  if (!settings) {
    throw new BookingError("La configuración del negocio no está disponible.", "unavailable");
  }
  const timezone = settings.timezone ?? "Europe/Madrid";
  const startsAt = new Date(request.startsAt);
  if (Number.isNaN(startsAt.getTime())) {
    throw new BookingError("Fecha de inicio no válida.", "invalid");
  }
  const minLead = now.getTime() + (settings.minLeadMinutes ?? 0) * 60_000;
  if (startsAt.getTime() < minLead) {
    throw new BookingError("La franja no cumple la antelación mínima.", "unavailable");
  }
  const today = dateInTimeZone(now, timezone);
  const date = dateInTimeZone(startsAt, timezone);
  const maxDate = Temporal.PlainDate.from(today).add({ days: settings.maxLeadDays ?? 30 });
  if (Temporal.PlainDate.compare(Temporal.PlainDate.from(date), maxDate) > 0) {
    throw new BookingError("La fecha supera la antelación máxima.", "unavailable");
  }
}

export async function getPublicQuoteAvailability(input: {
  date: string;
  staffIds: readonly string[];
  selection: PublicQuoteSelection;
  now?: Date;
  excludeBookingId?: string;
}): Promise<Slot[]> {
  try {
    Temporal.PlainDate.from(input.date);
  } catch {
    return [];
  }
  if (input.staffIds.length === 0) return [];
  const now = input.now ?? new Date();
  const settings = await prisma.businessSettings.findUnique({ where: { id: 1 } });
  const timezone = settings?.timezone ?? "Europe/Madrid";
  const slotMinutes = settings?.slotMinutes ?? 15;
  const minLeadMs = (settings?.minLeadMinutes ?? 60) * 60_000;
  const maxLeadDays = settings?.maxLeadDays ?? 30;
  const today = dateInTimeZone(now, timezone);
  if (
    Temporal.PlainDate.compare(
      Temporal.PlainDate.from(input.date),
      Temporal.PlainDate.from(today).add({ days: maxLeadDays }),
    ) > 0
  ) {
    return [];
  }
  const requestBase: Omit<BookingQuoteRequest, "customerId" | "staffId" | "startsAt"> = {
    source: "online",
    ...(input.selection.packId
      ? { packId: input.selection.packId }
      : { items: [...(input.selection.items ?? [])] }),
  };
  const slots: Slot[] = [];
  for (const staffId of input.staffIds) {
    const windows = await loadEffectiveScheduleWindows(prisma, {
      date: input.date,
      timezone,
      staffId,
    });
    if (windows.length === 0) continue;
    const candidates: Date[] = [];
    for (const window of windows) {
      let cursor = window.start.getTime();
      while (cursor <= window.end.getTime()) {
        if (cursor >= now.getTime() + minLeadMs) {
          candidates.push(new Date(cursor));
        }
        cursor += slotMinutes * 60_000;
        if (candidates.length > 400) break;
      }
    }
    for (const startsAt of candidates) {
      try {
        const quote = await buildBookingQuote(prisma, {
          ...requestBase,
          customerId: "public",
          staffId,
          startsAt: startsAt.toISOString(),
        });
        if (quote.startsAt !== startsAt.toISOString()) continue;
        await assertQuoteAvailability(prisma, quote, now, input.excludeBookingId);
        if (!(await resourcesAvailableForQuote(prisma, quote))) continue;
        const first = quote.lines[0]!;
        const last = quote.lines[quote.lines.length - 1]!;
        slots.push({
          staffId,
          startsAt: new Date(quote.startsAt),
          endsAt: new Date(quote.endsAt),
          occupiedFrom: new Date(first.occupiedFrom),
          allocationUntil: new Date(last.allocationUntil),
          occupiedUntil: new Date(quote.occupiedUntil),
        });
      } catch (error) {
        if (!(error instanceof BookingError)) throw error;
      }
    }
  }
  slots.sort(
    (left, right) =>
      left.startsAt.getTime() - right.startsAt.getTime() ||
      left.staffId.localeCompare(right.staffId),
  );
  return slots;
}

export async function createPublicQuoteBooking(input: {
  request: BookingQuoteRequest;
  actor: AuditActorInput;
  allowGuests: boolean;
  allowRegistered: boolean;
  guestVerificationRequired?: boolean;
  beneficiary?: ThirdPartyBeneficiaryInput | null;
  idempotencyKey?: string | null;
  now?: Date;
}) {
  const now = input.now ?? new Date();
  const settings = await prisma.businessSettings.findUnique({ where: { id: 1 } });
  if (!settings?.onlineBooking) {
    throw new BookingError(
      "Las reservas online no están disponibles en este momento.",
      "unavailable",
    );
  }
  return prisma.$transaction(async (tx) => {
    await assertPublicQuoteEligibility(tx, input.request, now, {
      onlineBooking: settings.onlineBooking,
      allowGuests: input.allowGuests,
      allowRegistered: input.allowRegistered,
    });
    const quote = await buildBookingQuote(tx, input.request);
    await assertQuoteAvailability(tx, quote, now);
    return confirmBookingQuoteInTx(tx, {
      quote,
      actor: input.actor,
      idempotencyKey: input.idempotencyKey ?? undefined,
      beneficiary: input.beneficiary ?? null,
      forcePending: input.guestVerificationRequired === true,
      now,
    });
  });
}

export { selectionLines };
