"use server";

import { redirect } from "next/navigation";

import { CustomerExtensionError } from "../../../../domain/customer-extensions";
import { verifyBookingBeneficiaryTokenByRaw } from "../../../../domain/public-booking-extensions";
import { isRateLimited } from "../../../../lib/rate-limit";

function back(token: string, error?: string): never {
  const query = new URLSearchParams();
  if (error) query.set("error", error);
  else query.set("verificado", "1");
  redirect(`/reservar/beneficiario/${encodeURIComponent(token)}?${query.toString()}`);
}

export async function verifyBeneficiaryTokenAction(formData: FormData): Promise<void> {
  const token = String(formData.get("token") ?? "").trim();
  if (!token || token.length > 256) redirect("/reservar");
  if (await isRateLimited("beneficiary-verify", 20, 15 * 60_000)) {
    back(token, "rate");
  }
  try {
    await verifyBookingBeneficiaryTokenByRaw({ token });
  } catch (error) {
    if (error instanceof CustomerExtensionError) back(token, "invalid");
    console.error("No se pudo verificar el beneficiario", {
      error: error instanceof Error ? error.message : String(error),
    });
    back(token, "invalid");
  }
  back(token);
}
