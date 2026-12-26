import type {
  NotificationChannel,
  NotificationTemplate,
  NotificationTemplateVersion,
  Prisma,
  PrismaClient,
} from "@prisma/client";

import { prisma } from "../lib/prisma";
import {
  AUDIT_EVENT_TYPES,
  resolveAuditActor,
  writeAuditEvent,
} from "./audit";
import {
  requireAnyNotificationPermission as requireNotificationAnyPermission,
  requireNotificationPermission,
} from "./notification-access";

type DbClient = Prisma.TransactionClient | PrismaClient;

export type NotificationLocale = "es" | "en";

export class NotificationTemplateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "NotificationTemplateError";
  }
}

export const DEFAULT_NOTIFICATION_LOCALE: NotificationLocale = "es";
export const SUPPORTED_NOTIFICATION_LOCALES: readonly NotificationLocale[] = [
  "es",
  "en",
];

export function normalizeNotificationLocale(
  value: string | null | undefined,
  fallback: NotificationLocale = DEFAULT_NOTIFICATION_LOCALE,
): NotificationLocale {
  const normalized = value?.trim().toLowerCase().replace("_", "-") ?? "";
  if (!normalized) return fallback;
  if (normalized === "es" || normalized.startsWith("es-")) return "es";
  if (normalized === "en" || normalized.startsWith("en-")) return "en";
  return fallback;
}

/**
 * Allowlist estricta de variables interpolables en plantillas. Cualquier
 * placeholder fuera de esta lista se rechaza al validar y al renderizar.
 */
export const ALLOWED_TEMPLATE_VARIABLES = [
  "customerName",
  "serviceName",
  "staffName",
  "businessName",
  "date",
  "time",
  "startTime",
  "reference",
  "price",
  "duration",
  "reason",
  "address",
  "phone",
  "email",
  "url",
] as const;

export type TemplateVariableName = (typeof ALLOWED_TEMPLATE_VARIABLES)[number];
export type NotificationTemplateVariables = Partial<
  Record<TemplateVariableName, string | number | null | undefined>
> &
  Record<string, unknown>;

const ALLOWED_VARIABLES_SET = new Set<string>(ALLOWED_TEMPLATE_VARIABLES);
const PLACEHOLDER_PATTERN = /\{\{\s*([^{}]*?)\s*\}\}/g;

export interface NotificationTemplateContent {
  subject: string;
  bodyText: string;
  bodyHtml?: string | null;
}

export interface RenderedNotificationTemplate {
  subject: string;
  text: string;
  html: string;
}

export const DEFAULT_TEMPLATE_LOCALES: readonly NotificationLocale[] = [
  "es",
  "en",
];

type DefaultTemplateMap = Record<
  string,
  Record<NotificationLocale, NotificationTemplateContent>
>;

const DETAILS_ES = [
  "Referencia: {{reference}}",
  "Servicio: {{serviceName}}",
  "Profesional: {{staffName}}",
  "Fecha: {{date}}",
  "Hora: {{time}}",
  "Duración: {{duration}} min",
  "Precio: {{price}}",
].join("\n");

const DETAILS_EN = [
  "Reference: {{reference}}",
  "Service: {{serviceName}}",
  "Professional: {{staffName}}",
  "Date: {{date}}",
  "Time: {{time}}",
  "Duration: {{duration}} min",
  "Price: {{price}}",
].join("\n");

