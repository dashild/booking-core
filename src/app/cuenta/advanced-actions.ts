"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { customerAuditActor } from "../../domain/audit";
import { localTimeToInstant } from "../../domain/availability";
import { BookingError } from "../../domain/booking-error";
import {
  cancelGroupSessionEnrollment,
  confirmGroupSessionEnrollment,
} from "../../domain/group-sessions";
import { cancelBookingItem } from "../../domain/partial-booking";
import { parseTimeInput } from "../../domain/settings";
import {
  cancelCustomerSeriesOccurrences,
  rescheduleCustomerSeriesOccurrences,
} from "../../domain/series";
import {
  cancelWaitlistEntry,
  convertWaitlistOffer,
  declineWaitlistOffer,
} from "../../domain/waitlist";
import { kickNotificationOutbox } from "../../lib/outbox-kick";
import { prisma } from "../../lib/prisma";
import { isRateLimited } from "../../lib/rate-limit";
import { getCurrentUser } from "../../lib/session";

function field(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

function optional(formData: FormData, key: string): string | null {
  const value = field(formData, key);
  return value || null;
}

async function currentCustomer() {
  const user = await getCurrentUser();
  if (!user || user.role !== "customer" || !user.emailVerified) return null;
  const customer = await prisma.customer.findUnique({
    where: { userId: user.id },
    select: { id: true, active: true },
  });
  if (!customer || !customer.active) return null;
  return { user, customer };
}

function back(path: string, params: Record<string, string>): never {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value) query.set(key, value);
  }
  const text = query.toString();
  redirect(text ? `${path}?${text}` : path);
}

function paymentSafeError(error: unknown): string {
  if (error instanceof BookingError) return error.message;
  return "No se pudo completar la operación. Inténtalo de nuevo.";
}

export async function cancelCustomerItemAction(formData: FormData): Promise<void> {
  const account = await currentCustomer();
  const bookingId = field(formData, "bookingId");
  if (!account) back("/cuenta/citas", { error: "Tu sesión ha caducado. Vuelve a iniciar sesión." });
  if (!bookingId) back("/cuenta/citas", { error: "Reserva no válida." });
  if (await isRateLimited("customer-partial-cancel", 20, 15 * 60_000)) {
    back(`/cuenta/citas/${bookingId}`, { error: "Demasiados intentos. Espera unos minutos antes de volver a intentarlo." });
  }
  try {
    await cancelBookingItem({
      bookingId,
      itemId: optional(formData, "itemId"),
      customerId: account.customer.id,
      actorUserId: account.user.id,
      reason: field(formData, "reason") || "Cancelación parcial solicitada por el cliente",
    });
    kickNotificationOutbox();
  } catch (error) {
    console.error("No se pudo cancelar el item desde el área cliente", {
      bookingId,
      error: error instanceof Error ? error.message : String(error),
    });
    back(`/cuenta/citas/${bookingId}`, { error: paymentSafeError(error) });
  }
  revalidatePath("/cuenta");
  revalidatePath("/cuenta/citas");
  revalidatePath(`/cuenta/citas/${bookingId}`);
  back(`/cuenta/citas/${bookingId}`, { parcial: "1" });
}

export async function confirmCustomerEnrollmentAction(formData: FormData): Promise<void> {
  const account = await currentCustomer();
  if (!account) back("/cuenta/sesiones", { error: "Tu sesión ha caducado. Vuelve a iniciar sesión." });
  const enrollmentId = field(formData, "enrollmentId");
  if (!enrollmentId) back("/cuenta/sesiones", { error: "Inscripción no válida." });
  if (await isRateLimited("customer-session-action", 20, 15 * 60_000)) {
    back("/cuenta/sesiones", { error: "Demasiados intentos. Espera unos minutos antes de volver a intentarlo." });
  }
  try {
    await confirmGroupSessionEnrollment({
      enrollmentId,
      customerId: account.customer.id,
    });
    kickNotificationOutbox();
  } catch (error) {
    back("/cuenta/sesiones", { error: paymentSafeError(error) });
  }
  revalidatePath("/cuenta/sesiones");
  back("/cuenta/sesiones", { confirmada: "1" });
}

