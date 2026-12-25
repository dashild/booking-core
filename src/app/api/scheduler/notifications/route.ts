import { NextResponse, type NextRequest } from "next/server";

import {
  resolveSchedulerMode,
  runScheduler,
  verifySchedulerSecret,
} from "../../../../lib/scheduler";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function providedSecret(request: NextRequest): string | null {
  const authorization = request.headers.get("authorization") ?? "";
  if (/^Bearer\s+/i.test(authorization)) {
    return authorization.replace(/^Bearer\s+/i, "").trim();
  }
  return request.headers.get("x-scheduler-secret");
}

/**
 * Endpoint para cron/worker externo (VPS/Docker). Solo está activo cuando
 * `SCHEDULER_MODE=external` y exige `SCHEDULER_SECRET` (Bearer o
 * `x-scheduler-secret`). La ejecución es idempotente y concurrente gracias al
 * claim `SKIP LOCKED` del outbox y a las claves de deduplicación.
 */
export async function POST(request: NextRequest) {
  if (resolveSchedulerMode() !== "external") {
    return NextResponse.json({ ok: false }, { status: 404 });
  }
  const expected = process.env.SCHEDULER_SECRET;
  if (!expected) {
    console.error("SCHEDULER_MODE=external sin SCHEDULER_SECRET configurado");
    return NextResponse.json(
      { ok: false, error: "Scheduler no configurado." },
      { status: 503 },
    );
  }
  if (!verifySchedulerSecret(providedSecret(request), expected)) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  try {
    const result = await runScheduler({ mode: "external" });
    return NextResponse.json(result);
  } catch (error) {
    console.error("scheduler-notifications failed", {
      error: error instanceof Error ? error.message : String(error),
    });
    return NextResponse.json({ ok: false }, { status: 500 });
  }
}
