"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { BookingError } from "../../../domain/bookings";
import { localTimeToInstant } from "../../../domain/availability";
import {
  cancelGuestBooking,
  createGuestBookingArtifacts,
  getBookingForGuestToken,
} from "../../../domain/guest-access";
import { cancelBookingItem } from "../../../domain/partial-booking";
import { parseTimeInput } from "../../../domain/settings";
import {
  cancelCustomerSeriesOccurrences,
  rescheduleCustomerSeriesOccurrences,
} from "../../../domain/series";
import { prisma } from "../../../lib/prisma";
import { kickNotificationOutbox } from "../../../lib/outbox-kick";
import { isRateLimited } from "../../../lib/rate-limit";

function target(token: string, query: string): string {
  return `/reserva/${encodeURIComponent(token)}?${query}`;
}

export async function cancelGuestBookingAction(formData: FormData): Promise<void> {
  const token = String(formData.get("token") ?? "").trim();
  const reason = String(formData.get("reason") ?? "").trim();
  if (!token || token.length > 256) {
    redirect("/reservar");
  }
  if (reason.length > 1000) {
    redirect(target(token, "error=motivo"));
  }
  if (await isRateLimited("guest-cancel", 10, 15 * 60_000)) {
    redirect(target(token, "error=rate"));
  }
  try {
    await cancelGuestBooking({ rawToken: token, reason: reason || null });
    kickNotificationOutbox();
  } catch (error) {
    if (error instanceof BookingError) {
      redirect(target(token, "error=cancel"));
    }
    console.error("No se pudo cancelar la reserva de invitado", {
      error: error instanceof Error ? error.message : String(error),
    });
    redirect(target(token, "error=cancel"));
  }
  revalidatePath(`/reserva/${token}`);
  redirect(target(token, "cancelada=1"));
}

export async function cancelGuestBookingItemAction(formData: FormData): Promise<void> {
  const token = String(formData.get("token") ?? "").trim();
  const itemId = String(formData.get("itemId") ?? "").trim();
  const reason = String(formData.get("reason") ?? "").trim();
  if (!token || token.length > 256) redirect("/reservar");
  if (!itemId) redirect(target(token, "error=parcial"));
  if (reason.length > 1000) redirect(target(token, "error=motivo"));
  if (await isRateLimited("guest-partial-cancel", 10, 15 * 60_000)) {
    redirect(target(token, "error=rate"));
  }
  const booking = await getBookingForGuestToken(token);
  if (!booking) redirect(target(token, "error=parcial"));
  try {
    await cancelBookingItem({
      bookingId: booking.id,
      itemId,
      customerId: booking.customerId,
      actorUserId: null,
      reason: reason || "Cancelación parcial solicitada por el invitado",
    });
    kickNotificationOutbox();
  } catch (error) {
    console.error("No se pudo cancelar el item de la reserva invitada", {
      bookingId: booking.id,
      error: error instanceof Error ? error.message : String(error),
    });
    redirect(target(token, "error=parcial"));
  }
  revalidatePath(`/reserva/${token}`);
  redirect(target(token, "parcial=1"));
}

export async function cancelGuestSeriesAction(formData: FormData): Promise<void> {
  const token = String(formData.get("token") ?? "").trim();
  const seriesId = String(formData.get("seriesId") ?? "").trim();
  if (!token || token.length > 256 || !seriesId) redirect("/reservar");
  if (await isRateLimited("guest-series-action", 20, 15 * 60_000)) {
    redirect(target(token, "error=serie_rate"));
  }
  const booking = await getBookingForGuestToken(token);
  if (!booking || booking.seriesId !== seriesId) redirect(target(token, "error=serie"));
  const modeRaw = String(formData.get("mode") ?? "this");
  const mode = modeRaw === "this" ? "this" : modeRaw === "following" ? "following" : "all";
  try {
    await cancelCustomerSeriesOccurrences({
      seriesId,
      customerId: booking.customerId,
      customerUserId: null,
      mode,
      bookingId: String(formData.get("bookingId") ?? "").trim() || null,
      occurrenceDate: String(formData.get("occurrenceDate") ?? "").trim() || null,
      reason: String(formData.get("reason") ?? "").trim() || "Cancelación de serie solicitada por el invitado",
    });
    kickNotificationOutbox();
  } catch (error) {
    console.error("No se pudo cancelar la serie invitada", {
      seriesId,
      error: error instanceof Error ? error.message : String(error),
    });
    redirect(target(token, "error=serie"));
  }
  revalidatePath(`/reserva/${token}`);
  const seriesState = await prisma.series.findUnique({
    where: { id: seriesId },
    select: {
      bookings: {
        orderBy: [{ occurrenceKey: "asc" }, { id: "asc" }],
        select: { id: true, commercialStatus: true },
      },
    },
  });
  const remainingBooking =
    seriesState?.bookings.find((row) => row.commercialStatus !== "cancelled") ??
    seriesState?.bookings[0];
  if (remainingBooking && remainingBooking.id !== booking.id) {
    const fresh = await createGuestBookingArtifacts(remainingBooking.id, {
      requireVerification: false,
      method: "link",
    });
    redirect(target(fresh.accessToken, "serie_cancelada=1"));
  }
  if (remainingBooking && remainingBooking.id === booking.id) {
    const fresh = await createGuestBookingArtifacts(booking.id, {
      requireVerification: false,
      method: "link",
    });
    redirect(target(fresh.accessToken, "serie_cancelada=1"));
  }
  redirect(target(token, "serie_cancelada=1"));
}

export async function rescheduleGuestSeriesAction(formData: FormData): Promise<void> {
  const token = String(formData.get("token") ?? "").trim();
  const seriesId = String(formData.get("seriesId") ?? "").trim();
  if (!token || token.length > 256 || !seriesId) redirect("/reservar");
  if (await isRateLimited("guest-series-action", 20, 15 * 60_000)) {
    redirect(target(token, "error=serie_rate"));
  }
  const booking = await getBookingForGuestToken(token);
  if (!booking || booking.seriesId !== seriesId) redirect(target(token, "error=serie"));
  const date = String(formData.get("date") ?? "").trim();
  const time = String(formData.get("time") ?? "").trim();
  const minute = parseTimeInput(time, false);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || minute === null) {
    redirect(target(token, "error=serie"));
  }
  const settings = await prisma.businessSettings.findUnique({
    where: { id: 1 },
    select: { timezone: true },
  });
  const modeRaw = String(formData.get("mode") ?? "this");
  const mode = modeRaw === "this" ? "this" : modeRaw === "following" ? "following" : "all";
  try {
    await rescheduleCustomerSeriesOccurrences({
      seriesId,
      customerId: booking.customerId,
      customerUserId: null,
      mode,
      bookingId: String(formData.get("bookingId") ?? "").trim() || null,
      occurrenceDate: String(formData.get("occurrenceDate") ?? "").trim() || null,
      startsAt: localTimeToInstant(date, minute, settings?.timezone ?? "Europe/Madrid"),
    });
    kickNotificationOutbox();
  } catch (error) {
    console.error("No se pudo reprogramar la serie invitada", {
      seriesId,
      error: error instanceof Error ? error.message : String(error),
    });
    redirect(target(token, "error=serie"));
  }
  revalidatePath(`/reserva/${token}`);
  redirect(target(token, "serie_reprogramada=1"));
}
