import type {
  InternalNotification,
  Prisma,
  PrismaClient,
} from "@prisma/client";

import {
  AUDIT_EVENT_TYPES,
  resolveAuditActor,
  writeAuditEvent,
} from "../domain/audit";
import { containsSecretToken } from "../domain/notification-outbox";
import { prisma } from "./prisma";

type DbClient = Prisma.TransactionClient | PrismaClient;

export interface InternalNotificationOwner {
  userId?: string | null;
  customerId?: string | null;
}

export interface CreateInternalNotificationInput {
  userId?: string | null;
  customerId?: string | null;
  bookingId?: string | null;
  kind: string;
  title: string;
  body: string;
  metadata?: Prisma.InputJsonValue;
  dedupeKey?: string | null;
  createdAt?: Date;
}

function recipientFilter(owner: InternalNotificationOwner) {
  const or: Prisma.InternalNotificationWhereInput[] = [];
  if (owner.userId) or.push({ userId: owner.userId });
  if (owner.customerId) or.push({ customerId: owner.customerId });
  if (or.length === 0) {
    throw new Error("Indica userId o customerId para la notificación interna.");
  }
  return or.length === 1 ? or[0]! : { OR: or };
}

function normalizeOwner(owner: InternalNotificationOwner | string): InternalNotificationOwner {
  if (typeof owner === "string") {
    return { userId: owner };
  }
  return owner;
}

function assertSafeInternalContent(input: {
  title: string;
  body: string;
  metadata: Prisma.InputJsonValue;
}) {
  const serialized = [input.title, input.body, JSON.stringify(input.metadata)].join("\n");
  if (containsSecretToken(serialized)) {
    throw new Error(
      "La notificación interna incluye un token o enlace secreto y no puede guardarse.",
    );
  }
}

/**
 * Crea una notificación interna para un usuario del panel/staff o un cliente.
 * `dedupeKey` hace la creación idempotente (devuelve null si ya existía).
 */
export async function createInternalNotification(
  input: CreateInternalNotificationInput,
  db: DbClient = prisma,
): Promise<string | null> {
  if (!input.userId && !input.customerId) {
    throw new Error("La notificación interna necesita userId o customerId.");
  }
  const kind = input.kind.trim().slice(0, 80);
  const title = input.title.trim().slice(0, 300);
  const body = input.body.trim().slice(0, 4000);
  if (!kind || !title || !body) {
    throw new Error("La notificación interna necesita kind, título y cuerpo.");
  }
  const metadata = input.metadata ?? {};
  assertSafeInternalContent({ title, body, metadata });
  if (input.dedupeKey) {
    const existing = await db.internalNotification.findUnique({
      where: { dedupeKey: input.dedupeKey },
      select: { id: true },
    });
    if (existing) return null;
  }
  try {
    const created = await db.internalNotification.create({
      data: {
        userId: input.userId ?? null,
        customerId: input.customerId ?? null,
        bookingId: input.bookingId ?? null,
        kind,
        title,
        body,
        metadata,
        dedupeKey: input.dedupeKey ?? null,
        ...(input.createdAt ? { createdAt: input.createdAt } : {}),
      },
      select: { id: true },
    });
    return created.id;
  } catch (error) {
    if ((error as { code?: string }).code === "P2002") return null;
    throw error;
  }
}

export interface ListInternalNotificationsFilters {
  unreadOnly?: boolean;
  includeDismissed?: boolean;
  kind?: string;
  bookingId?: string;
  limit?: number;
}

