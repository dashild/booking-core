"use server";

import { redirect } from "next/navigation";
import { z } from "zod";

import { BookingError, createBooking } from "../../domain/bookings";
import { localTimeToInstant } from "../../domain/availability";
import {
  canViewCalendar,
  getCalendarEvents,
} from "../../domain/calendar-data";
import type { CalendarEventDto } from "../../domain/calendar-events";
import { parseTimeInput } from "../../domain/settings";
import { prisma } from "../../lib/prisma";
import { getCurrentUser } from "../../lib/session";

const adminBookingSchema = z.object({
  customerId: z.string().min(1),
  serviceId: z.string().min(1),
  staffId: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  source: z.enum(["manual", "phone", "whatsapp", "walk_in"]),
  customerNotes: z.string().trim().max(2000),
  internalNotes: z.string().trim().max(2000),
});

const calendarLoadSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  staffId: z.string().min(1).max(64).optional(),
});

export type LoadCalendarBookingsResult =
  | { ok: true; events: CalendarEventDto[] }
  | { ok: false; message: string };

export async function loadCalendarBookings(input: {
  date: string;
  staffId?: string;
}): Promise<LoadCalendarBookingsResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, message: "No autenticado." };
  if (!canViewCalendar(user)) {
    return { ok: false, message: "Sin permiso para ver el calendario." };
  }
  const parsed = calendarLoadSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, message: "Fecha del calendario no válida." };
  }
  try {
    const settings = await prisma.businessSettings.findUnique({
      where: { id: 1 },
      select: { timezone: true },
    });
    const timezone = settings?.timezone ?? "Europe/Madrid";
    const events = await getCalendarEvents(user, {
      date: parsed.data.date,
      timezone,
      staffId: parsed.data.staffId,
    });
    return { ok: true, events };
  } catch {
    return { ok: false, message: "No se pudieron cargar las reservas del calendario." };
  }
}

function back(date: string, error?: string): never {
  const query = new URLSearchParams({ view: "day", date });
  if (error) query.set("error", error);
  redirect(`/dashboard/calendar?${query.toString()}`);
}

export async function createAdminBooking(formData: FormData): Promise<void> {
  const user = await getCurrentUser();
  if (!user) throw new Error("No autenticado.");
  if (!user.roles.some((role) => role === "owner" || role === "receptionist")) {
    throw new Error("Sin permiso para crear reservas.");
  }

  const rawDate = String(formData.get("date") ?? "");
  const parsed = adminBookingSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    back(/^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : "", "Revisa los datos de la reserva.");
  }
  const input = parsed.data;
  const settings = await prisma.businessSettings.findUnique({
    where: { id: 1 },
    select: { timezone: true },
  });
  const timezone = settings?.timezone ?? "Europe/Madrid";
  const minute = parseTimeInput(input.time);
  if (minute === null) back(input.date, "La hora no es válida.");

  try {
    const booking = await createBooking({
      customerId: input.customerId,
      serviceId: input.serviceId,
      staffId: input.staffId,
      startsAt: localTimeToInstant(input.date, minute, timezone),
      source: input.source,
      customerNotes: input.customerNotes || null,
      internalNotes: input.internalNotes || null,
    });
    redirect(`/dashboard/calendar?view=day&date=${input.date}&created=${booking.reference}`);
  } catch (error) {
    if (error instanceof BookingError) back(input.date, error.message);
    throw error;
  }
}