export const DEFAULT_NOTIFICATION_TEMPLATES: DefaultTemplateMap = {
  booking_created: {
    es: {
      subject: "Reserva recibida · {{reference}}",
      bodyText: [
        "Hola {{customerName}}:",
        "",
        "Hemos recibido tu solicitud de cita. El negocio la revisará y te confirmará.",
        "",
        DETAILS_ES,
        "",
        "Dirección: {{address}}",
        "Teléfono: {{phone}}",
        "Correo: {{email}}",
        "",
        "Guarda esta referencia para consultar o gestionar tu cita.",
        "Gracias por elegir {{businessName}}.",
      ].join("\n"),
      bodyHtml: null,
    },
    en: {
      subject: "Booking received · {{reference}}",
      bodyText: [
        "Hi {{customerName}}:",
        "",
        "We have received your appointment request. The business will review it and confirm shortly.",
        "",
        DETAILS_EN,
        "",
        "Address: {{address}}",
        "Phone: {{phone}}",
        "Email: {{email}}",
        "",
        "Keep this reference to check or manage your appointment.",
        "Thank you for choosing {{businessName}}.",
      ].join("\n"),
      bodyHtml: null,
    },
  },
  booking_confirmed: {
    es: {
      subject: "Reserva confirmada · {{reference}}",
      bodyText: [
        "Hola {{customerName}}:",
        "",
        "El negocio ha confirmado tu reserva. Te esperamos.",
        "",
        DETAILS_ES,
        "",
        "Dirección: {{address}}",
        "Teléfono: {{phone}}",
        "Correo: {{email}}",
        "",
        "Guarda esta referencia para consultar o gestionar tu cita.",
        "Gracias por elegir {{businessName}}.",
      ].join("\n"),
      bodyHtml: null,
    },
    en: {
      subject: "Booking confirmed · {{reference}}",
      bodyText: [
        "Hi {{customerName}}:",
        "",
        "The business has confirmed your booking. We look forward to seeing you.",
        "",
        DETAILS_EN,
        "",
        "Address: {{address}}",
        "Phone: {{phone}}",
        "Email: {{email}}",
        "",
        "Keep this reference to check or manage your appointment.",
        "Thank you for choosing {{businessName}}.",
      ].join("\n"),
      bodyHtml: null,
    },
  },
  booking_modified: {
    es: {
      subject: "Reserva modificada · {{reference}}",
      bodyText: [
        "Hola {{customerName}}:",
        "",
        "Tu reserva ha sido modificada con estos nuevos datos.",
        "",
        DETAILS_ES,
        "",
        "Dirección: {{address}}",
        "Teléfono: {{phone}}",
        "Correo: {{email}}",
        "",
        "Guarda esta referencia para consultar o gestionar tu cita.",
        "Gracias por elegir {{businessName}}.",
      ].join("\n"),
      bodyHtml: null,
    },
    en: {
      subject: "Booking modified · {{reference}}",
      bodyText: [
        "Hi {{customerName}}:",
        "",
        "Your booking has been modified with the following details.",
        "",
        DETAILS_EN,
        "",
        "Address: {{address}}",
        "Phone: {{phone}}",
        "Email: {{email}}",
        "",
        "Keep this reference to check or manage your appointment.",
        "Thank you for choosing {{businessName}}.",
      ].join("\n"),
      bodyHtml: null,
    },
  },
  booking_cancelled: {
    es: {
      subject: "Reserva cancelada · {{reference}}",
      bodyText: [
        "Hola {{customerName}}:",
        "",
        "Tu reserva ha sido cancelada.",
        "",
        DETAILS_ES,
        "",
        "Motivo: {{reason}}",
        "",
        "Teléfono: {{phone}}",
        "Correo: {{email}}",
        "",
        "Guarda esta referencia para consultar o gestionar tu cita.",
        "Gracias por elegir {{businessName}}.",
      ].join("\n"),
      bodyHtml: null,
    },
    en: {
      subject: "Booking cancelled · {{reference}}",
      bodyText: [
        "Hi {{customerName}}:",
        "",
        "Your booking has been cancelled.",
        "",
        DETAILS_EN,
        "",
        "Reason: {{reason}}",
        "",
        "Phone: {{phone}}",
        "Email: {{email}}",
        "",
        "Keep this reference to check or manage your appointment.",
        "Thank you for choosing {{businessName}}.",
      ].join("\n"),
      bodyHtml: null,
    },
  },
  booking_reminder: {
    es: {
      subject: "Recordatorio de cita · {{reference}}",
      bodyText: [
        "Hola {{customerName}}:",
        "",
        "Tu cita está a punto de empezar. Te esperamos hoy a las {{startTime}}.",
        "",
        DETAILS_ES,
        "",
        "Dirección: {{address}}",
        "Teléfono: {{phone}}",
        "Correo: {{email}}",
        "",
        "Si necesitas cambiar o cancelar tu cita, contacta con el negocio.",
      ].join("\n"),
      bodyHtml: null,
    },
    en: {
      subject: "Appointment reminder · {{reference}}",
      bodyText: [
        "Hi {{customerName}}:",
        "",
        "Your appointment is about to start. We look forward to seeing you today at {{startTime}}.",
        "",
        DETAILS_EN,
        "",
        "Address: {{address}}",
        "Phone: {{phone}}",
        "Email: {{email}}",
        "",
        "If you need to change or cancel your appointment, please contact the business.",
      ].join("\n"),
      bodyHtml: null,
    },
  },
};

