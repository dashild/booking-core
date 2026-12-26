import assert from "node:assert/strict";
import test from "node:test";

import {
  DEFAULT_STEP_UP_MINUTES,
  StepUpRequiredError,
  isSessionFresh,
  requireFreshStepUp,
  requireStepUpFor,
  requiresMfaEnrollment,
} from "../../src/domain/auth-security";

const NOW = new Date("2026-12-26T10:00:00.000Z");

function minutesAgo(minutes: number): Date {
  return new Date(NOW.getTime() - minutes * 60_000);
}

function minutesFromNow(minutes: number): Date {
  return new Date(NOW.getTime() + minutes * 60_000);
}

test("auth-security: frescura usa lastActiveAt/createdAt, expiración y stepUpMinutes", () => {
  const settings = { stepUpMinutes: 15 };
  const active = { expiresAt: minutesFromNow(60) };

  assert.equal(
    isSessionFresh(
      { ...active, createdAt: minutesAgo(10), lastActiveAt: null },
      settings,
      NOW,
    ),
    true,
  );
  assert.equal(
    isSessionFresh(
      { ...active, createdAt: minutesAgo(120), lastActiveAt: minutesAgo(5) },
      settings,
      NOW,
    ),
    true,
  );
  assert.equal(
    isSessionFresh(
      { ...active, createdAt: minutesAgo(120), lastActiveAt: minutesAgo(15) },
      settings,
      NOW,
    ),
    true,
  );
  assert.equal(
    isSessionFresh(
      {
        ...active,
        createdAt: minutesAgo(120),
        lastActiveAt: new Date(NOW.getTime() - 15 * 60_000 - 1),
      },
      settings,
      NOW,
    ),
    false,
  );
  assert.equal(
    isSessionFresh(
      { ...active, createdAt: minutesAgo(14), lastActiveAt: minutesAgo(14) },
      { stepUpMinutes: 10 },
      NOW,
    ),
    false,
  );
  assert.equal(
    isSessionFresh(
      { ...active, createdAt: minutesAgo(1), lastActiveAt: null },
      null,
      NOW,
    ),
    true,
  );
  // Un valor inválido cae al valor por defecto conservador.
  assert.equal(
    isSessionFresh(
      { ...active, createdAt: minutesAgo(DEFAULT_STEP_UP_MINUTES + 1) },
      { stepUpMinutes: 0 },
      NOW,
    ),
    false,
  );
  // Sesión caducada nunca es fresca aunque se haya creado hace poco.
  assert.equal(
    isSessionFresh(
      { createdAt: minutesAgo(1), lastActiveAt: minutesAgo(1), expiresAt: NOW },
      settings,
      NOW,
    ),
    false,
  );
  assert.equal(isSessionFresh(null, settings, NOW), false);
});

test("auth-security: requireFreshStepUp y requireStepUpFor lanzan StepUpRequiredError", () => {
  const settings = { stepUpMinutes: 15 };
  const fresh = {
    createdAt: minutesAgo(2),
    lastActiveAt: minutesAgo(2),
    expiresAt: minutesFromNow(60),
  };
  const stale = {
    createdAt: minutesAgo(60),
    lastActiveAt: minutesAgo(60),
    expiresAt: minutesFromNow(60),
  };

  assert.doesNotThrow(() => requireFreshStepUp(fresh, settings, NOW));
  assert.throws(
    () => requireFreshStepUp(stale, settings, NOW),
    (error: unknown) => error instanceof StepUpRequiredError,
  );
  assert.doesNotThrow(() =>
    requireStepUpFor({ user: { id: "u1" }, session: fresh, settings, now: NOW }),
  );
  assert.throws(
    () =>
      requireStepUpFor({
        user: { id: "u1" },
        session: stale,
        settings,
        now: NOW,
      }),
    (error: unknown) =>
      error instanceof StepUpRequiredError &&
      (error as { code?: string }).code === "STEP_UP_REQUIRED",
  );
  assert.throws(
    () => requireStepUpFor(stale, settings, NOW),
    (error: unknown) => error instanceof StepUpRequiredError,
  );
  assert.throws(
    () => requireStepUpFor(null, settings, NOW),
    (error: unknown) => error instanceof StepUpRequiredError,
  );
});

test("auth-security: requiresMfaEnrollment respeta requireMfa y excluye clientes", () => {
  assert.equal(requiresMfaEnrollment({ role: "owner" }, { requireMfa: false }), false);
  assert.equal(requiresMfaEnrollment({ role: "owner" }, null), false);
  assert.equal(requiresMfaEnrollment({ role: "owner" }, { requireMfa: true }), true);
  assert.equal(
    requiresMfaEnrollment(
      { role: "owner", twoFactorEnabled: false },
      { requireMfa: true },
    ),
    true,
  );
  assert.equal(
    requiresMfaEnrollment(
      { role: "owner", twoFactorEnabled: true },
      { requireMfa: true },
    ),
    false,
  );
  assert.equal(
    requiresMfaEnrollment(
      { role: "receptionist", twoFactorEnabled: false },
      { requireMfa: true },
    ),
    true,
  );
  assert.equal(
    requiresMfaEnrollment(
      { role: "staff", twoFactorEnabled: false },
      { requireMfa: true },
    ),
    true,
  );
  assert.equal(
    requiresMfaEnrollment(
      { role: "customer", twoFactorEnabled: false },
      { requireMfa: true },
    ),
    false,
  );
  assert.equal(requiresMfaEnrollment(null, { requireMfa: true }), false);
});
