import type { Prisma, PrismaClient } from "@prisma/client";

import { prisma } from "../lib/prisma";
import {
  AUDIT_EVENT_TYPES,
  resolveAuditActor,
  systemAuditActor,
  writeAuditEvent,
  type AuditActorInput,
} from "./audit";
import { PermissionDeniedError, requireUserPermission } from "./rbac";

type DbClient = Prisma.TransactionClient | PrismaClient;

export const DEFAULT_STEP_UP_MINUTES = 15;
export const DEFAULT_MAX_CONCURRENT_SESSIONS = 10;
export const DEFAULT_SESSION_MAX_AGE_DAYS = 7;

const DAY_MS = 86_400_000;

export class StepUpRequiredError extends Error {
  readonly code = "STEP_UP_REQUIRED";

  constructor(message = "Necesitas volver a verificar tu identidad para realizar esta acción.") {
    super(message);
    this.name = "StepUpRequiredError";
  }
}

export class MfaEnrollmentRequiredError extends Error {
  readonly code = "MFA_ENROLLMENT_REQUIRED";

  constructor(
    message = "Debes activar la verificación en dos pasos en Seguridad antes de continuar.",
  ) {
    super(message);
    this.name = "MfaEnrollmentRequiredError";
  }
}

export class SessionSecurityError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SessionSecurityError";
  }
}

function boundedInteger(
  value: unknown,
  fallback: number,
  min: number,
  max: number,
): number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max
    ? value
    : fallback;
}

export interface SessionFreshnessSession {
  createdAt: Date;
  lastActiveAt?: Date | null;
  expiresAt: Date;
}

export interface SessionPolicySettings {
  stepUpMinutes?: number | null;
  maxConcurrentSessions?: number | null;
  sessionMaxAgeDays?: number | null;
  requireMfa?: boolean | null;
}

export interface MfaEnrollmentUser {
  role?: string | null;
  twoFactorEnabled?: boolean | null;
}

/**
 * A session is fresh when it is not expired and its last verified
 * reauthentication (or creation) is within `stepUpMinutes` from `settings`.
 * Settings are read dynamically because `freshAge` in Better Auth is static.
 */
export function isSessionFresh(
  session: SessionFreshnessSession | null | undefined,
  settings: Pick<SessionPolicySettings, "stepUpMinutes"> | null | undefined,
  now: Date = new Date(),
): boolean {
  if (!session) return false;
  if (!(session.expiresAt instanceof Date) || !Number.isFinite(session.expiresAt.getTime())) {
    return false;
  }
  if (session.expiresAt.getTime() <= now.getTime()) return false;
  const anchor = session.lastActiveAt ?? session.createdAt;
  if (!(anchor instanceof Date) || !Number.isFinite(anchor.getTime())) return false;
  const minutes = boundedInteger(
    settings?.stepUpMinutes,
    DEFAULT_STEP_UP_MINUTES,
    1,
    1440,
  );
  return now.getTime() - anchor.getTime() <= minutes * 60_000;
}

export function requireFreshStepUp(
  session: SessionFreshnessSession | null | undefined,
  settings: Pick<SessionPolicySettings, "stepUpMinutes"> | null | undefined,
  now: Date = new Date(),
): void {
  if (!isSessionFresh(session, settings, now)) {
    throw new StepUpRequiredError();
  }
}

export interface StepUpUser {
  id?: string | null;
  role?: string | null;
}

export type RequireStepUpInput = {
  user?: StepUpUser | null;
  session?: SessionFreshnessSession | null;
  settings?: SessionPolicySettings | null;
  now?: Date;
};

/**
 * Step-up gate for critical operations. Accepts either the explicit input
 * object (`{ user, session, settings, now }`) or `(session, settings, now)`
 * for callers that already authenticated the user.
 */
export function requireStepUpFor(
  input: RequireStepUpInput | SessionFreshnessSession | null | undefined,
  settings?: SessionPolicySettings | null,
  now?: Date,
): void {
  if (input && typeof input === "object" && "session" in input) {
    requireFreshStepUp(input.session ?? null, input.settings ?? null, input.now ?? new Date());
    return;
  }
  requireFreshStepUp(
    (input ?? null) as SessionFreshnessSession | null,
    settings ?? null,
    now ?? new Date(),
  );
}

export async function markStepUp(
  userId: string,
  sessionId: string,
  now: Date = new Date(),
  db: DbClient = prisma,
): Promise<boolean> {
  if (!userId || !sessionId) return false;
  const result = await db.session.updateMany({
    where: { id: sessionId, userId },
    data: { lastActiveAt: now },
  });
  return result.count > 0;
}

