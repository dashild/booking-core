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

export function guestSessionEnrollmentUrl(token: string): string {
  return `${baseUrl()}/sesiones/inscripcion/${encodeURIComponent(token)}`;
}

export function guestWaitlistUrl(token: string): string {
  return `${baseUrl()}/lista-espera/${encodeURIComponent(token)}`;
}

async function businessIdentity() {
  const settings = await prisma.businessSettings.findUnique({
    where: { id: 1 },
    select: { name: true, locale: true },
  });
  const locale = (settings?.locale ?? "es-ES").toLowerCase().startsWith("en")
    ? "en"
    : "es";
  return {
    name: settings?.name?.trim() || "Booking Core",
    locale: locale as "es" | "en",
  };
}

function wrapHtml(locale: "es" | "en", body: string): string {
  return `<!doctype html><html lang="${locale}"><body style="margin:0;padding:0;background-color:#ffffff;font-family:Arial,Helvetica,sans-serif;color:#111827;font-size:15px;line-height:1.55;">${body}</body></html>`;
}

export async function sendGuestSessionEnrollmentMessage(input: {
  email: string;
  name: string;
  sessionName: string;
  token: string;
}): Promise<void> {
  const business = await businessIdentity();
  const isEn = business.locale === "en";
  const url = guestSessionEnrollmentUrl(input.token);
  const subject = isEn
    ? `Your session enrollment · ${business.name}`
    : `Tu inscripción en la sesión · ${business.name}`;
  const text = isEn
    ? [
        `Hello ${input.name}:`,
        "",
        `We have registered your enrollment in "${input.sessionName}".`,
        "You can view it, confirm pending places or cancel places with this personal link (expires in 30 days):",
        url,
        "",
        `Thank you for choosing ${business.name}.`,
      ].join("\n")
    : [
        `Hola ${input.name}:`,
        "",
        `Hemos registrado tu inscripción en «${input.sessionName}».`,
        "Puedes consultarla, confirmar plazas pendientes o cancelar plazas con este enlace personal (caduca en 30 días):",
        url,
        "",
        `Gracias por elegir ${business.name}.`,
      ].join("\n");
  const html = wrapHtml(
    business.locale,
    isEn
      ? `<p>Hello ${escapeHtml(input.name)}:</p><p>We have registered your enrollment in <strong>${escapeHtml(input.sessionName)}</strong>.</p><p><a href="${escapeHtml(url)}">Manage my enrollment</a></p><p>The link is personal and expires in 30 days.</p>`
      : `<p>Hola ${escapeHtml(input.name)}:</p><p>Hemos registrado tu inscripción en <strong>${escapeHtml(input.sessionName)}</strong>.</p><p><a href="${escapeHtml(url)}">Gestionar mi inscripción</a></p><p>El enlace es personal y caduca en 30 días.</p>`,
  );
  await sendEmail({ to: input.email, subject, text, html });
}

export async function sendGuestWaitlistMessage(input: {
  email: string;
  name: string;
  token: string;
  targetLabel?: string | null;
}): Promise<void> {
  const business = await businessIdentity();
  const isEn = business.locale === "en";
  const url = guestWaitlistUrl(input.token);
  const subject = isEn
    ? `You are on the waiting list · ${business.name}`
    : `Estás en la lista de espera · ${business.name}`;
  const target = input.targetLabel ? ` (${input.targetLabel})` : "";
  const text = isEn
    ? [
        `Hello ${input.name}:`,
        "",
        `You have been added to the waiting list${target}.`,
        "We do not block places or book automatically. When availability is freed you will see the offer here; you can accept/convert or decline it:",
        url,
        "",
        `Thank you for choosing ${business.name}.`,
      ].join("\n")
    : [
        `Hola ${input.name}:`,
        "",
        `Te hemos añadido a la lista de espera${target}.`,
        "No bloqueamos plazas ni reservamos automáticamente. Cuando se libere disponibilidad verás la oferta aquí; podrás convertirla o declinarla:",
        url,
        "",
        `Gracias por elegir ${business.name}.`,
      ].join("\n");
  const html = wrapHtml(
    business.locale,
    isEn
      ? `<p>Hello ${escapeHtml(input.name)}:</p><p>You have been added to the waiting list${escapeHtml(target)}.</p><p><a href="${escapeHtml(url)}">View my waiting list</a></p><p>Offers never block places or book automatically; conversion is always explicit.</p>`
      : `<p>Hola ${escapeHtml(input.name)}:</p><p>Te hemos añadido a la lista de espera${escapeHtml(target)}.</p><p><a href="${escapeHtml(url)}">Ver mi lista de espera</a></p><p>Las ofertas nunca bloquean plazas ni reservan automáticamente; la conversión siempre es explícita.</p>`,
  );
  await sendEmail({ to: input.email, subject, text, html });
}

export async function sendGuestSeriesMessage(input: {
  email: string;
  name: string;
  seriesName: string;
  reference: string;
  token: string;
}): Promise<void> {
  const business = await businessIdentity();
  const isEn = business.locale === "en";
  const url = `${baseUrl()}/reserva/${encodeURIComponent(input.token)}`;
  const subject = isEn
    ? `Your recurring series · ${business.name}`
    : `Tu serie recurrente · ${business.name}`;
  const text = isEn
    ? [
        `Hello ${input.name}:`,
        "",
        `We have created your recurring series "${input.seriesName}" (first booking ${input.reference}).`,
        "Use this personal link to view it and manage occurrences (this one, following or all future). The link expires in 30 days:",
        url,
        "",
        `Thank you for choosing ${business.name}.`,
      ].join("\n")
    : [
        `Hola ${input.name}:`,
        "",
        `Hemos creado tu serie recurrente «${input.seriesName}» (primera reserva ${input.reference}).`,
        "Puedes consultarla y gestionar las ocurrencias (esta, las siguientes o todas las futuras) con este enlace personal (caduca en 30 días):",
        url,
        "",
        `Gracias por elegir ${business.name}.`,
      ].join("\n");
  const html = wrapHtml(
    business.locale,
    isEn
      ? `<p>Hello ${escapeHtml(input.name)}:</p><p>We have created your recurring series <strong>${escapeHtml(input.seriesName)}</strong> (first booking ${escapeHtml(input.reference)}).</p><p><a href="${escapeHtml(url)}">Manage my series</a></p><p>The link is personal and expires in 30 days.</p>`
      : `<p>Hola ${escapeHtml(input.name)}:</p><p>Hemos creado tu serie recurrente <strong>${escapeHtml(input.seriesName)}</strong> (primera reserva ${escapeHtml(input.reference)}).</p><p><a href="${escapeHtml(url)}">Gestionar mi serie</a></p><p>El enlace es personal y caduca en 30 días.</p>`,
  );
  await sendEmail({ to: input.email, subject, text, html });
}
