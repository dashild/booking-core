import type {
  NotificationReminderRule,
  NotificationReminderScope,
  Prisma,
  PrismaClient,
} from "@prisma/client";

import { prisma } from "../lib/prisma";
import {
  AUDIT_EVENT_TYPES,
  resolveAuditActor,
  writeAuditEvent,
} from "./audit";
import { PermissionDeniedError } from "./rbac";
import {
  hasNotificationPermission,
  requireNotificationPermission,
} from "./notification-access";

type DbClient = Prisma.TransactionClient | PrismaClient;

export const DEFAULT_REMINDER_OFFSETS_MINUTES = [1440, 30] as const;

export interface DefaultReminderRule {
  scope: NotificationReminderScope;
  serviceId: string | null;
  offsetMinutes: number;
  enabled: boolean;
  essential: boolean;
}

export const DEFAULT_REMINDER_RULES: readonly DefaultReminderRule[] = [
  {
    scope: "business",
    serviceId: null,
    offsetMinutes: 1440,
    enabled: true,
    essential: false,
  },
  {
    scope: "business",
    serviceId: null,
    offsetMinutes: 30,
    enabled: true,
    essential: false,
  },
];

/**
 * Ventana de recuperación: si el scheduler se retrasa, un recordatorio cuyo
 * `reminderAt` quedó hasta 60 min atrás aún se encola. Offsets muy antiguos
 * (p.ej. 24 h) no se disparan de golpe al primer arranque.
 */
export const REMINDER_CATCHUP_WINDOW_MS = 60 * 60_000;

export const MAX_REMINDER_OFFSET_MINUTES = 30 * 24 * 60;

export function reminderDueAt(startsAt: Date, offsetMinutes: number): Date {
  return new Date(startsAt.getTime() - offsetMinutes * 60_000);
}

export function isReminderDue(input: {
  startsAt: Date;
  createdAt: Date;
  offsetMinutes: number;
  now: Date;
  catchupWindowMs?: number;
}): boolean {
  const reminderAt = reminderDueAt(input.startsAt, input.offsetMinutes);
  if (reminderAt.getTime() > input.now.getTime()) return false;
  // Nunca adelantar un recordatorio a una reserva que aún no existía.
  if (reminderAt.getTime() < input.createdAt.getTime()) return false;
  const catchup = input.catchupWindowMs ?? REMINDER_CATCHUP_WINDOW_MS;
  if (input.now.getTime() - reminderAt.getTime() > catchup) return false;
  return true;
}

/**
 * Clave de dedupe del recordatorio. `booking.startsAt` es el instante
 * efectivo de la reserva que calcula el llamador a partir del primer item
 * activo (o del envelope como respaldo), porque `Booking` ya no almacena
 * `startsAt`. Se conserva la forma histórica del recordatorio de 30 min
 * (`<id>:reminder:<iso>`) para no duplicar mensajes ya encolados.
 */
export function reminderDedupeKey(
  booking: { id: string; startsAt: Date },
  offsetMinutes: number,
): string {
  const iso = booking.startsAt.toISOString();
  // Compatibilidad con el dedupe histórico del recordatorio de 30 min.
  if (offsetMinutes === 30) {
    return `${booking.id}:reminder:${iso}`;
  }
  return `${booking.id}:reminder:${offsetMinutes}:${iso}`;
}

export async function ensureDefaultReminderRules(
  db: DbClient = prisma,
): Promise<{ created: number; existing: number }> {
  let created = 0;
  let existing = 0;
  for (const rule of DEFAULT_REMINDER_RULES) {
    const found = await db.notificationReminderRule.findFirst({
      where: {
        scope: rule.scope,
        serviceId: null,
        offsetMinutes: rule.offsetMinutes,
      },
      select: { id: true },
    });
    if (found) {
      existing += 1;
      continue;
    }
    try {
      await db.notificationReminderRule.create({
        data: {
          scope: rule.scope,
          serviceId: null,
          offsetMinutes: rule.offsetMinutes,
          enabled: rule.enabled,
          essential: rule.essential,
        },
      });
      created += 1;
    } catch (error) {
      if ((error as { code?: string }).code === "P2002") {
        existing += 1;
      } else {
        throw error;
      }
    }
  }
  return { created, existing };
}

export interface ListReminderRulesInput {
  actorUserId?: string | null;
  scope?: NotificationReminderScope;
  serviceId?: string | null;
  enabled?: boolean;
}

