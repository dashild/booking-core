import { randomUUID } from "node:crypto";

import type { BookingNotificationKind, BookingStatus, Prisma } from "@prisma/client";

import { sendEmail } from "./email";
import { prisma } from "./prisma";

type BookingForEmail = Prisma.BookingGetPayload<{
  include: {
    customer: {
      select: {
        firstName: true;
        lastName: true;
        email: true;
        user: { select: { email: true } };
      };
    };
    service: { select: { name: true } };
    staff: { select: { firstName: true; lastName: true } };
  };
}>;

type BusinessForEmail = {
  name: string;
  address: string;
  postalCode: string;
  city: string;
  province: string;
  country: string;
  phone: string;
  email: string;
  timezone: string;
  locale: string;
  currency: string;
} | null;

const MAX_ATTEMPTS = 5;

const STATUS_EMAILS: Partial<Record<BookingStatus, BookingNotificationKind>> = {
  confirmed: "booking_confirmed",
  cancelled: "booking_cancelled",
};

async function alertFailedNotification(
  notification: {
    kind: BookingNotificationKind;
    recipient: string;
    subject: string;
    attempts: number;
    booking: { reference: string };
  },
  errorMessage: string,
) {
  const settings = await prisma.businessSettings.findUnique({
    where: { id: 1 },
    select: { name: true, email: true },
  });
  const recipient = settings?.email?.trim();
  if (!recipient) {
    console.error("Sin email del negocio para avisar del fallo de notificación", {
      booking: notification.booking.reference,
      kind: notification.kind,
      intendedRecipient: notification.recipient,
    });
    return;
  }
  const businessName = settings?.name?.trim() || "Booking Core";
  try {
    await sendEmail({
      to: recipient,
      subject: `[${businessName}] No se pudo enviar un correo de la reserva ${notification.booking.reference}`,
      text: [
        `Se agotaron los ${MAX_ATTEMPTS} intentos para enviar una notificación de la reserva ${notification.booking.reference}.`,
        "",
        `Tipo: ${notification.kind}`,
        `Destinatario previsto: ${notification.recipient}`,
        `Asunto: ${notification.subject}`,
        `Intentos: ${notification.attempts}`,
        `Último error: ${errorMessage}`,
        "",
        "Revisa la configuración de Resend (RESEND_API_KEY / EMAIL_FROM y dominio verificado) o los datos de contacto del cliente.",
      ].join("\n"),
    });
  } catch (error) {
    console.error("No se pudo enviar el aviso de fallo de notificación", {
      booking: notification.booking.reference,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function recipientFor(booking: BookingForEmail): string | null {
  const email =
    booking.customer.email?.trim() || booking.customer.user?.email?.trim() || "";
  return email ? email.toLowerCase() : null;
}

function formatDetails(booking: BookingForEmail, settings: BusinessForEmail) {
  const timezone = settings?.timezone ?? "Europe/Madrid";
  const locale = settings?.locale ?? "es-ES";
  const currency = settings?.currency ?? "EUR";
  const date = new Intl.DateTimeFormat(locale, {
    timeZone: timezone,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(booking.startsAt);
  const time = new Intl.DateTimeFormat(locale, {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
  });
  const startTime = time.format(booking.startsAt);
  const endTime = time.format(booking.endsAt);
  const price = new Intl.NumberFormat(locale, {
    style: "currency",
    currency,
  }).format(booking.priceCents / 100);
  const address = [
    settings?.address,
    settings?.postalCode,
    settings?.city,
    settings?.province,
  ]
    .filter((value) => value && value.trim() !== "")
    .join(", ");
  return {
    date,
    timeRange: `${startTime}–${endTime}`,
    startTime,
    price,
    address,
    businessName: settings?.name || "Booking Core",
    phone: settings?.phone ?? "",
    email: settings?.email ?? "",
  };
}

function buildContent(
  booking: BookingForEmail,
  settings: BusinessForEmail,
  kind: BookingNotificationKind,
  extra?: { reason?: string | null },
) {
  const formatted = formatDetails(booking, settings);
  const reference = booking.reference;
  const customerName = `${booking.customer.firstName} ${booking.customer.lastName}`.trim();
  const staffName =
    `${booking.staff.firstName} ${booking.staff.lastName}`.trim();

  let subject: string;
  let title: string;
  let intro: string;

  switch (kind) {
    case "booking_created":
      if (booking.status === "confirmed") {
        subject = `Reserva confirmada · ${reference}`;
        title = "Reserva confirmada";
        intro =
          "Tu reserva está confirmada. Te esperamos en el horario indicado.";
      } else {
        subject = `Reserva recibida · ${reference}`;
        title = "Reserva recibida";
        intro =
          "Hemos recibido tu solicitud de cita. El negocio la revisará y te confirmará.";
      }
      break;
    case "booking_confirmed":
      subject = `Reserva confirmada · ${reference}`;
      title = "Reserva confirmada";
      intro = "El negocio ha confirmado tu reserva. Te esperamos.";
      break;
    case "booking_modified":
      subject = `Reserva modificada · ${reference}`;
      title = "Reserva actualizada";
      intro = "Tu reserva ha sido modificada con estos nuevos datos.";
      break;
    case "booking_cancelled":
      subject = `Reserva cancelada · ${reference}`;
      title = "Reserva cancelada";
      intro = "Tu reserva ha sido cancelada.";
      break;
    case "booking_reminder":
      subject = `Recordatorio de cita · ${reference}`;
      title = "Tu cita está a punto de empezar";
      intro = `Te esperamos hoy a las ${formatted.startTime}.`;
      break;
  }

  const details = [
    ["Referencia", reference],
    ["Servicio", booking.service.name],
    ["Profesional", staffName],
    ["Fecha", formatted.date],
    ["Hora", formatted.timeRange],
    ["Duración", `${booking.durationMinutes} min`],
    ["Precio", formatted.price],
  ] as const;

  const textLines = [
    `Hola ${customerName}:`,
    "",
    intro,
    "",
    ...details.map(([label, value]) => `${label}: ${value}`),
  ];
  if (kind === "booking_cancelled" && extra?.reason?.trim()) {
    textLines.push("", `Motivo: ${extra.reason.trim()}`);
  }
  if (formatted.address) textLines.push("", `Dirección: ${formatted.address}`);
  if (formatted.phone) textLines.push(`Teléfono: ${formatted.phone}`);
  if (formatted.email) textLines.push(`Correo: ${formatted.email}`);
  if (kind === "booking_reminder") {
    textLines.push(
      "",
      "Si necesitas cambiar o cancelar tu cita, contacta con el negocio.",
    );
  } else {
    textLines.push(
      "",
      "Guarda esta referencia para consultar o gestionar tu cita.",
      `Gracias por elegir ${formatted.businessName}.`,
    );
  }

  const htmlRows = details
    .map(
      ([label, value]) =>
        `<tr><td style="padding:8px 0;color:#6b7280;font-size:14px;">${escapeHtml(label)}</td><td align="right" style="padding:8px 0;color:#111827;font-size:14px;font-weight:600;">${escapeHtml(value)}</td></tr>`,
    )
    .join("");
  const reasonRow =
    kind === "booking_cancelled" && extra?.reason?.trim()
      ? `<p style="margin:16px 0 0;color:#374151;font-size:14px;"><strong>Motivo:</strong> ${escapeHtml(extra.reason.trim())}</p>`
      : "";
  const contactRows = [
    formatted.address
      ? `<p style="margin:4px 0;color:#374151;font-size:14px;">${escapeHtml(formatted.address)}</p>`
      : "",
    formatted.phone
      ? `<p style="margin:4px 0;color:#374151;font-size:14px;">Teléfono: ${escapeHtml(formatted.phone)}</p>`
      : "",
    formatted.email
      ? `<p style="margin:4px 0;color:#374151;font-size:14px;">Correo: ${escapeHtml(formatted.email)}</p>`
      : "",
  ].join("");

  const html = `<!doctype html>
<html lang="es">
<body style="margin:0;padding:0;background-color:#f3f4f6;font-family:Arial,Helvetica,sans-serif;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background-color:#f3f4f6;padding:24px 12px;">
    <tr><td align="center">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background-color:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e5e7eb;">
        <tr><td style="background-color:#111111;padding:24px 28px;border-bottom:4px solid #d97706;">
          <p style="margin:0;color:#f9fafb;font-size:20px;font-weight:700;letter-spacing:0.02em;">${escapeHtml(formatted.businessName)}</p>
          <p style="margin:6px 0 0;color:#d1d5db;font-size:13px;">${escapeHtml(title)}</p>
        </td></tr>
        <tr><td style="padding:28px;">
          <p style="margin:0 0 12px;color:#111827;font-size:16px;">Hola ${escapeHtml(customerName)}:</p>
          <p style="margin:0 0 20px;color:#374151;font-size:15px;line-height:1.55;">${escapeHtml(intro)}</p>
          <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border-top:1px solid #e5e7eb;border-bottom:1px solid #e5e7eb;padding:4px 0;">${htmlRows}</table>
          ${reasonRow}
          <div style="margin-top:22px;">${contactRows}</div>
          <p style="margin:24px 0 0;color:#6b7280;font-size:13px;line-height:1.5;">${
            kind === "booking_reminder"
              ? "Si necesitas cambiar o cancelar tu cita, contacta con el negocio."
              : `Guarda esta referencia para consultar o gestionar tu cita. Gracias por elegir ${escapeHtml(formatted.businessName)}.`
          }</p>
        </td></tr>
      </table>
    </td></tr>
  </table>
</body>
</html>`;

  return { subject, text: textLines.join("\n"), html };
}

function dedupeKeyFor(
  booking: BookingForEmail,
  kind: BookingNotificationKind,
  suffix?: string,
): string {
  if (kind === "booking_reminder") {
    return `${booking.id}:reminder:${booking.startsAt.toISOString()}`;
  }
  if (kind === "booking_modified") {
    return `${booking.id}:modified:${suffix ?? randomUUID()}`;
  }
  return `${booking.id}:${kind}`;
}

async function deliver(notificationId: string): Promise<boolean> {
  const notification = await prisma.bookingNotification.findUnique({
    where: { id: notificationId },
    include: { booking: { select: { reference: true } } },
  });
  if (!notification || notification.status === "sent") return true;
  const nextAttempts = notification.attempts + 1;
  try {
    await sendEmail({
      to: notification.recipient,
      subject: notification.subject,
      text: notification.text,
      ...(notification.html ? { html: notification.html } : {}),
    });
    await prisma.bookingNotification.update({
      where: { id: notificationId },
      data: {
        status: "sent",
        sentAt: new Date(),
        attempts: { increment: 1 },
        lastError: null,
      },
    });
    return true;
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Error desconocido al enviar el correo.";
    await prisma.bookingNotification
      .update({
        where: { id: notificationId },
        data: {
          status: "failed",
          attempts: { increment: 1 },
          lastError: message.slice(0, 1000),
        },
      })
      .catch(() => {});
    console.error("No se pudo enviar la notificación de reserva", {
      notificationId,
      booking: notification.booking.reference,
      attempts: nextAttempts,
      error: message,
    });
    if (nextAttempts >= MAX_ATTEMPTS) {
      await alertFailedNotification(
        {
          kind: notification.kind,
          recipient: notification.recipient,
          subject: notification.subject,
          attempts: nextAttempts,
          booking: notification.booking,
        },
        message,
      );
    }
    return false;
  }
}

export async function queueBookingNotification(
  bookingId: string,
  kind: BookingNotificationKind,
  options?: {
    suffix?: string;
    scheduledFor?: Date;
    immediate?: boolean;
    reason?: string | null;
  },
): Promise<string | null> {
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: {
      customer: {
        select: {
          firstName: true,
          lastName: true,
          email: true,
          user: { select: { email: true } },
        },
      },
      service: { select: { name: true } },
      staff: { select: { firstName: true, lastName: true } },
    },
  });
  if (!booking) return null;
  const recipient = recipientFor(booking);
  if (!recipient) return null;
  const settings = await prisma.businessSettings.findUnique({
    where: { id: 1 },
    select: {
      name: true,
      address: true,
      postalCode: true,
      city: true,
      province: true,
      country: true,
      phone: true,
      email: true,
      timezone: true,
      locale: true,
      currency: true,
    },
  });
  const content = buildContent(booking, settings, kind, {
    reason: options?.reason ?? booking.cancellationReason,
  });
  const dedupeKey = dedupeKeyFor(booking, kind, options?.suffix);
  try {
    const notification = await prisma.bookingNotification.create({
      data: {
        bookingId: booking.id,
        kind,
        dedupeKey,
        recipient,
        subject: content.subject,
        text: content.text,
        html: content.html,
        scheduledFor: options?.scheduledFor ?? new Date(),
      },
    });
    if (options?.immediate !== false) await deliver(notification.id);
    return notification.id;
  } catch (error) {
    if ((error as { code?: string }).code === "P2002") return null;
    throw error;
  }
}

export async function notifyBookingCreated(bookingId: string) {
  return queueBookingNotification(bookingId, "booking_created");
}

export async function notifyBookingStatus(
  bookingId: string,
  status: BookingStatus,
  reason?: string | null,
) {
  const kind = STATUS_EMAILS[status];
  if (!kind) return null;
  return queueBookingNotification(bookingId, kind, { reason });
}

export async function notifyBookingModified(bookingId: string) {
  return queueBookingNotification(bookingId, "booking_modified");
}

export async function deliverPendingNotifications(limit = 25) {
  const now = new Date();
  const pending = await prisma.bookingNotification.findMany({
    where: {
      status: { in: ["pending", "failed"] },
      attempts: { lt: MAX_ATTEMPTS },
      scheduledFor: { lte: now },
    },
    orderBy: { scheduledFor: "asc" },
    take: limit,
    select: { id: true },
  });
  let delivered = 0;
  for (const row of pending) {
    if (await deliver(row.id)) delivered += 1;
  }
  return delivered;
}

/**
 * Manual resend from the panel. Resets the retry budget so a notification
 * that exhausted its automatic attempts can be delivered again.
 */
export async function resendNotificationById(
  id: string,
): Promise<{ ok: boolean; message: string }> {
  const notification = await prisma.bookingNotification.findUnique({
    where: { id },
    select: { id: true },
  });
  if (!notification) return { ok: false, message: "Notificación no encontrada." };
  await prisma.bookingNotification.update({
    where: { id },
    data: {
      status: "pending",
      attempts: 0,
      lastError: null,
      scheduledFor: new Date(),
    },
  });
  const delivered = await deliver(id);
  if (delivered) return { ok: true, message: "Correo reenviado." };
  const after = await prisma.bookingNotification.findUnique({
    where: { id },
    select: { lastError: true },
  });
  return {
    ok: false,
    message: `No se pudo reenviar: ${after?.lastError ?? "error desconocido"}`,
  };
}

/**
 * Reminders for confirmed bookings starting in the next 30 minutes. The cron
 * runs every 5 minutes; dedupeKey per booking + startsAt prevents duplicates.
 */
export async function processDueBookingReminders(now = new Date()) {
  const until = new Date(now.getTime() + 30 * 60_000);
  const bookings = await prisma.booking.findMany({
    where: {
      status: "confirmed",
      startsAt: { gt: now, lte: until },
    },
    select: { id: true },
    orderBy: { startsAt: "asc" },
    take: 100,
  });
  let queued = 0;
  for (const booking of bookings) {
    const id = await queueBookingNotification(booking.id, "booking_reminder");
    if (id) queued += 1;
  }
  return { remindersQueued: queued };
}
