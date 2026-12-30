"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { auditActorFromUser } from "../../domain/audit";
import { BookingError } from "../../domain/booking-error";
import {
  buildBookingQuote,
  changeBookingTerms,
  confirmBookingQuote,
  MAX_BOOKING_ITEMS,
} from "../../domain/booking-quote";
import { localTimeToInstant } from "../../domain/availability";
import { StepUpRequiredError } from "../../domain/auth-security";
import {
  cancelGroupSessionEnrollment,
  confirmGroupSessionEnrollment,
  createGroupSession,
  enrollGroupSession,
  markGroupSessionSeatAttendance,
  updateGroupSession,
} from "../../domain/group-sessions";
import { cancelBookingItem, releaseInternalHole } from "../../domain/partial-booking";
import { currentUserCan } from "../../domain/rbac";
import {
  cancelSeriesOccurrences,
  createSeries,
  previewSeries,
  rescheduleSeriesOccurrences,
} from "../../domain/series";
import { parseTimeInput } from "../../domain/settings";
import {
  cancelWaitlistEntry,
  convertWaitlistOffer,
  createWaitlistEntry,
  declineWaitlistOffer,
} from "../../domain/waitlist";
import { assertPanelActionSecurity } from "../../lib/auth-security";
import { kickNotificationOutbox } from "../../lib/outbox-kick";
import { prisma } from "../../lib/prisma";
import { getCurrentUser } from "../../lib/session";

const PATH = "/dashboard/advanced-bookings";

async function requireUser(permission: string, anchor: string) {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!currentUserCan(user, permission)) {
    back(anchor, "Sin permiso para realizar esta operación.");
  }
  try {
    await assertPanelActionSecurity(user);
  } catch (error) {
    if (error instanceof StepUpRequiredError) back(anchor, error.message);
    if (
      error instanceof Error &&
      "code" in error &&
      (error as { code?: unknown }).code === "MFA_ENROLLMENT_REQUIRED"
    ) {
      back(anchor, error.message);
    }
    console.error("No se pudo verificar la seguridad de la sesión en reservas avanzadas", {
      error: error instanceof Error ? error.message : String(error),
    });
    back(anchor, "No se pudo verificar tu sesión. Confirma tu identidad para continuar.");
  }
  return user;
}

function back(anchor: string, error?: string): never {
  const query = new URLSearchParams();
  if (error) query.set("error", error);
  else query.set("saved", "1");
  redirect(`${PATH}?${query.toString()}#${anchor}`);
}

function field(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

function optional(formData: FormData, key: string): string | null {
  const value = field(formData, key);
  return value || null;
}

function failure(error: unknown, fallback: string): string {
  if (error instanceof BookingError) return error.message;
  if (error instanceof Error && "code" in error) {
    console.error(fallback, { error: error.message });
  } else {
    console.error(fallback, { error: error instanceof Error ? error.message : String(error) });
  }
  return fallback;
}

async function settings() {
  const row = await prisma.businessSettings.findUnique({
    where: { id: 1 },
    select: { timezone: true, currency: true },
  });
  return {
    timezone: row?.timezone ?? "Europe/Madrid",
    currency: row?.currency ?? "EUR",
  };
}

function dateValue(value: string, label: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new BookingError(`${label}: fecha no válida.`, "invalid");
  }
  return value;
}

function instant(date: string, time: string, tz: string, label: string): Date {
  dateValue(date, label);
  const minute = parseTimeInput(time, false);
  if (minute === null) throw new BookingError(`${label}: hora no válida.`, "invalid");
  return localTimeToInstant(date, minute, tz);
}

function intOr(formData: FormData, key: string, fallback: number): number {
  const raw = field(formData, key);
  if (raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isInteger(value)) throw new BookingError(`${key} no es válido.`, "invalid");
  return value;
}

function requiredInt(formData: FormData, key: string, label: string): number {
  const raw = field(formData, key);
  if (raw === "" || !/^-?\d+$/.test(raw)) {
    throw new BookingError(`${label}: indica un número entero.`, "invalid");
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value)) throw new BookingError(`${label}: valor no válido.`, "invalid");
  return value;
}