export async function cancelCustomerEnrollmentAction(formData: FormData): Promise<void> {
  const account = await currentCustomer();
  if (!account) back("/cuenta/sesiones", { error: "Tu sesión ha caducado. Vuelve a iniciar sesión." });
  const enrollmentId = field(formData, "enrollmentId");
  if (!enrollmentId) back("/cuenta/sesiones", { error: "Inscripción no válida." });
  if (await isRateLimited("customer-session-action", 20, 15 * 60_000)) {
    back("/cuenta/sesiones", { error: "Demasiados intentos. Espera unos minutos antes de volver a intentarlo." });
  }
  const seatIds = formData
    .getAll("seatId")
    .map((value) => String(value).trim())
    .filter(Boolean);
  const seatsRaw = field(formData, "seatsCount");
  const seatsCount = seatsRaw ? Number(seatsRaw) : undefined;
  if (seatsCount !== undefined && (!Number.isInteger(seatsCount) || seatsCount < 1)) {
    back("/cuenta/sesiones", { error: "Número de plazas a cancelar no válido." });
  }
  try {
    await cancelGroupSessionEnrollment({
      enrollmentId,
      customerId: account.customer.id,
      ...(seatIds.length > 0 ? { seatIds } : {}),
      ...(seatsCount !== undefined ? { seatsCount } : {}),
      reason: optional(formData, "reason"),
      actorUserId: account.user.id,
    });
    kickNotificationOutbox();
  } catch (error) {
    back("/cuenta/sesiones", { error: paymentSafeError(error) });
  }
  revalidatePath("/cuenta/sesiones");
  back("/cuenta/sesiones", { cancelada: "1" });
}

export async function cancelCustomerSeriesAction(formData: FormData): Promise<void> {
  const account = await currentCustomer();
  if (!account) back("/cuenta/series", { error: "Tu sesión ha caducado. Vuelve a iniciar sesión." });
  const seriesId = field(formData, "seriesId");
  if (!seriesId) back("/cuenta/series", { error: "Serie no válida." });
  if (await isRateLimited("customer-series-action", 20, 15 * 60_000)) {
    back("/cuenta/series", { error: "Demasiados intentos. Espera unos minutos antes de volver a intentarlo." });
  }
  const modeRaw = field(formData, "mode");
  const mode = modeRaw === "this" ? "this" : modeRaw === "following" ? "following" : "all";
  try {
    await cancelCustomerSeriesOccurrences({
      seriesId,
      customerId: account.customer.id,
      customerUserId: account.user.id,
      mode,
      bookingId: optional(formData, "bookingId"),
      occurrenceDate: optional(formData, "occurrenceDate"),
      reason: field(formData, "reason") || "Cancelación de serie solicitada por el cliente",
    });
    kickNotificationOutbox();
  } catch (error) {
    back("/cuenta/series", { error: paymentSafeError(error) });
  }
  revalidatePath("/cuenta/series");
  revalidatePath("/cuenta/citas");
  back("/cuenta/series", { cancelada: "1" });
}

export async function rescheduleCustomerSeriesAction(formData: FormData): Promise<void> {
  const account = await currentCustomer();
  if (!account) back("/cuenta/series", { error: "Tu sesión ha caducado. Vuelve a iniciar sesión." });
  const seriesId = field(formData, "seriesId");
  const date = field(formData, "date");
  const time = field(formData, "time");
  if (!seriesId || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    back("/cuenta/series", { error: "Revisa la nueva fecha de la serie." });
  }
  const minute = parseTimeInput(time, false);
  if (minute === null) back("/cuenta/series", { error: "La nueva hora no es válida." });
  if (await isRateLimited("customer-series-action", 20, 15 * 60_000)) {
    back("/cuenta/series", { error: "Demasiados intentos. Espera unos minutos antes de volver a intentarlo." });
  }
  const settings = await prisma.businessSettings.findUnique({
    where: { id: 1 },
    select: { timezone: true },
  });
  const modeRaw = field(formData, "mode");
  const mode = modeRaw === "this" ? "this" : modeRaw === "following" ? "following" : "all";
  try {
    await rescheduleCustomerSeriesOccurrences({
      seriesId,
      customerId: account.customer.id,
      customerUserId: account.user.id,
      bookingId: optional(formData, "bookingId"),
      occurrenceDate: optional(formData, "occurrenceDate"),
      mode,
      startsAt: localTimeToInstant(date, minute, settings?.timezone ?? "Europe/Madrid"),
    });
    kickNotificationOutbox();
  } catch (error) {
    back("/cuenta/series", { error: paymentSafeError(error) });
  }
  revalidatePath("/cuenta/series");
  revalidatePath("/cuenta/citas");
  back("/cuenta/series", { reprogramada: "1" });
}

