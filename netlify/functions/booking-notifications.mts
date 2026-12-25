import { runScheduler } from "../../src/lib/scheduler";

/**
 * Netlify Scheduled Function (cada 5 minutos): encola recordatorios de citas
 * confirmadas dentro de los próximos 30 minutos y procesa el outbox
 * transaccional (claim SKIP LOCKED/lease/reintentos/backoff/DLQ).
 *
 * Solo actúa si `SCHEDULER_MODE` es `netlify` (o está sin definir). Para
 * VPS/Docker usa `SCHEDULER_MODE=external` y el endpoint autenticado
 * `POST /api/scheduler/notifications`.
 */
export default async function bookingNotificationsHandler() {
  try {
    const result = await runScheduler({ mode: "netlify" });
    console.log("booking-notifications", result);
    return new Response(JSON.stringify(result), {
      status: 200,
      headers: { "content-type": "application/json" },
    });
  } catch (error) {
    console.error("booking-notifications failed", error);
    return new Response(JSON.stringify({ ok: false }), {
      status: 500,
      headers: { "content-type": "application/json" },
    });
  }
}

export const config = {
  schedule: "*/5 * * * *",
};
