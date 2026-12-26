"use server";

import { getLocale, getTranslations } from "next-intl/server";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import {
  recordSecurityAlert,
  revokeAllOwnSessions,
  revokeOtherOwnSessions,
  revokeOwnSession,
} from "../../../domain/auth-security";
import {
  AUDIT_EVENT_TYPES,
  auditActorFromUser,
  writeAuditEvent,
} from "../../../domain/audit";
import {
  MfaEnrollmentRequiredError,
  StepUpRequiredError,
} from "../../../domain/auth-security";
import { currentUserCan } from "../../../domain/rbac";
import { saveBusinessSettingsWithAudit } from "../../../domain/settings-admin";
import { getAuth } from "../../../lib/auth";
import {
  assertSecurityPolicyChangeAllowed,
  disableMfaTotp,
  getCurrentAuthSession,
  startMfaTotpSetup,
  verifyMfaTotpSetup,
  verifyStepUpPassword,
} from "../../../lib/auth-security";
import {
  PasskeySecurityError,
  deleteUserPasskey,
  renameUserPasskey,
} from "../../../lib/passkey-security";
import { prisma } from "../../../lib/prisma";
import { isRateLimitedForIdentifier } from "../../../lib/rate-limit";
import { translateDomainMessage } from "../../../i18n/translate-domain-error";
import type { SecurityActionState } from "../../../lib/security-action-types";
import { getCurrentUser } from "../../../lib/session";

const SECURITY_PATH = "/dashboard/seguridad";
const ACTION_RATE_LIMIT_SCOPE = "security-panel-action";

async function requirePanelUser() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!currentUserCan(user, "panel.access")) redirect("/dashboard");
  return user;
}

async function requestHeaders(): Promise<Headers> {
  return new Headers(await headers());
}

async function localizeSecurityResultMessage(message: string): Promise<string> {
  const t = await getTranslations("security");
  const actions = await getTranslations("security.actions");
  const map: Record<string, string> = {
    "Tu sesión no es válida o ha caducado. Vuelve a iniciar sesión.":
      actions("sessionInvalid"),
    "Introduce tu contraseña actual.": actions("passwordRequired"),
    "La verificación en dos pasos ya está activada.": t("mfa.alreadyEnabled"),
    "No se pudo iniciar la activación. Revisa tu contraseña.":
      t("mfa.enableError"),
    "No se pudo iniciar la activación.": actions("startActivationFailed"),
    "Añade la cuenta a tu aplicación de autenticación, guarda los códigos de recuperación e introduce un código para confirmar.":
      t("mfa.setupStarted"),
    "Introduce el código de 6 dígitos.": actions("codeSixDigits"),
    "Código no válido o caducado.": actions("invalidCode"),
    "Verificación en dos pasos activada correctamente.":
      t("notices.mfaEnabled"),
    "Introduce un código de verificación.": actions("codeRequired"),
    "El código de verificación no es válido.":
      actions("verificationCodeInvalid"),
    "Verificación en dos pasos desactivada.": t("notices.mfaDisabled"),
    "No se pudo desactivar. Revisa tu contraseña.": t("mfa.disableError"),
  };
  return map[message] ?? translateDomainMessage(await getLocale(), message);
}

async function isActionRateLimited(
  userId: string,
  scope: string,
  limit: number,
  windowMs: number,
): Promise<boolean> {
  return isRateLimitedForIdentifier(
    `${userId}:${scope}`,
    ACTION_RATE_LIMIT_SCOPE,
    limit,
    windowMs,
  );
}

const passwordSchema = z.string().min(1, "Introduce tu contraseña actual.").max(128);

export async function startMfaSetupAction(
  _previous: SecurityActionState,
  formData: FormData,
): Promise<SecurityActionState> {
  const t = await getTranslations("security.actions");
  const user = await requirePanelUser();
  if (
    await isActionRateLimited(user.id, "mfa-setup-start", 10, 15 * 60_000)
  ) {
    return { status: "error", message: t("tooManyAttempts") };
  }
  const parsed = z
    .object({ password: passwordSchema })
    .safeParse({ password: formData.get("password") });
  if (!parsed.success) {
    const rawPassword = String(formData.get("password") ?? "");
    return {
      status: "error",
      message: rawPassword ? t("reviewPassword") : t("passwordRequired"),
    };
  }
  const h = await requestHeaders();
  const result = await startMfaTotpSetup({
    headers: h,
    password: parsed.data.password,
  });
  if (!result.ok) {
    return {
      status: "error",
      message: await localizeSecurityResultMessage(result.message),
    };
  }
  return {
    status: "success",
    message: await localizeSecurityResultMessage(result.message),
    totpURI: result.totpURI,
    backupCodes: result.backupCodes,
  };
}

