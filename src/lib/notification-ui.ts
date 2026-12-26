import type {
  NotificationChannel,
  NotificationPreferenceCategory,
  NotificationReminderScope,
} from "@prisma/client";

export type NotificationFilter = "all" | "unread" | "read";

export const NOTIFICATION_FILTERS: readonly NotificationFilter[] = [
  "all",
  "unread",
  "read",
];

export function parseNotificationFilter(value: unknown): NotificationFilter {
  const normalized = typeof value === "string" ? value.trim().toLowerCase() : "";
  if (normalized === "unread" || normalized === "no-leidas") return "unread";
  if (normalized === "read" || normalized === "leidas" || normalized === "leídas") {
    return "read";
  }
  return "all";
}

export type ParseResult<T> =
  | { ok: true; value: T }
  | { ok: false; message: string };

/**
 * IDs de formulario: solo aceptamos identificadores opacos cortos. Nunca se
 * usan como filtro de autorización sin volver a comprobar el propietario.
 */
export function parseEntityId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const id = value.trim();
  if (!id || id.length > 64) return null;
  if (!/^[A-Za-z0-9_-]+$/.test(id)) return null;
  return id;
}

export function parseFormBoolean(value: unknown, fallback = false): boolean {
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return value !== 0;
  if (Array.isArray(value)) {
    return value.length > 0
      ? parseFormBoolean(value[value.length - 1], fallback)
      : fallback;
  }
  if (typeof value !== "string") return fallback;
  const normalized = value.trim().toLowerCase();
  if (["on", "true", "1", "yes", "si", "sí"].includes(normalized)) return true;
  if (["off", "false", "0", "no", ""].includes(normalized)) return false;
  return fallback;
}

export const NOTIFICATION_PREFERENCE_CATEGORIES: readonly NotificationPreferenceCategory[] =
  ["service", "security", "marketing"];

export const NOTIFICATION_PREFERENCE_CHANNELS: readonly NotificationChannel[] = [
  "email",
  "in_app",
];

export const NOTIFICATION_PREFERENCE_CATEGORY_LABELS: Record<
  NotificationPreferenceCategory,
  string
> = {
  service: "Servicio",
  security: "Seguridad",
  marketing: "Marketing",
};

export const NOTIFICATION_CHANNEL_LABELS: Record<NotificationChannel, string> = {
  email: "Correo electrónico",
  in_app: "En la aplicación",
};

export function notificationPreferenceFieldName(
  category: NotificationPreferenceCategory,
  channel: NotificationChannel,
): string {
  return `pref_${category}_${channel}`;
}

export interface ParsedPreferenceChange {
  category: NotificationPreferenceCategory;
  channel: NotificationChannel;
  enabled: boolean;
}

export function parsePreferenceChanges(
  values: Record<string, unknown>,
): ParsedPreferenceChange[] {
  const changes: ParsedPreferenceChange[] = [];
  for (const category of NOTIFICATION_PREFERENCE_CATEGORIES) {
    for (const channel of NOTIFICATION_PREFERENCE_CHANNELS) {
      const key = notificationPreferenceFieldName(category, channel);
      if (!(key in values)) continue;
      changes.push({
        category,
        channel,
        enabled: parseFormBoolean(values[key], false),
      });
    }
  }
  return changes;
}

export interface ParsedReminderRuleInput {
  scope: NotificationReminderScope;
  serviceId: string | null;
  offsetMinutes: number;
  enabled: boolean;
  essential: boolean;
  reason?: string;
}

export const MAX_REMINDER_OFFSET_MINUTES = 30 * 24 * 60;

export function parseReminderRuleForm(
  values: Record<string, unknown>,
): ParseResult<ParsedReminderRuleInput> {
  const rawScope = typeof values.scope === "string" ? values.scope.trim() : "business";
  const scope: NotificationReminderScope | null =
    rawScope === "service"
      ? "service"
      : rawScope === "business" || rawScope === ""
        ? "business"
        : null;
  if (!scope) {
    return { ok: false, message: "El ámbito de la regla no es válido." };
  }
  const rawServiceId =
    typeof values.serviceId === "string" ? values.serviceId.trim() : "";
  const serviceId = scope === "service" ? parseEntityId(rawServiceId) : null;
  if (scope === "service" && !serviceId) {
    return { ok: false, message: "Una regla de servicio necesita un servicio válido." };
  }
  const rawOffset =
    typeof values.offsetMinutes === "string"
      ? values.offsetMinutes.trim()
      : values.offsetMinutes;
  const offsetMinutes =
    typeof rawOffset === "number"
      ? rawOffset
      : typeof rawOffset === "string" && rawOffset !== ""
        ? Number(rawOffset)
        : Number.NaN;
  if (
    !Number.isInteger(offsetMinutes) ||
    offsetMinutes < 1 ||
    offsetMinutes > MAX_REMINDER_OFFSET_MINUTES
  ) {
    return {
      ok: false,
      message: `El anticipo debe ser un entero entre 1 y ${MAX_REMINDER_OFFSET_MINUTES} minutos.`,
    };
  }
  const enabled = "enabled" in values ? parseFormBoolean(values.enabled, true) : true;
  const essential =
    "essential" in values ? parseFormBoolean(values.essential, false) : false;
  const reason =
    typeof values.reason === "string" && values.reason.trim()
      ? values.reason.trim().slice(0, 500)
      : undefined;
  return {
    ok: true,
    value: {
      scope,
      serviceId,
      offsetMinutes,
      enabled,
      essential,
      ...(reason ? { reason } : {}),
    },
  };
}

