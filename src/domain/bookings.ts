import { randomUUID } from "node:crypto";
import { z } from "zod";
import { Temporal } from "@js-temporal/polyfill";
import type { BookingSource } from "@prisma/client";

import { prisma } from "../lib/prisma";
import { notifyBookingCreated } from "../lib/booking-notifications";
import {
  calculateAvailability,
  dateInTimeZone,
  localTimeToInstant,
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

const createBookingSchema = z.object({
  customerId: z.string().min(1).max(64),
  staffId: z.string().min(1).max(64),
  serviceId: z.string().min(1).max(64),
  startsAt: z.date(),
  source: z.enum(["online", "manual", "phone", "whatsapp", "walk_in"]).default("manual"),
  customerNotes: z.string().trim().max(2000).nullable().optional().transform((value) => value || null),
  internalNotes: z.string().trim().max(2000).nullable().optional().transform((value) => value || null),
});

export type CreateBookingInput = z.input<typeof createBookingSchema>;

function nextLocalDate(date: string): string {
  return Temporal.PlainDate.from(date).add({ days: 1 }).toString();
}

function dayBounds(date: string, timezone: string) {
  return {
    start: localTimeToInstant(date, 0, timezone),
    end: localTimeToInstant(nextLocalDate(date), 0, timezone),
  };
}

function defaultAvailabilitySettings(settings: {
  timezone: string;
  slotMinutes: number;
  minLeadMinutes: number;
  maxLeadDays: number;
  gapMinutes: number;
} | null) {
  return {
    timezone: settings?.timezone ?? "Europe/Madrid",
    slotMinutes: settings?.slotMinutes ?? 15,
    minLeadMinutes: settings?.minLeadMinutes ?? 60,
    maxLeadDays: settings?.maxLeadDays ?? 30,
    gapMinutes: settings?.gapMinutes ?? 0,
  };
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
      if (!staff.services.some((entry) => entry.id === service.id)) {
        throw new BookingError("El profesional no realiza ese servicio.", "unavailable");
      }

      const availabilitySettings = defaultAvailabilitySettings(settings);
      const timezone = availabilitySettings.timezone;
      const date = dateInTimeZone(input.startsAt, timezone);
      const bounds = dayBounds(date, timezone);
      const businessHours = await tx.businessHour.findMany();
      const staffHours = await tx.staffHour.findMany({ where: { staffId: input.staffId } });
      const bookings = await tx.booking.findMany({
        where: {
          staffId: input.staffId,
          status: { not: "cancelled" },
          startsAt: { lt: bounds.end },
          occupiedUntil: { gt: bounds.start },
        },
        select: { staffId: true, startsAt: true, occupiedUntil: true, status: true },
      });
      const absences = await tx.staffAbsence.findMany({
        where: { staffId: input.staffId, startsAt: { lt: bounds.end }, endsAt: { gt: bounds.start } },
        select: { staffId: true, startsAt: true, endsAt: true },
      });
      const blocks = await tx.manualBlock.findMany({
        where: {
          OR: [{ staffId: null }, { staffId: input.staffId }],
          startsAt: { lt: bounds.end },
          endsAt: { gt: bounds.start },
        },
        select: { staffId: true, startsAt: true, endsAt: true },
      });
      const closures = await tx.businessClosure.findMany({
        where: { startsAt: { lt: bounds.end }, endsAt: { gt: bounds.start } },
        select: { startsAt: true, endsAt: true },
      });

      const weekly: WeeklyRange[] = staffHours.map((entry) => ({
        dayOfWeek: entry.dayOfWeek,
        opensMinute: entry.opensMinute,
        closesMinute: entry.closesMinute,
      }));
      const slots = calculateAvailability({
        date,
        service: {
          id: service.id,
          durationMinutes: service.durationMinutes,
          bufferMinutes: service.bufferMinutes,
        },
        staff: [
          {
            id: staff.id,
            serviceIds: new Set(staff.services.map((entry) => entry.id)),
            weeklyHours: weekly.length > 0 ? weekly : undefined,
          },
        ],
        businessHours: businessHours.map((entry) => ({
          dayOfWeek: entry.dayOfWeek,
          opensMinute: entry.opensMinute,
          closesMinute: entry.closesMinute,
        })),
        settings: availabilitySettings,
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

      const slot = slots.find(
        (entry) =>
          entry.staffId === input.staffId &&
          entry.startsAt.getTime() === input.startsAt.getTime(),
      );
      if (!slot) {
        throw new BookingError("La franja seleccionada ya no está disponible.", "unavailable");
      }

      return tx.booking.create({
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
          status: settings?.autoConfirm ? "confirmed" : "pending",
          source: input.source as BookingSource,
          customerNotes: input.customerNotes,
          internalNotes: input.internalNotes,
        },
      });
    });
  } catch (error) {
    if (error instanceof BookingError) throw error;
    if (error instanceof Error && error.message.includes("Booking_staff_no_overlap")) {
      throw new BookingError("La franja acaba de ocuparse. Elige otra hora.", "conflict");
    }
    throw error;
  }
  await notifyBookingCreated(booking.id).catch((error: unknown) => {
    console.error("No se pudo encolar el correo de la reserva", {
      bookingId: booking.id,
      error: error instanceof Error ? error.message : String(error),
    });
  });
  return booking;
}
