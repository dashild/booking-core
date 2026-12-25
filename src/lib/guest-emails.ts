import type { GuestVerificationMethod } from "@prisma/client";

import { prisma } from "./prisma";
import { sendEmail } from "./email";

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

async function businessName(): Promise<string> {
  const settings = await prisma.businessSettings.findUnique({
    where: { id: 1 },
    select: { name: true },
  });
  return settings?.name?.trim() || "Booking Core";
}

export async function sendGuestAccessMessage(input: {
  email: string;
  name: string;
  reference: string;
  accessToken: string;
}): Promise<void> {
  const business = await businessName();
  const url = guestAccessUrl(input.accessToken);
  const subject = `Gestiona tu reserva · ${business}`;
  const text = [
    `Hola ${input.name}:`,
    "",
    `Tu reserva ${input.reference} está registrada. Puedes consultar y gestionar tu cita con este enlace temporal:`,
    url,
    "",
    "Guarda este enlace; es personal y caduca en 30 días.",
    "",
    `Gracias por elegir ${business}.`,
  ].join("\n");
  const html = `<p>Hola ${escapeHtml(input.name)}:</p><p>Tu reserva <strong>${escapeHtml(input.reference)}</strong> está registrada. Puedes consultar y gestionar tu cita con este enlace temporal:</p><p><a href="${escapeHtml(url)}">Gestionar mi reserva</a></p><p>Guarda este enlace; es personal y caduca en 30 días.</p><p>Gracias por elegir ${escapeHtml(business)}.</p>`;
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
}): Promise<void> {
  const business = await businessName();
  const accessUrl = guestAccessUrl(input.accessToken);
  const subject = `Verifica tu reserva · ${business}`;
  const lines = [
    `Hola ${input.name}:`,
    "",
    `Para completar la solicitud de tu reserva ${input.reference}, verifica tu correo electrónico.`,
    "",
  ];
  if (input.method === "link" && input.verificationToken) {
    lines.push("Abre este enlace temporal (caduca en 30 minutos):", guestVerificationLinkUrl(input.verificationToken));
  } else {
    lines.push(
      `Tu código de verificación es: ${input.code ?? ""}`,
      "",
      "Introduce el código aquí (caduca en 30 minutos):",
      guestVerificationOtpUrl(input.reference),
    );
  }
  lines.push(
    "",
    "Cuando esté verificado podrás consultar y gestionar tu reserva aquí:",
    accessUrl,
  );
  await sendEmail({
    to: input.email,
    subject,
    text: lines.join("\n"),
    html: `<p>Hola ${escapeHtml(input.name)}:</p><p>Para completar la solicitud de tu reserva <strong>${escapeHtml(input.reference)}</strong>, verifica tu correo electrónico.</p><p>${
      input.method === "link" && input.verificationToken
        ? `Abre este <a href="${escapeHtml(guestVerificationLinkUrl(input.verificationToken))}">enlace de verificación</a> (caduca en 30 minutos).`
        : `Tu código de verificación es <strong>${escapeHtml(input.code ?? "")}</strong>. Introdúcelo en <a href="${escapeHtml(guestVerificationOtpUrl(input.reference))}">este enlace</a> (caduca en 30 minutos).`
    }</p><p>Después podrás <a href="${escapeHtml(accessUrl)}">consultar y gestionar tu reserva</a>.</p>`,
  });
}
