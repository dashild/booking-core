import type { Prisma } from "@prisma/client";

export type OccupancyScopeType =
  | "Staff"
  | "Resource"
  | "ResourceGroup"
  | "GroupSession";

const SCOPE_ORDER: Record<OccupancyScopeType, number> = {
  Staff: 0,
  Resource: 1,
  ResourceGroup: 2,
  GroupSession: 3,
};

export interface OccupancyScope {
  type: OccupancyScopeType;
  id: string;
}

/** Orden canónico determinista para evitar deadlocks entre transacciones. */
export function orderOccupancyScopes<T extends OccupancyScope>(
  scopes: readonly T[],
): T[] {
  return [...scopes].sort((left, right) => {
    const typeDiff = SCOPE_ORDER[left.type] - SCOPE_ORDER[right.type];
    if (typeDiff !== 0) return typeDiff;
    return left.id.localeCompare(right.id);
  });
}

/**
 * Bloquea ámbitos de ocupación en orden canónico (tablas separadas por tipo,
 * ids ordenados). Debe llamarse antes de bloquear Booking/BookingItem/Hold/
 * Allocation. Devuelve el número de ámbitos encontrados.
 */
export async function lockOccupancyScopes(
  tx: Prisma.TransactionClient,
  scopes: readonly OccupancyScope[],
): Promise<number> {
  let found = 0;
  for (const scope of orderOccupancyScopes(scopes)) {
    if (scope.type === "Staff") {
      const rows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "Staff" WHERE "id" = ${scope.id} FOR UPDATE
      `;
      found += rows.length;
    } else if (scope.type === "Resource") {
      const rows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "Resource" WHERE "id" = ${scope.id} FOR UPDATE
      `;
      found += rows.length;
    } else if (scope.type === "ResourceGroup") {
      const rows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "ResourceGroup" WHERE "id" = ${scope.id} FOR UPDATE
      `;
      found += rows.length;
    } else if (scope.type === "GroupSession") {
      const rows = await tx.$queryRaw<Array<{ id: string }>>`
        SELECT "id" FROM "GroupSession" WHERE "id" = ${scope.id} FOR UPDATE
      `;
      found += rows.length;
    } else {
      throw new Error(`Ámbito de ocupación no soportado todavía: ${scope.type}.`);
    }
  }
  return found;
}
