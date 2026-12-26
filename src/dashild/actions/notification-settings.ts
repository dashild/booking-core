import type { ActionHandler, CurrentUser } from "@dashild/core";
import type {
  NotificationChannel,
  NotificationPreferenceCategory,
  NotificationReminderScope,
  PrismaClient,
} from "@prisma/client";

import {
  createNotificationReminderRule,
  deleteNotificationReminderRule,
  updateNotificationReminderRule,
} from "../../domain/notification-reminders";
import {
  previewNotificationTemplate,
  restoreNotificationTemplate,
  saveNotificationTemplate,
} from "../../domain/notification-templates";
import { updateCustomerNotificationPreferences } from "../../domain/notification-preferences";
import { PermissionDeniedError } from "../../domain/rbac";
import {
  dismissInternalNotification,
  markAllRead,
  markInternalNotificationRead,
} from "../../lib/notification-internal";

function text(value: unknown, fallback = ""): string {
  return typeof value === "string" ? value : fallback;
}

function booleanValue(value: unknown): boolean | undefined {
  if (typeof value === "boolean") return value;
  if (value === "true" || value === "1" || value === "on") return true;
  if (value === "false" || value === "0" || value === "off") return false;
  return undefined;
}

function errorResult(error: unknown) {
  if (error instanceof PermissionDeniedError) {
    return { ok: false, message: error.message };
  }
  const message = error instanceof Error ? error.message : "No se pudo completar la acción.";
  return { ok: false, message };
}

async function templateIdentity(
  db: unknown,
  id: string | undefined,
  values: Record<string, unknown> | undefined,
) {
  const key = text(values?.templateKey, text(values?.key));
  const locale = text(values?.locale, "es");
  const channel = text(values?.channel, "email") as NotificationChannel;
  if (key) return { key, locale, channel };
  if (!id) return null;
  const row = await (db as PrismaClient).notificationTemplate.findUnique({
    where: { id },
    select: { key: true, locale: true, channel: true },
  });
  return row;
}

export const notificationSettingsActions: Record<
  string,
  ActionHandler<CurrentUser>