export function getDefaultNotificationTemplate(
  key: string,
  locale: string | null | undefined,
): NotificationTemplateContent | null {
  const normalized = normalizeNotificationLocale(locale);
  const entry = DEFAULT_NOTIFICATION_TEMPLATES[key];
  if (!entry) return null;
  return (
    entry[normalized] ??
    entry[DEFAULT_NOTIFICATION_LOCALE] ??
    null
  );
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function normalizeVariableValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value.slice(0, 2000);
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (value instanceof Date) return value.toISOString();
  return "";
}

export function validateTemplatePlaceholders(
  content: string,
  label = "Plantilla",
): void {
  const found = [...content.matchAll(PLACEHOLDER_PATTERN)];
  for (const match of found) {
    const rawName = (match[1] ?? "").trim();
    if (!rawName || !ALLOWED_VARIABLES_SET.has(rawName)) {
      throw new NotificationTemplateError(
        `${label}: variable no permitida «${rawName || "(vacía)"}».`,
      );
    }
  }
  const leftover = content.replace(PLACEHOLDER_PATTERN, "");
  if (leftover.includes("{{") || leftover.includes("}}")) {
    throw new NotificationTemplateError(
      `${label}: placeholder con formato no válido.`,
    );
  }
}

function interpolatePlain(
  content: string,
  variables: NotificationTemplateVariables,
): string {
  validateTemplatePlaceholders(content);
  return content.replace(PLACEHOLDER_PATTERN, (_match, rawName: string) => {
    const name = rawName.trim();
    return normalizeVariableValue(variables[name])
      .replace(/\r?\n/g, " ")
      .replace(/\s+/g, " ");
  });
}

function interpolateHtml(
  content: string,
  variables: NotificationTemplateVariables,
): string {
  validateTemplatePlaceholders(content);
  return content.replace(PLACEHOLDER_PATTERN, (_match, rawName: string) => {
    const name = rawName.trim();
    const value = normalizeVariableValue(variables[name]);
    return escapeHtml(value).replace(/\r?\n/g, "<br>");
  });
}

function textToHtmlParagraphs(text: string): string {
  const normalized = text.replace(/\r\n?/g, "\n").trim();
  if (!normalized) return "";
  return normalized
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter((block) => block.length > 0)
    .map(
      (block) =>
        `<p>${escapeHtml(block).replace(/\n/g, "<br>")}</p>`,
    )
    .join("");
}

/**
 * Renderiza una plantilla con allowlist estricta. Acepta:
 * - `(contenido, variables)` para renderizar un contenido ya cargado.
 * - `(key, locale, variables)` para usar la plantilla por defecto del código.
 *
 * Las variables no permitidas lanzan `NotificationTemplateError`, nunca se
 * sustituyen ni se dejan pasar a HTML sin escapar. Las variables se escapan en
 * HTML y los saltos de línea del texto se convierten en párrafos al generar el
 * HTML por defecto.
 */
