export interface BookingPolicy {
  allowCancellation: boolean;
  allowRescheduling: boolean;
  cancellationMinutes: number;
  reschedulingMinutes: number;
}

export interface BookingPolicyOverrides {
  allowCancellation?: boolean;
  allowRescheduling?: boolean;
  cancellationMinutes?: number;
  reschedulingMinutes?: number;
}

/**
 * Solo se aceptan claves conocidas y valores válidos del override JSON. Un
 * override inválido se ignora campo a campo (falla seguro al valor base).
 */
export function readPolicyOverrides(value: unknown): BookingPolicyOverrides {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const raw = value as Record<string, unknown>;
  const result: BookingPolicyOverrides = {};
  if (typeof raw.allowCancellation === "boolean") {
    result.allowCancellation = raw.allowCancellation;
  }
  if (typeof raw.allowRescheduling === "boolean") {
    result.allowRescheduling = raw.allowRescheduling;
  }
  if (
    typeof raw.cancellationMinutes === "number" &&
    Number.isInteger(raw.cancellationMinutes) &&
    raw.cancellationMinutes >= 0
  ) {
    result.cancellationMinutes = raw.cancellationMinutes;
  }
  if (
    typeof raw.reschedulingMinutes === "number" &&
    Number.isInteger(raw.reschedulingMinutes) &&
    raw.reschedulingMinutes >= 0
  ) {
    result.reschedulingMinutes = raw.reschedulingMinutes;
  }
  return result;
}

/**
 * Combina la política del negocio con overrides de servicio/StaffService.
 * Intersección más exigente: permitir solo si todas las capas permiten y usar
 * la antelación mínima mayor (más restrictiva). Un pack nunca relaja.
 */
export function resolveBookingPolicy(input: {
  settings: BookingPolicy;
  overrides?: readonly unknown[];
}): BookingPolicy {
  const policy: BookingPolicy = { ...input.settings };
  for (const override of input.overrides ?? []) {
    const values = readPolicyOverrides(override);
    if (typeof values.allowCancellation === "boolean") {
      policy.allowCancellation =
        policy.allowCancellation && values.allowCancellation;
    }
    if (typeof values.allowRescheduling === "boolean") {
      policy.allowRescheduling =
        policy.allowRescheduling && values.allowRescheduling;
    }
    if (typeof values.cancellationMinutes === "number") {
      policy.cancellationMinutes = Math.max(
        policy.cancellationMinutes,
        values.cancellationMinutes,
      );
    }
    if (typeof values.reschedulingMinutes === "number") {
      policy.reschedulingMinutes = Math.max(
        policy.reschedulingMinutes,
        values.reschedulingMinutes,
      );
    }
  }
  return policy;
}