export async function verifyMfaSetupAction(
  _previous: SecurityActionState,
  formData: FormData,
): Promise<SecurityActionState> {
  const t = await getTranslations("security.actions");
  const user = await requirePanelUser();
  if (
    await isActionRateLimited(user.id, "mfa-setup-verify", 20, 15 * 60_000)
  ) {
    return { status: "error", message: t("tooManyAttempts") };
  }
  const parsed = z
    .object({
      code: z
        .string()
        .trim()
        .regex(/^\d{6}$/, "Introduce el código de 6 dígitos."),
    })
    .safeParse({ code: formData.get("code") });
  if (!parsed.success) {
    return { status: "error", message: t("codeSixDigits") };
  }
  const h = await requestHeaders();
  const result = await verifyMfaTotpSetup({
    headers: h,
    code: parsed.data.code,
  });
  if (!result.ok) {
    return {
      status: "error",
      message: await localizeSecurityResultMessage(result.message),
    };
  }
  revalidatePath(SECURITY_PATH);
  redirect(`${SECURITY_PATH}?mfa=activada`);
}

export async function disableMfaAction(
  _previous: SecurityActionState,
  formData: FormData,
): Promise<SecurityActionState> {
  const t = await getTranslations("security.actions");
  const user = await requirePanelUser();
  if (
    await isActionRateLimited(user.id, "mfa-disable", 10, 15 * 60_000)
  ) {
    return { status: "error", message: t("tooManyAttempts") };
  }
  const parsed = z
    .object({
      password: passwordSchema,
      code: z.string().trim().min(1, "Introduce un código de verificación.").max(64),
    })
    .safeParse({
      password: formData.get("password"),
      code: formData.get("code"),
    });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return {
      status: "error",
      message:
        issue?.path[0] === "code"
          ? t("codeRequired")
          : issue?.path[0] === "password"
            ? t("passwordRequired")
            : t("reviewData"),
    };
  }
  const h = await requestHeaders();
  const result = await disableMfaTotp({
    headers: h,
    password: parsed.data.password,
    code: parsed.data.code,
  });
  if (!result.ok) {
    return {
      status: "error",
      message: await localizeSecurityResultMessage(result.message),
    };
  }
  revalidatePath(SECURITY_PATH);
  redirect(`${SECURITY_PATH}?mfa=desactivada`);
}

export async function verifyStepUpAction(
  _previous: SecurityActionState,
  formData: FormData,
): Promise<SecurityActionState> {
  const t = await getTranslations("security.actions");
  await requirePanelUser();
  const parsed = z
    .object({
      password: passwordSchema,
      code: z.string().trim().max(64).optional().default(""),
    })
    .safeParse({
      password: formData.get("password"),
      code: formData.get("code") ?? "",
    });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    return {
      status: "error",
      message:
        issue?.path[0] === "password"
          ? t("passwordRequired")
          : t("reviewData"),
    };
  }
  const h = await requestHeaders();
  const result = await verifyStepUpPassword(parsed.data.password, h, {
    code: parsed.data.code || undefined,
  });
  if (!result.ok) {
    const messages: Record<typeof result.code, string> = {
      invalid_input: t("passwordRequired"),
      unauthenticated: t("sessionInvalid"),
      rate_limited:
        result.retryAfterSeconds !== undefined
          ? t("tooManyAttemptsSeconds", { seconds: result.retryAfterSeconds })
          : t("tooManyAttempts"),
      missing_password: t("noPasswordConfigured"),
      invalid_password: t("invalidPassword"),
      missing_second_factor: t("missingSecondFactor"),
      invalid_second_factor: t("invalidSecondFactor"),
    };
    return { status: "error", message: messages[result.code] };
  }
  revalidatePath(SECURITY_PATH);
  return {
    status: "success",
    message: result.mfaVerified
      ? t("stepUpSuccessMfa")
      : t("stepUpSuccess"),
  };
}