export function renderNotificationTemplate(
  template:
    | NotificationTemplateContent
    | string
    | { key: string; locale?: string | null; subject?: string; bodyText?: string; bodyHtml?: string | null },
  variablesOrLocale?: NotificationTemplateVariables | string,
  maybeVariables?: NotificationTemplateVariables,
): RenderedNotificationTemplate {
  let templateContent: NotificationTemplateContent;
  let variables: NotificationTemplateVariables;

  if (typeof template === "string") {
    const locale =
      typeof variablesOrLocale === "string"
        ? variablesOrLocale
        : DEFAULT_NOTIFICATION_LOCALE;
    const content = getDefaultNotificationTemplate(template, locale);
    if (!content) {
      throw new NotificationTemplateError(
        `No existe la plantilla «${template}».`,
      );
    }
    templateContent = content;
    variables =
      typeof variablesOrLocale === "string"
        ? maybeVariables ?? {}
        : variablesOrLocale ?? {};
  } else if (
    typeof template === "object" &&
    template !== null &&
    "key" in template &&
    template.subject === undefined &&
    template.bodyText === undefined
  ) {
    const entry = template as {
      key: string;
      locale?: string | null;
      subject?: string;
      bodyText?: string;
      bodyHtml?: string | null;
    };
    const content =
      entry.subject !== undefined && entry.bodyText !== undefined
        ? {
            subject: entry.subject,
            bodyText: entry.bodyText,
            bodyHtml: entry.bodyHtml ?? null,
          }
        : getDefaultNotificationTemplate(entry.key, entry.locale);
    if (!content) {
      throw new NotificationTemplateError(
        `No existe la plantilla «${entry.key}».`,
      );
    }
    templateContent = content;
    variables =
      typeof variablesOrLocale === "string"
        ? maybeVariables ?? {}
        : variablesOrLocale ?? {};
  } else {
    templateContent = template as NotificationTemplateContent;
    variables = variablesOrLocale as NotificationTemplateVariables ?? {};
  }

  validateTemplatePlaceholders(templateContent.subject, "Asunto");
  validateTemplatePlaceholders(templateContent.bodyText, "Cuerpo");

  const subject = interpolatePlain(templateContent.subject, variables).trim();
  const text = templateContent.bodyText.replace(
    PLACEHOLDER_PATTERN,
    (_match, rawName: string) => {
      const name = rawName.trim();
      return normalizeVariableValue(variables[name]);
    },
  );
  const html =
    templateContent.bodyHtml && templateContent.bodyHtml.trim().length > 0
      ? interpolateHtml(templateContent.bodyHtml, variables)
      : textToHtmlParagraphs(text);

  return { subject, text, html };
}

export interface StoredTemplateContent extends NotificationTemplateContent {
  key: string;
  locale: NotificationLocale;
  channel: NotificationChannel;
  version: number;
  source: "database" | "default";
  id?: string;
  active?: boolean;
}

export async function getNotificationTemplate(
  key: string,
  locale: string | null | undefined,
  channel: NotificationChannel = "email",
  db: DbClient = prisma,
): Promise<StoredTemplateContent> {
  const normalized = normalizeNotificationLocale(locale);
  const row = await db.notificationTemplate.findUnique({
    where: {
      key_locale_channel: { key, locale: normalized, channel },
    },
    select: {
      id: true,
      key: true,
      locale: true,
      channel: true,
      subject: true,
      bodyText: true,
      bodyHtml: true,
      version: true,
      active: true,
    },
  });
  if (row && row.active) {
    return {
      id: row.id,
      key: row.key,
      locale: normalizeNotificationLocale(row.locale),
      channel: row.channel,
      subject: row.subject,
      bodyText: row.bodyText,
      bodyHtml: row.bodyHtml,
      version: row.version,
      active: row.active,
      source: "database",
    };
  }
  const fallback = getDefaultNotificationTemplate(key, normalized);
  if (!fallback) {
    throw new NotificationTemplateError(
      `No existe la plantilla «${key}» para el idioma «${normalized}».`,
    );
  }
  return {
    key,
    locale: normalized,
    channel,
    subject: fallback.subject,
    bodyText: fallback.bodyText,
    bodyHtml: fallback.bodyHtml ?? null,
    version: 0,
    source: "default",
  };
}