export interface OwnSessionDTO {
  id: string;
  createdAt: Date;
  updatedAt: Date;
  lastActiveAt: Date | null;
  ipAddress: string | null;
  userAgent: string | null;
  expiresAt: Date;
  current: boolean;
}

function sessionSelect() {
  return {
    id: true,
    createdAt: true,
    updatedAt: true,
    lastActiveAt: true,
    ipAddress: true,
    userAgent: true,
    expiresAt: true,
  } as const;
}

function toOwnSessionDTO(
  session: {
    id: string;
    createdAt: Date;
    updatedAt: Date;
    lastActiveAt: Date | null;
    ipAddress: string | null;
    userAgent: string | null;
    expiresAt: Date;
  },
  currentSessionId?: string | null,
): OwnSessionDTO {
  return {
    id: session.id,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
    lastActiveAt: session.lastActiveAt,
    ipAddress: session.ipAddress,
    userAgent: session.userAgent,
    expiresAt: session.expiresAt,
    current: Boolean(currentSessionId && session.id === currentSessionId),
  };
}

/**
 * Active sessions for the authenticated user, without token material. The
 * `id` is the non-secret session id used for revocation.
 */
export async function listOwnSessions(
  userId: string,
  currentSessionId?: string | null,
  options: { now?: Date; db?: DbClient } = {},
): Promise<OwnSessionDTO[]> {
  const db = options.db ?? prisma;
  const now = options.now ?? new Date();
  const sessions = await db.session.findMany({
    where: { userId, expiresAt: { gt: now } },
    orderBy: [{ lastActiveAt: "desc" }, { createdAt: "desc" }, { id: "desc" }],
    select: sessionSelect(),
  });
  return sessions.map((session) => toOwnSessionDTO(session, currentSessionId));
}

export async function listUserSessionsAsAdmin(input: {
  actorUserId: string;
  targetUserId: string;
  now?: Date;
}): Promise<OwnSessionDTO[]> {
  const now = input.now ?? new Date();
  return prisma.$transaction(async (tx) => {
    await requireUserPermission(tx, input.actorUserId, "security.view");
    const sessions = await tx.session.findMany({
      where: { userId: input.targetUserId, expiresAt: { gt: now } },
      orderBy: [{ lastActiveAt: "desc" }, { createdAt: "desc" }, { id: "desc" }],
      select: sessionSelect(),
    });
    return sessions.map((session) => toOwnSessionDTO(session, null));
  });
}

async function actorForUser(
  db: DbClient,
  userId: string,
  channel: string,
): Promise<AuditActorInput> {
  return resolveAuditActor(db, {
    actorUserId: userId,
    channel,
  });
}

export async function revokeOwnSession(input: {
  userId: string;
  sessionId: string;
  reason?: string | null;
  now?: Date;
  channel?: string;
}): Promise<{ revoked: boolean }> {
  const now = input.now ?? new Date();
  if (!input.userId || !input.sessionId) return { revoked: false };
  return prisma.$transaction(async (tx) => {
    const deleted = await tx.session.deleteMany({
      where: { id: input.sessionId, userId: input.userId },
    });
    if (deleted.count === 0) return { revoked: false };
    const actor = await actorForUser(tx, input.userId, input.channel ?? "security");
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.securitySessionRevoked,
      entityType: "Session",
      entityId: input.sessionId,
      actor,
      reason: input.reason?.trim().slice(0, 500) || "Sesión revocada por el usuario",
      newValues: {
        sessionId: input.sessionId,
        revokedAt: now.toISOString(),
      },
      customerVisible: false,
      createdAt: now,
    });
    return { revoked: true };
  });
}

export async function revokeOtherOwnSessions(input: {
  userId: string;
  currentSessionId: string;
  reason?: string | null;
  now?: Date;
  channel?: string;
}): Promise<{ revoked: number }> {
  const now = input.now ?? new Date();
  if (!input.userId || !input.currentSessionId) return { revoked: 0 };
  return prisma.$transaction(async (tx) => {
    const sessions = await tx.session.findMany({
      where: {
        userId: input.userId,
        id: { not: input.currentSessionId },
      },
      select: { id: true },
    });
    if (sessions.length === 0) return { revoked: 0 };
    const deleted = await tx.session.deleteMany({
      where: { userId: input.userId, id: { in: sessions.map((session) => session.id) } },
    });
    if (deleted.count === 0) return { revoked: 0 };
    const actor = await actorForUser(tx, input.userId, input.channel ?? "security");
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.securitySessionsRevokedAll,
      entityType: "User",
      entityId: input.userId,
      actor,
      reason:
        input.reason?.trim().slice(0, 500) ||
        "Se cerraron las demás sesiones del usuario",
      newValues: {
        sessionCount: deleted.count,
        scope: "others",
        revokedAt: now.toISOString(),
      },
      customerVisible: false,
      createdAt: now,
    });
    return { revoked: deleted.count };
  });
}

