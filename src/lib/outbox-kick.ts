import { after } from "next/server";

import { processNotificationOutbox } from "./booking-notifications";

/**
 * Intento oportunista de entrega tras terminar la respuesta (no bloquea la
 * petición). El outbox ya está persistido en la transacción de dominio, así
 * que si este worker no llega a ejecutarse o falla, el scheduler lo recoge
 * igualmente. Puede ejecutarse en paralelo con otros workers porque el claim
 * usa SKIP LOCKED + lease.
 */
export function kickNotificationOutbox(limit = 10): void {
  try {
    after(async () => {
      try {
        await processNotificationOutbox({ limit });
      } catch (error) {
        console.error("No se pudo procesar el outbox tras la respuesta", {
          error: error instanceof Error ? error.message : String(error),
        });
      }
    });
  } catch {
    // Fuera de una request de Next (scripts/tests): lo recoge el scheduler.
  }
}