export interface ParsedTemplateForm {
  key: string;
  locale: "es" | "en";
  channel: NotificationChannel;
  subject: string;
  bodyText: string;
  bodyHtml: string | null;
  reason?: string;
}

export function parseTemplateForm(
  values: Record<string, unknown>,
): ParseResult<ParsedTemplateForm> {
  const rawKey =
    typeof values.key === "string"
      ? values.key
      : typeof values.templateKey === "string"
        ? values.templateKey
        : "";
  const key = rawKey.trim();
  if (!/^[a-z][a-z0-9_]{1,60}$/.test(key)) {
    return { ok: false, message: "La clave de plantilla no es válida." };
  }
  const rawLocale = typeof values.locale === "string" ? values.locale.trim().toLowerCase() : "";
  const locale: "es" | "en" | null =
    rawLocale === "en" || rawLocale.startsWith("en-")
      ? "en"
      : rawLocale === "es" || rawLocale.startsWith("es-")
        ? "es"
        : null;
  if (!locale) {
    return { ok: false, message: "El idioma de la plantilla no es válido." };
  }
  const channel: NotificationChannel =
    values.channel === "in_app" ? "in_app" : "email";
  const subject = typeof values.subject === "string" ? values.subject : "";
  const bodyText =
    typeof values.bodyText === "string"
      ? values.bodyText
      : typeof values.text === "string"
        ? values.text
        : "";
  const rawHtml =
    typeof values.bodyHtml === "string"
      ? values.bodyHtml
      : typeof values.html === "string"
        ? values.html
        : "";
  const bodyHtml = rawHtml.trim() ? rawHtml : null;
  const reason =
    typeof values.reason === "string" && values.reason.trim()
      ? values.reason.trim().slice(0, 500)
      : undefined;
  return {
    ok: true,
    value: {
      key,
      locale,
      channel,
      subject,
      bodyText,
      bodyHtml,
      ...(reason ? { reason } : {}),
    },
  };
}

export interface ParsedRestoreTemplate {
  key: string;
  locale: "es" | "en";
  channel: NotificationChannel;
  restoreDefault: boolean;
  version?: number;
}

export function parseRestoreTemplateForm(
  values: Record<string, unknown>,
): ParseResult<ParsedRestoreTemplate> {
  const identity = parseTemplateForm({
    key: values.key ?? values.templateKey,
    locale: values.locale,
    channel: values.channel,
    subject: "restore",
    bodyText: "restore",
  });
  if (!identity.ok) return identity;
  const rawVersion = values.version;
  const restoreDefault =
    parseFormBoolean(values.restoreDefault, false) ||
    rawVersion === undefined ||
    rawVersion === null ||
    rawVersion === "" ||
    rawVersion === "default";
  if (restoreDefault) {
    return {
      ok: true,
      value: {
        key: identity.value.key,
        locale: identity.value.locale,
        channel: identity.value.channel,
        restoreDefault: true,
      },
    };
  }
  const version =
    typeof rawVersion === "number" ? rawVersion : Number(String(rawVersion));
  if (!Number.isInteger(version) || version < 1) {
    return { ok: false, message: "La versión a restaurar no es válida." };
  }
  return {
    ok: true,
    value: {
      key: identity.value.key,
      locale: identity.value.locale,
      channel: identity.value.channel,
      restoreDefault: false,
      version,
    },
  };
}

export interface NotificationTemplateLike {
  key: string;
  locale: string;
  channel: string;
}

export function groupTemplatesByKey<T extends NotificationTemplateLike>(
  templates: readonly T[],
): Array<{
  key: string;
  channel: string;
  locale: "es" | "en";
  entries: T[];
}> {
  const groups = new Map<string, { key: string; channel: string; locales: Record<"es" | "en", T[]> }>();
  for (const template of templates) {
    const identity = `${template.key}:${template.channel}`;
    let group = groups.get(identity);
    if (!group) {
      group = {
        key: template.key,
        channel: template.channel,
        locales: { es: [], en: [] },
      };
      groups.set(identity, group);
    }
    const locale = template.locale.trim().toLowerCase().startsWith("en") ? "en" : "es";
    group.locales[locale].push(template);
  }
  const result: Array<{
    key: string;
    channel: string;
    locale: "es" | "en";
    entries: T[];
  }> = [];
  for (const group of groups.values()) {
    for (const locale of ["es", "en"] as const) {
      if (group.locales[locale].length > 0) {
        result.push({
          key: group.key,
          channel: group.channel,
          locale,
          entries: group.locales[locale],
        });
      }
    }
  }
  return result.sort((left, right) =>
    left.key.localeCompare(right.key) ||
    left.channel.localeCompare(right.channel) ||
    left.locale.localeCompare(right.locale),
  );
}

export function formatNotificationDateTime(
  value: Date | string | null | undefined,
  timeZone = "Europe/Madrid",
  locale = "es-ES",
): string {
  if (!value) return "—";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  try {
    return new Intl.DateTimeFormat(locale, {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone,
    }).format(date);
  } catch {
    return date.toISOString();
  }
}
