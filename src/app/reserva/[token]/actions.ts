"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { BookingError } from "../../../domain/bookings";
import { cancelGuestBooking } from "../../../domain/guest-access";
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
