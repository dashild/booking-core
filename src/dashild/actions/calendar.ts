"use server";

import { Temporal } from "@js-temporal/polyfill";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";

import { auditActorFromUser } from "../../domain/audit";
import { StepUpRequiredError } from "../../domain/auth-security";
import {
  changeCalendarBookingResource as changeCalendarBookingResourceUseCase,
  changeCalendarBookingStaff as changeCalendarBookingStaffUseCase,
  rescheduleCalendarBooking as rescheduleCalendarBookingUseCase,
  resizeBookingItem as resizeBookingItemUseCase,
} from "../../domain/calendar-admin";
import {
  canViewCalendar,
  getCalendarBookingEvents,
  getCalendarEvents,
  getCalendarPayload,
} from "../../domain/calendar-data";
import type {
  CalendarEventDto,
  CalendarFilters,
  CalendarMutationResult,
  CalendarPayload,
  CalendarView,
} from "../../domain/calendar-events";
import { BookingError, createBooking } from "../../domain/bookings";
import { createResourceOnlyBooking } from "../../domain/resources";
import { localTimeToInstant } from "../../domain/availability";
import { createCustomerWithContacts } from "../../domain/customer-contacts";
import { normalizeOptionalEmail, normalizePhone } from "../../domain/phone";
import { PermissionDeniedError, currentUserCan } from "../../domain/rbac";
import { parseTimeInput } from "../../domain/settings";
import { assertPanelActionSecurity } from "../../lib/auth-security";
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
  variantId: z.string().trim().max(64).optional().default(""),
  staffId: z.string().min(1),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  source: z.enum(["manual", "phone", "whatsapp", "walk_in"]),
  customerNotes: z.string().trim().max(2000),
  internalNotes: z.string().trim().max(2000),
});

const resourceOnlyBookingSchema = z.object({
  resourceCustomerId: z.string().min(1),
  resourceServiceId: z.string().min(1),
  resourceVariantId: z.string().trim().max(64).optional().default(""),
  resourceDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  resourceTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  resourceSource: z.enum(["manual", "phone", "whatsapp", "walk_in"]),
  resourceCustomerNotes: z.string().trim().max(2000),
  resourceInternalNotes: z.string().trim().max(2000),
});

const calendarFiltersSchema = z.object({
  staffId: z.string().trim().min(1).max(64).optional(),
  resourceId: z.string().trim().min(1).max(64).optional(),
  serviceId: z.string().trim().min(1).max(64).optional(),
  categoryId: z.string().trim().min(1).max(64).optional(),
  status: z
    .enum([
      "pending",
      "confirmed",
      "in_progress",
      "completed",
      "cancelled",
      "no_show",
      "interrupted",
      "expired",
    ])
    .optional(),
  type: z
    .enum([
      "all",
      "booking",
      "group_session",
      "absence",
      "block",
      "closure",
      "resource_block",
      "schedule_exception",
      "conflict",
    ])
    .optional(),
  includeSessions: z.boolean().optional(),
  timeline: z.enum(["staff", "resources"]).optional(),
});

const calendarLoadSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  view: z.enum(["day", "week", "month", "agenda", "resource"]).optional(),
  staffId: z.string().min(1).max(64).optional(),
  filters: calendarFiltersSchema.optional(),
});

export type LoadCalendarBookingsResult =
  | { ok: true; events: CalendarEventDto[] }
  | { ok: false; message: string };

export type LoadCalendarEventsInput = {
  date: string;
  view?: CalendarView;
  staffId?: string;
  filters?: CalendarFilters;
};

export type LoadCalendarEventsResult =
  | ({ ok: true } & CalendarPayload)
  | { ok: false; message: string };

function calendarErrorMessage(error: unknown, fallback: string): string {
  if (error instanceof PermissionDeniedError) return error.message;
  if (error instanceof BookingError) return error.message;
  console.error(fallback, {
    error: error instanceof Error ? error.message : String(error),
  });
  return fallback;
}