async function ensureTemplateRow(
  db: DbClient,
  input: {
    key: string;
    locale: NotificationLocale;
    channel: NotificationChannel;
    content: NotificationTemplateContent;
  },
): Promise<"created" | "existing"> {
  const existing = await db.notificationTemplate.findUnique({
    where: {
      key_locale_channel: {
        key: input.key,
        locale: input.locale,
        channel: input.channel,
      },
    },
    select: { id: true, version: true },
  });
  if (existing) {
    const versionExists = await db.notificationTemplateVersion.findUnique({
      where: {
        templateKey_locale_channel_version: {
          templateKey: input.key,
          locale: input.locale,
          channel: input.channel,
          version: existing.version,
        },
      },
      select: { id: true },
    });
    if (!versionExists) {
      await db.notificationTemplateVersion.create({
        data: {
          templateKey: input.key,
          locale: input.locale,
          channel: input.channel,
          version: existing.version,
          subject: input.content.subject,
          bodyText: input.content.bodyText,
          bodyHtml: input.content.bodyHtml ?? null,
        },
      });
    }
    return "existing";
  }
  try {
    await db.notificationTemplate.create({
      data: {
        key: input.key,
        locale: input.locale,
        channel: input.channel,
        subject: input.content.subject,
        bodyText: input.content.bodyText,
        bodyHtml: input.content.bodyHtml ?? null,
        version: 1,
        active: true,
      },
    });
  } catch (error) {
    if ((error as { code?: string }).code === "P2002") {
      return "existing";
    }
    throw error;
  }
  try {
    await db.notificationTemplateVersion.create({
      data: {
        templateKey: input.key,
        locale: input.locale,
        channel: input.channel,
        version: 1,
        subject: input.content.subject,
        bodyText: input.content.bodyText,
        bodyHtml: input.content.bodyHtml ?? null,
      },
    });
  } catch (error) {
    if ((error as { code?: string }).code !== "P2002") {
      throw error;
    }
  }
  return "created";
}

/** Seed idempotente de plantillas por defecto ES/EN para todos los kinds. */
export async function ensureDefaultTemplates(
  db: DbClient = prisma,
): Promise<{ created: number; existing: number }> {
  let created = 0;
  let existing = 0;
  for (const [key, byLocale] of Object.entries(DEFAULT_NOTIFICATION_TEMPLATES)) {
    for (const locale of DEFAULT_TEMPLATE_LOCALES) {
      const content = byLocale[locale];
      if (!content) continue;
      const result = await ensureTemplateRow(db, {
        key,
        locale,
        channel: "email",
        content,
      });
      if (result === "created") created += 1;
      else existing += 1;
    }
  }
  return { created, existing };
}

export interface ListNotificationTemplatesInput {
  actorUserId?: string | null;
  key?: string;
  templateKey?: string;
  locale?: string;
  channel?: NotificationChannel;
  includeInactive?: boolean;
  includeVersions?: boolean;
}

export async function listNotificationTemplates(
  inputOrActorId: ListNotificationTemplatesInput | string = {},
  db: DbClient = prisma,
): Promise<
  Array<
    NotificationTemplate & {
      versions?: NotificationTemplateVersion[];
    }
  >
> {
  const input: ListNotificationTemplatesInput =
    typeof inputOrActorId === "string"
      ? { actorUserId: inputOrActorId }
      : inputOrActorId;
  if (input.actorUserId) {
    await requireNotificationAnyPermission(db, input.actorUserId, [
      "notification.view",
      "notification.manage",
    ]);
  }
  const key = input.key ?? input.templateKey;
  return db.notificationTemplate.findMany({
    where: {
      ...(key ? { key } : {}),
      ...(input.locale
        ? { locale: normalizeNotificationLocale(input.locale) }
        : {}),
      ...(input.channel ? { channel: input.channel } : {}),
      ...(input.includeInactive ? {} : { active: true }),
    },
    orderBy: [{ key: "asc" }, { locale: "asc" }, { channel: "asc" }],
    ...(input.includeVersions
      ? {
          include: {
            versions: { orderBy: { version: "desc" } },
          },
        }
      : {}),
  });
}

