export interface ResourceUsage {
  start: Date | number;
  end: Date | number;
  quantity: number;
}

function toMs(value: Date | number): number {
  return value instanceof Date ? value.getTime() : value;
}

/**
 * Máximo de ocupación simultánea en intervalos semiabiertos [start, end)
 * mediante barrido de eventos. En el mismo instante, las salidas se procesan
 * antes que las entradas (fin antes que inicio).
 */
export function maxSimultaneousUsage(usages: readonly ResourceUsage[]): number {
  const events: Array<{ time: number; delta: number }> = [];
  for (const usage of usages) {
    const start = toMs(usage.start);
    const end = toMs(usage.end);
    if (!Number.isFinite(start) || !Number.isFinite(end) || start >= end) {
      throw new Error("Intervalo de uso no válido.");
    }
    if (!Number.isFinite(usage.quantity) || usage.quantity <= 0) {
      throw new Error("Cantidad de uso no válida.");
    }
    events.push({ time: start, delta: usage.quantity });
    events.push({ time: end, delta: -usage.quantity });
  }
  events.sort((left, right) => {
    if (left.time !== right.time) return left.time - right.time;
    // Fin antes que inicio en el mismo instante (intervalos semiabiertos).
    return left.delta - right.delta;
  });
  let current = 0;
  let maximum = 0;
  for (const event of events) {
    current += event.delta;
    if (current > maximum) maximum = current;
  }
  return maximum;
}

/**
 * Comprueba si un nuevo uso `quantity` cabe con capacidad `capacity` usando
 * máximo simultáneo (NO suma de intersecciones).
 */
export function fitsSharedCapacity(input: {
  existing: readonly ResourceUsage[];
  candidate: ResourceUsage;
  capacity: number;
}): boolean {
  if (!Number.isInteger(input.capacity) || input.capacity <= 0) {
    throw new Error("Capacidad no válida.");
  }
  return (
    maxSimultaneousUsage([...input.existing, input.candidate]) <=
    input.capacity
  );
}