async function timezoneOf(): Promise<string> {
  const settings = await prisma.businessSettings.findUnique({
    where: { id: 1 },
    select: { timezone: true },
  });
  return settings?.timezone ?? "Europe/Madrid";
}

export async function loadCalendarEvents(
  input: LoadCalendarEventsInput,
): Promise<LoadCalendarEventsResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, message: "No autenticado." };
  if (!canViewCalendar(user)) {
    return { ok: false, message: "Sin permiso para ver el calendario." };
  }
  const parsed = calendarLoadSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "Parámetros del calendario no válidos.",
    };
  }
  const timezone = await timezoneOf();
  try {
    const payload = await getCalendarPayload(user, {
      date: parsed.data.date,
      timezone,
      view: parsed.data.view,
      filters: {
        ...(parsed.data.filters ?? {}),
        ...(parsed.data.staffId ? { staffId: parsed.data.staffId } : {}),
      },
    });
    return { ok: true, ...payload };
  } catch (error) {
    return {
      ok: false,
      message: calendarErrorMessage(error, "No se pudieron cargar los eventos del calendario."),
    };
  }
}

export async function loadCalendarBookings(input: {
  date: string;
  staffId?: string;
  view?: CalendarView;
  filters?: CalendarFilters;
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
      view: parsed.data.view,
      staffId: parsed.data.staffId,
      filters: {
        ...(parsed.data.filters ?? {}),
      },
    });
    return { ok: true, events };
  } catch (error) {
    return {
      ok: false,
      message: calendarErrorMessage(error, "No se pudieron cargar las reservas del calendario."),
    };
  }
}

async function calendarMutationGuard(): Promise<CalendarMutationResult | null> {
  if (isDemoMode()) {
    try {
      assertDemoDatabaseIsolation();
    } catch (error) {
      return {
        ok: false,
        message: error instanceof Error ? error.message : "Base demo no autorizada.",
        code: "demo_isolation",
      };
    }
    const limited = await isDemoRateLimited(
      DEMO_PANEL_WRITE_BUDGET.scope,
      DEMO_PANEL_WRITE_BUDGET.limit,
      DEMO_PANEL_WRITE_BUDGET.windowMs,
    );
    if (limited) {
      return {
        ok: false,
        message: "La demo pública limita los cambios por IP. Inténtalo de nuevo en unos minutos.",
        code: "rate_limited",
      };
    }
  }
  return null;
}

async function calendarSecurityGuard(
  user: Awaited<ReturnType<typeof getCurrentUser>>,
): Promise<CalendarMutationResult | null> {
  try {
    await assertPanelActionSecurity(user);
    return null;
  } catch (error) {
    if (error instanceof StepUpRequiredError) {
      return { ok: false, message: error.message, code: "step_up_required" };
    }
    if (
      error instanceof Error &&
      "code" in error &&
      (error as { code?: unknown }).code === "MFA_ENROLLMENT_REQUIRED"
    ) {
      return { ok: false, message: error.message, code: "mfa_required" };
    }
    console.error("No se pudo comprobar la seguridad de la acción de calendario", {
      error: error instanceof Error ? error.message : String(error),
    });
    return {
      ok: false,
      message:
        "No se pudo verificar tu sesión. Vuelve a iniciar sesión o confirma tu identidad para continuar.",
      code: "security_check_failed",
    };
  }
}

async function assertCanMutateBooking(
  user: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>,
  bookingId: string,
): Promise<CalendarMutationResult | null> {
  const canManage = currentUserCan(user, "calendar.manage");
  const canReschedule = currentUserCan(user, "booking.reschedule");
  if (!canManage && !canReschedule) {
    return {
      ok: false,
      message: "Sin permiso para modificar el calendario.",
      code: "forbidden",
    };
  }
  if (canManage || currentUserCan(user, "calendar.view_others")) return null;
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    select: {
      id: true,
      items: {
        where: { fulfillment: { not: "cancelled" } },
        select: { staffId: true },
      },
      allocations: {
        where: { releasedAt: null },
        select: { staffId: true },
      },
      envelope: { select: { staffId: true } },
    },
  });
  if (!booking) {
    return { ok: false, message: "Reserva no encontrada.", code: "invalid" };
  }
  const ownStaff = await prisma.staff.findFirst({
    where: { userId: user.id, active: true },
    select: { id: true },
  });
  const staffIds = [
    booking.envelope?.staffId ?? null,
    ...booking.items.map((item) => item.staffId),
    ...booking.allocations.map((allocation) => allocation.staffId),
  ].filter((value): value is string => Boolean(value));
  if (!ownStaff || !staffIds.includes(ownStaff.id)) {
    return {
      ok: false,
      message: "No tienes permiso para modificar reservas de otro profesional.",
      code: "forbidden",
    };
  }
  return null;
}