function optionalInt(formData: FormData, key: string, label: string): number | null {
  const raw = field(formData, key);
  if (raw === "") return null;
  if (!/^-?\d+$/.test(raw)) {
    throw new BookingError(`${label}: indica un número entero o déjalo vacío.`, "invalid");
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value)) throw new BookingError(`${label}: valor no válido.`, "invalid");
  return value;
}

function checkbox(formData: FormData, key: string): boolean {
  return formData.get(key) === "on" || formData.get(key) === "true";
}

function timeOrNull(formData: FormData, key: string, label: string): number | null {
  const raw = field(formData, key);
  if (!raw) return null;
  const minute = parseTimeInput(raw, false);
  if (minute === null) throw new BookingError(`${label}: hora no válida.`, "invalid");
  return minute;
}

export async function confirmMultiBookingAction(formData: FormData): Promise<void> {
  const anchor = "multi-booking";
  const user = await requireUser("booking.manage", anchor);
  let target = "";
  try {
    const { timezone } = await settings();
    const date = dateValue(field(formData, "date"), "Inicio");
    const time = field(formData, "time");
    const startsAt = instant(date, time, timezone, "Inicio");
    const packId = optional(formData, "packId");
    const items: Array<{ serviceId: string; variantId: string | null; quantity: number }> = [];
    for (let index = 0; index < MAX_BOOKING_ITEMS; index += 1) {
      const serviceId = field(formData, `item-${index}-serviceId`);
      if (!serviceId) continue;
      items.push({
        serviceId,
        variantId: optional(formData, `item-${index}-variantId`),
        quantity: Math.max(1, intOr(formData, `item-${index}-quantity`, 1)),
      });
    }
    if (!packId && items.length === 0) {
      throw new BookingError("Selecciona un pack o al menos un servicio.", "invalid");
    }
    const rawSource = field(formData, "source");
    const source = ["manual", "phone", "whatsapp", "walk_in"].includes(rawSource)
      ? (rawSource as "manual" | "phone" | "whatsapp" | "walk_in")
      : "manual";
    const quote = await buildBookingQuote(prisma, {
      customerId: field(formData, "customerId"),
      staffId: field(formData, "staffId"),
      startsAt: startsAt.toISOString(),
      source,
      customerNotes: optional(formData, "customerNotes"),
      internalNotes: optional(formData, "internalNotes"),
      ...(packId ? { packId } : { items }),
    });
    const booking = await confirmBookingQuote({
      quote,
      actor: auditActorFromUser(user, { channel: "panel" }),
    });
    kickNotificationOutbox();
    target = `/dashboard/calendar?view=day&date=${encodeURIComponent(date)}&created=${encodeURIComponent(booking.reference)}`;
  } catch (error) {
    back(anchor, failure(error, "No se pudo confirmar la reserva múltiple."));
  }
  revalidatePath("/dashboard/calendar");
  redirect(target);
}

export async function changeBookingTermsAction(formData: FormData): Promise<void> {
  const anchor = "partial-cancellation";
  const user = await requireUser("booking.manage", anchor);
  try {
    const { timezone } = await settings();
    const date = optional(formData, "date");
    const time = optional(formData, "time");
    if (Boolean(date) !== Boolean(time)) {
      throw new BookingError("Indica fecha y hora juntas para cambiar el inicio.", "invalid");
    }
    let startsAt: Date | null = null;
    if (date && time) {
      startsAt = instant(dateValue(date, "Nueva fecha"), time, timezone, "Nueva fecha");
    }
    const serviceId = optional(formData, "serviceId");
    const variantId = optional(formData, "variantId");
    const packId = optional(formData, "packId");
    const staffId = optional(formData, "staffId");
    if (!staffId && !serviceId && !packId && !startsAt && !variantId) {
      throw new BookingError("Indica algún cambio de condiciones.", "invalid");
    }
    await changeBookingTerms({
      bookingId: field(formData, "bookingId"),
      actor: auditActorFromUser(user, { channel: "panel" }),
      staffId,
      ...(packId
        ? { packId }
        : serviceId
          ? { items: [{ serviceId, variantId, quantity: 1 }] }
          : variantId
            ? { variantId }
            : {}),
      startsAt,
    });
    kickNotificationOutbox();
  } catch (error) {
    back(anchor, failure(error, "No se pudieron cambiar las condiciones de la reserva."));
  }
  revalidatePath(PATH);
  revalidatePath("/dashboard/bookings");
  revalidatePath("/dashboard/calendar");
  back(anchor);
}

