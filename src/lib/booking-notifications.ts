import { randomUUID } from "node:crypto";

import type { BookingNotificationKind, BookingStatus, Prisma } from "@prisma/client";

import {
  DEFAULT_LEASE_MS,
  claimNotificationMessages,
  completeOutboxFailure,
  completeOutboxSuccess,
  createOutboxMessage,
  requeueNotificationMessage,
} from "../domain/notification-outbox";
import {
  getNotificationTemplate,
  renderNotificationTemplate,
  type NotificationLocale,
} from "../domain/notification-templates";
import {
  isNotificationEnabled,
  resolveRecipientLocale,
} from "../domain/notification-preferences";
import {
  ensureDefaultReminderRules,
  isReminderDue,
  loadEffectiveReminderRulesForService,
  reminderDedupeKey,
  REMINDER_CATCHUP_WINDOW_MS,
} from "../domain/notification-reminders";
import { sendEmail } from "./email";
import {
  createInternalNotification,
  supersedeInternalNotificationsForBooking,
} from "./notification-internal";
import { prisma } from "./prisma";

export * from "../domain/notification-reminders";

type BookingForEmail = Prisma.BookingGetPayload<{
  include: {
    customer: {
      select: {
        firstName: true;
        lastName: true;
        email: true;
        locale: true;
        userId: true;
        user: { select: { email: true; locale: true } };
        preference: { select: { locale: true } };
      };
    };
    service: { select: { name: true } };
    staff: { select: { firstName: true; lastName: true; userId: true } };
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

const STATUS_EMAILS: Partial<Record<BookingStatus, BookingNotificationKind>> = {
  confirmed: "booking_confirmed",
  cancelled: "booking_cancelled",
};

const BOOKING_EMAIL_INCLUDE = {
  customer: {
    select: {
      firstName: true,
      lastName: true,
      email: true,
      locale: true,
      userId: true,
      user: { select: { email: true, locale: true } },
      preference: { select: { locale: true } },
    },
  },
  service: { select: { name: true } },
  staff: { select: { firstName: true, lastName: true, userId: true } },
} satisfies Prisma.BookingInclude;

async function alertFailedNotification(
  notification: {
    bookingId: string;
    kind: BookingNotificationKind;
    recipient: string;
    subject: string;
    attempts: number;
  },
  errorMessage: string,
) {
  const settings = await prisma.businessSettings.findUnique({
    where: { id: 1 },
    select: { name: true, email: true },
  });
  const recipient = settings?.email?.trim();
  const booking = await prisma.booking.findUnique({
    where: { id: notification.bookingId },
    select: { reference: true },
  });
  const reference = booking?.reference ?? notification.bookingId;
  if (!recipient) {
    console.error("Sin email del negocio para avisar del fallo de notificación", {
      booking: reference,
      kind: notification.kind,
      intendedRecipient: notification.recipient,
    });
    return;
  }
  const businessName = settings?.name?.trim() || "Booking Core";
  try {
    await sendEmail({
      to: recipient,
      subject: `[${businessName}] No se pudo enviar un correo de la reserva ${reference}`,
      text: [
        `La notificación de la reserva ${reference} ha pasado a la cola de fallos definitivos (DLQ) tras ${notification.attempts} intentos.`,
        "",
        `Tipo: ${notification.kind}`,
        `Destinatario previsto: ${notification.recipient}`,
        `Asunto: ${notification.subject}`,
        `Intentos: ${notification.attempts}`,
        `Último error: ${errorMessage}`,
        "",
        "Revisa la configuración del proveedor de correo (Resend/SMTP y EMAIL_FROM), los datos de contacto del cliente o el reenvío manual desde el panel.",
      ].join("\n"),
    });
  } catch (error) {
    console.error("No se pudo enviar el aviso de fallo de notificación", {
      booking: reference,
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

function recipientFor(booking: BookingForEmail): string | null {
  const email =
    booking.customer.email?.trim() || booking.customer.user?.email?.trim() || "";
  return email ? email.toLowerCase() : null;
}

function formatDetails(
  booking: BookingForEmail,
  settings: BusinessForEmail,
  locale: NotificationLocale,
) {
  const timezone = settings?.timezone ?? "Europe/Madrid";
  const intlLocale = locale === "en" ? "en-US" : "es-ES";
  const currency = settings?.currency ?? "EUR";
  const date = new Intl.DateTimeFormat(intlLocale, {
    timeZone: timezone,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(booking.startsAt);
  const time = new Intl.DateTimeFormat(intlLocale, {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
  });
  const startTime = time.format(booking.startsAt);
  const endTime = time.format(booking.endsAt);
  const price = new Intl.NumberFormat(intlLocale, {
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

function templateKeyFor(
  kind: BookingNotificationKind,
  booking: BookingForEmail,
): string {
  if (kind === "booking_created" && booking.status === "confirmed") {
    return "booking_confirmed";
  }
  return kind;
}

async function buildContent(
  booking: BookingForEmail,
  settings: BusinessForEmail,
  kind: BookingNotificationKind,
  locale: NotificationLocale,
  extra: { reason?: string | null },
  db: Prisma.TransactionClient,
) {
  const formatted = formatDetails(booking, settings, locale);
  const reference = booking.reference;
  const customerName = `${booking.customer.firstName} ${booking.customer.lastName}`.trim();
  const staffName =
    `${booking.staff?.firstName ?? (locale === "en" ? "Unassigned" : "Sin profesional")} ${booking.staff?.lastName ?? ""}`.trim();

  const template = await getNotificationTemplate(
    templateKeyFor(kind, booking),
    locale,
    "email",
    db,
  );
  const variables = {
    customerName,
    serviceName: booking.service.name,
    staffName,
    businessName: formatted.businessName,
    date: formatted.date,
    time: formatted.timeRange,
    startTime: formatted.startTime,
    reference,
    price: formatted.price,
    duration: String(booking.durationMinutes),
    reason: extra.reason?.trim() ?? "",
    address: formatted.address,
    phone: formatted.phone,
    email: formatted.email,
    url: "",
  };
  const rendered = renderNotificationTemplate(template, variables);
  return {
    subject: rendered.subject,
    text: rendered.text,
    html: rendered.html,
  };
}

function dedupeKeyFor(
  booking: BookingForEmail,
  kind: BookingNotificationKind,
  suffix?: string,
  offsetMinutes?: number,
): string {
  if (kind === "booking_reminder") {
    return reminderDedupeKey(booking, offsetMinutes ?? 30);
  }
  if (kind === "booking_modified") {
    return `${booking.id}:modified:${suffix ?? randomUUID()}`;
  }
  return `${booking.id}:${kind}`;
}

interface InternalBookingNotificationInput {
  booking: BookingForEmail;
  kind: BookingNotificationKind;
  settings: BusinessForEmail;
  locale: NotificationLocale;
  suffix?: string;
  now: Date;
  db: Prisma.TransactionClient;
}

const STAFF_INTERNAL_NOTIFICATION_KINDS: readonly BookingNotificationKind[] = [
  "booking_created",
  "booking_confirmed",
  "booking_modified",
  "booking_cancelled",
];

const CUSTOMER_INTERNAL_NOTIFICATION_KINDS: readonly BookingNotificationKind[] = [
  ...STAFF_INTERNAL_NOTIFICATION_KINDS,
  "booking_reminder",
];

const INTERNAL_SUPERSEDE_KINDS: Partial<
  Record<BookingNotificationKind, readonly string[]>
> = {
  booking_created: [],
  booking_confirmed: ["booking_created"],
  booking_modified: ["booking_created", "booking_modified"],
  booking_cancelled: [
    "booking_created",
    "booking_confirmed",
    "booking_modified",
    "booking_reminder",
  ],
  booking_reminder: [],
};

type InternalNotificationCopyKind =
  | "booking_created"
  | "booking_confirmed"
  | "booking_modified"
  | "booking_cancelled"
  | "booking_reminder";

function internalNotificationCopy(
  kind: InternalNotificationCopyKind,
  recipientLocale: NotificationLocale,
  input: { reference: string; serviceName: string; when: string },
  audience: "staff" | "customer" = "customer",
): { title: string; body: string } {
  const { reference, serviceName, when } = input;
  const body = `${reference} · ${serviceName} · ${when}`;
  if (recipientLocale === "en") {
    switch (kind) {
      case "booking_created":
        return { title: audience === "staff" ? "New booking" : "Booking received", body };
      case "booking_confirmed":
        return { title: "Booking confirmed", body };
      case "booking_modified":
        return { title: "Booking modified", body };
      case "booking_cancelled":
        return { title: "Booking cancelled", body };
      case "booking_reminder":
        return { title: "Appointment reminder", body };
    }
  }
  switch (kind) {
    case "booking_created":
      return { title: audience === "staff" ? "Nueva reserva" : "Reserva recibida", body };
    case "booking_confirmed":
      return { title: "Reserva confirmada", body };
    case "booking_modified":
      return { title: "Reserva modificada", body };
    case "booking_cancelled":
      return { title: "Reserva cancelada", body };
    case "booking_reminder":
      return { title: "Recordatorio de cita", body };
  }
}

async function createBookingInternalNotifications(
  input: InternalBookingNotificationInput,
): Promise<void> {
  const { booking, kind, settings, locale, db, now } = input;
  if (!CUSTOMER_INTERNAL_NOTIFICATION_KINDS.includes(kind)) return;

  const supersededKinds = INTERNAL_SUPERSEDE_KINDS[kind] ?? [];
  if (supersededKinds.length > 0) {
    await supersedeInternalNotificationsForBooking(db, {
      bookingId: booking.id,
      kinds: supersededKinds,
      now,
    });
  }

  const formatted = formatDetails(booking, settings, locale);
  const serviceName = booking.service.name;
  const when = `${formatted.date} ${formatted.timeRange}`;
  const suffixPart =
    kind === "booking_modified"
      ? `:${input.suffix ?? booking.updatedAt.toISOString()}`
      : "";

  if (STAFF_INTERNAL_NOTIFICATION_KINDS.includes(kind)) {
    const recipients: Array<{ userId: string; locale: string | null }> = [];
    if (booking.staff?.userId) {
      const staffUser = await db.user.findUnique({
        where: { id: booking.staff.userId },
        select: { id: true, locale: true },
      });
      if (staffUser) recipients.push({ userId: staffUser.id, locale: staffUser.locale });
    } else {
      const owners = await db.user.findMany({
        where: { role: "owner" },
        select: { id: true, locale: true },
        take: 20,
      });
      recipients.push(
        ...owners.map((owner) => ({ userId: owner.id, locale: owner.locale })),
      );
    }

    for (const recipient of recipients) {
      const recipientLocale = await resolveRecipientLocale({
        user: { locale: recipient.locale },
        businessLocale: settings?.locale ?? null,
      });
      const copy = internalNotificationCopy(
        kind as InternalNotificationCopyKind,
        recipientLocale,
        { reference: booking.reference, serviceName, when },
        "staff",
      );
      const dedupeKey = `${booking.id}:internal:${kind}${suffixPart}:${recipient.userId}`;
      await createInternalNotification(
        {
          userId: recipient.userId,
          bookingId: booking.id,
          kind: `booking_${kind.replace(/^booking_/, "")}`,
          title: copy.title,
          body: copy.body,
          metadata: {
            bookingReference: booking.reference,
            bookingStatus: booking.status,
            serviceId: booking.serviceId,
            staffId: booking.staffId ?? null,
            startsAt: booking.startsAt.toISOString(),
          },
          dedupeKey,
          createdAt: now,
        },
        db,
      );
    }
  }

  // Aviso interno para el cliente en su centro de notificaciones. Respeta el
  // opt-out de `service:in_app`; el texto nunca incluye datos personales ni
  // tokens, solo referencia, servicio y fecha/hora formateadas.
  if (!booking.customerId) return;
  const customerEnabled = await isNotificationEnabled({
    customerId: booking.customerId,
    userId: booking.customer.userId ?? null,
    category: "service",
    channel: "in_app",
    db,
  });
  if (!customerEnabled) return;

  const copyKind: InternalNotificationCopyKind =
    kind === "booking_created" && booking.status === "confirmed"
      ? "booking_confirmed"
      : (kind as InternalNotificationCopyKind);
  const customerCopy = internalNotificationCopy(copyKind, locale, {
    reference: booking.reference,
    serviceName,
    when,
  });
  const customerDedupeKey = `${booking.id}:internal:${kind}${suffixPart}:customer:${booking.customerId}`;
  await createInternalNotification(
    {
      customerId: booking.customerId,
      bookingId: booking.id,
      kind: `booking_${kind.replace(/^booking_/, "")}`,
      title: customerCopy.title,
      body: customerCopy.body,
      metadata: {
        bookingReference: booking.reference,
        bookingStatus: booking.status,
        serviceId: booking.serviceId,
        staffId: booking.staffId ?? null,
        startsAt: booking.startsAt.toISOString(),
      },
      dedupeKey: customerDedupeKey,
      createdAt: now,
    },
    db,
  );
}

export async function enqueueBookingNotification(
  tx: Prisma.TransactionClient,
  bookingId: string,
  kind: BookingNotificationKind,
  options?: {
    suffix?: string;
    scheduledFor?: Date;
    reason?: string | null;
    now?: Date;
    offsetMinutes?: number;
    reminderOffsetMinutes?: number;
  },
): Promise<string | null> {
  const booking = await tx.booking.findUnique({
    where: { id: bookingId },
    include: BOOKING_EMAIL_INCLUDE,
  });
  if (!booking) return null;
  const settings = await tx.businessSettings.findUnique({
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
  const locale = await resolveRecipientLocale(
    {
      customer: booking.customer,
      customerId: booking.customerId,
      businessLocale: settings?.locale ?? null,
    },
    tx,
  );
  const now = options?.now ?? new Date();

  await createBookingInternalNotifications({
    booking,
    kind,
    settings,
    locale,
    suffix: options?.suffix,
    now,
    db: tx,
  });

  const recipient = recipientFor(booking);
  if (!recipient) return null;
  const content = await buildContent(
    booking,
    settings,
    kind,
    locale,
    { reason: options?.reason ?? booking.cancellationReason },
    tx,
  );
  const dedupeKey = dedupeKeyFor(
    booking,
    kind,
    options?.suffix,
    options?.offsetMinutes ?? options?.reminderOffsetMinutes,
  );
  const created = await createOutboxMessage(tx, {
    bookingId: booking.id,
    kind,
    dedupeKey,
    recipient,
    subject: content.subject,
    text: content.text,
    html: content.html,
    scheduledFor: options?.scheduledFor,
    now: options?.now,
  });
  return created?.id ?? null;
}

/**
 * Encola la notificación en su propia transacción. Los casos de uso que ya
 * tienen transacción deben llamar a `enqueueBookingNotification(tx, ...)`
 * dentro de ella para que reserva/cambio + evento + outbox sean atómicos.
 */
export async function queueBookingNotification(
  bookingId: string,
  kind: BookingNotificationKind,
  options?: {
    suffix?: string;
    scheduledFor?: Date;
    reason?: string | null;
    now?: Date;
    offsetMinutes?: number;
    reminderOffsetMinutes?: number;
  },
): Promise<string | null> {
  try {
    return await prisma.$transaction((tx) =>
      enqueueBookingNotification(tx, bookingId, kind, options),
    );
  } catch (error) {
    if ((error as { code?: string }).code === "P2002") return null;
    throw error;
  }
}

export async function notifyBookingCreated(bookingId: string, now = new Date()) {
  return queueBookingNotification(bookingId, "booking_created", { now });
}

export async function notifyBookingStatus(
  bookingId: string,
  status: BookingStatus,
  reason?: string | null,
  now = new Date(),
) {
  const kind = STATUS_EMAILS[status];
  if (!kind) return null;
  return queueBookingNotification(bookingId, kind, { reason, now });
}

export async function notifyBookingModified(bookingId: string, now = new Date()) {
  return queueBookingNotification(bookingId, "booking_modified", { now });
}

export interface ProcessOutboxOptions {
  limit?: number;
  now?: Date;
  workerId?: string;
  leaseMs?: number;
}

export interface ProcessOutboxResult {
  claimed: number;
  delivered: number;
  failed: number;
  deadLettered: number;
}

/**
 * Worker del outbox: reclama un lote con SKIP LOCKED + lease, intenta el
 * envío y confirma éxito/fallo. Un fallo programa backoff o DLQ; un worker
 * caído deja expirar el lease y otro lo reintenta (at-least-once).
 */
export async function processNotificationOutbox(
  options: ProcessOutboxOptions = {},
): Promise<ProcessOutboxResult> {
  const now = options.now ?? new Date();
  const workerId = options.workerId ?? randomUUID();
  const leaseMs = options.leaseMs ?? DEFAULT_LEASE_MS;
  const limit = options.limit ?? 25;
  const claimed = await prisma.$transaction((tx) =>
    claimNotificationMessages(tx, { limit, workerId, now, leaseMs }),
  );
  let delivered = 0;
  let failed = 0;
  let deadLettered = 0;

  for (const message of claimed) {
    try {
      await sendEmail({
        to: message.recipient,
        subject: message.subject,
        text: message.text,
        ...(message.html ? { html: message.html } : {}),
      });
      const marked = await completeOutboxSuccess(prisma, {
        id: message.id,
        workerId,
        now,
      });
      if (marked) {
        delivered += 1;
      } else {
        console.warn(
          "Notificación enviada pero ya no estaba en un estado reclamable",
          { notificationId: message.id, workerId },
        );
      }
    } catch (error) {
      const messageError =
        error instanceof Error
          ? error.message
          : "Error desconocido al enviar el correo.";
      const outcome = await completeOutboxFailure(prisma, {
        id: message.id,
        workerId,
        attempts: message.attempts,
        maxAttempts: message.maxAttempts,
        error: messageError,
        now,
      });
      if (!outcome.updated) {
        console.warn(
          "Fallo de notificación sobre un mensaje que ya no está reclamado",
          { notificationId: message.id, workerId },
        );
        continue;
      }
      failed += 1;
      console.error("No se pudo enviar la notificación de reserva", {
        notificationId: message.id,
        bookingId: message.bookingId,
        attempts: message.attempts,
        deadLettered: outcome.deadLettered,
        error: messageError,
      });
      if (outcome.deadLettered) {
        deadLettered += 1;
        await alertFailedNotification(
          {
            bookingId: message.bookingId,
            kind: message.kind,
            recipient: message.recipient,
            subject: message.subject,
            attempts: message.attempts,
          },
          messageError,
        );
      }
    }
  }

  return { claimed: claimed.length, delivered, failed, deadLettered };
}

export async function deliverPendingNotifications(
  limit = 25,
  options: Omit<ProcessOutboxOptions, "limit"> = {},
): Promise<number> {
  const result = await processNotificationOutbox({ ...options, limit });
  return result.delivered;
}

/**
 * Manual resend from the panel. Reencola el mensaje (sin envío síncrono) y
 * rechaza obsoletos o mensajes actualmente en vuelo.
 */
export async function resendNotificationById(
  id: string,
): Promise<{ ok: boolean; message: string }> {
  const requeued = await requeueNotificationMessage(id);
  if (!requeued.ok) return requeued;
  const workerId = randomUUID();
  const now = new Date();
  const claimed = await prisma.$transaction((tx) =>
    claimNotificationMessages(tx, {
      limit: 1,
      workerId,
      now,
      notificationId: id,
    }),
  );
  const message = claimed[0];
  if (!message) {
    return { ok: true, message: "Reenvío encolado para el scheduler." };
  }
  try {
    await sendEmail({
      to: message.recipient,
      subject: message.subject,
      text: message.text,
      ...(message.html ? { html: message.html } : {}),
    });
    await completeOutboxSuccess(prisma, { id: message.id, workerId, now });
    return { ok: true, message: "Correo reenviado." };
  } catch (error) {
    const errorMessage =
      error instanceof Error ? error.message : "Error desconocido al enviar el correo.";
    await completeOutboxFailure(prisma, {
      id: message.id,
      workerId,
      attempts: message.attempts,
      maxAttempts: message.maxAttempts,
      error: errorMessage,
      now,
    });
    return { ok: false, message: `No se pudo reenviar: ${errorMessage}` };
  }
}

/**
 * Recordatorios múltiples para reservas confirmadas futuras.
 *
 * Lee las reglas efectivas del negocio + del servicio (si existen), aplica la
 * precondición `reminderAt >= booking.createdAt` para no disparar offsets que
 * ya habían pasado al crear la reserva y limita la recuperación a 60 minutos
 * para no lanzar de golpe recordatorios atrasados. Cada offset genera su
 * propio mensaje con dedupe independiente (el offset 30 mantiene la clave
 * histórica por compatibilidad). Respeta preferencias salvo reglas esenciales.
 */
export async function processDueBookingReminders(now = new Date()) {
  const ruleCount = await prisma.notificationReminderRule.count();
  if (ruleCount === 0) {
    await ensureDefaultReminderRules(prisma);
  }
  const ruleAggregate = await prisma.notificationReminderRule.aggregate({
    where: { enabled: true },
    _max: { offsetMinutes: true },
  });
  const maxOffsetMinutes =
    ruleAggregate._max.offsetMinutes ?? 1440;
  const until = new Date(now.getTime() + maxOffsetMinutes * 60_000);
  const bookings = await prisma.booking.findMany({
    where: {
      status: "confirmed",
      startsAt: { gt: now, lte: until },
    },
    select: {
      id: true,
      startsAt: true,
      createdAt: true,
      serviceId: true,
      customerId: true,
      customer: { select: { userId: true } },
    },
    orderBy: { startsAt: "asc" },
    take: 200,
  });
  const rulesByService = new Map<
    string,
    Awaited<ReturnType<typeof loadEffectiveReminderRulesForService>>
  >();
  let queued = 0;
  for (const booking of bookings) {
    let rules = rulesByService.get(booking.serviceId);
    if (!rules) {
      rules = await loadEffectiveReminderRulesForService(
        booking.serviceId,
        prisma,
      );
      rulesByService.set(booking.serviceId, rules);
    }
    for (const rule of rules) {
      if (
        !isReminderDue({
          startsAt: booking.startsAt,
          createdAt: booking.createdAt,
          offsetMinutes: rule.offsetMinutes,
          now,
          catchupWindowMs: REMINDER_CATCHUP_WINDOW_MS,
        })
      ) {
        continue;
      }
      const enabled = await isNotificationEnabled({
        customerId: booking.customerId,
        userId: booking.customer?.userId ?? null,
        category: "service",
        channel: "email",
        essential: rule.essential,
      });
      if (!enabled) continue;
      try {
        const id = await queueBookingNotification(
          booking.id,
          "booking_reminder",
          {
            now,
            offsetMinutes: rule.offsetMinutes,
          },
        );
        if (id) queued += 1;
      } catch (error) {
        if ((error as { code?: string }).code !== "P2002") {
          console.error("No se pudo encolar un recordatorio", {
            bookingId: booking.id,
            offsetMinutes: rule.offsetMinutes,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
    }
  }
  return { remindersQueued: queued };
}