async function mutationEvent(
  user: NonNullable<Awaited<ReturnType<typeof getCurrentUser>>>,
  bookingId: string,
): Promise<CalendarEventDto | undefined> {
  try {
    const timezone = await timezoneOf();
    const events = await getCalendarBookingEvents(user, bookingId, timezone);
    return events[0];
  } catch {
    return undefined;
  }
}

function mutationError(error: unknown): CalendarMutationResult {
  if (error instanceof BookingError) {
    return { ok: false, message: error.message, code: error.kind };
  }
  if (error instanceof PermissionDeniedError) {
    return { ok: false, message: error.message, code: "forbidden" };
  }
  console.error("No se pudo completar la acción de calendario", {
    error: error instanceof Error ? error.message : String(error),
  });
  return {
    ok: false,
    message: "No se pudo completar la acción del calendario.",
    code: "internal",
  };
}

const calendarMoveSchema = z
  .object({
    bookingId: z.string().trim().min(1).max(64),
    startsAt: z.string().trim().min(1).optional(),
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
    time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/).optional(),
    staffId: z.string().trim().min(1).max(64).optional(),
  })
  .refine((value) => Boolean(value.startsAt) || Boolean(value.date && value.time), {
    message: "Indica el nuevo inicio ISO o fecha y hora.",
  })
  .refine((value) => !(value.startsAt && (value.date || value.time)), {
    message: "Indica el inicio ISO o fecha y hora, pero no ambos.",
  });

export type MoveCalendarBookingInput = z.input<typeof calendarMoveSchema>;

export async function moveCalendarBooking(
  input: MoveCalendarBookingInput,
): Promise<CalendarMutationResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, message: "No autenticado.", code: "unauthenticated" };
  const parsed = calendarMoveSchema.safeParse(input);
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues[0]?.message ?? "Datos de movimiento no válidos.",
      code: "invalid",
    };
  }
  const permission = await assertCanMutateBooking(user, parsed.data.bookingId);
  if (permission) return permission;
  const demoGuard = await calendarMutationGuard();
  if (demoGuard) return demoGuard;
  const security = await calendarSecurityGuard(user);
  if (security) return security;
  let startsAt: Date;
  try {
    if (parsed.data.startsAt) {
      startsAt = new Date(parsed.data.startsAt);
      if (Number.isNaN(startsAt.getTime())) throw new RangeError();
    } else {
      const timezone = await timezoneOf();
      const minute = parseTimeInput(parsed.data.time ?? "");
      if (minute === null) throw new RangeError();
      Temporal.PlainDate.from(parsed.data.date ?? "");
      startsAt = localTimeToInstant(parsed.data.date ?? "", minute, timezone);
    }
  } catch {
    return { ok: false, message: "La nueva fecha u hora no es válida.", code: "invalid" };
  }
  try {
    const outcome = await rescheduleCalendarBookingUseCase({
      bookingId: parsed.data.bookingId,
      startsAt,
      staffId: parsed.data.staffId ?? undefined,
      actor: auditActorFromUser(user, { channel: "panel" }),
    });
    if (!outcome.noop) kickNotificationOutbox();
    return {
      ok: true,
      event: await mutationEvent(user, parsed.data.bookingId),
      message: outcome.noop ? "La reserva ya estaba en ese horario." : "Reserva reprogramada.",
    };
  } catch (error) {
    return mutationError(error);
  }
}