export async function cancelBookingItemPanelAction(formData: FormData): Promise<void> {
  const anchor = "partial-cancellation";
  const user = await requireUser("booking.change_status", anchor);
  try {
    await cancelBookingItem({
      bookingId: field(formData, "bookingId"),
      itemId: optional(formData, "itemId"),
      order: optionalInt(formData, "order", "Orden"),
      actorUserId: user.id,
      actorRole: user.role ?? null,
      reason: field(formData, "reason"),
    });
  } catch (error) {
    back(anchor, failure(error, "No se pudo cancelar el item."));
  }
  revalidatePath(PATH);
  revalidatePath("/dashboard/bookings");
  revalidatePath("/dashboard/calendar");
  back(anchor);
}

export async function releaseGapPanelAction(formData: FormData): Promise<void> {
  const anchor = "partial-cancellation";
  const user = await requireUser("booking.change_status", anchor);
  try {
    await releaseInternalHole({
      bookingId: field(formData, "bookingId"),
      gapId: field(formData, "gapId"),
      actorUserId: user.id,
      actorRole: user.role ?? null,
      reason: field(formData, "reason"),
      confirm: true,
    });
  } catch (error) {
    back(anchor, failure(error, "No se pudo liberar el hueco interno."));
  }
  revalidatePath(PATH);
  revalidatePath("/dashboard/calendar");
  back(anchor);
}

export async function createGroupSessionAction(formData: FormData): Promise<void> {
  const anchor = "group-sessions";
  const user = await requireUser("availability.manage", anchor);
  try {
    const { timezone, currency } = await settings();
    const date = dateValue(field(formData, "date"), "Sesión");
    const startsAt = instant(date, field(formData, "startTime"), timezone, "Inicio");
    const endsAt = instant(date, field(formData, "endTime"), timezone, "Fin");
    await createGroupSession({
      actorUserId: user.id,
      name: field(formData, "name"),
      description: optional(formData, "description"),
      serviceId: optional(formData, "serviceId"),
      staffId: optional(formData, "staffId"),
      resourceId: optional(formData, "resourceId"),
      startsAt,
      endsAt,
      capacityMin: optionalInt(formData, "capacityMin", "Plazas mínimas"),
      capacityMax: requiredInt(formData, "capacityMax", "Plazas máximas"),
      priceMode: field(formData, "priceMode") === "fixed" ? "fixed" : "per_place",
      priceCents: requiredInt(formData, "priceCents", "Precio"),
      currency,
      visibility: field(formData, "visibility") === "private" ? "private" : "open",
      active: true,
    });
  } catch (error) {
    back(anchor, failure(error, "No se pudo crear la sesión grupal."));
  }
  revalidatePath(PATH);
  revalidatePath("/dashboard/calendar");
  back(anchor);
}

export async function updateGroupSessionAction(formData: FormData): Promise<void> {
  const anchor = "group-sessions";
  const user = await requireUser("availability.manage", anchor);
  try {
    const { timezone } = await settings();
    const date = dateValue(field(formData, "date"), "Sesión");
    const startsAt = instant(date, field(formData, "startTime"), timezone, "Inicio");
    const endsAt = instant(date, field(formData, "endTime"), timezone, "Fin");
    await updateGroupSession({
      sessionId: field(formData, "sessionId"),
      actorUserId: user.id,
      name: field(formData, "name"),
      description: optional(formData, "description"),
      serviceId: optional(formData, "serviceId"),
      staffId: optional(formData, "staffId"),
      resourceId: optional(formData, "resourceId"),
      startsAt,
      endsAt,
      capacityMin: optionalInt(formData, "capacityMin", "Plazas mínimas"),
      capacityMax: requiredInt(formData, "capacityMax", "Plazas máximas"),
      priceMode: field(formData, "priceMode") === "fixed" ? "fixed" : "per_place",
      priceCents: requiredInt(formData, "priceCents", "Precio"),
      visibility: field(formData, "visibility") === "private" ? "private" : "open",
      active: checkbox(formData, "active"),
    });
  } catch (error) {
    back(anchor, failure(error, "No se pudo actualizar la sesión grupal."));
  }
  revalidatePath(PATH);
  revalidatePath("/dashboard/calendar");
  back(anchor);
}

