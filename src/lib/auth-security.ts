import { verifyPassword } from "better-auth/crypto";

import {
  AUDIT_EVENT_TYPES,
  resolveAuditActor,
  writeAuditEvent,
} from "../domain/audit";
import {
  MfaEnrollmentRequiredError,
  StepUpRequiredError,
  markStepUp,
  recordMfaStatusAudit,
  requireFreshStepUp,
  requiresMfaEnrollment,
} from "../domain/auth-security";
import { getAuth } from "./auth";
import { prisma } from "./prisma";
import { consumeRateLimit } from "./rate-limit-store";
import {
  clearRecoveryCodes,
  consumeRecoveryCodeForUser,
  replaceRecoveryCodes,
} from "./recovery-codes";

const STEP_UP_RATE_LIMIT = {
  limit: 10,
  windowMs: 15 * 60_000,
} as const;

export type VerifyStepUpFailureCode =
  | "invalid_input"
  | "unauthenticated"
  | "rate_limited"
  | "missing_password"
  | "invalid_password"
  | "missing_second_factor"
  | "invalid_second_factor";

export type VerifyStepUpResult =
  | {
      ok: true;
      userId: string;
      sessionId: string;
      verifiedAt: Date;
      mfaVerified: boolean;
    }
  | {
      ok: false;
      code: VerifyStepUpFailureCode;
      retryAfterSeconds?: number;
    };

export interface PanelSecurityUser {
  id?: string | null;
  role?: string | null;
  roles?: readonly string[] | null;
  twoFactorEnabled?: boolean | null;
}

export async function getCurrentAuthSession(headers: Headers) {
  try {
    return await getAuth().api.getSession({ headers });
  } catch {
    return null;
  }
}

/**
 * Wrapper para acciones críticas (merge, bloqueo, export, anonimización,
 * roles/permisos, notas, overrides): comprueba la frescura real de la sesión
 * usando `BusinessSettings.stepUpMinutes` y `Session.lastActiveAt`. Si la
 * sesión no es fresca lanza `StepUpRequiredError`; la acción debe pedir la
 * contraseña y llamar a `verifyStepUpPassword` antes de reintentar.
 */
export async function requireFreshStepUpFromRequest(
  headers: Headers,
  now: Date = new Date(),
) {
  const current = await getCurrentAuthSession(headers);
  if (!current?.session?.id) {
    throw new StepUpRequiredError(
      "Tu sesión no es válida o ha caducado. Vuelve a iniciar sesión para continuar.",
    );
  }
  const [session, settings] = await Promise.all([
    prisma.session.findUnique({
      where: { id: current.session.id },
      select: { userId: true, createdAt: true, lastActiveAt: true, expiresAt: true },
    }),
    prisma.businessSettings.findUnique({
      where: { id: 1 },
      select: { stepUpMinutes: true },
    }),
  ]);
  if (!session || session.userId !== current.user.id) {
    throw new StepUpRequiredError(
      "Tu sesión no es válida o ha caducado. Vuelve a iniciar sesión para continuar.",
    );
  }
  requireFreshStepUp(session, settings, now);
  return current;
}

/**
 * Comprobación de step-up para server actions/route handlers críticos.
 * Lee la sesión de la petición actual (`next/headers`) salvo que se inyecten
 * cabeceras en tests. No bloquea por `requireMfa`: la frescura se decide solo
 * con `BusinessSettings.stepUpMinutes` y `Session.lastActiveAt`/createdAt.
 * Lanza `StepUpRequiredError` si no hay sesión o si la sesión ya no es fresca.
 */
export async function assertStepUpFromHeaders(
  explicitHeaders?: Headers,
  now: Date = new Date(),
  expectedUserId?: string,
): Promise<void> {
  let requestHeaders = explicitHeaders;
  if (!requestHeaders) {
    try {
      const { headers } = await import("next/headers");
      requestHeaders = new Headers(await headers());
    } catch {
      throw new StepUpRequiredError(
        "Tu sesión no es válida o ha caducado. Vuelve a iniciar sesión para continuar.",
      );
    }
  }
  try {
    const current = await requireFreshStepUpFromRequest(requestHeaders, now);
    if (expectedUserId && current.user.id !== expectedUserId) {
      throw new StepUpRequiredError("La sesión no corresponde al actor de la operación.");
    }
  } catch (error) {
    if (error instanceof StepUpRequiredError) throw error;
    throw new StepUpRequiredError(
      "No se pudo verificar tu sesión. Vuelve a iniciar sesión o confirma tu identidad para continuar.",
    );
  }
}

