import {
  Prisma,
  type BookingNotificationKind,
  type BookingNotificationStatus,
  type PrismaClient,
} from "@prisma/client";

import { prisma } from "../lib/prisma";

type DbClient = Prisma.TransactionClient | PrismaClient;

export const DEFAULT_MAX_ATTEMPTS = 5;
export const DEFAULT_LEASE_MS = 60_000;
export const MAX_RETRY_DELAY_MS = 60 * 60_000;

/**
 * Semántica de entrega: at-least-once.
 *
 * El claim y el lease evitan dos workers simultáneos sobre el mismo mensaje,
 * pero un worker puede enviar al proveedor y caer antes de marcar `sent`; al
 * expirar el lease otro worker lo reintenta y el proveedor puede recibir un
 * duplicado. Nunca se promete exactly-once.
 */
export const OUTBOX_DELIVERY_SEMANTICS = "at-least-once" as const;

/**
 * Mensajes anteriores que quedan obsoletos cuando se encola uno nuevo del
 * mismo booking. Los mensajes superseded no se reclaman ni se envían.
 */
export const SUPERSEDED_KINDS: Record<
  BookingNotificationKind,
  readonly BookingNotificationKind[]
> = {
  booking_created: [],
  booking_confirmed: [
    "booking_created",
    "booking_modified",
    "booking_reminder",
  ],
  booking_modified: [
    "booking_created",
    "booking_modified",
    "booking_reminder",
  ],
  booking_cancelled: [
    "booking_created",
    "booking_confirmed",
    "booking_modified",
    "booking_reminder",
  ],
  booking_reminder: [],
};

export function supersededKindsFor(
  kind: BookingNotificationKind,
): readonly BookingNotificationKind[] {
  return SUPERSEDED_KINDS[kind];
}

/** Backoff exponencial acotado: 1 min, 2, 4, 8... hasta 1 h. */
export function retryDelayMs(attempts: number): number {
  const safeAttempts = Math.max(1, Math.floor(attempts));
  return Math.min(
    MAX_RETRY_DELAY_MS,
    60_000 * 2 ** (safeAttempts - 1),
  );
}

export function shouldDeadLetter(
  attempts: number,
  maxAttempts: number = DEFAULT_MAX_ATTEMPTS,
): boolean {
  return attempts >= Math.max(1, maxAttempts);
}

/**
 * Patrones de secretos que nunca deben persistirse en el outbox (tokens de
 * acceso a reserva, verificaciones de invitado, OTP o enlaces con token).
 */
const SECRET_TOKEN_PATTERNS: readonly RegExp[] = [
  /[?&](?:token|code|otp)=/i,
  /\/reserva\/[A-Za-z0-9_-]{20,}/,
  /\/reservar\/verificar\?token=/i,
];

export function containsSecretToken(content: string): boolean {
  return SECRET_TOKEN_PATTERNS.some((pattern) => pattern.test(content));
}

export function assertOutboxContentSafe(input: {
  subject: string;
  text: string;
  html?: string | null;
}): void {
  const joined = [input.subject, input.text, input.html ?? ""].join("\n");
  if (containsSecretToken(joined)) {
    throw new Error(
      "El contenido de la notificación incluye un token o enlace secreto y no puede guardarse en el outbox.",
    );
  }
}

export interface OutboxMessage {
  id: string;
  bookingId: string;
  kind: BookingNotificationKind;
  dedupeKey: string;
  version: number;
  recipient: string;
  subject: string;
  text: string;
  html: string | null;
  status: BookingNotificationStatus;
  attempts: number;
  maxAttempts: number;
  scheduledFor: Date;
  leaseExpiresAt: Date | null;
  lockedBy: string | null;
}

export interface OutboxMessageInput {
  bookingId: string;
  kind: BookingNotificationKind;
  dedupeKey: string;
  recipient: string;
  subject: string;
  text: string;
  html?: string | null;
  scheduledFor?: Date;
  maxAttempts?: number;
  now?: Date;
}