export async function setGroupSessionActiveAction(formData: FormData): Promise<void> {
  const anchor = "group-sessions";
  const user = await requireUser("availability.manage", anchor);
  try {
    await updateGroupSession({
      sessionId: field(formData, "sessionId"),
      actorUserId: user.id,
      active: field(formData, "active") === "true",
    });
  } catch (error) {
    back(anchor, failure(error, "No se pudo cambiar el estado de la sesión."));
  }
  revalidatePath(PATH);
  revalidatePath("/dashboard/calendar");
  back(anchor);
}

export async function enrollSessionAction(formData: FormData): Promise<void> {
  const anchor = "group-sessions";
  const user = await requireUser("booking.manage", anchor);
  try {
    await enrollGroupSession({
      sessionId: field(formData, "sessionId"),
      customerId: field(formData, "customerId"),
      seatsCount: intOr(formData, "seatsCount", 1),
      participantNames: field(formData, "participantNames")
        .split(/[\n,]+/)
        .map((value) => value.trim())
        .filter(Boolean),
      notes: optional(formData, "notes"),
      actorUserId: user.id,
    });
  } catch (error) {
    back(anchor, failure(error, "No se pudo inscribir en la sesión."));
  }
  revalidatePath(PATH);
  revalidatePath("/dashboard/calendar");
  back(anchor);
}

export async function confirmEnrollmentAction(formData: FormData): Promise<void> {
  const anchor = "group-sessions";
  const user = await requireUser("booking.manage", anchor);
  try {
    await confirmGroupSessionEnrollment({
      enrollmentId: field(formData, "enrollmentId"),
      actorUserId: user.id,
    });
  } catch (error) {
    back(anchor, failure(error, "No se pudo confirmar la inscripción."));
  }
  revalidatePath(PATH);
  back(anchor);
}

export async function cancelEnrollmentAction(formData: FormData): Promise<void> {
  const anchor = "group-sessions";
  const user = await requireUser("booking.manage", anchor);
  try {
    const seatIds = formData
      .getAll("seatId")
      .map((value) => String(value).trim())
      .filter(Boolean);
    const seatsRaw = field(formData, "seatsCount");
    const seatsCount = seatsRaw ? requiredInt(formData, "seatsCount", "Plazas") : undefined;
    await cancelGroupSessionEnrollment({
      enrollmentId: field(formData, "enrollmentId"),
      ...(seatIds.length > 0 ? { seatIds } : {}),
      ...(seatsCount !== undefined ? { seatsCount } : {}),
      reason: optional(formData, "reason"),
      actorUserId: user.id,
    });
  } catch (error) {
    back(anchor, failure(error, "No se pudo cancelar la inscripción."));
  }
  revalidatePath(PATH);
  revalidatePath("/dashboard/calendar");
  back(anchor);
}

export async function seatAttendanceAction(formData: FormData): Promise<void> {
  const anchor = "group-sessions";
  const user = await requireUser("booking.manage", anchor);
  try {
    await markGroupSessionSeatAttendance({
      seatId: field(formData, "seatId"),
      status: field(formData, "status") === "no_show" ? "no_show" : "attended",
      actorUserId: user.id,
    });
  } catch (error) {
    back(anchor, failure(error, "No se pudo registrar la asistencia."));
  }
  revalidatePath(PATH);
  back(anchor);
}