export async function changePasswordAction(
  _previous: SecurityActionState,
  formData: FormData,
): Promise<SecurityActionState> {
  const t = await getTranslations("security.actions");
  const passwordT = await getTranslations("security.password");
  const user = await requirePanelUser();
  if (
    await isActionRateLimited(user.id, "password-change", 5, 15 * 60_000)
  ) {
    return { status: "error", message: t("tooManyAttempts") };
  }
  const parsed = z
    .object({
      currentPassword: passwordSchema,
      newPassword: z
        .string()
        .min(12, "La nueva contraseña debe tener al menos 12 caracteres.")
        .max(128, "La contraseña es demasiado larga."),
      confirmPassword: z.string(),
    })
    .refine((data) => data.newPassword === data.confirmPassword, {
      path: ["confirmPassword"],
      message: "Las contraseñas no coinciden.",
    })
    .safeParse({
      currentPassword: formData.get("currentPassword"),
      newPassword: formData.get("newPassword"),
      confirmPassword: formData.get("confirmPassword"),
    });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    const path = issue?.path[0];
    const message =
      path === "confirmPassword"
        ? t("passwordsMismatch")
        : path === "newPassword"
          ? issue?.code === "too_big"
            ? t("passwordTooLong")
            : t("newPasswordMin")
          : path === "currentPassword"
            ? t("passwordRequired")
            : t("reviewPasswords");
    return { status: "error", message };
  }
  if (parsed.data.newPassword === parsed.data.currentPassword) {
    return { status: "error", message: passwordT("sameAsCurrent") };
  }
  const h = await requestHeaders();
  const authSession = await getCurrentAuthSession(h);
  if (!authSession?.session) redirect("/login");
  const otherSessions = await prisma.session.count({
    where: { userId: user.id, id: { not: authSession.session.id } },
  });
  try {
    await getAuth().api.changePassword({
      headers: h,
      body: {
        currentPassword: parsed.data.currentPassword,
        newPassword: parsed.data.newPassword,
        revokeOtherSessions: true,
      },
    });
  } catch {
    return { status: "error", message: t("changePasswordError") };
  }
  const actor = auditActorFromUser(user, { channel: "security" });
  const now = new Date();
  await prisma.$transaction(async (tx) => {
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.securitySessionsRevokedAll,
      entityType: "User",
      entityId: user.id,
      actor,
      reason: "Cambio de contraseña: se cerraron las demás sesiones",
      newValues: {
        sessionCount: otherSessions,
        scope: "password_change",
        revokedAt: now.toISOString(),
      },
      customerVisible: false,
      createdAt: now,
    });
  });
  await recordSecurityAlert({
    actorUserId: user.id,
    entityType: "User",
    entityId: user.id,
    reason: "Contraseña cambiada y otras sesiones revocadas",
    newValues: { sessionCount: otherSessions, scope: "password_change" },
    now,
  });
  revalidatePath(SECURITY_PATH);
  redirect(`${SECURITY_PATH}?password=changed`);
}

export async function revokeSessionAction(formData: FormData): Promise<void> {
  const user = await requirePanelUser();
  const parsed = z
    .object({ sessionId: z.string().trim().min(1).max(100) })
    .safeParse({ sessionId: formData.get("sessionId") });
  if (!parsed.success) redirect(`${SECURITY_PATH}?sesion=error`);
  const h = await requestHeaders();
  const authSession = await getCurrentAuthSession(h);
  if (!authSession?.session) redirect("/login");
  const result = await revokeOwnSession({
    userId: user.id,
    sessionId: parsed.data.sessionId,
    reason: "Sesión revocada desde Seguridad",
    channel: "security",
  });
  if (!result.revoked) redirect(`${SECURITY_PATH}?sesion=error`);
  if (parsed.data.sessionId === authSession.session.id) redirect("/login");
  revalidatePath(SECURITY_PATH);
  redirect(`${SECURITY_PATH}?sesion=revocada`);
}

export async function revokeOtherSessionsAction(): Promise<void> {
  const user = await requirePanelUser();
  const h = await requestHeaders();
  const authSession = await getCurrentAuthSession(h);
  if (!authSession?.session) redirect("/login");
  await revokeOtherOwnSessions({
    userId: user.id,
    currentSessionId: authSession.session.id,
    reason: "El usuario cerró sus otras sesiones desde Seguridad",
    channel: "security",
  });
  revalidatePath(SECURITY_PATH);
  redirect(`${SECURITY_PATH}?sesiones=revocadas`);
}

