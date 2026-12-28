"use server";

import { revalidatePath } from "next/cache";
import { getLocale, getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";

import { updateCustomerNotificationPreferences } from "../../../domain/notification-preferences";
import { translateDomainMessage } from "../../../i18n/translate-domain-error";
import {
  createNotificationReminderRule,
  deleteNotificationReminderRule,
  updateNotificationReminderRule,
} from "../../../domain/notification-reminders";
import {
  NotificationTemplateError,
  previewNotificationTemplate,
  restoreNotificationTemplate,
  saveNotificationTemplate,
} from "../../../domain/notification-templates";
import { PermissionDeniedError, requireUserPermission } from "../../../domain/rbac";
import type { NotificationActionState } from "../../../lib/notification-action-types";
import {
  canUserViewNotifications,
  dismissOwnerNotification,
  markAllOwnerNotificationsRead,
  markOwnerNotificationRead,
} from "../../../lib/notification-center";
import {
  parseEntityId,
  parsePreferenceChanges,
  parseReminderRuleForm,
  parseRestoreTemplateForm,
  parseTemplateForm,
} from "../../../lib/notification-ui";
import { prisma } from "../../../lib/prisma";
import { MfaEnrollmentRequiredError } from "../../../domain/auth-security";
import { assertMfaEnrollmentReady } from "../../../lib/auth-security";
import { getCurrentUser } from "../../../lib/session";

const PATH = "/dashboard/notificaciones";

async function requirePanelUser() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!user.permissions.includes("panel.access")) redirect("/dashboard");
  try {
    await assertMfaEnrollmentReady(user);
  } catch (error) {
    if (error instanceof MfaEnrollmentRequiredError) {
      redirect("/dashboard/seguridad?mfa=required");
    }
    throw error;
  }
  return user;
}

async function requireViewUser() {
  const user = await requirePanelUser();
  if (!(await canUserViewNotifications(user))) redirect("/dashboard");
  return user;
}

async function localizeMessage(message: string): Promise<string> {
  return translateDomainMessage(await getLocale(), message);
}

async function actionError(
  error: unknown,
  fallback: string,
  permissionMessage: string,
): Promise<NotificationActionState> {
  if (error instanceof PermissionDeniedError) {
    return {
      status: "error",
      message: (error.message && (await localizeMessage(error.message))) || permissionMessage,
    };
  }
  if (error instanceof NotificationTemplateError) {
    return { status: "error", message: await localizeMessage(error.message) };
  }
  if (error instanceof Error && !("code" in error) && error.message) {
    return { status: "error", message: await localizeMessage(error.message) };
  }
  return { status: "error", message: fallback };
}

export async function markPanelNotificationReadAction(
  formData: FormData,
): Promise<void> {
  const user = await requireViewUser();
  const id = parseEntityId(formData.get("id"));
  if (!id) return;
  try {
    await markOwnerNotificationRead({ userId: user.id }, id, user.id);
  } catch (error) {
    console.error("No se pudo marcar la notificación del panel como leída", {
      error: error instanceof Error ? error.message : String(error),
    });
  }
  revalidatePath(PATH);
  revalidatePath("/dashboard/settings");
}

export async function dismissPanelNotificationAction(
  formData: FormData,
): Promise<void> {
  const user = await requireViewUser();
  const id = parseEntityId(formData.get("id"));
  if (!id) return;
  try {
    await dismissOwnerNotification({ userId: user.id }, id);
  } catch (error) {
    console.error("No se pudo descartar la notificación del panel", {
      error: error instanceof Error ? error.message : String(error),
    });
  }
  revalidatePath(PATH);
  revalidatePath("/dashboard/settings");
}

export async function markAllPanelNotificationsReadAction(): Promise<void> {
  const user = await requireViewUser();
  try {
    await markAllOwnerNotificationsRead({ userId: user.id });
  } catch (error) {
    console.error("No se pudieron marcar las notificaciones del panel como leídas", {
      error: error instanceof Error ? error.message : String(error),
    });
  }
  revalidatePath(PATH);
  revalidatePath("/dashboard/settings");
}

export async function previewTemplateAction(
  _previous: NotificationActionState,
  formData: FormData,
): Promise<NotificationActionState> {
  const t = await getTranslations("notifications.actions");
  const user = await requirePanelUser();
  try {
    await requireUserPermission(prisma, user.id, "notification.manage");
    const parsed = parseTemplateForm(Object.fromEntries(formData));
    if (!parsed.ok) return { status: "error", message: await localizeMessage(parsed.message) };
    const preview = await previewNotificationTemplate({
      actorUserId: user.id,
      key: parsed.value.key,
      locale: parsed.value.locale,
      channel: parsed.value.channel,
      subject: parsed.value.subject,
      bodyText: parsed.value.bodyText,
      bodyHtml: parsed.value.bodyHtml,
    });
    return {
      status: "success",
      message: t("previewSuccess"),
      preview: {
        subject: preview.subject,
        text: preview.text,
        html: preview.html,
        locale: preview.locale,
        source: preview.source,
      },
    };
  } catch (error) {
    return actionError(error, t("previewFallback"), t("permissionDenied"));
  }
}

