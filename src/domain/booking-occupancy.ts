import type { BookingFulfillmentStatus } from "@prisma/client";

export interface BookingItemLike {
  staffId: string | null;
  serviceId: string;
  order?: number;
  fulfillment?: BookingFulfillmentStatus;
  startsAt: Date;
  endsAt: Date;
  bufferBeforeMinutes: number;
  bufferAfterMinutes: number;
  gapMinutes: number;
  durationMinutes?: number;
}

export interface OccupiedRange {
  occupiedFrom: Date;
  allocationUntil: Date;
  occupiedUntil: Date;
}

/**
 * Rango de ocupación de un item según sus márgenes y el gap global.
 * `occupiedFrom` incluye `bufferBeforeMinutes`, `allocationUntil` incluye
 * `bufferAfterMinutes` y `occupiedUntil` añade además `gapMinutes`.
 */
export function itemOccupiedRange(item: {
  startsAt: Date;
  endsAt: Date;
  bufferBeforeMinutes: number;
  bufferAfterMinutes: number;
  gapMinutes: number;
}): OccupiedRange {
  return {
    occupiedFrom: new Date(
      item.startsAt.getTime() - item.bufferBeforeMinutes * 60_000,
    ),
    allocationUntil: new Date(
      item.endsAt.getTime() + item.bufferAfterMinutes * 60_000,
    ),
    occupiedUntil: new Date(
      item.endsAt.getTime() +
        (item.bufferAfterMinutes + item.gapMinutes) * 60_000,
    ),
  };
}

/** Staff distintos (no nulos) derivados de los items, en orden de items. */
export function uniqueBookingStaffIds(
  items: readonly { staffId: string | null }[],
): string[] {
  const seen = new Set<string>();
  const staffIds: string[] = [];
  for (const item of items) {
    if (item.staffId && !seen.has(item.staffId)) {
      seen.add(item.staffId);
      staffIds.push(item.staffId);
    }
  }
  return staffIds;
}

/**
 * Staff principal de una reserva (primer staff no nulo de sus items). Las
 * reservas de un solo profesional comparten este valor en todos los items; las
 * reservas solo de recurso devuelven `null` y su envelope/gaps quedan con
 * `staffId` nulo.
 */
export function primaryBookingStaffId(
  items: readonly { staffId: string | null }[],
): string | null {
  return uniqueBookingStaffIds(items)[0] ?? null;
}

export function activeBookingItems<
  T extends { fulfillment?: BookingFulfillmentStatus },
>(items: readonly T[]): T[] {
  return items.filter((item) => item.fulfillment !== "cancelled");
}

export interface BookingRangeSummary {
  startsAt: Date;
  endsAt: Date;
  occupiedFrom: Date;
  allocationUntil: Date;
  occupiedUntil: Date;
  durationMinutes: number;
}

/**
 * Resumen temporal derivado de los items activos (o de todos si no queda
 * ninguno activo). El `occupiedUntil` respeta el envelope si se aporta.
 */
export function summarizeBookingItemsTime(
  items: readonly BookingItemLike[],
  envelope?: { envelopeFrom: Date; envelopeUntil: Date } | null,
): BookingRangeSummary | null {
  const active = activeBookingItems(items);
  const source: readonly BookingItemLike[] = active.length > 0 ? active : items;
  if (source.length === 0) return null;
  const ordered = [...source].sort(
    (left, right) => left.startsAt.getTime() - right.startsAt.getTime(),
  );
  const first = ordered[0]!;
  const last = ordered[ordered.length - 1]!;
  const lastRange = itemOccupiedRange(last);
  const firstRange = itemOccupiedRange(first);
  let occupiedUntil = lastRange.occupiedUntil;
  for (const item of ordered) {
    const range = itemOccupiedRange(item);
    if (range.occupiedUntil.getTime() > occupiedUntil.getTime()) {
      occupiedUntil = range.occupiedUntil;
    }
  }
  if (envelope && envelope.envelopeUntil.getTime() > occupiedUntil.getTime()) {
    occupiedUntil = envelope.envelopeUntil;
  }
  return {
    startsAt: first.startsAt,
    endsAt: last.endsAt,
    occupiedFrom: envelope?.envelopeFrom ?? firstRange.occupiedFrom,
    allocationUntil: lastRange.allocationUntil,
    occupiedUntil,
    durationMinutes: ordered.reduce(
      (sum, item) =>
        sum +
        (item.durationMinutes ??
          Math.round(
            (item.endsAt.getTime() - item.startsAt.getTime()) / 60_000,
          )),
      0,
    ),
  };
}