export async function listInternalNotifications(
  ownerInput: InternalNotificationOwner | string,
  filtersOrLimit: ListInternalNotificationsFilters | number = {},
  db: DbClient = prisma,
): Promise<InternalNotification[]> {
  const owner = normalizeOwner(ownerInput);
  const filters: ListInternalNotificationsFilters =
    typeof filtersOrLimit === "number"
      ? { limit: filtersOrLimit }
      : filtersOrLimit;
  const limit = Math.min(Math.max(Math.floor(filters.limit ?? 50), 1), 200);
  return db.internalNotification.findMany({
    where: {
      ...recipientFilter(owner),
      ...(filters.unreadOnly ? { readAt: null } : {}),
      ...(filters.includeDismissed ? {} : { dismissedAt: null }),
      ...(filters.kind ? { kind: filters.kind.slice(0, 80) } : {}),
      ...(filters.bookingId ? { bookingId: filters.bookingId.slice(0, 64) } : {}),
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit,
  });
}

export async function countUnread(
  ownerInput: InternalNotificationOwner | string,
  db: DbClient = prisma,
): Promise<number> {
  const owner = normalizeOwner(ownerInput);
  return db.internalNotification.count({
    where: {
      ...recipientFilter(owner),
      readAt: null,
      dismissedAt: null,
    },
  });
}

export interface MarkInternalNotificationReadInput
  extends InternalNotificationOwner {
  id?: string;
  notificationId?: string;
  actorUserId?: string | null;
  now?: Date;
  audit?: boolean;
  db?: DbClient;
}

export async function markInternalNotificationRead(
  inputOrId: string | MarkInternalNotificationReadInput,
  ownerOrOptions: InternalNotificationOwner & {
    now?: Date;
    actorUserId?: string | null;
    audit?: boolean;
  } = {},
  db: DbClient = prisma,
): Promise<boolean> {
  const input: MarkInternalNotificationReadInput =
    typeof inputOrId === "string"
      ? {
          id: inputOrId,
          ...ownerOrOptions,
          db,
        }
      : inputOrId;
  const id = input.id ?? input.notificationId;
  if (!id) throw new Error("Falta la notificación interna.");
  const client = input.db ?? db;
  const owner: InternalNotificationOwner = {
    userId: input.userId ?? ownerOrOptions.userId,
    customerId: input.customerId ?? ownerOrOptions.customerId,
  };
  const now = input.now ?? ownerOrOptions.now ?? new Date();
  const hasOwner = Boolean(owner.userId || owner.customerId);
  const existing = await client.internalNotification.findFirst({
    where: {
      id,
      ...(hasOwner ? recipientFilter(owner) : {}),
    },
    select: { id: true, readAt: true, bookingId: true },
  });
  if (!existing) return false;
  if (!existing.readAt) {
    await client.internalNotification.update({
      where: { id },
      data: { readAt: now },
    });
    const actorUserId =
      input.actorUserId ?? ownerOrOptions.actorUserId ?? null;
    const shouldAudit =
      (input.audit ?? ownerOrOptions.audit) !== false && Boolean(actorUserId);
    if (shouldAudit && actorUserId) {
      await writeAuditEvent(client, {
        eventType: AUDIT_EVENT_TYPES.notificationInAppRead,
        entityType: "InternalNotification",
        entityId: existing.id,
        bookingId: existing.bookingId,
        actor: await resolveAuditActor(client, {
          actorUserId,
          channel: "panel",
        }),
        reason: "Notificación interna marcada como leída",
        oldValues: { changedFields: [] },
        newValues: { changedFields: ["readAt"] },
        customerVisible: false,
        createdAt: now,
      });
    }
  }
  return true;
}

export async function markAllRead(
  ownerInput: InternalNotificationOwner | string,
  options: {
    now?: Date;
    db?: DbClient;
  } = {},
): Promise<number> {
  const owner = normalizeOwner(ownerInput);
  const db = options.db ?? prisma;
  const now = options.now ?? new Date();
  const updated = await db.internalNotification.updateMany({
    where: {
      ...recipientFilter(owner),
      readAt: null,
      dismissedAt: null,
    },
    data: { readAt: now },
  });
  return updated.count;
}

export interface DismissInternalNotificationInput
  extends InternalNotificationOwner {
  id?: string;
  notificationId?: string;
  now?: Date;
  db?: DbClient;
}

export async function dismissInternalNotification(
  inputOrId: string | DismissInternalNotificationInput,
  ownerOrOptions: InternalNotificationOwner & { now?: Date } = {},
  db: DbClient = prisma,
): Promise<boolean> {
  const input: DismissInternalNotificationInput =
    typeof inputOrId === "string"
      ? { id: inputOrId, ...ownerOrOptions, db }
      : inputOrId;
  const id = input.id ?? input.notificationId;
  if (!id) throw new Error("Falta la notificación interna.");
  const client = input.db ?? db;
  const owner: InternalNotificationOwner = {
    userId: input.userId ?? ownerOrOptions.userId,
    customerId: input.customerId ?? ownerOrOptions.customerId,
  };
  const hasOwner = Boolean(owner.userId || owner.customerId);
  const now = input.now ?? ownerOrOptions.now ?? new Date();
  const existing = await client.internalNotification.findFirst({
    where: {
      id,
      ...(hasOwner ? recipientFilter(owner) : {}),
    },
    select: { id: true, readAt: true },
  });
  if (!existing) return false;
  await client.internalNotification.update({
    where: { id },
    data: {
      dismissedAt: now,
      ...(existing.readAt ? {} : { readAt: now }),
    },
  });
  return true;
}

export const dismiss = dismissInternalNotification;

/**
 * Descarta notificaciones internas obsoletas de una reserva (por ejemplo,
 * avisos de "nueva reserva" cuando la reserva se modifica o cancela).
 */
export async function supersedeInternalNotificationsForBooking(
  db: DbClient,
  input: {
    bookingId: string;
    kinds?: readonly string[];
    now?: Date;
  },
): Promise<number> {
  const now = input.now ?? new Date();
  const updated = await db.internalNotification.updateMany({
    where: {
      bookingId: input.bookingId,
      dismissedAt: null,
      ...(input.kinds && input.kinds.length > 0
        ? { kind: { in: [...input.kinds] } }
        : {}),
    },
    data: { dismissedAt: now },
  });
  return updated.count;
}

/**
 * Descarta notificaciones internas cuya dedupeKey empieza por el prefijo
 * (usado para retirar avisos de ofertas de waitlist ya cerradas).
 */
export async function dismissInternalNotificationsByDedupePrefix(
  db: DbClient,
  prefix: string,
  now = new Date(),
): Promise<number> {
  if (!prefix) return 0;
  const updated = await db.internalNotification.updateMany({
    where: {
      dedupeKey: { startsWith: prefix },
      dismissedAt: null,
    },
    data: { dismissedAt: now },
  });
  return updated.count;
}
