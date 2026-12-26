import assert from "node:assert/strict";
import test from "node:test";

import {
  RETENTION_SCHEDULER_DEDUPE_WINDOW_MS,
  isRetentionRunRecent,
  resolveRetentionSchedulerMode,
  retentionDedupeWindowStart,
} from "../../src/domain/privacy";

test("retención programada: resolución de modo fail-closed (dry_run por defecto)", () => {
  assert.equal(resolveRetentionSchedulerMode({}), "dry_run");
  assert.equal(
    resolveRetentionSchedulerMode({ RETENTION_SCHEDULER_MODE: undefined }),
    "dry_run",
  );
  assert.equal(
    resolveRetentionSchedulerMode({ RETENTION_SCHEDULER_MODE: "dry_run" }),
    "dry_run",
  );
  assert.equal(
    resolveRetentionSchedulerMode({ RETENTION_SCHEDULER_MODE: "execute" }),
    "execute",
  );
  assert.equal(
    resolveRetentionSchedulerMode({ RETENTION_SCHEDULER_MODE: "off" }),
    "off",
  );
  // Solo la configuración explícita y exacta activa execute; el resto falla
  // cerrado a dry_run y nunca borra datos.
  for (const value of ["EXECUTE", "execute!", "true", "on", "destructivo", "unknown"]) {
    assert.equal(
      resolveRetentionSchedulerMode({ RETENTION_SCHEDULER_MODE: value }),
      "dry_run",
      `Valor inesperado para RETENTION_SCHEDULER_MODE=${value}`,
    );
  }
  assert.equal(
    resolveRetentionSchedulerMode({ RETENTION_SCHEDULER_MODE: " execute " }),
    "execute",
  );
  assert.equal(
    resolveRetentionSchedulerMode({ RETENTION_SCHEDULER_MODE: " off " }),
    "off",
  );
});

test("retención programada: ventana de deduplicación de 24 h por política+modo", () => {
  const now = new Date("2026-12-26T12:00:00.000Z");
  assert.equal(RETENTION_SCHEDULER_DEDUPE_WINDOW_MS, 24 * 60 * 60_000);
  assert.equal(
    retentionDedupeWindowStart(now).toISOString(),
    "2026-12-25T12:00:00.000Z",
  );
  assert.equal(
    isRetentionRunRecent(new Date(now.getTime() - 5 * 60_000), now),
    true,
  );
  assert.equal(
    isRetentionRunRecent(new Date(now.getTime() - 23 * 60 * 60_000), now),
    true,
  );
  // Exactamente en el borde de 24 h y por encima ya se permite ejecutar.
  assert.equal(
    isRetentionRunRecent(new Date(now.getTime() - 24 * 60 * 60_000), now),
    false,
  );
  assert.equal(
    isRetentionRunRecent(new Date(now.getTime() - 25 * 60 * 60_000), now),
    false,
  );
  assert.equal(
    isRetentionRunRecent(
      new Date(now.getTime() - 30 * 60_000),
      now,
      60 * 60_000,
    ),
    true,
  );
  assert.equal(
    isRetentionRunRecent(
      new Date(now.getTime() - 2 * 60 * 60_000),
      now,
      60 * 60_000,
    ),
    false,
  );
});
