import { createHash, randomUUID, timingSafeEqual } from "node:crypto";

import { expireExpiredGroupSessionEnrollments } from "../domain/group-sessions";
import {
  resolveRetentionSchedulerMode,
  runScheduledRetention,
  type RetentionSchedulerMode,
} from "../domain/privacy";
import { expireExpiredWaitlistOffers } from "../domain/waitlist";
import { processWaitlistOfferEmails } from "../domain/waitlist-emails";
import { prisma } from "./prisma";
import {
  processDueBookingReminders,
  processNotificationOutbox,
} from "./booking-notifications";

export type SchedulerMode = "netlify" | "external" | "none";

/**
 * Una única configuración de scheduler por instalación:
 * - `netlify`: solo la Scheduled Function de Netlify ejecuta el scheduler.
 * - `external`: solo el endpoint protegido con secreto (`POST /api/scheduler/notifications`).
 * - `none`: scheduler desactivado (mantenimiento/migración).
 * Si no se define, se usa `netlify` para compatibilidad con la instalación actual.
 * Un valor desconocido falla cerrado (`none`).
 */
export function resolveSchedulerMode(
  env: Record<string, string | undefined> = process.env,
): SchedulerMode {
  const raw = env.SCHEDULER_MODE?.trim().toLowerCase();
  if (!raw) return "netlify";
  if (raw === "netlify" || raw === "external" || raw === "none") return raw;
  return "none";
}

export function verifySchedulerSecret(
  provided: string | null | undefined,
  expected: string | null | undefined,
): boolean {
  if (!provided || !expected) return false;
  const left = createHash("sha256").update(provided).digest();
  const right = createHash("sha256").update(expected).digest();
  return timingSafeEqual(left, right);
}

export interface SchedulerResult {
  ok: true;
  skipped?: string;
  remindersQueued: number;
  claimed: number;
  delivered: number;
  failed: number;
  deadLettered: number;
  expiredGroupEnrollments: number;
  expiredWaitlistOffers: number;
  waitlistOfferEmailsClaimed: number;
  waitlistOfferEmailsSent: number;
  waitlistOfferEmailsFailed: number;
  waitlistOfferEmailsSkipped: number;
  waitlistOfferEmailsRetried: number;
  retentionMode: RetentionSchedulerMode;
  retentionRuns: number;
  retentionMatched: number;
  retentionSkipped: string | null;
  retentionError?: string;
}

const EMPTY_RESULT = {
  ok: true as const,
  remindersQueued: 0,
  claimed: 0,
  delivered: 0,
  failed: 0,
  deadLettered: 0,
  expiredGroupEnrollments: 0,
  expiredWaitlistOffers: 0,
  waitlistOfferEmailsClaimed: 0,
  waitlistOfferEmailsSent: 0,
  waitlistOfferEmailsFailed: 0,
  waitlistOfferEmailsSkipped: 0,
  waitlistOfferEmailsRetried: 0,
  retentionMode: "dry_run" as RetentionSchedulerMode,
  retentionRuns: 0,
  retentionMatched: 0,
  retentionSkipped: null as string | null,
};

function sanitizeSchedulerError(error: unknown): string {
  const raw =
    error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  return raw
    .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[redacted]")
    .replace(/\+?\d{6,15}/g, "[redacted]")
    .slice(0, 200);
}

export async function runScheduler(input: {
  mode: "netlify" | "external";
  now?: Date;
  workerId?: string;
  limit?: number;
}): Promise<SchedulerResult> {
  const configured = resolveSchedulerMode();
  if (configured === "none") {
    return { ...EMPTY_RESULT, skipped: "SCHEDULER_MODE=none" };
  }
  if (configured !== input.mode) {
    return { ...EMPTY_RESULT, skipped: `SCHEDULER_MODE=${configured}` };
  }
  const now = input.now ?? new Date();
  const reminders = await processDueBookingReminders(now);
  const outbox = await processNotificationOutbox({
    now,
    workerId: input.workerId ?? `scheduler-${randomUUID()}`,
    ...(input.limit ? { limit: input.limit } : {}),
  });
  const expiredGroupEnrollments = await expireExpiredGroupSessionEnrollments(
    prisma,
    now,
  );
  const expiredWaitlistOffers = await expireExpiredWaitlistOffers(prisma, now);
  const waitlistEmails = await processWaitlistOfferEmails({
    ...(input.now ? { now } : {}),
    ...(input.workerId ? { workerId: input.workerId } : {}),
    ...(input.limit ? { limit: input.limit } : {}),
  });

  let retentionMode: RetentionSchedulerMode = resolveRetentionSchedulerMode();
  let retentionRuns = 0;
  let retentionMatched = 0;
  let retentionSkipped: string | null = null;
  let retentionError: string | undefined;
  try {
    // Por defecto dry_run; execute solo con RETENTION_SCHEDULER_MODE=execute.
    const retention = await runScheduledRetention({ now });
    retentionMode = retention.mode;
    retentionRuns = retention.runs.length;
    retentionMatched = retention.totalMatched;
    retentionSkipped =
      retention.skippedReason ??
      (retention.skipped && retention.skipped.length > 0
        ? "already_ran"
        : null);
  } catch (error) {
    // Un fallo de retención no debe impedir recordatorios/outbox, pero se
    // reporta de forma visible (sin PII) en el resultado y en logs.
    retentionError = sanitizeSchedulerError(error);
    console.error("scheduler-retention-failed", {
      mode: input.mode,
      error: retentionError,
    });
  }

  const summary: SchedulerResult = {
    ok: true,
    ...reminders,
    ...outbox,
    expiredGroupEnrollments,
    expiredWaitlistOffers,
    waitlistOfferEmailsClaimed: waitlistEmails.claimed,
    waitlistOfferEmailsSent: waitlistEmails.sent,
    waitlistOfferEmailsFailed: waitlistEmails.failed,
    waitlistOfferEmailsSkipped: waitlistEmails.skipped,
    waitlistOfferEmailsRetried: waitlistEmails.retried,
    retentionMode,
    retentionRuns,
    retentionMatched,
    retentionSkipped,
    ...(retentionError ? { retentionError } : {}),
  };
  console.log("scheduler-notifications", {
    mode: input.mode,
    ...summary,
  });
  return summary;
}