export async function revokeAllOwnSessions(input: {
  userId: string;
  reason?: string | null;
  now?: Date;
  channel?: string;
}): Promise<{ revoked: number }> {
  const now = input.now ?? new Date();
  if (!input.userId) return { revoked: 0 };
  return prisma.$transaction(async (tx) => {
    const deleted = await tx.session.deleteMany({ where: { userId: input.userId } });
    if (deleted.count === 0) return { revoked: 0 };
    const actor = await actorForUser(tx, input.userId, input.channel ?? "security");
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.securitySessionsRevokedAll,
      entityType: "User",
      entityId: input.userId,
      actor,
      reason: input.reason?.trim().slice(0, 500) || "Se cerraron todas las sesiones del usuario",
      newValues: {
        sessionCount: deleted.count,
        scope: "all",
        revokedAt: now.toISOString(),
      },
      customerVisible: false,
      createdAt: now,
    });
    return { revoked: deleted.count };
  });
}

export async function revokeUserSessionsAsAdmin(input: {
  actorUserId: string;
  targetUserId: string;
  reason?: string | null;
  now?: Date;
}): Promise<{ revoked: number }> {
  const now = input.now ?? new Date();
  return prisma.$transaction(async (tx) => {
    const authorization = await requireUserPermission(
      tx,
      input.actorUserId,
      "security.manage_sessions",
    );
    const target = await tx.user.findUnique({
      where: { id: input.targetUserId },
      select: { id: true },
    });
    if (!target) throw new SessionSecurityError("Usuario no encontrado.");
    const deleted = await tx.session.deleteMany({ where: { userId: target.id } });
    if (deleted.count === 0) return { revoked: 0 };
    const actor = await resolveAuditActor(tx, {
      actorUserId: input.actorUserId,
      actorRole: authorization.role,
      channel: "panel",
    });
    const reason =
      input.reason?.trim().slice(0, 500) || "Sesiones revocadas por administración";
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.securitySessionsRevokedAll,
      entityType: "User",
      entityId: target.id,
      actor,
      reason,
      newValues: {
        sessionCount: deleted.count,
        scope: "admin",
        revokedAt: now.toISOString(),
      },
      customerVisible: false,
      createdAt: now,
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.securityAlert,
      entityType: "User",
      entityId: target.id,
      actor,
      reason,
      newValues: {
        sessionCount: deleted.count,
        scope: "admin",
      },
      customerVisible: false,
      createdAt: now,
    });
    return { revoked: deleted.count };
  });
}