/**
 * Crea un mensaje de outbox dentro de la transacción del caso de uso. Antes
 * de insertarlo marca como `superseded` los mensajes obsoletos aún no
 * reclamados del mismo booking y asigna la siguiente versión monótona.
 */
export async function createOutboxMessage(
  tx: Prisma.TransactionClient,
  input: OutboxMessageInput,
): Promise<{ id: string; version: number } | null> {
  assertOutboxContentSafe(input);
  const now = input.now ?? new Date();

  const existing = await tx.notificationMessage.findUnique({
    where: { dedupeKey: input.dedupeKey },
    select: { id: true },
  });
  if (existing) {
    return null;
  }

  const last = await tx.notificationMessage.aggregate({
    where: { bookingId: input.bookingId },
    _max: { version: true },
  });
  const version = (last._max.version ?? 0) + 1;

  const obsoleteKinds = supersededKindsFor(input.kind);
  if (obsoleteKinds.length > 0) {
    await tx.notificationMessage.updateMany({
      where: {
        bookingId: input.bookingId,
        kind: { in: [...obsoleteKinds] },
        status: { in: ["pending", "failed"] },
        // Un mensaje con lease activo ya está en vuelo: no se toca.
        OR: [{ leaseExpiresAt: null }, { leaseExpiresAt: { lte: now } }],
      },
      data: {
        status: "superseded",
        supersededAt: now,
        supersededByVersion: version,
        lockedAt: null,
        lockedBy: null,
        leaseExpiresAt: null,
      },
    });
  }

  const created = await tx.notificationMessage.create({
    data: {
      bookingId: input.bookingId,
      kind: input.kind,
      dedupeKey: input.dedupeKey,
      version,
      recipient: input.recipient,
      subject: input.subject,
      text: input.text,
      html: input.html ?? null,
      status: "pending",
      attempts: 0,
      maxAttempts: input.maxAttempts ?? DEFAULT_MAX_ATTEMPTS,
      scheduledFor: input.scheduledFor ?? now,
    },
    select: { id: true },
  });
  return { id: created.id, version };
}

/**
 * Claim atómico con `FOR UPDATE SKIP LOCKED`: dos workers concurrentes nunca
 * reciben el mismo mensaje. El lease permite recuperar mensajes cuyo worker
 * murió antes de marcarlos como enviados/fallidos.
 */
export async function claimNotificationMessages(
  db: DbClient,
  input: {
    limit: number;
    workerId: string;
    now: Date;
    leaseMs?: number;
    /** Uso interno para el reenvío manual de un único mensaje. */
    notificationId?: string;
  },
): Promise<OutboxMessage[]> {
  const limit = Math.max(1, Math.min(500, Math.floor(input.limit)));
  const leaseUntil = new Date(
    input.now.getTime() + (input.leaseMs ?? DEFAULT_LEASE_MS),
  );
  const idFilter = input.notificationId
    ? Prisma.sql`AND "id" = ${input.notificationId}`
    : Prisma.empty;
  return db.$queryRaw<OutboxMessage[]>`
    WITH candidates AS (
      SELECT "id"
      FROM "NotificationMessage"
      WHERE "status" IN (
          'pending'::"BookingNotificationStatus",
          'failed'::"BookingNotificationStatus"
        )
        AND "scheduledFor" <= ${input.now}
        AND ("leaseExpiresAt" IS NULL OR "leaseExpiresAt" <= ${input.now})
        AND "attempts" < "maxAttempts"
        ${idFilter}
      ORDER BY "scheduledFor" ASC, "createdAt" ASC
      LIMIT ${limit}
      FOR UPDATE SKIP LOCKED
    )
    UPDATE "NotificationMessage" AS m
    SET "lockedAt" = ${input.now},
        "lockedBy" = ${input.workerId},
        "leaseExpiresAt" = ${leaseUntil},
        "lastAttemptAt" = ${input.now},
        "attempts" = m."attempts" + 1,
        "updatedAt" = ${input.now}
    FROM candidates c
    WHERE m."id" = c."id"
    RETURNING
      m."id",
      m."bookingId",
      m."kind"::text AS "kind",
      m."dedupeKey",
      m."version",
      m."recipient",
      m."subject",
      m."text",
      m."html",
      m."status"::text AS "status",
      m."attempts",
      m."maxAttempts",
      m."scheduledFor",
      m."leaseExpiresAt",
      m."lockedBy"
  `;
}

