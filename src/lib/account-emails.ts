import { createEmailVerificationToken } from "better-auth/api";

import { panelRoleLabel } from "../domain/roles";
import type { AppLocale } from "../i18n/config";
import { sendEmail } from "./email";
import { prisma } from "./prisma";
import { resolveTransactionalEmailLocale } from "./transactional-email-locale";

interface AccountEmailRecipient {
  email: string;
  name?: string | null;
  id?: string | null;
  userId?: string | null;
  customerId?: string | null;
  locale?: string | null;
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

async function businessIdentity(): Promise<{
  name: string;
  email: string;
  phone: string;
  locale: string | null;
}> {
  const settings = await prisma.businessSettings.findUnique({
    where: { id: 1 },
    select: { name: true, email: true, phone: true, locale: true },
  });
  return {
    name: settings?.name?.trim() || "Booking Core",
    email: settings?.email?.trim() || "",
    phone: settings?.phone?.trim() || "",
    locale: settings?.locale ?? null,
  };
}

async function localeForRecipient(
  recipient: AccountEmailRecipient,
  businessLocale: string | null,
  override?: string | null,
): Promise<AppLocale> {
  return resolveTransactionalEmailLocale({
    email: recipient.email,
    userId: recipient.userId ?? recipient.id ?? null,
    customerId: recipient.customerId ?? null,
    locale: override ?? recipient.locale ?? null,
    businessLocale,
  });
}

function greetingFor(name: string | null | undefined, locale: AppLocale): string {
  if (locale === "en") {
    return name?.trim() ? `Hello ${name.trim()}:` : "Hello:";
  }
  return name?.trim() ? `Hola ${name.trim()}:` : "Hola:";
}

function authBaseUrl(): string {
  return (process.env.BETTER_AUTH_URL || "http://localhost:3000").replace(/\/+$/, "");
}

function authSecret(): string {
  const secret = process.env.BETTER_AUTH_SECRET;
  if (!secret) throw new Error("Falta BETTER_AUTH_SECRET.");
  return secret;
}

function roleLabelFor(role: string | null | undefined, locale: AppLocale): string {
  if (locale !== "en") return panelRoleLabel(role);
  if (!role) return "No access";
  switch (role) {
    case "owner":
      return "Administrator";
    case "receptionist":
      return "Reception";
    case "staff":
      return "Professional";
    case "customer":
      return "Customer";
    default:
      return role;
  }
}

function wrapEmailHtml(input: {
  businessName: string;
  title: string;
  body: string;
  buttonLabel: string;
  buttonUrl: string;
  footer: string;
  locale: AppLocale;
}) {
  const safeName = escapeHtml(input.businessName);
  const safeTitle = escapeHtml(input.title);
  const safeBody = escapeHtml(input.body);
  const safeLabel = escapeHtml(input.buttonLabel);
  const safeUrl = escapeHtml(input.buttonUrl);
  const safeFooter = escapeHtml(input.footer);
  const fallbackHint =
    input.locale === "en"
      ? "If the button does not work, copy and paste this link:"
      : "Si el botón no funciona, copia y pega este enlace:";
  return `<!doctype html>
<html lang="${input.locale}">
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
          <p style="margin:0 0 8px;color:#6b7280;font-size:12px;line-height:1.5;word-break:break-all;">${fallbackHint} ${safeUrl}</p>
          <p style="margin:18px 0 0;color:#6b7280;font-size:13px;line-height:1.5;">${safeFooter}</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;
}

export async function sendVerificationEmailMessage(
  user: AccountEmailRecipient,
  url: string,
  localeOverride?: string | null,
): Promise<void> {
  const business = await businessIdentity();
  const locale = await localeForRecipient(user, business.locale, localeOverride);
  const greeting = greetingFor(user.name, locale);
  const isEn = locale === "en";
  const subject = isEn
    ? `Verify your email · ${business.name}`
    : `Verifica tu correo · ${business.name}`;
  const text = isEn
    ? [
        greeting,
        "",
        `Confirm your email to activate your account at ${business.name}.`,
        "",
        "Open this link to verify your email (expires in 1 hour):",
        url,
        "",
        "If you did not create this account, please ignore this message.",
      ].join("\n")
    : [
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
    title: isEn ? "Verify your email" : "Verifica tu correo",
    body: isEn
      ? `${greeting} Confirm your email to activate your account. The link expires in 1 hour.`
      : `${greeting} Confirma tu correo para activar tu cuenta. El enlace caduca en 1 hora.`,
    buttonLabel: isEn ? "Verify my email" : "Verificar mi correo",
    buttonUrl: url,
    footer: isEn
      ? "If you did not create this account, please ignore this message."
      : "Si no has creado esta cuenta, ignora este mensaje.",
    locale,
  });
  await sendEmail({ to: user.email, subject, text, html });
}

export function customerInvitationUrl(token: string): string {
  return `${authBaseUrl()}/cuenta/aceptar?token=${encodeURIComponent(token)}`;
}

export const teamInvitationUrl = customerInvitationUrl;

export async function sendCustomerInvitationMessage(
  user: AccountEmailRecipient,
  url: string,
  localeOverride?: string | null,
): Promise<void> {
  const business = await businessIdentity();
  const locale = await localeForRecipient(user, business.locale, localeOverride);
  const greeting = greetingFor(user.name, locale);
  const isEn = locale === "en";
  const subject = isEn
    ? `Activate your account · ${business.name}`
    : `Activa tu cuenta · ${business.name}`;
  const text = isEn
    ? [
        greeting,
        "",
        `${business.name} has created an account for you to book and manage your appointments.`,
        "",
        "Open this link to create your password (expires in 48 hours):",
        url,
        "",
        "If you were not expecting this message, please ignore this email.",
      ].join("\n")
    : [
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
    title: isEn ? "Activate your account" : "Activa tu cuenta",
    body: isEn
      ? `${greeting} ${business.name} has created an account for you to book and manage your appointments. Create your password to sign in.`
      : `${greeting} ${business.name} te ha creado una cuenta para reservar y gestionar tus citas. Crea tu contraseña para entrar.`,
    buttonLabel: isEn ? "Create my password" : "Crear mi contraseña",
    buttonUrl: url,
    footer: isEn
      ? "The link expires in 48 hours. If you were not expecting this message, please ignore this email."
      : "El enlace caduca en 48 horas. Si no esperabas este mensaje, ignora este correo.",
    locale,
  });
  await sendEmail({ to: user.email, subject, text, html });
}

export async function sendTeamInvitationMessage(
  user: AccountEmailRecipient,
  url: string,
  role: string,
  localeOverride?: string | null,
): Promise<void> {
  const business = await businessIdentity();
  const locale = await localeForRecipient(user, business.locale, localeOverride);
  const greeting = greetingFor(user.name, locale);
  const roleName = roleLabelFor(role, locale);
  const isEn = locale === "en";
  const subject = isEn
    ? `Activate your team account · ${business.name}`
    : `Activa tu cuenta de equipo · ${business.name}`;
  const text = isEn
    ? [
        greeting,
        "",
        `${business.name} has given you panel access as ${roleName}.`,
        "",
        "Open this link to create your password (expires in 48 hours):",
        url,
        "",
        "If you were not expecting this message, please ignore this email.",
      ].join("\n")
    : [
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
    title: isEn ? "Activate your team account" : "Activa tu cuenta de equipo",
    body: isEn
      ? `${greeting} ${business.name} has given you panel access as ${roleName}. Create your password to sign in.`
      : `${greeting} ${business.name} te ha dado acceso al panel como ${roleName}. Crea tu contraseña para entrar.`,
    buttonLabel: isEn ? "Create my password" : "Crear mi contraseña",
    buttonUrl: url,
    footer: isEn
      ? "The link expires in 48 hours. If you were not expecting this message, please ignore this email."
      : "El enlace caduca en 48 horas. Si no esperabas este mensaje, ignora este correo.",
    locale,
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
  user: AccountEmailRecipient,
  url: string,
  localeOverride?: string | null,
): Promise<void> {
  const business = await businessIdentity();
  const locale = await localeForRecipient(user, business.locale, localeOverride);
  const greeting = greetingFor(user.name, locale);
  const isEn = locale === "en";
  const subject = isEn
    ? `Reset your password · ${business.name}`
    : `Restablece tu contraseña · ${business.name}`;
  const text = isEn
    ? [
        greeting,
        "",
        `We received a request to reset the password for your account at ${business.name}.`,
        "",
        "Open this link to choose a new password (expires in 1 hour):",
        url,
        "",
        "If you did not request this, please ignore this message; your password will not change.",
      ].join("\n")
    : [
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
    title: isEn ? "Reset your password" : "Restablece tu contraseña",
    body: isEn
      ? `${greeting} We received a request to reset the password for your account. The link expires in 1 hour.`
      : `${greeting} Hemos recibido una solicitud para restablecer la contraseña de tu cuenta. El enlace caduca en 1 hora.`,
    buttonLabel: isEn ? "Choose a new password" : "Elegir nueva contraseña",
    buttonUrl: url,
    footer: isEn
      ? "If you did not request this, please ignore this message; your password will not change."
      : "Si no lo has solicitado tú, ignora este mensaje; tu contraseña no cambiará.",
    locale,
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
  userId?: string | null;
  customerId?: string | null;
  locale?: string | null;
}): Promise<void> {
  const business = await businessIdentity();
  const locale = await localeForRecipient(
    {
      email: input.email,
      name: input.name,
      userId: input.userId ?? null,
      customerId: input.customerId ?? null,
      locale: input.locale ?? null,
    },
    business.locale,
  );
  const greeting = greetingFor(input.name, locale);
  const isEn = locale === "en";
  const purpose = isEn
    ? input.kind === "claim"
      ? "Claim the history from a previous customer profile"
      : "Confirm the merge of two customer accounts"
    : input.kind === "claim"
      ? "Reclamar el historial de una ficha anterior"
      : "Confirmar la fusión de dos cuentas de cliente";
  const subject = isEn
    ? input.kind === "claim"
      ? `Code to claim your history · ${business.name}`
      : `Confirm the account merge · ${business.name}`
    : input.kind === "claim"
      ? `Código para reclamar tu historial · ${business.name}`
      : `Confirma la fusión de cuentas · ${business.name}`;
  const text = isEn
    ? [
        greeting,
        "",
        `You have received this code to: ${purpose}.`,
        "",
        `Code: ${input.code}`,
        "",
        `It expires in ${input.expiresMinutes} minutes and can only be used once.`,
        `Continue at: ${input.actionUrl}`,
        "",
        "If you did not request this, please ignore this message and contact the business.",
      ].join("\n")
    : [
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
  const title = isEn
    ? input.kind === "claim"
      ? "Claim your history"
      : "Confirm the merge"
    : input.kind === "claim"
      ? "Reclama tu historial"
      : "Confirma la fusión";
  const html = wrapEmailHtml({
    businessName: business.name,
    title,
    body: isEn
      ? `${greeting} ${purpose}. Code: ${input.code}. It expires in ${input.expiresMinutes} minutes and can only be used once.`
      : `${greeting} ${purpose}. Código: ${input.code}. Caduca en ${input.expiresMinutes} minutos y solo puede usarse una vez.`,
    buttonLabel: isEn ? "Continue" : "Continuar",
    buttonUrl: input.actionUrl,
    footer: isEn
      ? "If you did not request this, please ignore this message and contact the business."
      : "Si no lo has solicitado tú, ignora este mensaje y avisa al negocio.",
    locale,
  });
  await sendEmail({ to: input.email, subject, text, html });
}

export async function sendCustomerClaimCodeEmail(input: {
  email: string;
  name?: string | null;
  code: string;
  expiresMinutes: number;
  userId?: string | null;
  customerId?: string | null;
  locale?: string | null;
}): Promise<void> {
  await sendCustomerIdentityCodeEmail({
    email: input.email,
    name: input.name,
    code: input.code,
    actionUrl: `${authBaseUrl()}/cuenta/reclamar`,
    kind: "claim",
    expiresMinutes: input.expiresMinutes,
    ...(input.userId !== undefined ? { userId: input.userId } : {}),
    ...(input.customerId !== undefined ? { customerId: input.customerId } : {}),
    ...(input.locale !== undefined ? { locale: input.locale } : {}),
  });
}

export async function sendAccountMergeConfirmationEmail(input: {
  email: string;
  name?: string | null;
  code: string;
  verificationId: string;
  expiresMinutes: number;
  userId?: string | null;
  customerId?: string | null;
  locale?: string | null;
}): Promise<void> {
  await sendCustomerIdentityCodeEmail({
    email: input.email,
    name: input.name,
    code: input.code,
    actionUrl: `${authBaseUrl()}/cuenta/confirmar-fusion?verificationId=${encodeURIComponent(input.verificationId)}`,
    kind: "merge",
    expiresMinutes: input.expiresMinutes,
    ...(input.userId !== undefined ? { userId: input.userId } : {}),
    ...(input.customerId !== undefined ? { customerId: input.customerId } : {}),
    ...(input.locale !== undefined ? { locale: input.locale } : {}),
  });
}

export async function sendCustomerVerificationEmail(input: {
  email: string;
  userId: string;
  name?: string | null;
  locale?: string | null;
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
    {
      email: input.email,
      name: input.name,
      userId: input.userId,
    },
    url,
    input.locale,
  );
}
