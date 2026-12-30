import { BOOKING_BENEFICIARY_TOKEN_TTL_MS } from "../domain/public-booking-extensions";
import { prisma } from "./prisma";
import { sendEmail } from "./email";
import { resolveTransactionalEmailLocale } from "./transactional-email-locale";

const TOKEN_TTL_DAYS = Math.round(BOOKING_BENEFICIARY_TOKEN_TTL_MS / 86_400_000);

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function baseUrl(): string {
  return (process.env.BETTER_AUTH_URL || "http://localhost:3000").replace(/\/+$/, "");
}

export function beneficiaryVerificationUrl(token: string): string {
  return `${baseUrl()}/reservar/beneficiario/${encodeURIComponent(token)}`;
}

export async function sendBeneficiaryVerificationMessage(input: {
  email: string;
  firstName: string;
  lastName: string;
  reference: string;
  token: string;
  locale?: string | null;
}): Promise<void> {
  const settings = await prisma.businessSettings.findUnique({
    where: { id: 1 },
    select: { name: true, locale: true },
  });
  const businessName = settings?.name?.trim() || "Booking Core";
  const locale = await resolveTransactionalEmailLocale({
    email: input.email,
    locale: input.locale ?? null,
    businessLocale: settings?.locale ?? null,
    db: prisma,
  });
  const isEn = locale === "en";
  const url = beneficiaryVerificationUrl(input.token);
  const name = `${input.firstName} ${input.lastName}`.trim();
  const subject = isEn
    ? `Confirm your appointment · ${businessName}`
    : `Confirma tu cita · ${businessName}`;
  const text = isEn
    ? [
        `Hello ${name}:`,
        "",
        `${businessName} has booked an appointment for you (${input.reference}).`,
        "",
        `Open this link to confirm your email and verify the booking (expires in ${TOKEN_TTL_DAYS} days, single use):`,
        url,
        "",
        "If you were not expecting this booking, please ignore this message.",
      ].join("\n")
    : [
        `Hola ${name}:`,
        "",
        `${businessName} ha reservado una cita para ti (${input.reference}).`,
        "",
        `Abre este enlace para confirmar tu correo y verificar la reserva (caduca en ${TOKEN_TTL_DAYS} días, un solo uso):`,
        url,
        "",
        "Si no esperabas esta reserva, ignora este mensaje.",
      ].join("\n");
  const html = `<!doctype html>
<html lang="${locale}">
<body style="margin:0;padding:0;background-color:#ffffff;font-family:Arial,Helvetica,sans-serif;color:#111827;font-size:15px;line-height:1.55;">
  <p>${escapeHtml(isEn ? `Hello ${name}:` : `Hola ${name}:`)}</p>
  <p>${escapeHtml(
    isEn
      ? `${businessName} has booked an appointment for you (${input.reference}).`
      : `${businessName} ha reservado una cita para ti (${input.reference}).`,
  )}</p>
  <p><a href="${escapeHtml(url)}">${escapeHtml(
    isEn ? "Confirm and verify my appointment" : "Confirmar y verificar mi cita",
  )}</a></p>
  <p>${escapeHtml(
    isEn
      ? `The link expires in ${TOKEN_TTL_DAYS} days and can be used once. If you were not expecting this booking, please ignore this message.`
      : `El enlace caduca en ${TOKEN_TTL_DAYS} días y solo puede usarse una vez. Si no esperabas esta reserva, ignora este mensaje.`,
  )}</p>
</body>
</html>`;
  await sendEmail({ to: input.email, subject, text, html });
}