export async function createSeriesAction(formData: FormData): Promise<void> {
  const anchor = "series";
  const user = await requireUser("booking.manage", anchor);
  try {
    const { timezone } = await settings();
    const timeMinute = parseTimeInput(field(formData, "time"), false);
    if (timeMinute === null) throw new BookingError("Hora no válida.", "invalid");
    const rawSkip = field(formData, "skipDates")
      .split(/[\s,]+/)
      .map((value) => value.trim())
      .filter(Boolean);
    const kind = field(formData, "kind") === "session" ? "session" : "booking";
    const resourceId = optional(formData, "resourceId");
    const serviceId = field(formData, "serviceId");
    const staffId = kind === "session" ? optional(formData, "staffId") : optional(formData, "staffId");
    if (kind === "booking" && !staffId && !resourceId) {
      throw new BookingError("Indica profesional o recurso para la serie.", "invalid");
    }
    const startDate = dateValue(field(formData, "startDate"), "Inicio de serie");
    const endDateRaw = optional(formData, "endDate");
    const endDate = endDateRaw ? dateValue(endDateRaw, "Fin de serie") : null;
    const frequencyRaw = field(formData, "frequency");
    const frequency = ["daily", "weekly", "biweekly", "monthly"].includes(frequencyRaw)
      ? (frequencyRaw as "daily" | "weekly" | "biweekly" | "monthly")
      : "weekly";
    const monthPolicyRaw = field(formData, "monthMissingPolicy");
    const monthMissingPolicy: "omit" | "adjust" =
      monthPolicyRaw === "adjust" ? "adjust" : "omit";
    const durationRaw = field(formData, "durationMinutes");
    const durationMinutes = durationRaw ? requiredInt(formData, "durationMinutes", "Duración") : null;
    const base = {
      customerId: field(formData, "customerId"),
      serviceId,
      variantId: optional(formData, "variantId"),
      staffId,
      resourceId,
      packId: kind === "session" ? null : optional(formData, "packId"),
      frequency,
      intervalCount: requiredInt(formData, "intervalCount", "Intervalo"),
      startDate,
      endDate,
      count: optionalInt(formData, "count", "Número de ocurrencias"),
      monthMissingPolicy,
      timeOfDayMinute: timeMinute,
      durationMinutes,
      source: "manual" as const,
      customerNotes: optional(formData, "customerNotes"),
      internalNotes: optional(formData, "internalNotes"),
      name: optional(formData, "name"),
      now: new Date(),
      ...(kind === "session"
        ? {
            session: {
              name: field(formData, "sessionName") || field(formData, "name") || "Sesión de la serie",
              description: optional(formData, "description"),
              capacityMax: requiredInt(formData, "capacityMax", "Plazas máximas"),
              capacityMin: optionalInt(formData, "capacityMin", "Plazas mínimas"),
              priceMode: field(formData, "priceMode") === "fixed" ? ("fixed" as const) : ("per_place" as const),
              priceCents: requiredInt(formData, "priceCents", "Precio"),
              durationMinutes: durationMinutes ?? 60,
              visibility: field(formData, "visibility") === "private" ? ("private" as const) : ("open" as const),
            },
          }
        : {}),
    };
    const skipDates = new Set(rawSkip);
    if (checkbox(formData, "excludeConflicts")) {
      const preview = await previewSeries({ ...base, skipDates: [...skipDates] });
      for (const occurrence of preview.occurrences) {
        if (occurrence.status === "conflict") skipDates.add(occurrence.date);
      }
    }
    await createSeries({
      ...base,
      skipDates: [...skipDates].sort(),
      actorUserId: user.id,
      actorRole: user.role ?? null,
    });
    void timezone;
  } catch (error) {
    back(anchor, failure(error, "No se pudo crear la serie."));
  }
  revalidatePath(PATH);
  revalidatePath("/dashboard/calendar");
  back(anchor);
}

export async function cancelSeriesAction(formData: FormData): Promise<void> {
  const anchor = "series";
  const user = await requireUser("booking.change_status", anchor);
  try {
    const modeRaw = field(formData, "mode");
    const mode = modeRaw === "this" ? "this" : modeRaw === "following" ? "following" : "all";
    await cancelSeriesOccurrences({
      seriesId: field(formData, "seriesId"),
      mode,
      bookingId: optional(formData, "bookingId"),
      occurrenceDate: optional(formData, "occurrenceDate"),
      actorUserId: user.id,
      actorRole: user.role ?? null,
      reason: field(formData, "reason"),
    });
  } catch (error) {
    back(anchor, failure(error, "No se pudo cancelar la serie."));
  }
  revalidatePath(PATH);
  revalidatePath("/dashboard/calendar");
  back(anchor);
}