export async function listNotificationTemplateVersions(input: {
  actorUserId?: string | null;
  key?: string;
  templateKey?: string;
  locale: string;
  channel?: NotificationChannel;
}): Promise<NotificationTemplateVersion[]> {
  if (input.actorUserId) {
    await requireNotificationAnyPermission(prisma, input.actorUserId, [
      "notification.view",
      "notification.manage",
    ]);
  }
  const key = input.key ?? input.templateKey;
  if (!key) throw new NotificationTemplateError("Falta la plantilla.");
  return prisma.notificationTemplateVersion.findMany({
    where: {
      templateKey: key,
      locale: normalizeNotificationLocale(input.locale),
      channel: input.channel ?? "email",
    },
    orderBy: { version: "desc" },
  });
}

export interface SaveNotificationTemplateInput {
  actorUserId: string;
  key?: string;
  templateKey?: string;
  locale: string;
  channel?: NotificationChannel;
  subject: string;
  bodyText?: string;
  text?: string;
  bodyHtml?: string | null;
  html?: string | null;
  reason?: string | null;
}

interface PersistTemplateInput {
  actorUserId: string;
  key: string;
  locale: NotificationLocale;
  channel: NotificationChannel;
  subject: string;
  bodyText: string;
  bodyHtml: string | null;
  reason?: string | null;
  eventType: string;
}

function validateSaveInput(input: {
  key: string;
  locale: NotificationLocale;
  subject: string;
  bodyText: string;
  bodyHtml: string | null;
}) {
  const key = input.key.trim();
  if (!/^[a-z][a-z0-9_]{1,60}$/.test(key)) {
    throw new NotificationTemplateError("La clave de plantilla no es válida.");
  }
  const subject = input.subject.trim();
  if (!subject || subject.length > 300 || /[\r\n]/.test(subject)) {
    throw new NotificationTemplateError(
      "El asunto es obligatorio, de una línea y máximo 300 caracteres.",
    );
  }
  const bodyText = input.bodyText.trim();
  if (!bodyText || bodyText.length > 20_000) {
    throw new NotificationTemplateError(
      "El texto de la plantilla es obligatorio y máximo 20000 caracteres.",
    );
  }
  if (input.bodyHtml && input.bodyHtml.length > 50_000) {
    throw new NotificationTemplateError(
      "El HTML de la plantilla no puede superar 50000 caracteres.",
    );
  }
  validateTemplatePlaceholders(subject, "Asunto");
  validateTemplatePlaceholders(bodyText, "Texto");
  if (input.bodyHtml) validateTemplatePlaceholders(input.bodyHtml, "HTML");
  return { key, subject, bodyText, bodyHtml: input.bodyHtml };
}