/**
 * Auditoría de fallos de autenticación/step-up/MFA sin registrar códigos,
 * contraseñas ni tokens. Nunca propaga errores de auditoría al flujo principal.
 */
export async function auditSecurityFailure(input: {
  userId?: string | null;
  entityType?: string;
  entityId?: string;
  reason: string;
  scope: string;
  method?: string;
  now?: Date;
}): Promise<void> {
  try {
    const actor = input.userId
      ? await resolveAuditActor(prisma, {
          actorUserId: input.userId,
          channel: "security",
        })
      : null;
    await writeAuditEvent(prisma, {
      eventType: AUDIT_EVENT_TYPES.securityAlert,
      entityType: input.entityType ?? "User",
      entityId: input.entityId ?? input.userId ?? "security",
      actor:
        actor ?? {
          type: "system",
          userId: null,
          staffId: null,
          role: null,
          requestId: null,
          channel: "security",
        },
      reason: input.reason.slice(0, 1000),
      newValues: {
        scope: input.scope,
        ...(input.method ? { method: input.method } : {}),
      },
      customerVisible: false,
      createdAt: input.now ?? new Date(),
    });
  } catch {
    // La auditoría de fallos no debe tumbar la respuesta de seguridad.
  }
}

/**
 * Indica si la política exige MFA al usuario y todavía no la tiene activada.
 */
export async function isMfaEnrollmentPending(
  user: PanelSecurityUser | null | undefined,
): Promise<boolean> {
  if (!user?.id) return false;
  const settings = await prisma.businessSettings.findUnique({
    where: { id: 1 },
    select: { requireMfa: true },
  });
  if (!settings?.requireMfa) return false;
  let twoFactorEnabled = user.twoFactorEnabled;
  if (twoFactorEnabled === undefined || twoFactorEnabled === null) {
    const row = await prisma.user.findUnique({
      where: { id: user.id },
      select: { twoFactorEnabled: true },
    });
    twoFactorEnabled = row?.twoFactorEnabled ?? false;
  }
  return requiresMfaEnrollment(
    {
      role: user.role ?? user.roles?.[0] ?? null,
      twoFactorEnabled,
    },
    settings,
  );
}

export async function assertMfaEnrollmentReady(
  user: PanelSecurityUser | null | undefined,
): Promise<void> {
  if (await isMfaEnrollmentPending(user)) {
    throw new MfaEnrollmentRequiredError();
  }
}

/**
 * Guard completo para acciones críticas del panel: primero exige MFA si la
 * política está activa y el usuario aún no la tiene, después exige sesión
 * fresca (step-up). Lanza MfaEnrollmentRequiredError o StepUpRequiredError.
 */
export async function assertPanelActionSecurity(
  user: PanelSecurityUser | null | undefined,
): Promise<void> {
  await assertMfaEnrollmentReady(user);
  await assertStepUpFromHeaders();
}

/**
 * Política de seguridad: bloquea si el actor aún debe enrolarse en MFA y exige
 * step-up fresco (contraseña y segundo factor si tiene MFA activa).
 */
export async function assertSecurityPolicyChangeAllowed(
  user: PanelSecurityUser | null | undefined,
  headers?: Headers,
  now: Date = new Date(),
): Promise<void> {
  await assertMfaEnrollmentReady(user);
  if (!user?.id) throw new StepUpRequiredError("Falta el actor de la operación.");
  await assertStepUpFromHeaders(headers, now, user.id);
}

interface NormalizedStepUpOptions {
  code?: unknown;
  now?: Date;
}

