import type {
  NotificationChannel,
  NotificationPreferenceCategory,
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
  DEFAULT_NOTIFICATION_LOCALE,
  normalizeNotificationLocale,
  type NotificationLocale,
} from "./notification-templates";
import { PermissionDeniedError } from "./rbac";
import { hasNotificationPermission } from "./notification-access";

type DbClient = Prisma.TransactionClient | PrismaClient;

export const NOTIFICATION_CATEGORIES: readonly NotificationPreferenceCategory[] = [
  "service",
  "security",
  "marketing",
];

export const NOTIFICATION_CHANNELS: readonly NotificationChannel[] = [
  "email",
  "in_app",
];

/**
 * Valores por defecto de consentimiento/notificación: service y security
 * activos en ambos canales; marketing desactivado salvo opt-in explícito.
 */
export const DEFAULT_NOTIFICATION_PREFERENCES: Record<
  NotificationPreferenceCategory,
  Record<NotificationChannel, boolean>
> = {
  service: { email: true, in_app: true },
  security: { email: true, in_app: true },
  marketing: { email: false, in_app: false },
};

export function defaultNotificationPreferenceEnabled(
  category: NotificationPreferenceCategory,
  channel: NotificationChannel,
): boolean {
  return DEFAULT_NOTIFICATION_PREFERENCES[category]?.[channel] ?? false;
}

export interface RecipientLocaleContext {
  customer?: {
    locale?: string | null;
    preference?: { locale?: string | null } | null;
    user?: { locale?: string | null } | null;
  } | null;
  user?: { locale?: string | null } | null;
  preference?: { locale?: string | null } | null;
  businessLocale?: string | null;
  customerId?: string | null;
  userId?: string | null;
  db?: DbClient;
}

/**
 * Idioma del destinatario: locale del Customer/User/CustomerPreference → locale
 * del negocio → `es`. Nunca usa el locale del panel/operador.
 */
export async function resolveRecipientLocale(
  input: RecipientLocaleContext | string,
  db: DbClient = prisma,
): Promise<NotificationLocale> {
  const context: RecipientLocaleContext =
    typeof input === "string" ? { customerId: input, db } : input;
  let customer = context.customer ?? null;
  let user = context.user ?? null;
  const client = context.db ?? db;

  if (
    context.customerId &&
    (!customer || customer.locale === undefined)
  ) {
    customer = await client.customer.findUnique({
      where: { id: context.customerId },
      select: {
        locale: true,
        preference: { select: { locale: true } },
        user: { select: { locale: true } },
      },
    });
  }
  if (context.userId && (!user || user.locale === undefined)) {
    user = await client.user.findUnique({
      where: { id: context.userId },
      select: { locale: true },
    });
  }

  const explicitCandidates = [
    customer?.locale,
    customer?.user?.locale,
    user?.locale,
    context.preference?.locale,
    customer?.preference?.locale,
  ];
  for (const candidate of explicitCandidates) {
    if (typeof candidate !== "string" || !candidate.trim()) continue;
    const normalized = candidate.trim().toLowerCase();
    if (normalized === "es" || normalized.startsWith("es-")) return "es";
    if (normalized === "en" || normalized.startsWith("en-")) return "en";
    // Un locale no soportado explícitamente no debe impedir seguir buscando;
    // al final se cae al negocio o a `es`.
  }

  let businessLocale = context.businessLocale;
  if (businessLocale === undefined) {
    const settings = await client.businessSettings.findUnique({
      where: { id: 1 },
      select: { locale: true },
    });
    businessLocale = settings?.locale ?? null;
  }
  return normalizeNotificationLocale(
    businessLocale,
    DEFAULT_NOTIFICATION_LOCALE,
  );
}

export async function resolveNotificationLocale(
  input: RecipientLocaleContext | string,
  db: DbClient = prisma,
): Promise<NotificationLocale> {
  return resolveRecipientLocale(input, db);
}

export interface IsNotificationEnabledInput {
  customerId?: string | null;
  userId?: string | null;
  category: NotificationPreferenceCategory;
  channel: NotificationChannel;
  /** Una regla/aviso esencial no se puede desactivar por preferencias. */
  essential?: boolean;
  db?: DbClient;
}

/**
 * Evalúa preferencias explícitas (cliente/usuario) y, si no existen, los
 * valores por defecto. `essential=true` prevalece siempre sobre el opt-out.
 */
