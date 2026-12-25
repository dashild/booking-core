import { randomUUID } from "node:crypto";
import { z } from "zod";
import { Temporal } from "@js-temporal/polyfill";
import type { BookingSource, Prisma, PrismaClient } from "@prisma/client";

import { prisma } from "../lib/prisma";
import { enqueueBookingNotification } from "../lib/booking-notifications";
import {
  bookingStatusesFor,
  createBookingFoundation,
} from "./booking-foundation";
import { isCustomerOnlineBlocked } from "./customer-contacts";
import {
  calculateAvailability,
  dateInTimeZone,
  localTimeToInstant,
  type AvailabilitySettings,
  type Slot,
  type WeeklyRange,
} from "./availability";

export class BookingError extends Error {
  constructor(
    message: string,
    readonly kind: "invalid" | "unavailable" | "conflict",
  ) {
    super(message);
    this.name = "BookingError";
  }
}

const bookingActorSchema = z.object({
  type: z.enum(["customer", "admin", "staff", "system"]),
  userId: z.string().max(64).optional(),
});

const createBookingSchema = z.object({
  customerId: z.string().min(1).max(64),
  staffId: z.string().min(1).max(64),
  serviceId: z.string().min(1).max(64),
  startsAt: z.date(),
  source: z.enum(["online", "manual", "phone", "whatsapp", "walk_in"]).default("manual"),
  customerNotes: z.string().trim().max(2000).nullable().optional().transform((value) => value || null),
  internalNotes: z.string().trim().max(2000).nullable().optional().transform((value) => value || null),
  guestVerificationRequired: z.boolean().optional(),
  actor: bookingActorSchema.optional(),
});

export type CreateBookingInput = z.input<typeof createBookingSchema>;

export function nextLocalDate(date: string): string {
  return Temporal.PlainDate.from(date).add({ days: 1 }).toString();
}

export function dayBounds(date: string, timezone: string) {
  return {
    start: localTimeToInstant(date, 0, timezone),
    end: localTimeToInstant(nextLocalDate(date), 0, timezone),
  };
}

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
 * Computes availability for one staff member and service using the same engine
 * as the public flow. Callers must validate that the staff member performs the
 * service and serialize writes on the Staff row inside a transaction when they
 * are about to create or move a booking.
 */
export async function calculateSlotsForStaff(
  db: DbClient,
  input: {
    date: string;
    service: { id: string; durationMinutes: number; bufferMinutes: number };
    staffId: string;
    settings: AvailabilitySettings;
    now: Date;
    excludeBookingId?: string;
  },
): Promise<Slot[]> {
  const { date, service, staffId, settings, now } = input;
  const timezone = settings.timezone;
  const bounds = dayBounds(date, timezone);
  const businessHours = await db.businessHour.findMany();
  const staffHours = await db.staffHour.findMany({ where: { staffId } });
  const bookings = await db.booking.findMany({
    where: {
      staffId,
      status: { not: "cancelled" },
      startsAt: { lt: bounds.end },
      occupiedUntil: { gt: bounds.start },
      ...(input.excludeBookingId ? { id: { not: input.excludeBookingId } } : {}),
    },
    select: { staffId: true, startsAt: true, occupiedUntil: true, status: true },
  });
  const absences = await db.staffAbsence.findMany({
    where: { staffId, startsAt: { lt: bounds.end }, endsAt: { gt: bounds.start } },
    select: { staffId: true, startsAt: true, endsAt: true },
  });
  const blocks = await db.manualBlock.findMany({
    where: {
      OR: [{ staffId: null }, { staffId }],
      startsAt: { lt: bounds.end },
      endsAt: { gt: bounds.start },
    },
    select: { staffId: true, startsAt: true, endsAt: true },
  });
  const closures = await db.businessClosure.findMany({
    where: { startsAt: { lt: bounds.end }, endsAt: { gt: bounds.start } },
    select: { startsAt: true, endsAt: true },
  });

  const weekly: WeeklyRange[] = staffHours.map((entry) => ({
    dayOfWeek: entry.dayOfWeek,
    opensMinute: entry.opensMinute,
    closesMinute: entry.closesMinute,
  }));

  return calculateAvailability({
    date,
    service: {
      id: service.id,
      durationMinutes: service.durationMinutes,
      bufferMinutes: service.bufferMinutes,
    },
    staff: [
      {
        id: staffId,
        serviceIds: new Set([service.id]),
        weeklyHours: weekly.length > 0 ? weekly : undefined,
      },
    ],
    businessHours: businessHours.map((entry) => ({
      dayOfWeek: entry.dayOfWeek,
      opensMinute: entry.opensMinute,
      closesMinute: entry.closesMinute,
    })),
    settings,
    now,
    bookings: bookings.map((entry) => ({
      staffId: entry.staffId,
      startsAt: entry.startsAt,
      endsAt: entry.occupiedUntil,
      status: entry.status,
    })),
    absences,
    blocks,
    closures,
  });
}

