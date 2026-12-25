export type EffectiveServiceLayer =
  | "service"
  | "serviceVariant"
  | "staffService"
  | "staffServiceVariant";

export interface EffectiveServiceValues {
  priceCents: number;
  durationMinutes: number;
  bufferBeforeMinutes: number;
  bufferAfterMinutes: number;
  bookableOnline: boolean;
  enabled: boolean;
  sources: {
    priceCents: EffectiveServiceLayer;
    durationMinutes: EffectiveServiceLayer;
    bufferBeforeMinutes: EffectiveServiceLayer;
    bufferAfterMinutes: EffectiveServiceLayer;
    bookableOnline: EffectiveServiceLayer;
  };
}

type OverrideValues = {
  priceCents?: number | null;
  durationMinutes?: number | null;
  bufferBeforeMinutes?: number | null;
  bufferAfterMinutes?: number | null;
  bookableOnline?: boolean | null;
};

export interface EffectiveServiceInput {
  service: EffectiveServiceValuesBase & {
    active?: boolean;
    archivedAt?: Date | null;
    translations?: unknown;
  };
  variant?: (OverrideValues & {
    active?: boolean;
    archivedAt?: Date | null;
  }) | null;
  staffService?: (OverrideValues & {
    enabled?: boolean;
    archivedAt?: Date | null;
  }) | null;
  staffServiceVariant?: (OverrideValues & {
    enabled?: boolean;
    archivedAt?: Date | null;
  }) | null;
}

interface EffectiveServiceValuesBase {
  priceCents: number;
  durationMinutes: number;
  bufferBeforeMinutes?: number | null;
  bufferAfterMinutes?: number | null;
  bookableOnline?: boolean | null;
}

function pickNumber(
  base: number,
  layers: Array<[EffectiveServiceLayer, number | null | undefined]>,
): { value: number; source: EffectiveServiceLayer } {
  let value = base;
  let source: EffectiveServiceLayer = "service";
  for (const [layer, candidate] of layers) {
    // null/undefined hereda; 0 es un valor explícito (p. ej. precio gratis o margen 0).
    if (typeof candidate === "number") {
      value = candidate;
      source = layer;
    }
  }
  return { value, source };
}

function pickBoolean(
  base: boolean,
  layers: Array<[EffectiveServiceLayer, boolean | null | undefined]>,
): { value: boolean; source: EffectiveServiceLayer } {
  let value = base;
  let source: EffectiveServiceLayer = "service";
  for (const [layer, candidate] of layers) {
    if (typeof candidate === "boolean") {
      value = candidate;
      source = layer;
    }
  }
  return { value, source };
}

/**
 * Resolver puro de valores efectivos de un servicio/prestación.
 * Precedencia por campo: StaffServiceVariant > StaffService > ServiceVariant > Service.
 * `null`/`undefined` heredan; `0` se respeta como valor explícito.
 * La elegibilidad (enabled) es un AND de puertas (archivado/inactivo/deshabilitado).
 */
export function resolveEffectiveService(
  input: EffectiveServiceInput,
): EffectiveServiceValues {
  const price = pickNumber(input.service.priceCents, [
    ["serviceVariant", input.variant?.priceCents],
    ["staffService", input.staffService?.priceCents],
    ["staffServiceVariant", input.staffServiceVariant?.priceCents],
  ]);
  const duration = pickNumber(input.service.durationMinutes, [
    ["serviceVariant", input.variant?.durationMinutes],
    ["staffService", input.staffService?.durationMinutes],
    ["staffServiceVariant", input.staffServiceVariant?.durationMinutes],
  ]);
  const bufferBefore = pickNumber(input.service.bufferBeforeMinutes ?? 0, [
    ["serviceVariant", input.variant?.bufferBeforeMinutes],
    ["staffService", input.staffService?.bufferBeforeMinutes],
    ["staffServiceVariant", input.staffServiceVariant?.bufferBeforeMinutes],
  ]);
  const bufferAfter = pickNumber(input.service.bufferAfterMinutes ?? 0, [
    ["serviceVariant", input.variant?.bufferAfterMinutes],
    ["staffService", input.staffService?.bufferAfterMinutes],
    ["staffServiceVariant", input.staffServiceVariant?.bufferAfterMinutes],
  ]);
  const bookableOnline = pickBoolean(input.service.bookableOnline ?? true, [
    ["staffService", input.staffService?.bookableOnline],
  ]);

  const serviceEnabled =
    input.service.active !== false && !input.service.archivedAt;
  const variantEnabled = !input.variant ||
    (input.variant.active !== false && !input.variant.archivedAt);
  const staffServiceEnabled = !input.staffService ||
    (input.staffService.enabled !== false && !input.staffService.archivedAt);
  const staffServiceVariantEnabled = !input.staffServiceVariant ||
    (input.staffServiceVariant.enabled !== false &&
      !input.staffServiceVariant.archivedAt);

  return {
    priceCents: price.value,
    durationMinutes: duration.value,
    bufferBeforeMinutes: bufferBefore.value,
    bufferAfterMinutes: bufferAfter.value,
    bookableOnline: bookableOnline.value,
    enabled:
      serviceEnabled &&
      variantEnabled &&
      staffServiceEnabled &&
      staffServiceVariantEnabled,
    sources: {
      priceCents: price.source,
      durationMinutes: duration.source,
      bufferBeforeMinutes: bufferBefore.source,
      bufferAfterMinutes: bufferAfter.source,
      bookableOnline: bookableOnline.source,
    },
  };
}