export async function rescheduleCalendarBooking(
  input: MoveCalendarBookingInput,
): Promise<CalendarMutationResult> {
  return moveCalendarBooking(input);
}

const calendarStaffSchema = z.object({
  bookingId: z.string().trim().min(1).max(64),
  staffId: z.string().trim().min(1).max(64),
});

export type ChangeCalendarBookingStaffInput = z.input<typeof calendarStaffSchema>;

export async function changeCalendarBookingStaff(
  input: ChangeCalendarBookingStaffInput,
): Promise<CalendarMutationResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, message: "No autenticado.", code: "unauthenticated" };
  const parsed = calendarStaffSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, message: "Datos de profesional no válidos.", code: "invalid" };
  }
  const permission = await assertCanMutateBooking(user, parsed.data.bookingId);
  if (permission) return permission;
  const demoGuard = await calendarMutationGuard();
  if (demoGuard) return demoGuard;
  const security = await calendarSecurityGuard(user);
  if (security) return security;
  try {
    const outcome = await changeCalendarBookingStaffUseCase({
      bookingId: parsed.data.bookingId,
      staffId: parsed.data.staffId,
      actor: auditActorFromUser(user, { channel: "panel" }),
    });
    if (!outcome.noop) kickNotificationOutbox();
    return {
      ok: true,
      event: await mutationEvent(user, parsed.data.bookingId),
      message: outcome.noop
        ? "La reserva ya tiene ese profesional."
        : "Profesional de la reserva actualizado.",
    };
  } catch (error) {
    return mutationError(error);
  }
}

const calendarResizeSchema = z.object({
  bookingId: z.string().trim().min(1).max(64),
  itemId: z.string().trim().min(1).max(64).optional(),
  durationMinutes: z.coerce.number().int().min(1).max(1440),
});

export type ResizeCalendarBookingInput = z.input<typeof calendarResizeSchema>;

export async function resizeCalendarBooking(
  input: ResizeCalendarBookingInput,
): Promise<CalendarMutationResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, message: "No autenticado.", code: "unauthenticated" };
  const parsed = calendarResizeSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, message: "Duración de reserva no válida.", code: "invalid" };
  }
  const permission = await assertCanMutateBooking(user, parsed.data.bookingId);
  if (permission) return permission;
  const demoGuard = await calendarMutationGuard();
  if (demoGuard) return demoGuard;
  const security = await calendarSecurityGuard(user);
  if (security) return security;
  try {
    const outcome = await resizeBookingItemUseCase({
      bookingId: parsed.data.bookingId,
      itemId: parsed.data.itemId ?? null,
      durationMinutes: parsed.data.durationMinutes,
      actor: auditActorFromUser(user, { channel: "panel" }),
    });
    if (!outcome.noop) kickNotificationOutbox();
    return {
      ok: true,
      event: await mutationEvent(user, parsed.data.bookingId),
      message: outcome.noop
        ? "La reserva ya tenía esa duración."
        : "Duración de la reserva actualizada.",
    };
  } catch (error) {
    return mutationError(error);
  }
}

const calendarResourceSchema = z.object({
  bookingId: z.string().trim().min(1).max(64),
  resourceId: z.string().trim().min(1).max(64),
  itemId: z.string().trim().min(1).max(64).optional(),
});

export type ChangeCalendarBookingResourceInput = z.input<typeof calendarResourceSchema>;

