export interface SequenceItemInput {
  durationMinutes: number;
  bufferBeforeMinutes?: number;
  bufferAfterMinutes?: number;
}

export interface SequencedItem {
  order: number;
  startsAt: Date;
  endsAt: Date;
  occupiedFrom: Date;
  allocationUntil: Date;
}

export interface SequenceResult {
  items: SequencedItem[];
  envelopeFrom: Date;
  envelopeUntil: Date;
}

/**
 * Secuencia canónica de items de una reserva independiente:
 * `S_1 = start`, `E_i = S_i + D_i`, `S_{i+1} = E_i + Bpost_i + Bpre_{i+1}`,
 * envelope `[S_1 - Bpre_1, E_N + Bpost_N + G)`.
 */
export function sequenceItems(input: {
  firstStart: Date;
  gapMinutes: number;
  items: readonly SequenceItemInput[];
}): SequenceResult {
  if (input.items.length === 0) throw new Error("La secuencia necesita al menos un item.");
  if (!Number.isFinite(input.gapMinutes) || input.gapMinutes < 0) {
    throw new Error("Gap global no válido.");
  }
  const items: SequencedItem[] = [];
  let cursor = input.firstStart.getTime();
  for (const [index, item] of input.items.entries()) {
    if (!Number.isFinite(item.durationMinutes) || item.durationMinutes <= 0) {
      throw new Error("Duración de item no válida.");
    }
    const before = item.bufferBeforeMinutes ?? 0;
    const after = item.bufferAfterMinutes ?? 0;
    if (before < 0 || after < 0) {
      throw new Error("Márgenes de item no válidos.");
    }
    const startsAt = new Date(cursor + before * 60_000);
    const endsAt = new Date(startsAt.getTime() + item.durationMinutes * 60_000);
    items.push({
      order: index + 1,
      startsAt,
      endsAt,
      occupiedFrom: new Date(startsAt.getTime() - before * 60_000),
      allocationUntil: new Date(endsAt.getTime() + after * 60_000),
    });
    cursor = endsAt.getTime() + after * 60_000;
  }
  const first = items[0];
  const last = items[items.length - 1];
  const firstBuffer = input.items[0].bufferBeforeMinutes ?? 0;
  const lastBuffer = input.items[input.items.length - 1].bufferAfterMinutes ?? 0;
  return {
    items,
    envelopeFrom: new Date(first.startsAt.getTime() - firstBuffer * 60_000),
    envelopeUntil: new Date(
      last.endsAt.getTime() + (lastBuffer + input.gapMinutes) * 60_000,
    ),
  };
}