export async function createBooking(rawInput: CreateBookingInput, now = new Date()) {
  const parsed = createBookingSchema.safeParse(rawInput);
  if (!parsed.success) {
    throw new BookingError(parsed.error.issues[0]?.message ?? "Datos de reserva no válidos.", "invalid");
  }
  const input = parsed.data;

  let booking: Awaited<ReturnType<typeof prisma.booking.create>>;
  try {
    booking = await prisma.$transaction(async (tx) => {
      // Serialize bookings for this professional. The GiST constraint is the
      // second barrier for writers that do not take this lock.
      const locked = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "Staff" WHERE "id" = ${input.staffId} FOR UPDATE
      `;
      if (locked.length === 0) throw new BookingError("El profesional no existe.", "invalid");

      const settings = await tx.businessSettings.findUnique({ where: { id: 1 } });
      const service = await tx.service.findUnique({ where: { id: input.serviceId } });
      const staff = await tx.staff.findUnique({
        where: { id: input.staffId },
        include: { services: { select: { id: true } } },
      });
      const customer = await tx.customer.findUnique({ where: { id: input.customerId } });
      if (!service || !service.active) throw new BookingError("El servicio no está disponible.", "invalid");
      if (!staff || !staff.active) throw new BookingError("El profesional no está disponible.", "invalid");
      if (!customer || !customer.active) throw new BookingError("El cliente no está activo.", "invalid");
      if (input.source === "online" && isCustomerOnlineBlocked(customer, now)) {
        throw new BookingError(
          "El cliente no puede realizar nuevas reservas online. Contacta con el negocio.",
          "unavailable",
        );
      }
      if (!staff.services.some((entry) => entry.id === service.id)) {
        throw new BookingError("El profesional no realiza ese servicio.", "unavailable");
      }

      const availabilitySettings = availabilitySettingsFrom(settings);
      const date = dateInTimeZone(input.startsAt, availabilitySettings.timezone);
      const slots = await calculateSlotsForStaff(tx, {
        date,
        service: {
          id: service.id,
          durationMinutes: service.durationMinutes,
          bufferMinutes: service.bufferMinutes,
        },
        staffId: staff.id,
        settings: availabilitySettings,
        now,
      });

      const slot = slots.find(
        (entry) =>
          entry.staffId === input.staffId &&
          entry.startsAt.getTime() === input.startsAt.getTime(),
      );
      if (!slot) {
        throw new BookingError("La franja seleccionada ya no está disponible.", "unavailable");
      }

      const bookingStatus = input.guestVerificationRequired
        ? ("pending" as const)
        : settings?.autoConfirm
          ? ("confirmed" as const)
          : ("pending" as const);
      const statuses = bookingStatusesFor(bookingStatus);
      const currency = settings?.currency ?? "EUR";
      const actorUserId = input.actor?.userId
        ? (
            await tx.user.findUnique({
              where: { id: input.actor.userId },
              select: { id: true },
            })
          )?.id ?? null
        : null;
      const created = await tx.booking.create({
        data: {
          reference: `BK-${randomUUID().replaceAll("-", "").slice(0, 12).toUpperCase()}`,
          customerId: input.customerId,
          staffId: input.staffId,
          serviceId: input.serviceId,
          startsAt: slot.startsAt,
          endsAt: slot.endsAt,
          occupiedUntil: slot.occupiedUntil,
          durationMinutes: service.durationMinutes,
          priceCents: service.priceCents,
          bufferMinutes: service.bufferMinutes + availabilitySettings.gapMinutes,
          status: bookingStatus,
          commercialStatus: statuses.commercialStatus,
          fulfillmentStatus: statuses.fulfillmentStatus,
          snapshotStatus: "complete",
          currency,
          version: 1,
          guestVerificationRequired: input.guestVerificationRequired ?? false,
          source: input.source as BookingSource,
          customerNotes: input.customerNotes,
          internalNotes: input.internalNotes,
          createdByUserId: actorUserId,
        },
      });
      await createBookingFoundation(tx, {
        bookingId: created.id,
        service: {
          id: service.id,
          name: service.name,
          durationMinutes: service.durationMinutes,
          bufferMinutes: service.bufferMinutes,
          priceCents: service.priceCents,
        },
        staff: {
          id: staff.id,
          firstName: staff.firstName,
          lastName: staff.lastName,
        },
        startsAt: slot.startsAt,
        endsAt: slot.endsAt,
        occupiedUntil: slot.occupiedUntil,
        gapMinutes: availabilitySettings.gapMinutes,
        currency,
        status: bookingStatus,
        now,
      });
      await tx.bookingEvent.create({
        data: {
          bookingId: created.id,
          type: "created",
          actor: input.actor?.type ?? "system",
          actorUserId: input.actor?.userId ?? null,
          toStartsAt: created.startsAt,
          reason:
            input.actor?.type === "customer" ? "Reserva creada por el cliente" : "Reserva creada",
        },
      });
      // BC-SEC-05: reserva + evento + outbox se confirman en la misma transacción.
      await enqueueBookingNotification(tx, created.id, "booking_created", { now });
      return created;
    });
  } catch (error) {
    if (error instanceof BookingError) throw error;
    if (
      error instanceof Error &&
      (error.message.includes("Booking_staff_no_overlap") ||
        error.message.includes("StaffAllocation_staff_no_overlap"))
    ) {
      throw new BookingError("La franja acaba de ocuparse. Elige otra hora.", "conflict");
    }
    throw error;
  }
  return booking;
}