function normalizeStepUpOptions(optionsOrCode?: unknown): NormalizedStepUpOptions {
  if (typeof optionsOrCode === "string") return { code: optionsOrCode };
  if (optionsOrCode && typeof optionsOrCode === "object") {
    const value = optionsOrCode as { code?: unknown; now?: unknown };
    return {
      code: value.code,
      ...(value.now instanceof Date ? { now: value.now } : {}),
    };
  }
  return {};
}

/**
 * Reautentica al usuario autenticado con su contraseña actual y, si tiene MFA
 * activa, con un código TOTP o de recuperación, sin crear una sesión nueva.
 * Solo actualiza `Session.lastActiveAt` si todos los factores son correctos.
 * Audita `security.step_up_verified` en éxito y `security.alert` en fallos,
 * sin guardar contraseña, código ni tokens. Passkeys/SSO requieren un paquete
 * adicional no instalado en Better Auth 1.7.30 (`missing_password`).
 */
export async function verifyStepUpPassword(
  password: unknown,
  headers: Headers,
  optionsOrCode?: unknown,
): Promise<VerifyStepUpResult> {
  if (typeof password !== "string" || password.length === 0 || password.length > 128) {
    return { ok: false, code: "invalid_input" };
  }
  const { code, now: requestedNow } = normalizeStepUpOptions(optionsOrCode);
  const now = requestedNow ?? new Date();

  const current = await getCurrentAuthSession(headers);
  if (!current?.session || !current.user?.id) {
    return { ok: false, code: "unauthenticated" };
  }
  if (
    current.session.expiresAt &&
    new Date(current.session.expiresAt).getTime() <= now.getTime()
  ) {
    return { ok: false, code: "unauthenticated" };
  }

  const rate = await consumeRateLimit(
    `step-up:${current.user.id}`,
    "security-step-up",
    STEP_UP_RATE_LIMIT.limit,
    STEP_UP_RATE_LIMIT.windowMs,
  );
  if (!rate.allowed) {
    return {
      ok: false,
      code: "rate_limited",
      retryAfterSeconds: Math.max(
        1,
        Math.ceil((rate.retryAfterMs ?? STEP_UP_RATE_LIMIT.windowMs) / 1000),
      ),
    };
  }

  const [account, user] = await Promise.all([
    prisma.account.findFirst({
      where: { userId: current.user.id, providerId: "credential" },
      orderBy: { createdAt: "asc" },
      select: { password: true },
    }),
    prisma.user.findUnique({
      where: { id: current.user.id },
      select: { twoFactorEnabled: true },
    }),
  ]);
  if (!account?.password) {
    await auditSecurityFailure({
      userId: current.user.id,
      reason: "Reautenticación sin cuenta de contraseña",
      scope: "step_up_failed",
      method: "password_missing",
      now,
    });
    return { ok: false, code: "missing_password" };
  }

  let valid = false;
  try {
    valid = await verifyPassword({ hash: account.password, password });
  } catch {
    valid = false;
  }
  if (!valid) {
    await auditSecurityFailure({
      userId: current.user.id,
      reason: "Fallo de reautenticación: contraseña incorrecta",
      scope: "step_up_failed",
      method: "password",
      now,
    });
    return { ok: false, code: "invalid_password" };
  }

  const mfaEnabled = user?.twoFactorEnabled === true;
  if (mfaEnabled) {
    if (typeof code !== "string" || code.trim().length === 0 || code.length > 64) {
      await auditSecurityFailure({
        userId: current.user.id,
        reason: "Fallo de reautenticación: falta segundo factor",
        scope: "step_up_failed",
        method: "second_factor_missing",
        now,
      });
      return { ok: false, code: "missing_second_factor" };
    }
    const normalizedCode = code.trim();
    const method = /^\d{6}$/.test(normalizedCode) ? "totp" : "recovery_code";
    try {
      if (method === "totp") {
        await getAuth().api.verifyTOTP({
          headers,
          body: { code: normalizedCode },
        });
      } else {
        const validRecoveryCode = await consumeRecoveryCodeForUser(
          current.user.id,
          normalizedCode,
        );
        if (!validRecoveryCode) throw new Error("invalid_recovery_code");
      }
    } catch {
      await auditSecurityFailure({
        userId: current.user.id,
        reason: "Fallo de reautenticación: segundo factor no válido",
        scope: "step_up_failed",
        method,
        now,
      });
      return { ok: false, code: "invalid_second_factor" };
    }
  }

  const sessionId = current.session.id;
  const userId = current.user.id;
  const updated = await prisma.$transaction(async (tx) => {
    const marked = await markStepUp(userId, sessionId, now, tx);
    if (!marked) return false;
    const actor = await resolveAuditActor(tx, {
      actorUserId: userId,
      channel: "security",
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.securityStepUpVerified,
      entityType: "Session",
      entityId: sessionId,
      actor,
      reason: mfaEnabled
        ? "Reautenticación con contraseña y segundo factor verificada"
        : "Reautenticación con contraseña verificada",
      newValues: {
        sessionId,
        stepUpVerified: true,
        mfaVerified: mfaEnabled,
      },
      customerVisible: false,
      createdAt: now,
    });
    return true;
  });

  if (!updated) {
    return { ok: false, code: "unauthenticated" };
  }

  return { ok: true, userId, sessionId, verifiedAt: now, mfaVerified: mfaEnabled };
}