export async function listNotificationReminderRules(
  input: ListReminderRulesInput = {},
  db: DbClient = prisma,
): Promise<NotificationReminderRule[]> {
  if (input.actorUserId) {
    if (
      !(await hasNotificationPermission(db, input.actorUserId, "notification.view")) &&
      !(await hasNotificationPermission(db, input.actorUserId, "notification.manage"))
    ) {
      throw new PermissionDeniedError();
    }
  }
  return db.notificationReminderRule.findMany({
    where: {
      ...(input.scope ? { scope: input.scope } : {}),
      ...(input.serviceId !== undefined ? { serviceId: input.serviceId } : {}),
      ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
    },
    orderBy: [
      { scope: "asc" },
      { serviceId: "asc" },
      { offsetMinutes: "desc" },
      { id: "asc" },
    ],
  });
}

export interface CreateReminderRuleInput {
  actorUserId: string;
  scope?: NotificationReminderScope;
  serviceId?: string | null;
  offsetMinutes: number;
  enabled?: boolean;
  essential?: boolean;
  reason?: string | null;
}

function validateRuleScope(input: {
  scope: NotificationReminderScope;
  serviceId?: string | null;
}) {
  if (input.scope !== "business" && input.scope !== "service") {
    throw new Error("El ámbito de la regla no es válido.");
  }
  if (input.scope === "service" && !input.serviceId) {
    throw new Error("Una regla de servicio necesita serviceId.");
  }
  if (input.scope === "business" && input.serviceId) {
    throw new Error("Una regla de negocio no puede tener serviceId.");
  }
}

function validateOffset(offsetMinutes: number) {
  if (
    !Number.isInteger(offsetMinutes) ||
    offsetMinutes < 1 ||
    offsetMinutes > MAX_REMINDER_OFFSET_MINUTES
  ) {
    throw new Error(
      `El anticipo del recordatorio debe ser un entero entre 1 y ${MAX_REMINDER_OFFSET_MINUTES} minutos.`,
    );
  }
}

function auditRuleValues(rule: {
  scope: NotificationReminderScope;
  serviceId: string | null;
  offsetMinutes: number;
  enabled: boolean;
  essential: boolean;
}) {
  return {
    scope: rule.scope,
    serviceId: rule.serviceId,
    offsetMinutes: rule.offsetMinutes,
    enabled: rule.enabled,
    essential: rule.essential,
  };
}

export async function createNotificationReminderRule(
  input: CreateReminderRuleInput,
): Promise<NotificationReminderRule> {
  const scope = input.scope ?? "business";
  const serviceId = scope === "business" ? null : input.serviceId ?? null;
  validateRuleScope({ scope, serviceId });
  validateOffset(input.offsetMinutes);
  return prisma.$transaction(async (tx) => {
    const authorization = await requireNotificationPermission(
      tx,
      input.actorUserId,
      "notification.manage",
    );
    if (scope === "service" && serviceId) {
      const service = await tx.service.findUnique({
        where: { id: serviceId },
        select: { id: true },
      });
      if (!service) throw new Error("Servicio no encontrado.");
    }
    const lockKey = `rule:${scope}:${serviceId ?? ""}:${input.offsetMinutes}`;
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))::text AS locked`;
    const duplicate = await tx.notificationReminderRule.findFirst({
      where: { scope, serviceId, offsetMinutes: input.offsetMinutes },
      select: { id: true },
    });
    if (duplicate) {
      throw new Error("Ya existe una regla con ese ámbito y anticipo.");
    }
    const created = await tx.notificationReminderRule.create({
      data: {
        scope,
        serviceId,
        offsetMinutes: input.offsetMinutes,
        enabled: input.enabled ?? true,
        essential: input.essential ?? false,
      },
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.notificationReminderRuleUpdated,
      entityType: "NotificationReminderRule",
      entityId: created.id,
      actor: await resolveAuditActor(tx, {
        actorUserId: input.actorUserId,
        actorRole: authorization.role,
        channel: "panel",
      }),
      reason: input.reason ?? "Regla de recordatorio creada",
      newValues: auditRuleValues(created),
      customerVisible: false,
    });
    return created;
  });
}

export interface UpdateReminderRuleInput {
  actorUserId: string;
  id: string;
  scope?: NotificationReminderScope;
  serviceId?: string | null;
  offsetMinutes?: number;
  enabled?: boolean;
  essential?: boolean;
  reason?: string | null;
}

export async function updateNotificationReminderRule(
  input: UpdateReminderRuleInput,
): Promise<NotificationReminderRule> {
  return prisma.$transaction(async (tx) => {
    const authorization = await requireNotificationPermission(
      tx,
      input.actorUserId,
      "notification.manage",
    );
    const existing = await tx.notificationReminderRule.findUnique({
      where: { id: input.id },
    });
    if (!existing) throw new Error("Regla de recordatorio no encontrada.");
    const scope = input.scope ?? existing.scope;
    const serviceId =
      scope === "business"
        ? null
        : input.serviceId !== undefined
          ? input.serviceId
          : existing.serviceId;
    validateRuleScope({ scope, serviceId });
    const offsetMinutes = input.offsetMinutes ?? existing.offsetMinutes;
    validateOffset(offsetMinutes);
    if (scope === "service" && serviceId) {
      const service = await tx.service.findUnique({
        where: { id: serviceId },
        select: { id: true },
      });
      if (!service) throw new Error("Servicio no encontrado.");
    }
    const lockKey = `rule:${scope}:${serviceId ?? ""}:${offsetMinutes}`;
    await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))::text AS locked`;
    if (
      scope !== existing.scope ||
      serviceId !== existing.serviceId ||
      offsetMinutes !== existing.offsetMinutes
    ) {
      const duplicate = await tx.notificationReminderRule.findFirst({
        where: {
          scope,
          serviceId,
          offsetMinutes,
          id: { not: existing.id },
        },
        select: { id: true },
      });
      if (duplicate) {
        throw new Error("Ya existe una regla con ese ámbito y anticipo.");
      }
    }
    const updated = await tx.notificationReminderRule.update({
      where: { id: existing.id },
      data: {
        scope,
        serviceId,
        offsetMinutes,
        enabled: input.enabled ?? existing.enabled,
        essential: input.essential ?? existing.essential,
      },
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.notificationReminderRuleUpdated,
      entityType: "NotificationReminderRule",
      entityId: updated.id,
      actor: await resolveAuditActor(tx, {
        actorUserId: input.actorUserId,
        actorRole: authorization.role,
        channel: "panel",
      }),
      reason: input.reason ?? "Regla de recordatorio actualizada",
      oldValues: auditRuleValues(existing),
      newValues: auditRuleValues(updated),
      customerVisible: false,
    });
    return updated;
  });
}

