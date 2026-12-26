import { createHash, randomUUID, timingSafeEqual } from "node:crypto";

import { expireExpiredGroupSessionEnrollments } from "../domain/group-sessions";
import { expireExpiredWaitlistOffers } from "../domain/waitlist";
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
};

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
  const summary: SchedulerResult = {
    ok: true,
    ...reminders,
    ...outbox,
    expiredGroupEnrollments,
    expiredWaitlistOffers,
  };
  console.log("scheduler-notifications", {
    mode: input.mode,
    ...summary,
  });
  return summary;
}