export type MfaActionResult =
  | { ok: true; message?: string }
  | { ok: false; message: string };

export async function startMfaTotpSetup(input: {
  headers: Headers;
  password: unknown;
}): Promise<
  | { ok: true; message: string; totpURI: string; backupCodes: string[] }
  | { ok: false; message: string }
> {
  const current = await getCurrentAuthSession(input.headers);
  if (!current?.session || !current.user?.id) {
    return {
      ok: false,
      message: "Tu sesión no es válida o ha caducado. Vuelve a iniciar sesión.",
    };
  }
  if (typeof input.password !== "string" || input.password.length === 0) {
    return { ok: false, message: "Introduce tu contraseña actual." };
  }
  const stored = await prisma.user.findUnique({
    where: { id: current.user.id },
    select: { twoFactorEnabled: true },
  });
  if (stored?.twoFactorEnabled) {
    return {
      ok: false,
      message: "La verificación en dos pasos ya está activada.",
    };
  }
  let result:
    | Awaited<ReturnType<ReturnType<typeof getAuth>["api"]["enableTwoFactor"]>>
    | undefined;
  try {
    result = await getAuth().api.enableTwoFactor({
      headers: input.headers,
      body: { password: input.password, method: "totp" },
    });
  } catch {
    await auditSecurityFailure({
      userId: current.user.id,
      reason: "Fallo al iniciar la activación de MFA",
      scope: "mfa_setup_failed",
      method: "password",
    });
    return {
      ok: false,
      message: "No se pudo iniciar la activación. Revisa tu contraseña.",
    };
  }
  if (result.method !== "totp" || !("totpURI" in result)) {
    await auditSecurityFailure({
      userId: current.user.id,
      reason: "No se pudo generar la configuración MFA",
      scope: "mfa_setup_failed",
      method: "enable",
    });
    return { ok: false, message: "No se pudo iniciar la activación." };
  }
  let recoveryCodes: string[];
  try {
    recoveryCodes = await replaceRecoveryCodes(current.user.id, 10);
  } catch {
    await auditSecurityFailure({
      userId: current.user.id,
      reason: "No se pudieron generar los códigos de recuperación",
      scope: "mfa_setup_failed",
      method: "recovery_codes",
    });
    return { ok: false, message: "No se pudo iniciar la activación." };
  }
  return {
    ok: true,
    message:
      "Añade la cuenta a tu aplicación de autenticación, guarda los códigos de recuperación e introduce un código para confirmar.",
    totpURI: result.totpURI,
    backupCodes: recoveryCodes,
  };
}