export async function isNotificationEnabled(
  input: IsNotificationEnabledInput,
): Promise<boolean> {
  if (input.essential) return true;
  if (!input.customerId && !input.userId) {
    return defaultNotificationPreferenceEnabled(input.category, input.channel);
  }
  const db = input.db ?? prisma;
  const orFilter: Prisma.NotificationPreferenceWhereInput[] = [];
  if (input.customerId) orFilter.push({ customerId: input.customerId });
  if (input.userId) orFilter.push({ userId: input.userId });
  const rows = await db.notificationPreference.findMany({
    where: {
      category: input.category,
      channel: input.channel,
      OR: orFilter,
    },
    select: { enabled: true },
  });
  if (rows.length > 0) {
    // Cualquier opt-out explícito del destinatario se respeta.
    return rows.every((row) => row.enabled);
  }

  // Compatibilidad con el modelo legado CustomerPreference cuando no hay una
  // preferencia granular. No aplica a marketing (siempre opt-in explícito).
  if (input.customerId && input.category !== "marketing") {
    const legacy = await db.customerPreference.findUnique({
      where: { customerId: input.customerId },
      select: {
        channelEmail: true,
        channelInApp: true,
        remindersEnabled: true,
        securityAlerts: true,
      },
    });
    if (legacy) {
      if (input.category === "security") {
        return input.channel === "email"
          ? legacy.securityAlerts
          : legacy.channelInApp;
      }
      return input.channel === "email"
        ? legacy.channelEmail && legacy.remindersEnabled
        : legacy.channelInApp && legacy.remindersEnabled;
    }
  }

  return defaultNotificationPreferenceEnabled(input.category, input.channel);
}

function validatePreferenceKey(input: {
  customerId?: string | null;
  userId?: string | null;
  category: NotificationPreferenceCategory;
  channel: NotificationChannel;
}) {
  if (!input.customerId && !input.userId) {
    throw new Error("La preferencia necesita customerId o userId.");
  }
  if (!NOTIFICATION_CATEGORIES.includes(input.category)) {
    throw new Error("Categoría de notificación no válida.");
  }
  if (!NOTIFICATION_CHANNELS.includes(input.channel)) {
    throw new Error("Canal de notificación no válido.");
  }
}

async function assertCanEditCustomerPreferences(
  db: DbClient,
  input: {
    actorUserId?: string | null;
    customerId?: string | null;
    userId?: string | null;
  },
): Promise<void> {
  if (!input.actorUserId) return;
  if (input.userId && input.actorUserId === input.userId) return;
  if (input.customerId) {
    const customer = await db.customer.findUnique({
      where: { id: input.customerId },
      select: { userId: true },
    });
    if (customer?.userId && customer.userId === input.actorUserId) return;
  }
  if (
    !(await hasNotificationPermission(
      db,
      input.actorUserId,
      "notification.manage",
    ))
  ) {
    throw new PermissionDeniedError(
      "No tienes permiso para cambiar preferencias de notificación.",
    );
  }
}

