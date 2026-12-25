import assert from "node:assert/strict";
import test from "node:test";

import {
  containsSecretToken,
  retryDelayMs,
  shouldDeadLetter,
  supersededKindsFor,
} from "../../src/domain/notification-outbox";
import {
  resolveSchedulerMode,
  verifySchedulerSecret,
} from "../../src/lib/scheduler";

test("backoff exponencial acotado y DLQ al agotar intentos", () => {
  assert.equal(retryDelayMs(1), 60_000);
  assert.equal(retryDelayMs(2), 120_000);
  assert.equal(retryDelayMs(3), 240_000);
  assert.equal(retryDelayMs(10), 60 * 60_000);
  assert.equal(shouldDeadLetter(4, 5), false);
  assert.equal(shouldDeadLetter(5, 5), true);
  assert.equal(shouldDeadLetter(1, 1), true);
});

test("supersesión: un mensaje nuevo invalida los obsoletos del mismo booking", () => {
  assert.deepEqual(supersededKindsFor("booking_created"), []);
  assert.deepEqual(supersededKindsFor("booking_confirmed"), [
    "booking_created",
    "booking_modified",
    "booking_reminder",
  ]);
  assert.ok(supersededKindsFor("booking_cancelled").includes("booking_confirmed"));
  assert.ok(supersededKindsFor("booking_cancelled").includes("booking_reminder"));
  assert.deepEqual(supersededKindsFor("booking_reminder"), []);
});

test("el outbox rechaza tokens/enlaces secretos en el contenido", () => {
  assert.equal(containsSecretToken("Hola, tu reserva está confirmada."), false);
  assert.equal(containsSecretToken("https://x/reserva/abc?token=123456"), true);
  assert.equal(containsSecretToken("https://x/reservar/verificar?token=abc"), true);
  assert.equal(
    containsSecretToken("https://x/reserva/AbCdEfGhIjKlMnOpQrStUvWxYz0123456789"),
    true,
  );
});

test("modo de scheduler: una sola configuración y fallo cerrado", () => {
  assert.equal(resolveSchedulerMode({}), "netlify");
  assert.equal(resolveSchedulerMode({ SCHEDULER_MODE: "netlify" }), "netlify");
  assert.equal(resolveSchedulerMode({ SCHEDULER_MODE: "external" }), "external");
  assert.equal(resolveSchedulerMode({ SCHEDULER_MODE: "none" }), "none");
  assert.equal(resolveSchedulerMode({ SCHEDULER_MODE: "otro" }), "none");
});

test("secreto de scheduler: comparación en tiempo constante y fallo cerrado", () => {
  assert.equal(verifySchedulerSecret("secreto-largo-123", "secreto-largo-123"), true);
  assert.equal(verifySchedulerSecret("secreto-largo-123", "otro"), false);
  assert.equal(verifySchedulerSecret("", "secreto"), false);
  assert.equal(verifySchedulerSecret(null, "secreto"), false);
  assert.equal(verifySchedulerSecret("secreto", ""), false);
});