> = {
  saveNotificationTemplate: async ({ id, values, user }) => {
    try {
      const key = text(values?.templateKey, text(values?.key));
      const locale = text(values?.locale, "es");
      const channel = text(values?.channel, "email") as NotificationChannel;
      if (!key) return { ok: false, message: "Indica la plantilla a guardar." };
      const saved = await saveNotificationTemplate({
        actorUserId: user.id,
        key,
        locale,
        channel: channel === "in_app" ? "in_app" : "email",
        subject: text(values?.subject),
        bodyText: text(values?.bodyText, text(values?.text)),
        bodyHtml:
          typeof values?.bodyHtml === "string"
            ? values.bodyHtml
            : typeof values?.html === "string"
              ? values.html
              : null,
        reason: text(values?.reason) || undefined,
      });
      void id;
      return { ok: true, message: `Plantilla guardada (v${saved.version}).` };
    } catch (error) {
      return errorResult(error);
    }
  },

  previewNotificationTemplate: async ({ values, user }) => {
    try {
      const preview = await previewNotificationTemplate({
        actorUserId: user.id,
        key: text(values?.templateKey, text(values?.key)) || undefined,
        locale: text(values?.locale, "es"),
        channel:
          text(values?.channel, "email") === "in_app" ? "in_app" : "email",
        ...(typeof values?.subject === "string"
          ? { subject: values.subject }
          : {}),
        ...(typeof values?.bodyText === "string"
          ? { bodyText: values.bodyText }
          : typeof values?.text === "string"
            ? { bodyText: values.text }
            : {}),
        ...(typeof values?.bodyHtml === "string"
          ? { bodyHtml: values.bodyHtml }
          : {}),
      });
      return {
        ok: true,
        message: preview.subject,
        data: { subject: preview.subject, text: preview.text, html: preview.html },
      };
    } catch (error) {
      return errorResult(error);
    }
  },

  restoreNotificationTemplate: async ({ db, id, values, user }) => {
    try {
      const identity = await templateIdentity(db, id, values);
      if (!identity) {
        return { ok: false, message: "Plantilla no encontrada." };
      }
      const rawVersion = values?.version;
      const restoreDefault =
        booleanValue(values?.restoreDefault) === true ||
        rawVersion === "default" ||
        rawVersion === undefined ||
        rawVersion === null ||
        rawVersion === "";
      const version = restoreDefault
        ? undefined
        : Number(rawVersion);
      const restored = await restoreNotificationTemplate({
        actorUserId: user.id,
        key: identity.key,
        locale: identity.locale,
        channel: identity.channel,
        restoreDefault,
        ...(version !== undefined ? { version } : {}),
        reason: text(values?.reason) || undefined,
      });
      return {
        ok: true,
        message: `Plantilla restaurada (v${restored.version}).`,
      };
    } catch (error) {
      return errorResult(error);
    }
  },

  createNotificationReminderRule: async ({ values, user }) => {
    try {
      const scope =
        text(values?.scope, "business") === "service" ? "service" : "business";
      const created = await createNotificationReminderRule({
        actorUserId: user.id,
        scope: scope as NotificationReminderScope,
        serviceId: scope === "service" ? text(values?.serviceId) : null,
        offsetMinutes: Number(values?.offsetMinutes),
        enabled: booleanValue(values?.enabled) ?? true,
        essential: booleanValue(values?.essential) ?? false,
        reason: text(values?.reason) || undefined,
      });
      return {
        ok: true,
        message: `Regla creada (${created.offsetMinutes} min antes).`,
      };
    } catch (error) {
      return errorResult(error);
    }
  },

  updateNotificationReminderRule: async ({ id, values, user }) => {
    if (!id) return { ok: false, message: "Regla no válida." };
    try {
      const updated = await updateNotificationReminderRule({
        actorUserId: user.id,
        id,
        ...(values?.offsetMinutes !== undefined
          ? { offsetMinutes: Number(values.offsetMinutes) }
          : {}),
        ...(booleanValue(values?.enabled) !== undefined
          ? { enabled: booleanValue(values?.enabled) }
          : {}),
        ...(booleanValue(values?.essential) !== undefined
          ? { essential: booleanValue(values?.essential) }
          : {}),
        ...(typeof values?.reason === "string" ? { reason: values.reason } : {}),
      });
      return {
        ok: true,
        message: `Regla actualizada (${updated.offsetMinutes} min antes).`,
      };
    } catch (error) {
      return errorResult(error);
    }
  },

  deleteNotificationReminderRule: async ({ id, values, user }) => {
    if (!id) return { ok: false, message: "Regla no válida." };
    try {
      await deleteNotificationReminderRule({
        actorUserId: user.id,
        id,
        reason: text(values?.reason) || undefined,
      });
      return { ok: true, message: "Regla eliminada." };
    } catch (error) {
      return errorResult(error);
    }
  },

  updateCustomerNotificationPreferences: async ({ id, values, user }) => {
    if (!id) return { ok: false, message: "Cliente no válido." };
    try {
      const rawChanges = Array.isArray(values?.changes)
        ? values.changes
        : Array.isArray(values?.preferences)
          ? values.preferences
          : values?.category && values?.channel
            ? [
                {
                  category: values.category,
                  channel: values.channel,
                  enabled: booleanValue(values.enabled) ?? false,
                },
              ]
            : [];
      const changes = rawChanges.map((entry) => {
        const item = entry as Record<string, unknown>;
        return {
          category: text(item.category) as NotificationPreferenceCategory,
          channel: text(item.channel) as NotificationChannel,
          enabled: booleanValue(item.enabled) ?? false,
        };
      });
      const saved = await updateCustomerNotificationPreferences({
        customerId: id,
        actorUserId: user.id,
        changes,
        reason: text(values?.reason) || undefined,
      });
      return {
        ok: true,
        message: `${saved.length} preferencia(s) actualizada(s).`,
      };
    } catch (error) {
      return errorResult(error);
    }
  },

  markInternalNotificationRead: async ({ db, id, user }) => {
    if (!id) return { ok: false, message: "Notificación no válida." };
    try {
      const ok = await markInternalNotificationRead({
        id,
        userId: user.id,
        actorUserId: user.id,
      });
      void db;
      return ok
        ? { ok: true, message: "Notificación marcada como leída." }
        : { ok: false, message: "Notificación no encontrada." };
    } catch (error) {
      return errorResult(error);
    }
  },

  dismissInternalNotification: async ({ id, user }) => {
    if (!id) return { ok: false, message: "Notificación no válida." };
    try {
      const ok = await dismissInternalNotification({
        id,
        userId: user.id,
      });
      return ok
        ? { ok: true, message: "Notificación descartada." }
        : { ok: false, message: "Notificación no encontrada." };
    } catch (error) {
      return errorResult(error);
    }
  },

  markAllInternalNotificationsRead: async ({ user }) => {
    try {
      const count = await markAllRead({ userId: user.id });
      return {
        ok: true,
        message: `${count} notificación(es) marcada(s) como leídas.`,
      };
    } catch (error) {
      return errorResult(error);
    }
  },
};