export async function revokeAllSessionsAction(): Promise<void> {
  const user = await requirePanelUser();
  await revokeAllOwnSessions({
    userId: user.id,
    reason: "El usuario cerró todas sus sesiones desde Seguridad",
    channel: "security",
  });
  redirect("/login");
}

const securityPolicySchema = z.object({
  requireMfa: z.boolean(),
  stepUpMinutes: z.coerce.number().int().min(1).max(1440),
  maxConcurrentSessions: z.coerce.number().int().min(1).max(100),
  sessionMaxAgeDays: z.coerce.number().int().min(1).max(365),
});

const passkeyIdSchema = z.string().trim().min(1).max(100);

export async function renamePasskeyAction(
  _previous: SecurityActionState,
  formData: FormData,
): Promise<SecurityActionState> {
  const t = await getTranslations("security.passkeys");
  const user = await requirePanelUser();
  const id = passkeyIdSchema.safeParse(formData.get("passkeyId"));
  if (!id.success) {
    return { status: "error", message: t("renameError") };
  }
  const name = String(formData.get("name") ?? "").trim();
  if (!name) {
    return { status: "error", message: t("nameRequired") };
  }
  if (name.length > 100) {
    return { status: "error", message: t("nameTooLong") };
  }
  try {
    const result = await renameUserPasskey({
      userId: user.id,
      passkeyId: id.data,
      name,
      actorUserId: user.id,
      channel: "security",
    });
    if (!result.updated) {
      return { status: "error", message: t("renameError") };
    }
  } catch (error) {
    if (error instanceof PasskeySecurityError) {
      if (error.message.includes("demasiado largo")) {
        return { status: "error", message: t("nameTooLong") };
      }
      if (error.message.includes("nombre")) {
        return { status: "error", message: t("nameRequired") };
      }
    }
    return { status: "error", message: t("renameError") };
  }
  revalidatePath(SECURITY_PATH);
  return { status: "success", message: t("renamed") };
}

export async function deletePasskeyAction(
  _previous: SecurityActionState,
  formData: FormData,
): Promise<SecurityActionState> {
  const t = await getTranslations("security.passkeys");
  const user = await requirePanelUser();
  const id = passkeyIdSchema.safeParse(formData.get("passkeyId"));
  if (!id.success) {
    return { status: "error", message: t("deleteError") };
  }
  try {
    const result = await deleteUserPasskey({
      userId: user.id,
      passkeyId: id.data,
      actorUserId: user.id,
      reason: "Clave de acceso eliminada",
      channel: "security",
    });
    if (!result.removed) {
      return { status: "error", message: t("deleteError") };
    }
  } catch {
    return { status: "error", message: t("deleteError") };
  }
  revalidatePath(SECURITY_PATH);
  return { status: "success", message: t("deleted") };
}

export async function updateSecurityPolicyAction(
  _previous: SecurityActionState,
  formData: FormData,
): Promise<SecurityActionState> {
  const t = await getTranslations("security.actions");
  const policyT = await getTranslations("security.policy");
  const user = await requirePanelUser();
  if (!currentUserCan(user, "settings.manage")) {
    return { status: "error", message: policyT("forbidden") };
  }
  const h = await requestHeaders();
  try {
    await assertSecurityPolicyChangeAllowed(user, h);
  } catch (error) {
    if (
      error instanceof StepUpRequiredError ||
      error instanceof MfaEnrollmentRequiredError
    ) {
      return {
        status: "error",
        message: translateDomainMessage(await getLocale(), error.message),
      };
    }
    return { status: "error", message: t("stepUpVerifyFailed") };
  }
  const parsed = securityPolicySchema.safeParse({
    requireMfa: formData.get("requireMfa") === "on",
    stepUpMinutes: formData.get("stepUpMinutes"),
    maxConcurrentSessions: formData.get("maxConcurrentSessions"),
    sessionMaxAgeDays: formData.get("sessionMaxAgeDays"),
  });
  if (!parsed.success) {
    return { status: "error", message: policyT("invalid") };
  }
  try {
    await saveBusinessSettingsWithAudit({
      data: parsed.data,
      actorUserId: user.id,
      actorRole: user.role,
      reason: "Política de seguridad y sesiones actualizada",
    });
  } catch {
    return { status: "error", message: policyT("error") };
  }
  revalidatePath(SECURITY_PATH);
  revalidatePath("/dashboard");
  redirect(`${SECURITY_PATH}?politica=guardada`);
}
