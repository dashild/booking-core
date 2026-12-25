import { createEmailVerificationToken } from "better-auth/api";

import { panelRoleLabel } from "../domain/roles";
import { sendEmail } from "./email";
import { prisma } from "./prisma";

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

async function businessIdentity(): Promise<{ name: string; email: string; phone: string }> {
  const settings = await prisma.businessSettings.findUnique({
    where: { id: 1 },
    select: { name: true, email: true, phone: true },
  });
  return {
    name: settings?.name?.trim() || "Booking Core",
    email: settings?.email?.trim() || "",
    phone: settings?.phone?.trim() || "",
  };
}

function authBaseUrl(): string {
  return (process.env.BETTER_AUTH_URL || "http://localhost:3000").replace(/\/+$/, "");
}

function authSecret(): string {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error("Falta BETTER_AUTH_SECRET.");
  return secret;
}

function wrapEmailHtml(input: {
  businessName: string;
  title: string;
  body: string;
  buttonLabel: string;
  buttonUrl: string;
  footer: string;
}) {
  const safeName = escapeHtml(input.businessName);
  const safeTitle = escapeHtml(input.title);
  const safeBody = escapeHtml(input.body);
  const safeLabel = escapeHtml(input.buttonLabel);
  const safeUrl = escapeHtml(input.buttonUrl);
  const safeFooter = escapeHtml(input.footer);
  return `<!doctype html>
<html lang="es">
<body style="margin:0;padding:0;background-color:#0b0b0c;font-family:Arial,Helvetica,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#0b0b0c;padding:28px 12px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background-color:#f8f3ea;border-radius:14px;overflow:hidden;border:1px solid #2a2a2a;">
        <tr><td style="background-color:#111111;padding:24px 28px;border-bottom:4px solid #f59e0b;">
          <p style="margin:0;color:#f8f3ea;font-size:22px;font-weight:800;letter-spacing:0.04em;text-transform:uppercase;">${safeName}</p>
        </td></tr>
        <tr><td style="padding:28px;">
          <h1 style="margin:0 0 14px;color:#111111;font-size:24px;line-height:1.2;">${safeTitle}</h1>
          <p style="margin:0 0 22px;color:#374151;font-size:15px;line-height:1.6;">${safeBody}</p>
          <p style="margin:0 0 24px;">
            <a href="${safeUrl}" style="display:inline-block;background-color:#f59e0b;color:#0b0b0c;text-decoration:none;font-weight:800;font-size:15px;padding:14px 22px;border-radius:999px;">${safeLabel}</a>
          </p>
          <p style="margin:0 0 8px;color:#6b7280;font-size:12px;line-height:1.5;word-break:break-all;">Si el botón no funciona, copia y pega este enlace: ${safeUrl}</p>
          <p style="margin:18px 0 0;color:#6b7280;font-size:13px;line-height:1.5;">${safeFooter}</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

export async function sendVerificationEmailMessage(
  user: { email: string; name?: string | null },
  url: string,
): Promise<void> {
  const business = await businessIdentity();
  const greeting = user.name?.trim() ? `Hola ${user.name.trim()}:` : "Hola:";
  const subject = `Verifica tu correo · ${business.name}`;
  const text = [
    greeting,
    "",
    `Confirma tu correo para activar tu cuenta en ${business.name}.`,
    "",
    "Abre este enlace para verificar tu correo (caduca en 1 hora):",
    url,
    "",
    "Si no has creado esta cuenta, ignora este mensaje.",
  ].join("\n");
  const html = wrapEmailHtml({
    businessName: business.name,
    title: "Verifica tu correo",
    body: `${greeting} Confirma tu correo para activar tu cuenta. El enlace caduca en 1 hora.`,
    buttonLabel: "Verificar mi correo",
    buttonUrl: url,
    footer: "Si no has creado esta cuenta, ignora este mensaje.",
  });
  await sendEmail({ to: user.email, subject, text, html });
}

export function customerInvitationUrl(token: string): string {
  return `${authBaseUrl()}/cuenta/aceptar?token=${encodeURIComponent(token)}`;
}

export const teamInvitationUrl = customerInvitationUrl;

export async function sendCustomerInvitationMessage(
  user: { email: string; name?: string | null },
  url: string,
): Promise<void> {
  const business = await businessIdentity();
  const greeting = user.name?.trim() ? `Hola ${user.name.trim()}:` : "Hola:";
  const subject = `Activa tu cuenta · ${business.name}`;
  const text = [
    greeting,
    "",
    `${business.name} te ha creado una cuenta para reservar y gestionar tus citas.`,
    "",
    "Abre este enlace para crear tu contraseña (caduca en 48 horas):",
    url,
    "",
    "Si no esperabas este mensaje, ignora este correo.",
  ].join("\n");
  const html = wrapEmailHtml({
    businessName: business.name,
    title: "Activa tu cuenta",
    body: `${greeting} ${business.name} te ha creado una cuenta para reservar y gestionar tus citas. Crea tu contraseña para entrar.`,
    buttonLabel: "Crear mi contraseña",
    buttonUrl: url,
    footer:
      "El enlace caduca en 48 horas. Si no esperabas este mensaje, ignora este correo.",
  });
  await sendEmail({ to: user.email, subject, text, html });
}

export async function sendTeamInvitationMessage(
  user: { email: string; name?: string | null },
  url: string,
  role: string,
): Promise<void> {
  const business = await businessIdentity();
  const greeting = user.name?.trim() ? `Hola ${user.name.trim()}:` : "Hola:";
  const roleName = panelRoleLabel(role);
  const subject = `Activa tu cuenta de equipo · ${business.name}`;
  const text = [
    greeting,
    "",
    `${business.name} te ha dado acceso al panel como ${roleName}.`,
    "",
    "Abre este enlace para crear tu contraseña (caduca en 48 horas):",
    url,
    "",
    "Si no esperabas este mensaje, ignora este correo.",
  ].join("\n");
  const html = wrapEmailHtml({
    businessName: business.name,
    title: "Activa tu cuenta de equipo",
    body: `${greeting} ${business.name} te ha dado acceso al panel como ${roleName}. Crea tu contraseña para entrar.`,
    buttonLabel: "Crear mi contraseña",
    buttonUrl: url,
    footer:
      "El enlace caduca en 48 horas. Si no esperabas este mensaje, ignora este correo.",
  });
  await sendEmail({ to: user.email, subject, text, html });
}

export function withCustomerVerificationCallback(url: string): string {
  try {
    const parsed = new URL(url);
    parsed.searchParams.set("callbackURL", "/cuenta/verificar");
    return parsed.toString();
  } catch {
    return url;
  }
}

export async function sendPasswordResetMessage(
  user: { email: string; name?: string | null },
  url: string,
): Promise<void> {
  const business = await businessIdentity();
  const greeting = user.name?.trim() ? `Hola ${user.name.trim()}:` : "Hola:";
  const subject = `Restablece tu contraseña · ${business.name}`;
  const text = [
    greeting,
    "",
    `Hemos recibido una solicitud para restablecer la contraseña de tu cuenta en ${business.name}.`,
    "",
    "Abre este enlace para elegir una contraseña nueva (caduca en 1 hora):",
    url,
    "",
    "Si no lo has solicitado tú, ignora este mensaje; tu contraseña no cambiará.",
  ].join("\n");
  const html = wrapEmailHtml({
    businessName: business.name,
    title: "Restablece tu contraseña",
    body: `${greeting} Hemos recibido una solicitud para restablecer la contraseña de tu cuenta. El enlace caduca en 1 hora.`,
    buttonLabel: "Elegir nueva contraseña",
    buttonUrl: url,
    footer: "Si no lo has solicitado tú, ignora este mensaje; tu contraseña no cambiará.",
  });
  await sendEmail({ to: user.email, subject, text, html });
}

/**
 * Sends the verification link through Better Auth's verification endpoint,
 * reusing the same token format and callback as the auth handler. The caller
 * decides whether to expose the outcome to the browser.
 */
export async function sendCustomerIdentityCodeEmail(input: {
  email: string;
  name?: string | null;
  code: string;
  actionUrl: string;
  kind: "claim" | "merge";
  expiresMinutes: number;
}): Promise<void> {
  const business = await businessIdentity();
  const greeting = input.name?.trim() ? `Hola ${input.name.trim()}:` : "Hola:";
  const purpose =
    input.kind === "claim"
      ? "Reclamar el historial de una ficha anterior"
      : "Confirmar la fusión de dos cuentas de cliente";
  const subject =
    input.kind === "claim"
      ? `Código para reclamar tu historial · ${business.name}`
      : `Confirma la fusión de cuentas · ${business.name}`;
  const text = [
    greeting,
    "",
    `Has recibido este código para: ${purpose}.`,
    "",
    `Código: ${input.code}`,
    "",
    `Caduca en ${input.expiresMinutes} minutos y solo puede usarse una vez.`,
    `Continúa en: ${input.actionUrl}`,
    "",
    "Si no lo has solicitado tú, ignora este mensaje y avisa al negocio.",
  ].join("\n");
  const html = wrapEmailHtml({
    businessName: business.name,
    title: input.kind === "claim" ? "Reclama tu historial" : "Confirma la fusión",
    body: `${greeting} ${purpose}. Código: ${input.code}. Caduca en ${input.expiresMinutes} minutos y solo puede usarse una vez.`,
    buttonLabel: "Continuar",
    buttonUrl: input.actionUrl,
    footer:
      "Si no lo has solicitado tú, ignora este mensaje y avisa al negocio.",
  });
  await sendEmail({ to: input.email, subject, text, html });
}

export async function sendCustomerClaimCodeEmail(input: {
  email: string;
  name?: string | null;
  code: string;
  expiresMinutes: number;
}): Promise<void> {
  await sendCustomerIdentityCodeEmail({
    email: input.email,
    name: input.name,
    code: input.code,
    actionUrl: `${authBaseUrl()}/cuenta/reclamar`,
    kind: "claim",
    expiresMinutes: input.expiresMinutes,
  });
}

export async function sendAccountMergeConfirmationEmail(input: {
  email: string;
  name?: string | null;
  code: string;
  verificationId: string;
  expiresMinutes: number;
}): Promise<void> {
  await sendCustomerIdentityCodeEmail({
    email: input.email,
    name: input.name,
    code: input.code,
    actionUrl: `${authBaseUrl()}/cuenta/confirmar-fusion?verificationId=${encodeURIComponent(input.verificationId)}`,
    kind: "merge",
    expiresMinutes: input.expiresMinutes,
  });
}

export async function sendCustomerVerificationEmail(input: {
  email: string;
  userId: string;
  name?: string | null;
}): Promise<void> {
  const token = await createEmailVerificationToken(
    authSecret(),
    input.email.toLowerCase(),
    undefined,
    60 * 60,
    { userId: input.userId },
  );
  const callback = encodeURIComponent("/cuenta/verificar");
  const url = `${authBaseUrl()}/api/auth/verify-email?token=${encodeURIComponent(token)}&callbackURL=${callback}`;
  await sendVerificationEmailMessage(
    { email: input.email, name: input.name },
    url,
  );
}
