"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { AUDIT_EVENT_TYPES, auditActorFromUser, writeAuditEvent } from "../../domain/audit";
import { BookingError, createBooking } from "../../domain/bookings";
import { localTimeToInstant } from "../../domain/availability";
import { syncPrimaryContacts } from "../../domain/customer-contacts";
import {
  canViewCalendar,
  getCalendarEvents,
} from "../../domain/calendar-data";
import type { CalendarEventDto } from "../../domain/calendar-events";
import { normalizeOptionalEmail, normalizePhone } from "../../domain/phone";
import { currentUserCan } from "../../domain/rbac";
import { parseTimeInput } from "../../domain/settings";
import { assertDemoDatabaseIsolation, isDemoMode } from "../../lib/demo";
import { kickNotificationOutbox } from "../../lib/outbox-kick";
import { prisma } from "../../lib/prisma";
import {
  DEMO_PANEL_WRITE_BUDGET,
  isDemoRateLimited,
} from "../../lib/rate-limit";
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
  if (!currentUserCan(user, "booking.create")) {
    throw new Error("Sin permiso para crear reservas.");
  }

  const rawDate = String(formData.get("date") ?? "");
  if (isDemoMode()) {
    assertDemoDatabaseIsolation();
    const limited = await isDemoRateLimited(
      DEMO_PANEL_WRITE_BUDGET.scope,
      DEMO_PANEL_WRITE_BUDGET.limit,
      DEMO_PANEL_WRITE_BUDGET.windowMs,
    );
    if (limited) {
      back(
        /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : "",
        "La demo pública limita los cambios por IP. Inténtalo de nuevo en unos minutos.",
      );
    }
  }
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
      actor: { type: "admin", userId: user.id, channel: "panel" },
    });
    kickNotificationOutbox();
    redirect(`/dashboard/calendar?view=day&date=${input.date}&created=${booking.reference}`);
  } catch (error) {
    if (error instanceof BookingError) back(input.date, error.message);
    throw error;
  }
}

const quickCustomerSchema = z.object({
  firstName: z.string().trim().min(1, "Indica el nombre.").max(120),
  lastName: z.string().trim().min(1, "Indica los apellidos.").max(120),
  phone: z.string().trim().min(6, "Indica un teléfono válido.").max(32),
  email: z
    .string()
    .trim()
    .max(254)
    .refine(
      (value) => value === "" || z.string().email().safeParse(value).success,
      "El correo electrónico no es válido.",
    )
    .optional()
    .default(""),
  internalNotes: z.string().trim().max(4000).optional().default(""),
});

export type QuickCustomerInput = z.input<typeof quickCustomerSchema>;

export type QuickCustomerResult =
  | { ok: true; customer: { id: string; firstName: string; lastName: string } }
  | { ok: false; message: string; fieldErrors?: Record<string, string[]> };

/** Creates a customer from the calendar modal without leaving the booking form. */
export async function createCustomerQuick(
  input: QuickCustomerInput,
): Promise<QuickCustomerResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, message: "No autenticado." };
  if (!currentUserCan(user, "customer.create")) {
    return { ok: false, message: "Sin permiso para crear clientes." };
  }
  if (isDemoMode()) {
    assertDemoDatabaseIsolation();
    const limited = await isDemoRateLimited(
      DEMO_PANEL_WRITE_BUDGET.scope,
      DEMO_PANEL_WRITE_BUDGET.limit,
      DEMO_PANEL_WRITE_BUDGET.windowMs,
    );
    if (limited) {
      return {
        ok: false,
        message: "La demo pública limita los cambios por IP. Inténtalo de nuevo en unos minutos.",
      };
    }
  }
  const parsed = quickCustomerSchema.safeParse(input);
  if (!parsed.success) {
    const fieldErrors: Record<string, string[]> = {};
    for (const issue of parsed.error.issues) {
      const key = String(issue.path[0] ?? "_form");
      (fieldErrors[key] ??= []).push(issue.message);
    }
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "Revisa los datos del cliente.",
      fieldErrors,
    };
  }
  const phone = normalizePhone(parsed.data.phone);
  if (!phone) {
    return {
      ok: false,
      message: "Introduce un teléfono válido, con prefijo si procede.",
      fieldErrors: { phone: ["Introduce un teléfono válido, con prefijo si procede."] },
    };
  }
  const email = normalizeOptionalEmail(parsed.data.email ?? "") as string | null;
  try {
    const customer = await prisma.$transaction(async (tx) => {
      const created = await tx.customer.create({
        data: {
          firstName: parsed.data.firstName,
          lastName: parsed.data.lastName,
          phone,
          email,
          internalNotes: parsed.data.internalNotes || null,
        },
        select: { id: true, firstName: true, lastName: true },
      });
      await syncPrimaryContacts(tx, created.id, { phone, email });
      await writeAuditEvent(tx, {
        eventType: AUDIT_EVENT_TYPES.customerCreated,
        entityType: "Customer",
        entityId: created.id,
        actor: auditActorFromUser(user, { channel: "panel" }),
        newValues: {
          active: true,
          onlineBookingBlocked: false,
          hasPhone: Boolean(phone),
          hasEmail: Boolean(email),
          hasInternalNotes: Boolean(parsed.data.internalNotes),
        },
        customerVisible: false,
      });
      return created;
    });
    revalidatePath("/dashboard/customers");
    return { ok: true, customer };
  } catch (error) {
    console.error("No se pudo crear el cliente rápido", {
      userId: user.id,
      error: error instanceof Error ? error.message : String(error),
    });
    return { ok: false, message: "No se pudo crear el cliente. Inténtalo de nuevo." };
  }
}
