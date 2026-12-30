import { randomBytes, randomUUID } from "node:crypto";

import { prisma } from "../lib/prisma";
import { sendGuestWaitlistOfferMessage } from "../lib/public-access-emails";
import { hashWaitlistAccessToken, WAITLIST_ACCESS_TOKEN_TTL_MS } from "./waitlist";

export const WAITLIST_EMAIL_DEFAULT_MAX_ATTEMPTS = 5;
export const WAITLIST_EMAIL_LEASE_MS = 60_000;
export const WAITLIST_EMAIL_RETRY_DELAY_MS = 60_000;

interface ClaimedWaitlistEmail {
  id: string;
  offerId: string;
  entryId: string;
  recipient: string;
  attempts: number;
  maxAttempts: number;
}

export interface ProcessWaitlistOfferEmailsResult {
  claimed: number;
  sent: number;
  failed: number;
  skipped: number;
  retried: number;
}

async function claimWaitlistEmails(input: {
  limit: number;
  workerId: string;
  now: Date;
  leaseMs: number;
}): Promise<ClaimedWaitlistEmail[]> {
  const leaseUntil = new Date(input.now.getTime() + input.leaseMs);
  return prisma.$queryRaw<ClaimedWaitlistEmail[]>`
    WITH candidates AS (
      SELECT "id"
      FROM "WaitlistOfferEmail"
      WHERE "status" = 'pending'
        AND "scheduledFor" <= ${input.now}
        AND ("leaseExpiresAt" IS NULL OR "leaseExpiresAt" <= ${input.now})
        AND "attempts" < "maxAttempts"
      ORDER BY "scheduledFor" ASC, "createdAt" ASC
      LIMIT ${input.limit}
      FOR UPDATE SKIP LOCKED
    )
    UPDATE "WaitlistOfferEmail" AS e
    SET "lockedAt" = ${input.now},
        "lockedBy" = ${input.workerId},
        "leaseExpiresAt" = ${leaseUntil},
        "attempts" = e."attempts" + 1,
        "updatedAt" = ${input.now}
    FROM candidates c
    WHERE e."id" = c."id"
    RETURNING
      e."id" AS "id",
      e."offerId" AS "offerId",
      e."entryId" AS "entryId",
      e."recipient" AS "recipient",
      e."attempts" AS "attempts",
      e."maxAttempts" AS "maxAttempts"
  `;
}

function targetLabel(input: {
  service: { name: string } | null;
  resource: { name: string } | null;
  session: { name: string } | null;
  staffName: string | null;
}): string | null {
  if (input.service?.name) {
    return input.staffName
      ? `${input.service.name} · ${input.staffName}`
      : input.service.name;
  }
  if (input.resource?.name) return input.resource.name;
  if (input.session?.name) return input.session.name;
  return null;
}

/**
 * Procesa el outbox de avisos de disponibilidad para invitados en lista de
 * espera. El token de acceso se emite solo en el momento del envío y nunca se
 * persiste en claro. Si la oferta caducó o ya no está activa, no se envía nada
 * y se marca como omitida.
 */
