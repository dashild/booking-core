"use server";

import { redirect } from "next/navigation";

import { BookingError } from "../../../domain/bookings";
import {
  verifyGuestEmailByCode,
  verifyGuestEmailByToken,
} from "../../../domain/guest-access";
import { kickNotificationOutbox } from "../../../lib/outbox-kick";
import {
  isRateLimited,
  isRateLimitedForIdentifier,
} from "../../../lib/rate-limit";

function verifyUrl(params: { token?: string; ref?: string }, error?: string): string {
  const query = new URLSearchParams();
  if (params.token) query.set("token", params.token);
  else if (params.ref) query.set("ref", params.ref);
  if (error) query.set("error", error);
  else query.set("verificado", "1");
  return `/reservar/verificar?${query.toString()}`;
}

export async function verifyGuestEmailAction(formData: FormData): Promise<void> {
  const token = String(formData.get("token") ?? "").trim();
  const reference = String(formData.get("ref") ?? "").trim();
  const code = String(formData.get("code") ?? "").trim();
  const params = { token: token || undefined, ref: reference || undefined };

  if (await isRateLimited("guest-verify", 20, 15 * 60_000)) {
    redirect(verifyUrl(params, "rate"));
  }
  if (reference && (await isRateLimitedForIdentifier(reference, "guest-verify-ref", 10, 15 * 60_000))) {
    redirect(verifyUrl(params, "rate"));
  }

  try {
    if (token) {
      await verifyGuestEmailByToken(token);
      kickNotificationOutbox();
    } else if (reference && code) {
      await verifyGuestEmailByCode(reference, code);
      kickNotificationOutbox();
    } else {
      redirect(verifyUrl(params, "invalid"));
    }
  } catch (error) {
    if (error instanceof BookingError) {
      redirect(verifyUrl(params, "invalid"));
    }
    console.error("No se pudo verificar el correo del invitado", {
      error: error instanceof Error ? error.message : String(error),
    });
    redirect(verifyUrl(params, "invalid"));
  }
  redirect(verifyUrl(params));
}