export async function rescheduleSeriesAction(formData: FormData): Promise<void> {
  const anchor = "series";
  const user = await requireUser("booking.reschedule", anchor);
  try {
    const { timezone } = await settings();
    const date = dateValue(field(formData, "date"), "Nueva fecha");
    const startsAt = instant(date, field(formData, "time"), timezone, "Nueva fecha");
    const modeRaw = field(formData, "mode");
    const mode = modeRaw === "this" ? "this" : modeRaw === "following" ? "following" : "all";
    const seriesId = optional(formData, "seriesId");
    const bookingId = optional(formData, "bookingId");
    if (!seriesId && !bookingId) {
      throw new BookingError("Indica la serie o la ocurrencia a reprogramar.", "invalid");
    }
    await rescheduleSeriesOccurrences({
      seriesId,
      bookingId,
      occurrenceDate: optional(formData, "occurrenceDate"),
      mode,
      startsAt,
      actorUserId: user.id,
      actorRole: user.role ?? null,
    });
  } catch (error) {
    back(anchor, failure(error, "No se pudo reprogramar la ocurrencia."));
  }
  revalidatePath(PATH);
  revalidatePath("/dashboard/calendar");
  back(anchor);
}

export async function createWaitlistAction(formData: FormData): Promise<void> {
  const anchor = "waitlist";
  const user = await requireUser("booking.manage", anchor);
  try {
    const targetTypeRaw = field(formData, "targetType");
    const targetType =
      targetTypeRaw === "resource"
        ? "resource"
        : targetTypeRaw === "group_session"
          ? "group_session"
          : "service";
    await createWaitlistEntry({
      actorUserId: user.id,
      customerId: optional(formData, "customerId"),
      guestName: optional(formData, "guestName"),
      guestPhone: optional(formData, "guestPhone"),
      guestEmail: optional(formData, "guestEmail"),
      targetType,
      serviceId: optional(formData, "serviceId"),
      resourceId: optional(formData, "resourceId"),
      sessionId: optional(formData, "sessionId"),
      staffId: optional(formData, "staffId"),
      preferredDateFrom: optional(formData, "preferredDateFrom"),
      preferredDateTo: optional(formData, "preferredDateTo"),
      preferredTimeFrom: timeOrNull(formData, "preferredTimeFrom", "Hora desde"),
      preferredTimeTo: timeOrNull(formData, "preferredTimeTo", "Hora hasta"),
      partySize: intOr(formData, "partySize", 1),
      notes: optional(formData, "notes"),
    });
  } catch (error) {
    back(anchor, failure(error, "No se pudo crear la entrada de lista de espera."));
  }
  revalidatePath(PATH);
  back(anchor);
}

export async function declineOfferAction(formData: FormData): Promise<void> {
  const anchor = "waitlist";
  const user = await requireUser("booking.manage", anchor);
  try {
    await declineWaitlistOffer({ offerId: field(formData, "offerId"), actorUserId: user.id });
  } catch (error) {
    back(anchor, failure(error, "No se pudo declinar la oferta."));
  }
  revalidatePath(PATH);
  back(anchor);
}

export async function convertOfferAction(formData: FormData): Promise<void> {
  const anchor = "waitlist";
  const user = await requireUser("booking.manage", anchor);
  try {
    await convertWaitlistOffer({
      offerId: field(formData, "offerId"),
      actor: auditActorFromUser(user, { channel: "panel" }),
      customerId: optional(formData, "customerId"),
      serviceId: optional(formData, "serviceId"),
    });
    kickNotificationOutbox();
  } catch (error) {
    back(anchor, failure(error, "No se pudo convertir la oferta."));
  }
  revalidatePath(PATH);
  revalidatePath("/dashboard/bookings");
  revalidatePath("/dashboard/calendar");
  back(anchor);
}

export async function cancelWaitlistAction(formData: FormData): Promise<void> {
  const anchor = "waitlist";
  const user = await requireUser("booking.manage", anchor);
  try {
    await cancelWaitlistEntry({ entryId: field(formData, "entryId"), actorUserId: user.id });
  } catch (error) {
    back(anchor, failure(error, "No se pudo cancelar la entrada."));
  }
  revalidatePath(PATH);
  back(anchor);
}