export async function processWaitlistOfferEmails(
  options: {
    now?: Date;
    workerId?: string;
    limit?: number;
    leaseMs?: number;
  } = {},
): Promise<ProcessWaitlistOfferEmailsResult> {
  const clock = () => options.now ?? new Date();
  const limit = Math.min(Math.max(Math.floor(options.limit ?? 25), 1), 200);
  const leaseMs = Math.max(1000, options.leaseMs ?? WAITLIST_EMAIL_LEASE_MS);
  let claimed = 0;
  let sent = 0;
  let failed = 0;
  let skipped = 0;
  let retried = 0;

  // A crash during the final attempt must not leave a permanently pending row.
  await prisma.$executeRaw`
    UPDATE "WaitlistOfferEmail"
    SET "status" = 'failed', "lastError" = 'Intentos agotados',
        "lockedAt" = NULL, "lockedBy" = NULL, "leaseExpiresAt" = NULL,
        "updatedAt" = ${clock()}
    WHERE "status" = 'pending' AND "attempts" >= "maxAttempts"
      AND ("leaseExpiresAt" IS NULL OR "leaseExpiresAt" <= ${clock()})`;
  for (let i = 0; i < limit; i += 1) {
    const now = clock();
    // Unique per claim even if the caller reuses workerId.
    const workerId = `${options.workerId ?? "waitlist-email"}:${randomUUID()}`;
    const [row] = await claimWaitlistEmails({ limit: 1, workerId, now, leaseMs });
    if (!row) break;
    claimed += 1;
    const fence = () => ({
      id: row.id, status: "pending", lockedBy: workerId,
      attempts: row.attempts, leaseExpiresAt: { gt: clock() },
    });
    try {
      const offer = await prisma.waitlistOffer.findUnique({
        where: { id: row.offerId },
        include: {
          entry: {
            include: {
              service: { select: { name: true } },
              resource: { select: { name: true } },
              session: { select: { name: true } },
            },
          },
          staff: { select: { firstName: true, lastName: true } },
          resource: { select: { name: true } },
          session: { select: { name: true } },
        },
      });
      const entry = offer?.entry;
      if (
        !offer ||
        !entry ||
        offer.status !== "active" ||
        offer.expiresAt.getTime() <= clock().getTime() ||
        entry.status !== "offered" ||
        entry.customerId ||
        entry.guestEmail?.trim() !== row.recipient
      ) {
        const result = await prisma.waitlistOfferEmail.updateMany({
          where: fence(),
          data: {
            status: "skipped",
            lastError: "Oferta no activa, caducada o entrada sin correo de invitado",
            lockedAt: null,
            lockedBy: null,
            leaseExpiresAt: null,
          },
        });
        skipped += result.count;
        continue;
      }
      const settings = await prisma.businessSettings.findUnique({
        where: { id: 1 },
        select: { name: true, locale: true, timezone: true },
      });
      const token = randomBytes(32).toString("base64url");
      const prepared = await prisma.$transaction(async (tx) => {
        // Lock the claim and entry while validating; sending happens after commit.
        const owned = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT "id" FROM "WaitlistOfferEmail"
          WHERE "id" = ${row.id} AND "status" = 'pending'
            AND "lockedBy" = ${workerId} AND "attempts" = ${row.attempts}
            AND "leaseExpiresAt" > ${clock()} FOR UPDATE`;
        if (!owned.length) return false;
        const valid = await tx.$queryRaw<Array<{ id: string }>>`
          SELECT e."id" FROM "WaitlistEntry" e
          JOIN "WaitlistOffer" o ON o."entryId" = e."id"
          WHERE e."id" = ${row.entryId} AND e."status" = 'offered'
            AND e."customerId" IS NULL AND btrim(e."guestEmail") = ${row.recipient}
            AND o."id" = ${row.offerId} AND o."status" = 'active'
            AND o."expiresAt" > ${clock()}
          FOR UPDATE OF e, o`;
        if (!valid.length) return false;
        await tx.waitlistAccessToken.create({
          data: { entryId: entry.id, tokenHash: hashWaitlistAccessToken(token),
            expiresAt: new Date(clock().getTime() + WAITLIST_ACCESS_TOKEN_TTL_MS) },
        });
        return true;
      });
      if (!prepared) continue;
      // Recheck lease and offer immediately before invoking the provider.
      const eligible = await prisma.waitlistOfferEmail.findFirst({
        where: { ...fence(), offer: { status: "active", expiresAt: { gt: clock() } },
          entry: { status: "offered", customerId: null, guestEmail: entry.guestEmail } },
        select: { id: true },
      });
      if (!eligible) continue;
      const staffName = offer.staff
        ? `${offer.staff.firstName} ${offer.staff.lastName}`.trim()
        : null;
      await sendGuestWaitlistOfferMessage({
        email: row.recipient,
        name: entry.guestName?.trim() || "Invitado",
        token,
        startsAt: offer.startsAt,
        expiresAt: offer.expiresAt,
        timezone: settings?.timezone ?? "Europe/Madrid",
        targetLabel: targetLabel({
          service: entry.service,
          resource: entry.resource,
          session: entry.session,
          staffName,
        }),
      });
      const completed = await prisma.waitlistOfferEmail.updateMany({
        where: fence(),
        data: {
          status: "sent",
          sentAt: clock(),
          lastError: null,
          lockedAt: null,
          lockedBy: null,
          leaseExpiresAt: null,
        },
      });
      sent += completed.count;
    } catch {
      // Provider exceptions may contain credentials, URLs or recipient data.
      const message = "Error al enviar el aviso";
      const exhausted = row.attempts >= row.maxAttempts;
      const completed = await prisma.waitlistOfferEmail.updateMany({
        where: fence(),
        data: {
          status: exhausted ? "failed" : "pending",
          lastError: message,
          lockedAt: null,
          lockedBy: null,
          leaseExpiresAt: null,
          scheduledFor: new Date(
            clock().getTime() +
              (exhausted
                ? 0
                : WAITLIST_EMAIL_RETRY_DELAY_MS * 2 ** Math.max(0, row.attempts - 1)),
          ),
        },
      });
      if (exhausted) failed += completed.count;
      else retried += completed.count;
      console.error("No se pudo enviar el aviso de disponibilidad a invitado", {
        waitlistOfferEmailId: row.id,
        attempts: row.attempts,
        failed: exhausted,
        error: message,
      });
    }
  }
  return { claimed, sent, failed, skipped, retried };
}

export async function processWaitlistOfferEmailsBestEffort(): Promise<number> {
  try {
    const result = await processWaitlistOfferEmails();
    return result.sent;
  } catch {
    console.error("No se pudo procesar el outbox de avisos de lista de espera", {
      error: "Error de procesamiento",
    });
    return 0;
  }
}
