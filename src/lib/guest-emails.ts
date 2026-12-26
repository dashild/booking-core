import type { GuestVerificationMethod } from "@prisma/client";

import type { AppLocale } from "../i18n/config";
import { prisma } from "./prisma";
import { sendEmail } from "./email";
import { resolveTransactionalEmailLocale } from "./transactional-email-locale";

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

export function guestAccessUrl(token: string): string {
  return `${baseUrl()}/reserva/${encodeURIComponent(token)}`;
}

export function guestVerificationLinkUrl(token: string): string {
  return `${baseUrl()}/reservar/verificar?token=${encodeURIComponent(token)}`;
}

export function guestVerificationOtpUrl(reference: string): string {
  return `${baseUrl()}/reservar/verificar?ref=${encodeURIComponent(reference)}`;
}

async function businessIdentity(): Promise<{
  name: string;
  locale: string | null;
}> {
  const settings = await prisma.businessSettings.findUnique({
    where: { id: 1 },
    select: { name: true, locale: true },
  });
  return {
    name: settings?.name?.trim() || "Booking Core",
    locale: settings?.locale ?? null,
  };
}

function wrapGuestHtml(locale: AppLocale, body: string): string {
  return `<!doctype html>
<html lang="${locale}">
<body style="margin:0;padding:0;background-color:#ffffff;font-family:Arial,Helvetica,sans-serif;color:#111827;font-size:15px;line-height:1.55;">
${body}
</body>
</html>`;
}

export async function sendGuestAccessMessage(input: {
  email: string;
  name: string;
  reference: string;
  accessToken: string;
  userId?: string | null;
  customerId?: string | null;
  locale?: string | null;
}): Promise<void> {
  const business = await businessIdentity();
  const locale = await resolveTransactionalEmailLocale({
    email: input.email,
    userId: input.userId ?? null,
    customerId: input.customerId ?? null,
    locale: input.locale ?? null,
    businessLocale: business.locale,
  });
  const isEn = locale === "en";
  const url = guestAccessUrl(input.accessToken);
  const subject = isEn
    ? `Manage your booking · ${business.name}`
    : `Gestiona tu reserva · ${business.name}`;
  const text = isEn
    ? [
        `Hello ${input.name}:`,
        "",
        `Your booking ${input.reference} is registered. You can view and manage your appointment with this temporary link:`,
        url,
        "",
        "Keep this link; it is personal and expires in 30 days.",
        "",
        `Thank you for choosing ${business.name}.`,
      ].join("\n")
    : [
        `Hola ${input.name}:`,
        "",
        `Tu reserva ${input.reference} está registrada. Puedes consultar y gestionar tu cita con este enlace temporal:`,
        url,
        "",
        "Guarda este enlace; es personal y caduca en 30 días.",
        "",
        `Gracias por elegir ${business.name}.`,
      ].join("\n");
  const html = wrapGuestHtml(
    locale,
    isEn
      ? `<p>Hello ${escapeHtml(input.name)}:</p><p>Your booking <strong>${escapeHtml(input.reference)}</strong> is registered. You can view and manage your appointment with this temporary link:</p><p><a href="${escapeHtml(url)}">Manage my booking</a></p><p>Keep this link; it is personal and expires in 30 days.</p><p>Thank you for choosing ${escapeHtml(business.name)}.</p>`
      : `<p>Hola ${escapeHtml(input.name)}:</p><p>Tu reserva <strong>${escapeHtml(input.reference)}</strong> está registrada. Puedes consultar y gestionar tu cita con este enlace temporal:</p><p><a href="${escapeHtml(url)}">Gestionar mi reserva</a></p><p>Guarda este enlace; es personal y caduca en 30 días.</p><p>Gracias por elegir ${escapeHtml(business.name)}.</p>`,
  );
  await sendEmail({ to: input.email, subject, text, html });
}

export async function sendGuestVerificationMessage(input: {
  email: string;
  name: string;
  reference: string;
  method: GuestVerificationMethod;
  verificationToken?: string;
  code?: string;
  accessToken: string;
  userId?: string | null;
  customerId?: string | null;
  locale?: string | null;
}): Promise<void> {
  const business = await businessIdentity();
  const locale = await resolveTransactionalEmailLocale({
    email: input.email,
    userId: input.userId ?? null,
    customerId: input.customerId ?? null,
    locale: input.locale ?? null,
    businessLocale: business.locale,
  });
  const isEn = locale === "en";
  const accessUrl = guestAccessUrl(input.accessToken);
  const subject = isEn
    ? `Verify your booking · ${business.name}`
    : `Verifica tu reserva · ${business.name}`;
  const isLink = input.method === "link" && Boolean(input.verificationToken);
  const verificationLink = isLink
    ? guestVerificationLinkUrl(input.verificationToken!)
    : "";
  const otpUrl = guestVerificationOtpUrl(input.reference);
  const lines = isEn
    ? [
        `Hello ${input.name}:`,
        "",
        `To complete your booking request ${input.reference}, please verify your email address.`,
        "",
      ]
    : [
        `Hola ${input.name}:`,
        "",
        `Para completar la solicitud de tu reserva ${input.reference}, verifica tu correo electrónico.`,
        "",
      ];
  if (isLink) {
    lines.push(
      isEn
        ? "Open this temporary link (expires in 30 minutes):"
        : "Abre este enlace temporal (caduca en 30 minutos):",
      verificationLink,
    );
  } else {
    lines.push(
      isEn
        ? `Your verification code is: ${input.code ?? ""}`
        : `Tu código de verificación es: ${input.code ?? ""}`,
      "",
      isEn
        ? "Enter the code here (expires in 30 minutes):"
        : "Introduce el código aquí (caduca en 30 minutos):",
      otpUrl,
    );
  }
  lines.push(
    "",
    isEn
      ? "Once verified, you can view and manage your booking here:"
      : "Cuando esté verificado podrás consultar y gestionar tu reserva aquí:",
    accessUrl,
  );
  const htmlBody = isEn
    ? `<p>Hello ${escapeHtml(input.name)}:</p><p>To complete your booking request <strong>${escapeHtml(input.reference)}</strong>, please verify your email address.</p><p>${
        isLink
          ? `Open this <a href="${escapeHtml(verificationLink)}">verification link</a> (expires in 30 minutes).`
          : `Your verification code is <strong>${escapeHtml(input.code ?? "")}</strong>. Enter it at <a href="${escapeHtml(otpUrl)}">this link</a> (expires in 30 minutes).`
      }</p><p>Afterwards you can <a href="${escapeHtml(accessUrl)}">view and manage your booking</a>.</p>`
    : `<p>Hola ${escapeHtml(input.name)}:</p><p>Para completar la solicitud de tu reserva <strong>${escapeHtml(input.reference)}</strong>, verifica tu correo electrónico.</p><p>${
        isLink
          ? `Abre este <a href="${escapeHtml(verificationLink)}">enlace de verificación</a> (caduca en 30 minutos).`
          : `Tu código de verificación es <strong>${escapeHtml(input.code ?? "")}</strong>. Introdúcelo en <a href="${escapeHtml(otpUrl)}">este enlace</a> (caduca en 30 minutos).`
      }</p><p>Después podrás <a href="${escapeHtml(accessUrl)}">consultar y gestionar tu reserva</a>.</p>`;
  await sendEmail({
    to: input.email,
    subject,
    text: lines.join("\n"),
    html: wrapGuestHtml(locale, htmlBody),
  });
}