export async function changeCalendarBookingResource(
  input: ChangeCalendarBookingResourceInput,
): Promise<CalendarMutationResult> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, message: "No autenticado.", code: "unauthenticated" };
  const parsed = calendarResourceSchema.safeParse(input);
  if (!parsed.success) {
    return { ok: false, message: "Recurso no válido.", code: "invalid" };
  }
  const permission = await assertCanMutateBooking(user, parsed.data.bookingId);
  if (permission) return permission;
  const demoGuard = await calendarMutationGuard();
  if (demoGuard) return demoGuard;
  const security = await calendarSecurityGuard(user);
  if (security) return security;
  try {
    const outcome = await changeCalendarBookingResourceUseCase({
      bookingId: parsed.data.bookingId,
      resourceId: parsed.data.resourceId,
      itemId: parsed.data.itemId ?? null,
      actor: auditActorFromUser(user, { channel: "panel" }),
    });
    return {
      ok: true,
      event: await mutationEvent(user, parsed.data.bookingId),
      message: outcome.noop
        ? "La reserva ya usa ese recurso."
        : "Recurso de la reserva actualizado.",
    };
  } catch (error) {
    return mutationError(error);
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
  const security = await calendarSecurityGuard(user);
  if (security) {
    back(
      /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : "",
      security.message ?? "Confirma tu identidad para continuar.",
    );
  }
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
  if (
    (input.customerNotes || input.internalNotes) &&
    !currentUserCan(user, "booking.edit_notes")
  ) {
    back(input.date, "No tienes permiso para editar las notas de la reserva.");
  }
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
      variantId: input.variantId || null,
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

export async function createResourceOnlyAdminBooking(formData: FormData): Promise<void> {
  const user = await getCurrentUser();
  if (!user) throw new Error("No autenticado.");
  if (!currentUserCan(user, "booking.create")) {
    throw new Error("Sin permiso para crear reservas.");
  }
  const rawDate = String(formData.get("resourceDate") ?? "");
  const security = await calendarSecurityGuard(user);
  if (security) {
    back(
      /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : "",
      security.message ?? "Confirma tu identidad para continuar.",
    );
  }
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
  const parsed = resourceOnlyBookingSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    back(/^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : "", "Revisa los datos de la reserva de recurso.");
  }
  const input = parsed.data;
  if (
    (input.resourceCustomerNotes || input.resourceInternalNotes) &&
    !currentUserCan(user, "booking.edit_notes")
  ) {
    back(input.resourceDate, "No tienes permiso para editar las notas de la reserva.");
  }
  const settings = await prisma.businessSettings.findUnique({
    where: { id: 1 },
    select: { timezone: true },
  });
  const timezone = settings?.timezone ?? "Europe/Madrid";
  const minute = parseTimeInput(input.resourceTime);
  if (minute === null) back(input.resourceDate, "La hora no es válida.");
  try {
    const booking = await createResourceOnlyBooking({
      customerId: input.resourceCustomerId,
      serviceId: input.resourceServiceId,
      variantId: input.resourceVariantId || null,
      startsAt: localTimeToInstant(input.resourceDate, minute, timezone),
      source: input.resourceSource,
      customerNotes: input.resourceCustomerNotes || null,
      internalNotes: input.resourceInternalNotes || null,
      actor: { type: "admin", userId: user.id, channel: "panel" },
    });
    kickNotificationOutbox();
    redirect(`/dashboard/calendar?view=day&date=${input.resourceDate}&created=${booking.reference}`);
  } catch (error) {
    if (error instanceof BookingError) back(input.resourceDate, error.message);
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
  const security = await calendarSecurityGuard(user);
  if (security) {
    return {
      ok: false,
      message: security.message ?? "Confirma tu identidad para continuar.",
    };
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
  if (!currentUserCan(user, "customer.edit_contact")) {
    const message = "No tienes permiso para editar el contacto del cliente.";
    return {
      ok: false,
      message,
      fieldErrors: { phone: [message], email: [message] },
    };
  }
  if (
    parsed.data.internalNotes &&
    !currentUserCan(user, "customer.edit_notes")
  ) {
    const message = "No tienes permiso para editar las notas internas.";
    return {
      ok: false,
      message,
      fieldErrors: { internalNotes: [message] },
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
      const created = await createCustomerWithContacts(tx, {
        firstName: parsed.data.firstName,
        lastName: parsed.data.lastName,
        phone,
        email,
        internalNotes: parsed.data.internalNotes || null,
        actor: auditActorFromUser(user, { channel: "panel" }),
      });
      return tx.customer.findUniqueOrThrow({
        where: { id: created.id },
        select: { id: true, firstName: true, lastName: true },
      });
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