export async function verifyMfaTotpSetup(input: {
  headers: Headers;
  code: unknown;
}): Promise<MfaActionResult> {
  const current = await getCurrentAuthSession(input.headers);
  if (!current?.session || !current.user?.id) {
    return {
      ok: false,
      message: "Tu sesión no es válida o ha caducado. Vuelve a iniciar sesión.",
    };
  }
  if (typeof input.code !== "string" || !/^\d{6}$/.test(input.code.trim())) {
    await auditSecurityFailure({
      userId: current.user.id,
      reason: "Código con formato inválido al activar MFA",
      scope: "mfa_setup_verify_failed",
      method: "totp",
    });
    return { ok: false, message: "Introduce el código de 6 dígitos." };
  }
  try {
    await getAuth().api.verifyTOTP({
      headers: input.headers,
      body: { code: input.code.trim() },
    });
  } catch {
    await auditSecurityFailure({
      userId: current.user.id,
      reason: "Fallo de verificación al activar MFA",
      scope: "mfa_setup_verify_failed",
      method: "totp",
    });
    return { ok: false, message: "Código no válido o caducado." };
  }
  await recordMfaStatusAudit({
    userId: current.user.id,
    actorUserId: current.user.id,
    enabled: true,
    reason: "Verificación en dos pasos TOTP activada",
  });
  return { ok: true, message: "Verificación en dos pasos activada correctamente." };
}

export async function disableMfaTotp(input: {
  headers: Headers;
  password: unknown;
  code: unknown;
}): Promise<MfaActionResult> {
  const current = await getCurrentAuthSession(input.headers);
  if (!current?.session || !current.user?.id) {
    return {
      ok: false,
      message: "Tu sesión no es válida o ha caducado. Vuelve a iniciar sesión.",
    };
  }
  const userId = current.user.id;
  if (typeof input.password !== "string" || input.password.length === 0) {
    return { ok: false, message: "Introduce tu contraseña actual." };
  }
  if (typeof input.code !== "string" || input.code.trim().length === 0) {
    return { ok: false, message: "Introduce un código de verificación." };
  }
  const code = input.code.trim();
  const account = await prisma.account.findFirst({
    where: { userId, providerId: "credential" },
    orderBy: { createdAt: "asc" },
    select: { password: true },
  });
  if (!account?.password) {
    await auditSecurityFailure({
      userId,
      reason: "Desactivación MFA sin cuenta de contraseña",
      scope: "mfa_disable_failed",
      method: "password",
    });
    return {
      ok: false,
      message: "No se pudo desactivar. Revisa tu contraseña.",
    };
  }
  let passwordValid = false;
  try {
    passwordValid = await verifyPassword({
      hash: account.password,
      password: input.password,
    });
  } catch {
    passwordValid = false;
  }
  if (!passwordValid) {
    await auditSecurityFailure({
      userId,
      reason: "Fallo de contraseña al desactivar MFA",
      scope: "mfa_disable_failed",
      method: "password",
    });
    return {
      ok: false,
      message: "No se pudo desactivar. Revisa tu contraseña.",
    };
  }

  const method = /^\d{6}$/.test(code) ? "totp" : "recovery_code";
  const auth = getAuth();
  try {
    if (method === "totp") {
      await auth.api.verifyTOTP({
        headers: input.headers,
        body: { code },
      });
    } else {
      const validRecoveryCode = await consumeRecoveryCodeForUser(userId, code);
      if (!validRecoveryCode) throw new Error("invalid_recovery_code");
    }
  } catch {
    await auditSecurityFailure({
      userId,
      reason: "Fallo de código al desactivar MFA",
      scope: "mfa_disable_failed",
      method,
    });
    return { ok: false, message: "El código de verificación no es válido." };
  }
  try {
    await auth.api.disableTwoFactor({
      headers: input.headers,
      body: { password: input.password },
    });
  } catch {
    await auditSecurityFailure({
      userId,
      reason: "Fallo al desactivar MFA tras validar credenciales",
      scope: "mfa_disable_failed",
      method: "disable",
    });
    return {
      ok: false,
      message: "No se pudo desactivar. Revisa tu contraseña.",
    };
  }
  await clearRecoveryCodes(userId);
  await recordMfaStatusAudit({
    userId,
    actorUserId: userId,
    enabled: false,
    reason: "Verificación en dos pasos TOTP desactivada",
  });
  return { ok: true, message: "Verificación en dos pasos desactivada." };
}