export async function saveTemplateAction(
  _previous: NotificationActionState,
  formData: FormData,
): Promise<NotificationActionState> {
  const t = await getTranslations("notifications.actions");
  const user = await requirePanelUser();
  try {
    await requireUserPermission(prisma, user.id, "notification.manage");
    const parsed = parseTemplateForm(Object.fromEntries(formData));
    if (!parsed.ok) return { status: "error", message: await localizeMessage(parsed.message) };
    const saved = await saveNotificationTemplate({
      actorUserId: user.id,
      key: parsed.value.key,
      locale: parsed.value.locale,
      channel: parsed.value.channel,
      subject: parsed.value.subject,
      bodyText: parsed.value.bodyText,
      bodyHtml: parsed.value.bodyHtml,
      ...(parsed.value.reason ? { reason: parsed.value.reason } : {}),
    });
    revalidatePath(PATH);
    revalidatePath("/dashboard/settings");
    return {
      status: "success",
      message: t("saved", { version: saved.version }),
      version: saved.version,
    };
  } catch (error) {
    return actionError(error, t("saveFallback"), t("permissionDenied"));
  }
}

export async function restoreTemplateAction(
  _previous: NotificationActionState,
  formData: FormData,
): Promise<NotificationActionState> {
  const t = await getTranslations("notifications.actions");
  const user = await requirePanelUser();
  try {
    await requireUserPermission(prisma, user.id, "notification.manage");
    const parsed = parseRestoreTemplateForm(Object.fromEntries(formData));
    if (!parsed.ok) return { status: "error", message: await localizeMessage(parsed.message) };
    const restored = await restoreNotificationTemplate({
      actorUserId: user.id,
      key: parsed.value.key,
      locale: parsed.value.locale,
      channel: parsed.value.channel,
      restoreDefault: parsed.value.restoreDefault,
      ...(parsed.value.version !== undefined ? { version: parsed.value.version } : {}),
    });
    revalidatePath(PATH);
    revalidatePath("/dashboard/settings");
    return {
      status: "success",
      message: t("restored", { version: restored.version }),
      version: restored.version,
    };
  } catch (error) {
    return actionError(error, t("restoreFallback"), t("permissionDenied"));
  }
}

export async function createReminderRuleAction(
  _previous: NotificationActionState,
  formData: FormData,
): Promise<NotificationActionState> {
  const t = await getTranslations("notifications.actions");
  const user = await requirePanelUser();
  try {
    await requireUserPermission(prisma, user.id, "notification.manage");
    const parsed = parseReminderRuleForm(Object.fromEntries(formData));
    if (!parsed.ok) return { status: "error", message: await localizeMessage(parsed.message) };
    const created = await createNotificationReminderRule({
      actorUserId: user.id,
      ...parsed.value,
    });
    revalidatePath(PATH);
    revalidatePath("/dashboard/settings");
    return {
      status: "success",
      message: t("ruleCreated", { minutes: created.offsetMinutes }),
    };
  } catch (error) {
    return actionError(error, t("createRuleFallback"), t("permissionDenied"));
  }
}

export async function updateReminderRuleAction(
  _previous: NotificationActionState,
  formData: FormData,
): Promise<NotificationActionState> {
  const t = await getTranslations("notifications.actions");
  const user = await requirePanelUser();
  try {
    await requireUserPermission(prisma, user.id, "notification.manage");
    const id = parseEntityId(formData.get("id"));
    if (!id) return { status: "error", message: t("invalidRule") };
    const parsed = parseReminderRuleForm(Object.fromEntries(formData));
    if (!parsed.ok) return { status: "error", message: await localizeMessage(parsed.message) };
    const updated = await updateNotificationReminderRule({
      actorUserId: user.id,
      id,
      ...parsed.value,
    });
    revalidatePath(PATH);
    revalidatePath("/dashboard/settings");
    return {
      status: "success",
      message: t("ruleUpdated", { minutes: updated.offsetMinutes }),
    };
  } catch (error) {
    return actionError(error, t("updateRuleFallback"), t("permissionDenied"));
  }
}

export async function deleteReminderRuleAction(
  _previous: NotificationActionState,
  formData: FormData,
): Promise<NotificationActionState> {
  const t = await getTranslations("notifications.actions");
  const user = await requirePanelUser();
  try {
    await requireUserPermission(prisma, user.id, "notification.manage");
    const id = parseEntityId(formData.get("id"));
    if (!id) return { status: "error", message: t("invalidRule") };
    await deleteNotificationReminderRule({
      actorUserId: user.id,
      id,
    });
    revalidatePath(PATH);
    revalidatePath("/dashboard/settings");
    return { status: "success", message: t("ruleDeleted") };
  } catch (error) {
    return actionError(error, t("deleteRuleFallback"), t("permissionDenied"));
  }
}

export async function updateCustomerPreferencesAction(
  _previous: NotificationActionState,
  formData: FormData,
): Promise<NotificationActionState> {
  const t = await getTranslations("notifications.actions");
  const user = await requirePanelUser();
  try {
    await requireUserPermission(prisma, user.id, "notification.manage");
    const customerId = parseEntityId(formData.get("customerId"));
    if (!customerId) return { status: "error", message: t("invalidCustomer") };
    const changes = parsePreferenceChanges(Object.fromEntries(formData));
    if (changes.length === 0) {
      return { status: "error", message: t("noPreferenceChanges") };
    }
    const saved = await updateCustomerNotificationPreferences({
      customerId,
      actorUserId: user.id,
      changes,
      reason: "Preferencias actualizadas desde el centro de notificaciones",
    });
    revalidatePath(PATH);
    revalidatePath("/dashboard/settings");
    return {
      status: "success",
      message: t("preferencesUpdated", { count: saved.length }),
    };
  } catch (error) {
    return actionError(error, t("updatePreferencesFallback"), t("permissionDenied"));
  }
}