export async function deleteNotificationReminderRule(input: {
  actorUserId: string;
  id: string;
  reason?: string | null;
}): Promise<NotificationReminderRule> {
  return prisma.$transaction(async (tx) => {
    const authorization = await requireNotificationPermission(
      tx,
      input.actorUserId,
      "notification.manage",
    );
    const existing = await tx.notificationReminderRule.findUnique({
      where: { id: input.id },
    });
    if (!existing) throw new Error("Regla de recordatorio no encontrada.");
    await tx.notificationReminderRule.delete({ where: { id: existing.id } });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.notificationReminderRuleUpdated,
      entityType: "NotificationReminderRule",
      entityId: existing.id,
      actor: await resolveAuditActor(tx, {
        actorUserId: input.actorUserId,
        actorRole: authorization.role,
        channel: "panel",
      }),
      reason: input.reason ?? "Regla de recordatorio eliminada",
      oldValues: auditRuleValues(existing),
      newValues: { changedFields: ["deleted"] },
      customerVisible: false,
    });
    return existing;
  });
}

export const listReminderRules = listNotificationReminderRules;
export const createReminderRule = createNotificationReminderRule;
export const updateReminderRule = updateNotificationReminderRule;
export const deleteReminderRule = deleteNotificationReminderRule;

export interface EffectiveReminderRule {
  id: string | null;
  offsetMinutes: number;
  essential: boolean;
}

/**
 * Reglas efectivas para un servicio: reglas de negocio + reglas específicas
 * del servicio (estas sobrescriben por offset, incluido enabled=false para
 * desactivar un recordatorio concreto en ese servicio).
 */
export async function loadEffectiveReminderRulesForService(
  serviceId: string,
  db: DbClient = prisma,
): Promise<EffectiveReminderRule[]> {
  const rules = await db.notificationReminderRule.findMany({
    where: {
      OR: [
        { scope: "business" },
        { scope: "service", serviceId },
      ],
    },
    orderBy: [{ offsetMinutes: "asc" }, { id: "asc" }],
  });
  if (rules.length === 0) {
    return DEFAULT_REMINDER_RULES.filter((rule) => rule.enabled).map(
      (rule) => ({
        id: null,
        offsetMinutes: rule.offsetMinutes,
        essential: rule.essential,
      }),
    );
  }
  const byOffset = new Map<number, EffectiveReminderRule & { enabled: boolean }>();
  for (const rule of rules) {
    if (rule.scope === "business") {
      byOffset.set(rule.offsetMinutes, {
        id: rule.id,
        offsetMinutes: rule.offsetMinutes,
        essential: rule.essential,
        enabled: rule.enabled,
      });
    }
  }
  for (const rule of rules) {
    if (rule.scope !== "service") continue;
    byOffset.set(rule.offsetMinutes, {
      id: rule.id,
      offsetMinutes: rule.offsetMinutes,
      essential: rule.essential,
      enabled: rule.enabled,
    });
  }
  return [...byOffset.values()]
    .filter((rule) => rule.enabled)
    .sort((left, right) => right.offsetMinutes - left.offsetMinutes)
    .map((rule) => ({
      id: rule.id,
      offsetMinutes: rule.offsetMinutes,
      essential: rule.essential,
    }));
}
