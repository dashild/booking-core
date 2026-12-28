import type {
  BookingCommercialStatus,
  BookingFulfillmentStatus,
  Prisma,
} from "@prisma/client";

/**
 * Estado de presentación de una reserva. Se deriva siempre de la pareja de
 * estados persistidos (`commercialStatus`, `fulfillmentStatus`); no existe
 * ninguna columna `status` en `Booking`.
 */
export type BookingDisplayStatus =
  | "pending"
  | "confirmed"
  | "in_progress"
  | "completed"
  | "no_show"
  | "interrupted"
  | "cancelled"
  | "expired";

export const BOOKING_DISPLAY_STATUSES: readonly BookingDisplayStatus[] = [
  "pending",
  "confirmed",
  "in_progress",
  "completed",
  "cancelled",
  "no_show",
  "interrupted",
  "expired",
] as const;

export interface BookingStatePair {
  commercialStatus: BookingCommercialStatus;
  fulfillmentStatus: BookingFulfillmentStatus;
}

/**
 * Correspondencia única entre estado de presentación y pareja persistida.
 * Cualquier pareja fuera de esta tabla es inconsistente y se rechaza.
 */
export const BOOKING_DISPLAY_STATE_PAIRS: Record<
  BookingDisplayStatus,
  BookingStatePair
> = {
  pending: { commercialStatus: "pending", fulfillmentStatus: "scheduled" },
  confirmed: { commercialStatus: "confirmed", fulfillmentStatus: "scheduled" },
  in_progress: {
    commercialStatus: "confirmed",
    fulfillmentStatus: "in_progress",
  },
  completed: { commercialStatus: "confirmed", fulfillmentStatus: "completed" },
  no_show: { commercialStatus: "confirmed", fulfillmentStatus: "no_show" },
  interrupted: {
    commercialStatus: "confirmed",
    fulfillmentStatus: "interrupted",
  },
  cancelled: { commercialStatus: "cancelled", fulfillmentStatus: "cancelled" },
  expired: { commercialStatus: "expired", fulfillmentStatus: "cancelled" },
};

export function statePairForDisplayStatus(
  status: BookingDisplayStatus,
): BookingStatePair {
  const pair = BOOKING_DISPLAY_STATE_PAIRS[status];
  if (!pair) {
    throw new Error(`Estado de presentación desconocido: ${String(status)}.`);
  }
  return { ...pair };
}

/**
 * Valida que la pareja corresponda a un estado de presentación permitido y la
 * devuelve normalizada. Falla cerrado ante combinaciones imposibles.
 */
export function assertAllowedStatePair(
  pair: BookingStatePair,
): BookingStatePair {
  for (const status of BOOKING_DISPLAY_STATUSES) {
    const allowed = BOOKING_DISPLAY_STATE_PAIRS[status];
    if (
      allowed.commercialStatus === pair.commercialStatus &&
      allowed.fulfillmentStatus === pair.fulfillmentStatus
    ) {
      return { ...allowed };
    }
  }
  throw new Error(
    `Combinación de estados de reserva no permitida: ${pair.commercialStatus}/${pair.fulfillmentStatus}.`,
  );
}

export function deriveBookingDisplayStatus(
  input: BookingStatePair,
): BookingDisplayStatus {
  for (const status of BOOKING_DISPLAY_STATUSES) {
    const pair = BOOKING_DISPLAY_STATE_PAIRS[status];
    if (
      pair.commercialStatus === input.commercialStatus &&
      pair.fulfillmentStatus === input.fulfillmentStatus
    ) {
      return status;
    }
  }
  throw new Error(
    `Combinación de estados de reserva no permitida: ${input.commercialStatus}/${input.fulfillmentStatus}.`,
  );
}

/** Filtro Prisma equivalente al estado de presentación indicado. */
export function displayStatusWhere(
  status: BookingDisplayStatus,
): Prisma.BookingWhereInput {
  const pair = statePairForDisplayStatus(status);
  return {
    commercialStatus: pair.commercialStatus,
    fulfillmentStatus: pair.fulfillmentStatus,
  };
}

/**
 * Estados no terminales: la reserva sigue en curso comercial o de prestación.
 */
const ACTIVE_DISPLAY_STATUSES: readonly BookingDisplayStatus[] = [
  "pending",
  "confirmed",
  "in_progress",
] as const;

/** Estados terminales: ya no admiten transiciones de ciclo de vida. */
const FINAL_DISPLAY_STATUSES: readonly BookingDisplayStatus[] = [
  "completed",
  "cancelled",
  "no_show",
  "interrupted",
  "expired",
] as const;

/**
 * Estados terminales que conservan su ocupación (no liberan automáticamente).
 * `cancelled` y `expired` sí liberan allocations/recursos al transitar.
 */
const OCCUPYING_FINAL_DISPLAY_STATUSES: readonly BookingDisplayStatus[] = [
  "completed",
  "no_show",
  "interrupted",
] as const;

export function isActiveDisplayStatus(status: BookingDisplayStatus): boolean {
  return ACTIVE_DISPLAY_STATUSES.includes(status);
}

export function isFinalDisplayStatus(status: BookingDisplayStatus): boolean {
  return FINAL_DISPLAY_STATUSES.includes(status);
}

export function isOccupyingFinalDisplayStatus(
  status: BookingDisplayStatus,
): boolean {
  return OCCUPYING_FINAL_DISPLAY_STATUSES.includes(status);
}

export const ACTIVE_BOOKING_DISPLAY_STATUSES: readonly BookingDisplayStatus[] =
  ACTIVE_DISPLAY_STATUSES;
export const FINAL_BOOKING_DISPLAY_STATUSES: readonly BookingDisplayStatus[] =
  FINAL_DISPLAY_STATUSES;
export const OCCUPYING_FINAL_BOOKING_DISPLAY_STATUSES: readonly BookingDisplayStatus[] =
  OCCUPYING_FINAL_DISPLAY_STATUSES;

/**
 * Resumen de `Booking.fulfillmentStatus` para reservas multi-item mantenido por
 * dominio (único escritor: lifecycle/cotización/cancelación parcial). La verdad
 * por línea vive en `BookingItem.fulfillment`. Reglas:
 * - Sin items activos (todos cancelados) => `cancelled`.
 * - Algún item activo `in_progress` => `in_progress`.
 * - Todos los items activos `completed` => `completed`.
 * - Todos los items activos `no_show` => `no_show`.
 * - Todos los items activos `interrupted` => `interrupted`.
 * - Cualquier otra combinación => `scheduled`.
 */
export function summarizeBookingFulfillment(
  fulfillments: readonly BookingFulfillmentStatus[],
): BookingFulfillmentStatus {
  const active = fulfillments.filter((value) => value !== "cancelled");
  if (active.length === 0) return "cancelled";
  if (active.some((value) => value === "in_progress")) return "in_progress";
  if (active.every((value) => value === "completed")) return "completed";
  if (active.every((value) => value === "no_show")) return "no_show";
  if (active.every((value) => value === "interrupted")) return "interrupted";
  return "scheduled";
}