async function persistTemplateVersion(
  tx: Prisma.TransactionClient,
  input: PersistTemplateInput,
): Promise<NotificationTemplate> {
  const authorization = await requireNotificationPermission(
    tx,
    input.actorUserId,
    "notification.manage",
  );
  const validated = validateSaveInput(input);
  // Bloquea por clave lógica para que dos guardados concurrentes no colisionen
  // al calcular la siguiente versión aunque la plantilla aún no exista.
  const lockKey = `${validated.key}:${input.locale}:${input.channel}`;
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))::text AS locked`;

  const existing = await tx.notificationTemplate.findUnique({
    where: {
      key_locale_channel: {
        key: validated.key,
        locale: input.locale,
        channel: input.channel,
      },
    },
    select: { id: true, version: true },
  });
  const nextVersion = (existing?.version ?? 0) + 1;
  const data = {
    subject: validated.subject,
    bodyText: validated.bodyText,
    bodyHtml: validated.bodyHtml,
    version: nextVersion,
    active: true,
    updatedByUserId: input.actorUserId,
  };
  const template = existing
    ? await tx.notificationTemplate.update({
        where: { id: existing.id },
        data,
      })
    : await tx.notificationTemplate.create({
        data: {
          key: validated.key,
          locale: input.locale,
          channel: input.channel,
          subject: validated.subject,
          bodyText: validated.bodyText,
          bodyHtml: validated.bodyHtml,
          version: nextVersion,
          active: true,
          updatedByUserId: input.actorUserId,
        },
      });
  await tx.notificationTemplateVersion.create({
    data: {
      templateKey: validated.key,
      locale: input.locale,
      channel: input.channel,
      version: nextVersion,
      subject: validated.subject,
      bodyText: validated.bodyText,
      bodyHtml: validated.bodyHtml,
      createdByUserId: input.actorUserId,
    },
  });
  await writeAuditEvent(tx, {
    eventType: input.eventType,
    entityType: "NotificationTemplate",
    entityId: template.id,
    actor: await resolveAuditActor(tx, {
      actorUserId: input.actorUserId,
      actorRole: authorization.role,
      channel: "panel",
    }),
    reason: input.reason ?? "Plantilla de notificación guardada",
    oldValues: {
      templateKey: validated.key,
      locale: input.locale,
      channel: input.channel,
      version: existing?.version ?? 0,
    },
    newValues: {
      templateKey: validated.key,
      locale: input.locale,
      channel: input.channel,
      version: nextVersion,
      changedFields: ["subject", "bodyText", "bodyHtml"],
    },
    customerVisible: false,
  });
  return template;
}

export async function saveNotificationTemplate(
  input: SaveNotificationTemplateInput,
): Promise<NotificationTemplate> {
  const key = (input.key ?? input.templateKey ?? "").trim();
  const locale = normalizeNotificationLocale(input.locale);
  const bodyText = input.bodyText ?? input.text ?? "";
  const bodyHtml = input.bodyHtml ?? input.html ?? null;
  return prisma.$transaction((tx) =>
    persistTemplateVersion(tx, {
      actorUserId: input.actorUserId,
      key,
      locale,
      channel: input.channel ?? "email",
      subject: input.subject,
      bodyText,
      bodyHtml,
      reason: input.reason,
      eventType: AUDIT_EVENT_TYPES.notificationTemplateUpdated,
    }),
  );
}

export interface RestoreNotificationTemplateInput {
  actorUserId: string;
  key?: string;
  templateKey?: string;
  locale: string;
  channel?: NotificationChannel;
  version?: number | string | "default" | null;
  restoreDefault?: boolean;
  reason?: string | null;
}

export async function restoreNotificationTemplate(
  input: RestoreNotificationTemplateInput,
): Promise<NotificationTemplate> {
  const key = (input.key ?? input.templateKey ?? "").trim();
  const locale = normalizeNotificationLocale(input.locale);
  const channel = input.channel ?? "email";
  const wantsDefault =
    input.restoreDefault === true ||
    input.version === undefined ||
    input.version === null ||
    input.version === "default";
  let source: NotificationTemplateContent | null = null;
  let restoredFromVersion = 0;
  if (wantsDefault) {
    source = getDefaultNotificationTemplate(key, locale);
    if (!source) {
      throw new NotificationTemplateError(
        `No hay plantilla por defecto para «${key}» (${locale}).`,
      );
    }
  } else {
    const versionNumber = Number(input.version);
    if (!Number.isInteger(versionNumber) || versionNumber < 1) {
      throw new NotificationTemplateError("La versión a restaurar no es válida.");
    }
    const versionRow = await prisma.notificationTemplateVersion.findUnique({
      where: {
        templateKey_locale_channel_version: {
          templateKey: key,
          locale,
          channel,
          version: versionNumber,
        },
      },
    });
    if (!versionRow) {
      throw new NotificationTemplateError(
        "La versión indicada no existe para esa plantilla.",
      );
    }
    source = {
      subject: versionRow.subject,
      bodyText: versionRow.bodyText,
      bodyHtml: versionRow.bodyHtml,
    };
    restoredFromVersion = versionRow.version;
  }
  return prisma.$transaction((tx) =>
    persistTemplateVersion(tx, {
      actorUserId: input.actorUserId,
      key,
      locale,
      channel,
      subject: source.subject,
      bodyText: source.bodyText,
      bodyHtml: source.bodyHtml ?? null,
      reason:
        input.reason ??
        (wantsDefault
          ? `Restauración a plantilla por defecto (${locale})`
          : `Restauración a versión ${restoredFromVersion}`),
      eventType: AUDIT_EVENT_TYPES.notificationTemplateRestored,
    }),
  );
}

export interface PreviewNotificationTemplateInput {
  actorUserId?: string | null;
  key?: string;
  templateKey?: string;
  locale?: string;
  channel?: NotificationChannel;
  subject?: string;
  bodyText?: string;
  text?: string;
  bodyHtml?: string | null;
  html?: string | null;
  variables?: Record<string, unknown>;
  sampleVariables?: Record<string, unknown>;
  db?: DbClient;
}

function sampleVariablesFor(locale: NotificationLocale): NotificationTemplateVariables {
  if (locale === "en") {
    return {
      customerName: "Sample Customer",
      serviceName: "Haircut",
      staffName: "Alex Smith",
      businessName: "My Business",
      date: "Monday, January 1, 2027",
      time: "10:00–10:30",
      startTime: "10:00",
      reference: "RES-123456",
      price: "€25.00",
      duration: "30",
      reason: "Example reason",
      address: "1 Example Street",
      phone: "+34 600 000 000",
      email: "hello@example.test",
      url: "https://example.test",
    };
  }
  return {
    customerName: "Cliente de ejemplo",
    serviceName: "Corte de pelo",
    staffName: "Ana García",
    businessName: "Mi negocio",
    date: "lunes, 1 de enero de 2027",
    time: "10:00–10:30",
    startTime: "10:00",
    reference: "RES-123456",
    price: "25,00 €",
    duration: "30",
    reason: "Motivo de ejemplo",
    address: "Calle Ejemplo 1",
    phone: "+34 600 000 000",
    email: "hola@example.test",
    url: "https://example.test",
  };
}

export async function previewNotificationTemplate(
  input: PreviewNotificationTemplateInput,
): Promise<
  RenderedNotificationTemplate & {
    locale: NotificationLocale;
    key: string | null;
    source: "draft" | "database" | "default";
  }
> {
  const db = input.db ?? prisma;
  if (input.actorUserId) {
    await requireNotificationAnyPermission(db, input.actorUserId, [
      "notification.view",
      "notification.manage",
    ]);
  }
  const locale = normalizeNotificationLocale(input.locale);
  const key = input.key ?? input.templateKey ?? null;
  const bodyText = input.bodyText ?? input.text;
  let content: NotificationTemplateContent;
  let source: "draft" | "database" | "default";
  if (input.subject !== undefined && bodyText !== undefined) {
    content = {
      subject: input.subject,
      bodyText,
      bodyHtml: input.bodyHtml ?? input.html ?? null,
    };
    source = "draft";
  } else {
    if (!key) {
      throw new NotificationTemplateError(
        "Indica la plantilla o el contenido a previsualizar.",
      );
    }
    const stored = await getNotificationTemplate(
      key,
      locale,
      input.channel ?? "email",
      db,
    );
    content = {
      subject: stored.subject,
      bodyText: stored.bodyText,
      bodyHtml: stored.bodyHtml ?? null,
    };
    source = stored.source;
  }
  validateSaveInput({
    key: key ?? "preview",
    locale,
    subject: content.subject,
    bodyText: content.bodyText,
    bodyHtml: content.bodyHtml ?? null,
  });
  const variables: NotificationTemplateVariables = {
    ...sampleVariablesFor(locale),
    ...(input.sampleVariables ?? {}),
    ...(input.variables ?? {}),
  };
  const rendered = renderNotificationTemplate(content, variables);
  return {
    ...rendered,
    locale,
    key,
    source,
  };
}
