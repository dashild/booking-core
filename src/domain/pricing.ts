export interface PackPricingItemInput {
  order: number;
  quantity: number;
  unitPriceCents: number;
}

export interface PackLinePrice {
  order: number;
  quantity: number;
  unitPriceCents: number;
  lineTotalCents: number;
}

export interface PackPriceResult {
  totalCents: number;
  lines: PackLinePrice[];
}

function assertCents(value: number, label: string): number {
  if (!Number.isInteger(value) || value < 0) {
    throw new Error(`${label} debe ser un entero no negativo.`);
  }
  return value;
}

/**
 * Reparto exacto en céntimos por el método del mayor resto, determinista por
 * orden de línea. La suma de resultados es exactamente `totalCents`.
 */
export function allocateProportionalCents(
  totalCents: number,
  weights: readonly number[],
): number[] {
  const total = assertCents(totalCents, "El importe total");
  if (weights.length === 0) return [];
  const normalizedWeights = weights.map((weight, index) => {
    if (!Number.isFinite(weight) || weight < 0) {
      throw new Error(`Peso de línea no válido (${index}).`);
    }
    return weight;
  });
  const weightSum = normalizedWeights.reduce((sum, weight) => sum + weight, 0);
  const effective =
    weightSum > 0 ? normalizedWeights : normalizedWeights.map(() => 1);
  const effectiveSum =
    weightSum > 0 ? weightSum : normalizedWeights.length;
  const raw = effective.map((weight) => (total * weight) / effectiveSum);
  const floors = raw.map((value) => Math.floor(value));
  let remainder = total - floors.reduce((sum, value) => sum + value, 0);
  const order = raw
    .map((value, index) => ({ index, fraction: value - Math.floor(value) }))
    .sort(
      (left, right) =>
        right.fraction - left.fraction || left.index - right.index,
    );
  for (let cursor = 0; remainder > 0 && order.length > 0; cursor += 1) {
    const entry = order[cursor % order.length]!;
    floors[entry.index] = (floors[entry.index] ?? 0) + 1;
    remainder -= 1;
  }
  return floors;
}

/**
 * Precio de pack `sum` (suma exacta de líneas) o `fixed` (precio fijo
 * prorrateado exacto entre líneas por su base, nunca por interpolación).
 */
export function pricePack(input: {
  pricingMode: "sum" | "fixed";
  fixedPriceCents?: number | null;
  items: readonly PackPricingItemInput[];
}): PackPriceResult {
  if (input.items.length === 0) {
    throw new Error("El pack necesita al menos un item.");
  }
  const items = [...input.items].sort((left, right) => left.order - right.order);
  for (const item of items) {
    if (!Number.isInteger(item.quantity) || item.quantity <= 0) {
      throw new Error("La cantidad del pack debe ser positiva.");
    }
    assertCents(item.unitPriceCents, "El precio unitario");
  }
  const baseLines = items.map((item) =>
    item.quantity * item.unitPriceCents,
  );
  const sumTotal = baseLines.reduce((sum, value) => sum + value, 0);
  if (input.pricingMode === "sum") {
    return {
      totalCents: sumTotal,
      lines: items.map((item, index) => ({
        ...item,
        lineTotalCents: baseLines[index] ?? 0,
      })),
    };
  }
  if (input.fixedPriceCents === null || input.fixedPriceCents === undefined) {
    throw new Error("El pack fijo necesita precio fijo.");
  }
  const total = assertCents(input.fixedPriceCents, "El precio fijo");
  const weights = baseLines.some((value) => value > 0)
    ? baseLines
    : items.map((item) => item.quantity);
  const allocated = allocateProportionalCents(total, weights);
  return {
    totalCents: total,
    lines: items.map((item, index) => ({
      ...item,
      lineTotalCents: allocated[index] ?? 0,
    })),
  };
}

export function validatePackPartialCancellation(input: {
  divisible: boolean;
  cancelledCount: number;
  totalCount: number;
}): void {
  if (input.cancelledCount <= 0 || input.cancelledCount > input.totalCount) {
    throw new Error("Cantidad a cancelar no válida.");
  }
  if (input.cancelledCount < input.totalCount && !input.divisible) {
    throw new Error(
      "El pack no es divisible: solo puede cancelarse completo.",
    );
  }
}

/**
 * En un pack divisible, cancelar una parte reduce el importe asignado de esa
 * parte sin re-prorratear el precio de las líneas restantes.
 */
export function remainingPackTotal(
  lines: readonly PackLinePrice[],
  cancelledOrders: readonly number[],
): number {
  const cancelled = new Set(cancelledOrders);
  return lines
    .filter((line) => !cancelled.has(line.order))
    .reduce((sum, line) => sum + line.lineTotalCents, 0);
}
