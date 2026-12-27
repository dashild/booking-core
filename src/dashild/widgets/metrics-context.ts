import type { PrismaClient } from "@prisma/client";
import type { WidgetContext } from "@dashild/core";

import {
  getMetricsSnapshot,
  resolveMetricsScope,
  resolvePeriodFilters,
  type DashboardMetricsSnapshot,
  type MetricsAccess,
  type MetricsScope,
  type ResolvedPeriodFilters,
} from "../../domain/dashboard-metrics";

export interface DashboardMetricsBundle {
  snapshot: DashboardMetricsSnapshot;
  access: MetricsAccess;
  scope: MetricsScope;
  timezone: string;
  currency: string;
  period: ResolvedPeriodFilters;
}

type CacheKey = object;
const requestCache = new WeakMap<
  CacheKey,
  Map<string, Promise<DashboardMetricsBundle | null>>
>();

function stableFiltersKey(filters: Record<string, string>): string {
  const keys = Object.keys(filters).sort();
  return JSON.stringify(keys.map((key) => [key, filters[key]]));
}

/**
 * Carga una única vez por petición (cliente Prisma scopeado + filtros + now +
 * usuario) el snapshot compartido de métricas. Reutiliza el `db` de
 * `WidgetContext` y aplica además scope explícito (`Staff.userId=user.id` para
 * staff; negocio para owner/recepción); nunca confía solo en el cliente
 * scopeado para la autorización de negocio.
 */
export async function loadDashboardMetrics(
  context: WidgetContext,
): Promise<DashboardMetricsBundle | null> {
  const dbObject =
    context.db && (typeof context.db === "object" || typeof context.db === "function")
      ? (context.db as object)
      : null;
  const filtersKey = stableFiltersKey(context.filters ?? {});
  const cacheKey = `${context.user.id}|${context.now.getTime()}|${filtersKey}`;
  if (dbObject) {
    const existing = requestCache.get(dbObject)?.get(cacheKey);
    if (existing) return existing;
  }

  const pending = (async (): Promise<DashboardMetricsBundle | null> => {
    const db = context.db as PrismaClient;
    const { access, scope } = await resolveMetricsScope(db, context.user);
    if (!access.canView || !scope) return null;
    const settings = await db.businessSettings.findUnique({
      where: { id: 1 },
      select: { timezone: true, currency: true },
    });
    const timezone = settings?.timezone?.trim() || "Europe/Madrid";
    const currency = settings?.currency?.trim() || "EUR";
    const period = resolvePeriodFilters(
      context.filters as Record<string, string> | undefined,
      timezone,
      context.now,
    );
    const snapshot = await getMetricsSnapshot(db, {
      from: period.fromDate,
      to: period.toDate,
      timezone,
      filters: context.filters,
      scope,
      includeFinancial: access.canViewFinancial,
      currency,
    });
    return {
      snapshot,
      access,
      scope,
      timezone,
      currency,
      period,
    };
  })();

  if (dbObject) {
    let cache = requestCache.get(dbObject);
    if (!cache) {
      cache = new Map();
      requestCache.set(dbObject, cache);
    }
    cache.set(cacheKey, pending);
    pending.catch(() => {
      cache?.delete(cacheKey);
    });
  }
  return pending;
}