export async function completeOutboxSuccess(
  db: DbClient,
  input: {
    id: string;
    workerId: string;
    now: Date;
  },
): Promise<boolean> {
  const updated = await db.notificationMessage.updateMany({
    where: {
      id: input.id,
      lockedBy: input.workerId,
      status: { in: ["pending", "failed"] },
    },
    data: {
      status: "sent",
      sentAt: input.now,
      lastError: null,
      lockedAt: null,
      lockedBy: null,
      leaseExpiresAt: null,
    },
  });
  return updated.count === 1;
}

export async function completeOutboxFailure(
  db: DbClient,
  input: {
    id: string;
    workerId: string;
    attempts: number;
    maxAttempts: number;
    error: string;
    now: Date;
  },
): Promise<{
  deadLettered: boolean;
  scheduledFor: Date | null;
  updated: boolean;
}> {
  const deadLettered = shouldDeadLetter(input.attempts, input.maxAttempts);
  const scheduledFor = deadLettered
    ? null
    : new Date(input.now.getTime() + retryDelayMs(input.attempts));
  const updated = await db.notificationMessage.updateMany({
    where: {
      id: input.id,
      lockedBy: input.workerId,
      status: { in: ["pending", "failed"] },
    },
    data: {
      status: deadLettered ? "dead_letter" : "failed",
      lastError: input.error.slice(0, 1000),
      ...(deadLettered
        ? { deadLetteredAt: input.now, scheduledFor: input.now }
        : { scheduledFor: scheduledFor ?? input.now }),
      lockedAt: null,
      lockedBy: null,
      leaseExpiresAt: null,
    },
  });
  return { deadLettered, scheduledFor, updated: updated.count === 1 };
}

/**
 * Reenvío manual: no envía en línea; devuelve el mensaje a la cola para que
 * el worker lo entregue. Rechaza mensajes obsoletos o actualmente en vuelo.
 */
export async function requeueNotificationMessage(
  id: string,
  options: { now?: Date } = {},
): Promise<{ ok: true } | { ok: false; message: string }> {
  const now = options.now ?? new Date();
  return prisma.$transaction(async (tx) => {
    const existing = await tx.notificationMessage.findUnique({
      where: { id },
      select: {
        id: true,
        status: true,
        leaseExpiresAt: true,
      },
    });
    if (!existing) {
      return { ok: false as const, message: "Notificación no encontrada." };
    }
    if (existing.status === "superseded") {
      return {
        ok: false as const,
        message:
          "La notificación está reemplazada por una versión más reciente y no se reenviará.",
      };
    }
    if (
      existing.leaseExpiresAt &&
      existing.leaseExpiresAt.getTime() > now.getTime()
    ) {
      return {
        ok: false as const,
        message: "La notificación se está enviando ahora mismo. Inténtalo en un momento.",
      };
    }
    const updated = await tx.notificationMessage.updateMany({
      where: {
        id,
        status: { not: "superseded" },
        OR: [{ leaseExpiresAt: null }, { leaseExpiresAt: { lte: now } }],
      },
      data: {
        status: "pending",
        attempts: 0,
        lastError: null,
        scheduledFor: now,
        lockedAt: null,
        lockedBy: null,
        leaseExpiresAt: null,
        deadLetteredAt: null,
      },
    });
    if (updated.count !== 1) {
      return {
        ok: false as const,
        message: "No se pudo reencolar la notificación. Inténtalo de nuevo.",
      };
    }
    return { ok: true as const };
  });
}