async function acquireSessionLimitLock(tx: DbClient, userId: string): Promise<void> {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${`session-limit:${userId}`}))::text AS locked`;
}

async function enforceSessionLimitInTx(
  tx: DbClient,
  input: {
    userId: string;
    currentSessionId?: string | null;
    settings?: SessionPolicySettings | null;
    now: Date;
  },
): Promise<{ revoked: number }> {
  await acquireSessionLimitLock(tx, input.userId);
  let settings = input.settings;
  if (!settings) {
    settings = await tx.businessSettings.findUnique({
      where: { id: 1 },
      select: { maxConcurrentSessions: true },
    });
  }
  const max = boundedInteger(
    settings?.maxConcurrentSessions,
    DEFAULT_MAX_CONCURRENT_SESSIONS,
    1,
    100,
  );
  const sessions = await tx.session.findMany({
    where: { userId: input.userId, expiresAt: { gt: input.now } },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { id: true },
  });
  const ids = sessions.map((session) => session.id);
  const ordered = input.currentSessionId
    ? [
        ...(ids.includes(input.currentSessionId) ? [input.currentSessionId] : []),
        ...ids.filter((id) => id !== input.currentSessionId),
      ]
    : ids;
  const keep = new Set(ordered.slice(0, max));
  const toRevoke = ids.filter((id) => !keep.has(id));
  if (toRevoke.length === 0) return { revoked: 0 };
  const deleted = await tx.session.deleteMany({
    where: { userId: input.userId, id: { in: toRevoke } },
  });
  if (deleted.count === 0) return { revoked: 0 };
  await writeAuditEvent(tx, {
    eventType: AUDIT_EVENT_TYPES.securitySessionsRevokedAll,
    entityType: "User",
    entityId: input.userId,
    actor: systemAuditActor("system"),
    reason: "Límite de sesiones concurrentes aplicado",
    newValues: {
      sessionCount: deleted.count,
      scope: "max_concurrent_sessions",
      revokedAt: input.now.toISOString(),
    },
    customerVisible: false,
    createdAt: input.now,
  });
  return { revoked: deleted.count };
}

/**
 * Keeps only the newest `settings.maxConcurrentSessions` active sessions,
 * always preserving the session that was just created.
 */
export async function enforceSessionLimit(input: {
  userId: string;
  currentSessionId?: string | null;
  settings?: SessionPolicySettings | null;
  now?: Date;
}): Promise<{ revoked: number }> {
  const now = input.now ?? new Date();
  if (!input.userId) return { revoked: 0 };
  return prisma.$transaction((tx) =>
    enforceSessionLimitInTx(tx, {
      userId: input.userId,
      currentSessionId: input.currentSessionId,
      settings: input.settings,
      now,
    }),
  );
}

/**
 * Hook target after a session is created: initializes lastActiveAt (freshness
 * anchor), caps expiry to `settings.sessionMaxAgeDays` and trims older
 * concurrent sessions. Never reads or returns the session token.
 */
export async function applySessionCreationPolicy(input: {
  userId: string;
  sessionId: string;
  now?: Date;
}): Promise<{ revoked: number }> {
  const now = input.now ?? new Date();
  return prisma.$transaction(async (tx) => {
    await acquireSessionLimitLock(tx, input.userId);
    const [settings, session] = await Promise.all([
      tx.businessSettings.findUnique({
        where: { id: 1 },
        select: {
          maxConcurrentSessions: true,
          sessionMaxAgeDays: true,
        },
      }),
      tx.session.findUnique({
        where: { id: input.sessionId },
        select: { id: true, userId: true, expiresAt: true },
      }),
    ]);
    if (!session || session.userId !== input.userId) return { revoked: 0 };
    const maxAgeDays = boundedInteger(
      settings?.sessionMaxAgeDays,
      DEFAULT_SESSION_MAX_AGE_DAYS,
      1,
      365,
    );
    const maxExpiresAt = new Date(now.getTime() + maxAgeDays * DAY_MS);
    await tx.session.updateMany({
      where: { id: input.sessionId, userId: input.userId },
      data: {
        lastActiveAt: now,
        ...(session.expiresAt.getTime() > maxExpiresAt.getTime()
          ? { expiresAt: maxExpiresAt }
          : {}),
      },
    });
    return enforceSessionLimitInTx(tx, {
      userId: input.userId,
      currentSessionId: input.sessionId,
      settings,
      now,
    });
  });
}

/**
 * Límite absoluto de vida de sesión: `Session.createdAt + sessionMaxAgeDays`
 * no puede superarse aunque Better Auth extienda `expiresAt` deslizantemente.
 * Si ya se alcanzó, elimina la sesión y audita; si no, recorta `expiresAt` al
 * máximo absoluto. Devuelve `valid: false` para que el llamador niegue sesión.
 */
export async function enforceAbsoluteSessionLifetime(input: {
  sessionId: string;
  userId: string;
  now?: Date;
}): Promise<{ valid: boolean; revoked: boolean; expiresAt?: Date }> {
  const now = input.now ?? new Date();
  if (!input.sessionId || !input.userId) {
    return { valid: false, revoked: false };
  }
  return prisma.$transaction(async (tx) => {
    const [session, settings] = await Promise.all([
      tx.session.findUnique({
        where: { id: input.sessionId },
        select: { id: true, userId: true, createdAt: true, expiresAt: true },
      }),
      tx.businessSettings.findUnique({
        where: { id: 1 },
        select: { sessionMaxAgeDays: true },
      }),
    ]);
    if (!session || session.userId !== input.userId) {
      return { valid: false, revoked: false };
    }
    const days = boundedInteger(
      settings?.sessionMaxAgeDays,
      DEFAULT_SESSION_MAX_AGE_DAYS,
      1,
      365,
    );
    const absoluteExpiresAt = new Date(session.createdAt.getTime() + days * DAY_MS);
    if (now.getTime() >= absoluteExpiresAt.getTime()) {
      const deleted = await tx.session.deleteMany({
        where: { id: session.id, userId: session.userId },
      });
      if (deleted.count > 0) {
        await writeAuditEvent(tx, {
          eventType: AUDIT_EVENT_TYPES.securitySessionsRevokedAll,
          entityType: "User",
          entityId: session.userId,
          actor: systemAuditActor("system"),
          reason: "Duración máxima absoluta de sesión alcanzada",
          newValues: {
            sessionCount: deleted.count,
            scope: "absolute_max_age",
            revokedAt: now.toISOString(),
          },
          customerVisible: false,
          createdAt: now,
        });
      }
      return { valid: false, revoked: deleted.count > 0 };
    }
    if (session.expiresAt.getTime() > absoluteExpiresAt.getTime()) {
      await tx.session.updateMany({
        where: { id: session.id, userId: session.userId },
        data: { expiresAt: absoluteExpiresAt },
      });
      return { valid: true, revoked: false, expiresAt: absoluteExpiresAt };
    }
    return { valid: true, revoked: false, expiresAt: session.expiresAt };
  });
}

/**
 * Staff/owner/receptionist (anything but `customer`) must enroll MFA when the
 * business enables `requireMfa`. Default is false so existing owners keep
 * working until the policy is activated.
 */
export function requiresMfaEnrollment(
  user: MfaEnrollmentUser | null | undefined,
  settings: { requireMfa?: boolean | null } | null | undefined,
): boolean {
  if (!settings?.requireMfa) return false;
  const role = user?.role?.trim().toLowerCase();
  if (!role || role === "customer") return false;
  return user?.twoFactorEnabled !== true;
}

export async function recordSecurityAlert(
  input: {
    actorUserId?: string | null;
    actorRole?: string | null;
    entityType?: string;
    entityId: string;
    reason: string;
    newValues?: Record<string, unknown> | null;
    channel?: string;
    now?: Date;
  },
  db: DbClient = prisma,
): Promise<{ id: string }> {
  const actor: AuditActorInput = input.actorUserId
    ? await resolveAuditActor(db, {
        actorUserId: input.actorUserId,
        actorRole: input.actorRole ?? null,
        channel: input.channel ?? "security",
      })
    : systemAuditActor(input.channel ?? "security");
  const event = await writeAuditEvent(db, {
    eventType: AUDIT_EVENT_TYPES.securityAlert,
    entityType: input.entityType ?? "User",
    entityId: input.entityId,
    actor,
    reason: input.reason.trim().slice(0, 1000),
    newValues: input.newValues ?? null,
    customerVisible: false,
    createdAt: input.now ?? new Date(),
  });
  return { id: event.id };
}

export async function recordMfaStatusAudit(
  input: {
    userId: string;
    actorUserId?: string | null;
    enabled: boolean;
    reason?: string | null;
    now?: Date;
    channel?: string;
  },
  db: DbClient = prisma,
): Promise<void> {
  const now = input.now ?? new Date();
  const actor: AuditActorInput = input.actorUserId
    ? await resolveAuditActor(db, {
        actorUserId: input.actorUserId,
        channel: input.channel ?? "security",
      })
    : systemAuditActor(input.channel ?? "security");
  await writeAuditEvent(db, {
    eventType: input.enabled
      ? AUDIT_EVENT_TYPES.securityMfaEnabled
      : AUDIT_EVENT_TYPES.securityMfaDisabled,
    entityType: "User",
    entityId: input.userId,
    actor,
    reason:
      input.reason?.trim().slice(0, 1000) ||
      (input.enabled
        ? "Verificación en dos pasos activada"
        : "Verificación en dos pasos desactivada"),
    newValues: { mfaEnabled: input.enabled },
    customerVisible: false,
    createdAt: now,
  });
  if (!input.enabled) {
    await recordSecurityAlert(
      {
        actorUserId: input.actorUserId ?? null,
        entityType: "User",
        entityId: input.userId,
        reason: "Verificación en dos pasos desactivada",
        newValues: { mfaEnabled: false },
        channel: input.channel ?? "security",
        now,
      },
      db,
    );
  }
}

export function assertSessionUser(userId: string, sessionUserId: string): void {
  if (!userId || userId !== sessionUserId) {
    throw new PermissionDeniedError("La sesión no pertenece al usuario autenticado.");
  }
}