async function upsertPreferenceInDb(
  tx: DbClient,
  input: {
    customerId?: string | null;
    userId?: string | null;
    category: NotificationPreferenceCategory;
    channel: NotificationChannel;
    enabled: boolean;
  },
) {
  validatePreferenceKey(input);
  const lockKey = `pref:${input.customerId ?? ""}:${input.userId ?? ""}:${input.category}:${input.channel}`;
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext(${lockKey}))::text AS locked`;
  const existing = await tx.notificationPreference.findFirst({
    where: {
      customerId: input.customerId ?? null,
      userId: input.userId ?? null,
      category: input.category,
      channel: input.channel,
    },
    select: { id: true, enabled: true },
  });
  if (existing) {
    return tx.notificationPreference.update({
      where: { id: existing.id },
      data: { enabled: input.enabled },
    });
  }
  return tx.notificationPreference.create({
    data: {
      customerId: input.customerId ?? null,
      userId: input.userId ?? null,
      category: input.category,
      channel: input.channel,
      enabled: input.enabled,
    },
  });
}

export interface SetNotificationPreferenceInput {
  customerId?: string | null;
  userId?: string | null;
  category: NotificationPreferenceCategory;
  channel: NotificationChannel;
  enabled: boolean;
  actorUserId?: string | null;
  reason?: string | null;
  audit?: boolean;
}

export async function setNotificationPreference(
  input: SetNotificationPreferenceInput,
): Promise<{ id: string; enabled: boolean }> {
  return prisma.$transaction(async (tx) => {
    await assertCanEditCustomerPreferences(tx, input);
    const before = await tx.notificationPreference.findFirst({
      where: {
        customerId: input.customerId ?? null,
        userId: input.userId ?? null,
        category: input.category,
        channel: input.channel,
      },
      select: { id: true, enabled: true },
    });
    const saved = await upsertPreferenceInDb(tx, input);
    if (input.audit !== false) {
      await writeAuditEvent(tx, {
        eventType: AUDIT_EVENT_TYPES.notificationPreferenceUpdated,
        entityType: "NotificationPreference",
        entityId: saved.id,
        actor: await resolveAuditActor(tx, {
          actorUserId: input.actorUserId ?? null,
          actorType: input.actorUserId ? undefined : "system",
          channel: input.actorUserId ? "panel" : "system",
        }),
        reason: input.reason ?? "Preferencia de notificación actualizada",
        oldValues: before
          ? {
              customerId: input.customerId ?? null,
              userId: input.userId ?? null,
              category: input.category,
              channel: input.channel,
              enabled: before.enabled,
            }
          : null,
        newValues: {
          customerId: input.customerId ?? null,
          userId: input.userId ?? null,
          category: input.category,
          channel: input.channel,
          enabled: saved.enabled,
        },
        customerVisible: false,
      });
    }
    return { id: saved.id, enabled: saved.enabled };
  });
}

export interface NotificationPreferenceChange {
  category: NotificationPreferenceCategory;
  channel: NotificationChannel;
  enabled: boolean;
}

export interface UpdateCustomerNotificationPreferencesInput {
  customerId: string;
  actorUserId?: string | null;
  changes?: readonly NotificationPreferenceChange[];
  preferences?: readonly NotificationPreferenceChange[];
  category?: NotificationPreferenceCategory;
  channel?: NotificationChannel;
  enabled?: boolean;
  reason?: string | null;
  audit?: boolean;
}

/**
 * Actualiza una o varias preferencias de un cliente en una única transacción y
 * registra `notification.preference_updated` sin datos personales.
 */
export async function updateCustomerNotificationPreferences(
  input: UpdateCustomerNotificationPreferencesInput,
): Promise<Array<{ id: string; category: NotificationPreferenceCategory; channel: NotificationChannel; enabled: boolean }>> {
  const changes: NotificationPreferenceChange[] = (
    input.changes ??
    input.preferences ??
    (input.category && input.channel && input.enabled !== undefined
      ? [
          {
            category: input.category,
            channel: input.channel,
            enabled: input.enabled,
          },
        ]
      : [])
  ).map((change) => ({
    category: change.category,
    channel: change.channel,
    enabled: change.enabled,
  }));
  if (changes.length === 0) {
    throw new Error("Indica al menos una preferencia a actualizar.");
  }
  for (const change of changes) {
    validatePreferenceKey({
      customerId: input.customerId,
      category: change.category,
      channel: change.channel,
    });
  }
  return prisma.$transaction(async (tx) => {
    await assertCanEditCustomerPreferences(tx, {
      actorUserId: input.actorUserId,
      customerId: input.customerId,
    });
    const customer = await tx.customer.findUnique({
      where: { id: input.customerId },
      select: { userId: true },
    });
    const saved: Array<{
      id: string;
      category: NotificationPreferenceCategory;
      channel: NotificationChannel;
      enabled: boolean;
    }> = [];
    const changedFields: string[] = [];
    for (const change of changes) {
      const before = await tx.notificationPreference.findFirst({
        where: {
          customerId: input.customerId,
          userId: null,
          category: change.category,
          channel: change.channel,
        },
        select: { id: true, enabled: true },
      });
      const row = await upsertPreferenceInDb(tx, {
        customerId: input.customerId,
        userId: null,
        category: change.category,
        channel: change.channel,
        enabled: change.enabled,
      });
      if (!before || before.enabled !== row.enabled) {
        changedFields.push(`${change.category}:${change.channel}`);
      }
      saved.push({
        id: row.id,
        category: row.category,
        channel: row.channel,
        enabled: row.enabled,
      });
    }
    if (input.audit !== false && saved[0]) {
      await writeAuditEvent(tx, {
        eventType: AUDIT_EVENT_TYPES.notificationPreferenceUpdated,
        entityType: "NotificationPreference",
        entityId: input.customerId.slice(0, 100),
        actor: await resolveAuditActor(tx, {
          actorUserId: input.actorUserId ?? null,
          actorType: input.actorUserId ? undefined : "system",
          channel: input.actorUserId ? "panel" : "system",
        }),
        reason: input.reason ?? "Preferencias de notificación del cliente actualizadas",
        newValues: {
          customerId: input.customerId,
          userId: customer?.userId ?? null,
          changedFields,
          preferenceCount: saved.length,
          ...(changes.length === 1
            ? {
                category: changes[0]!.category,
                channel: changes[0]!.channel,
                enabled: saved[0].enabled,
              }
            : {}),
        },
        customerVisible: false,
      });
    }
    return saved;
  });
}

/** Vista efectiva de preferencias de un cliente (para UI/panel). */
export async function listNotificationPreferences(input: {
  customerId?: string | null;
  userId?: string | null;
}): Promise<Array<{ category: NotificationPreferenceCategory; channel: NotificationChannel; enabled: boolean }>> {
  const orFilter: Prisma.NotificationPreferenceWhereInput[] = [];
  if (input.customerId) orFilter.push({ customerId: input.customerId });
  if (input.userId) orFilter.push({ userId: input.userId });
  const rows =
    orFilter.length > 0
      ? await prisma.notificationPreference.findMany({
          where: { OR: orFilter },
          select: { category: true, enabled: true, channel: true },
        })
      : [];
  const map = new Map<string, boolean>();
  for (const category of NOTIFICATION_CATEGORIES) {
    for (const channel of NOTIFICATION_CHANNELS) {
      map.set(
        `${category}:${channel}`,
        defaultNotificationPreferenceEnabled(category, channel),
      );
    }
  }
  for (const row of rows) {
    map.set(`${row.category}:${row.channel}`, row.enabled);
  }
  const result: Array<{
    category: NotificationPreferenceCategory;
    channel: NotificationChannel;
    enabled: boolean;
  }> = [];
  for (const category of NOTIFICATION_CATEGORIES) {
    for (const channel of NOTIFICATION_CHANNELS) {
      result.push({
        category,
        channel,
        enabled: map.get(`${category}:${channel}`) ?? false,
      });
    }
  }
  return result;
}