export async function declineCustomerWaitlistOfferAction(formData: FormData): Promise<void> {
  const account = await currentCustomer();
  if (!account) back("/cuenta/lista-espera", { error: "Tu sesión ha caducado. Vuelve a iniciar sesión." });
  const offerId = field(formData, "offerId");
  if (!offerId) back("/cuenta/lista-espera", { error: "Oferta no válida." });
  const offer = await prisma.waitlistOffer.findUnique({
    where: { id: offerId },
    select: { entry: { select: { customerId: true } } },
  });
  if (!offer || offer.entry.customerId !== account.customer.id) {
    back("/cuenta/lista-espera", { error: "Oferta no encontrada." });
  }
  try {
    await declineWaitlistOffer({ offerId });
  } catch (error) {
    back("/cuenta/lista-espera", { error: paymentSafeError(error) });
  }
  revalidatePath("/cuenta/lista-espera");
  back("/cuenta/lista-espera", { declinada: "1" });
}

export async function cancelCustomerWaitlistEntryAction(formData: FormData): Promise<void> {
  const account = await currentCustomer();
  if (!account) back("/cuenta/lista-espera", { error: "Tu sesión ha caducado. Vuelve a iniciar sesión." });
  const entryId = field(formData, "entryId");
  if (!entryId) back("/cuenta/lista-espera", { error: "Entrada no válida." });
  const entry = await prisma.waitlistEntry.findUnique({
    where: { id: entryId },
    select: { customerId: true },
  });
  if (!entry || entry.customerId !== account.customer.id) {
    back("/cuenta/lista-espera", { error: "Entrada no encontrada." });
  }
  try {
    await cancelWaitlistEntry({ entryId });
  } catch (error) {
    back("/cuenta/lista-espera", { error: paymentSafeError(error) });
  }
  revalidatePath("/cuenta/lista-espera");
  back("/cuenta/lista-espera", { cancelada: "1" });
}

export async function convertCustomerWaitlistOfferAction(formData: FormData): Promise<void> {
  const account = await currentCustomer();
  if (!account) back("/cuenta/lista-espera", { error: "Tu sesión ha caducado. Vuelve a iniciar sesión." });
  const offerId = field(formData, "offerId");
  if (!offerId) back("/cuenta/lista-espera", { error: "Oferta no válida." });
  if (await isRateLimited("customer-waitlist-action", 20, 15 * 60_000)) {
    back("/cuenta/lista-espera", { error: "Demasiados intentos. Espera unos minutos antes de volver a intentarlo." });
  }
  const offer = await prisma.waitlistOffer.findUnique({
    where: { id: offerId },
    select: {
      entry: { select: { customerId: true, targetType: true } },
    },
  });
  if (!offer || offer.entry.customerId !== account.customer.id) {
    back("/cuenta/lista-espera", { error: "Oferta no encontrada." });
  }
  try {
    await convertWaitlistOffer({
      offerId,
      actor: customerAuditActor(account.user.id, "web"),
      customerId: account.customer.id,
      serviceId: optional(formData, "serviceId"),
    });
    kickNotificationOutbox();
  } catch (error) {
    back("/cuenta/lista-espera", { error: paymentSafeError(error) });
  }
  revalidatePath("/cuenta/lista-espera");
  revalidatePath("/cuenta/citas");
  revalidatePath("/cuenta/sesiones");
  back("/cuenta/lista-espera", { convertida: "1" });
}
