import assert from "node:assert/strict";
import test from "node:test";

import {
  DEMO_RESET_HOURS,
  getDemoAdminCredentials,
  isDemoMode,
  requireDemoAdminCredentials,
} from "../../src/lib/demo";

test("la configuración de demo exige DEMO_MODE y credenciales válidas", () => {
  const previous = {
    mode: process.env.DEMO_MODE,
    email: process.env.DEMO_ADMIN_EMAIL,
    password: process.env.DEMO_ADMIN_PASSWORD,
  };
  try {
    delete process.env.DEMO_MODE;
    delete process.env.DEMO_ADMIN_EMAIL;
    delete process.env.DEMO_ADMIN_PASSWORD;
    assert.equal(isDemoMode(), false);
    assert.equal(getDemoAdminCredentials(), null);
    assert.throws(() => requireDemoAdminCredentials(), /DEMO_MODE/);

    process.env.DEMO_MODE = "true";
    assert.equal(isDemoMode(), true);
    assert.equal(DEMO_RESET_HOURS, 6);
    assert.equal(getDemoAdminCredentials(), null);
    assert.throws(() => requireDemoAdminCredentials(), /DEMO_ADMIN_EMAIL/);

    process.env.DEMO_ADMIN_EMAIL = " Demo@NorteBarberia.test ";
    process.env.DEMO_ADMIN_PASSWORD = "corta";
    assert.equal(getDemoAdminCredentials(), null);

    process.env.DEMO_ADMIN_PASSWORD = "Demo-Panel-2026!";
    assert.deepEqual(getDemoAdminCredentials(), {
      email: "demo@nortebarberia.test",
      password: "Demo-Panel-2026!",
    });
    assert.deepEqual(requireDemoAdminCredentials(), {
      email: "demo@nortebarberia.test",
      password: "Demo-Panel-2026!",
    });
  } finally {
    for (const [key, value] of [
      ["DEMO_MODE", previous.mode],
      ["DEMO_ADMIN_EMAIL", previous.email],
      ["DEMO_ADMIN_PASSWORD", previous.password],
    ] as const) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("agenda de demo: próximo reinicio y programación real", async () => {
  const { nextDemoResetAt, DEMO_RESET_HOURS, DEMO_RESET_SCHEDULE } = await import(
    "../../src/domain/demo-schedule"
  );
  const { readFileSync } = await import("node:fs");
  const functionSource = readFileSync("netlify/functions/demo-reset.mts", "utf8");
  assert.ok(functionSource.includes(`schedule: "${DEMO_RESET_SCHEDULE}"`));
  assert.equal(
    DEMO_RESET_SCHEDULE,
    `0 */${DEMO_RESET_HOURS} * * *`,
  );
  assert.equal(
    nextDemoResetAt(new Date("2026-12-23T12:42:00.000Z")).toISOString(),
    "2026-12-23T18:00:00.000Z",
  );
  assert.equal(
    nextDemoResetAt(new Date("2026-12-23T18:00:00.000Z")).toISOString(),
    "2026-12-24T00:00:00.000Z",
  );
});

test("aislamiento de base demo y reglas de seguridad de administradores", async () => {
  const {
    assertDemoDatabaseIsolation,
    DEMO_BLOCKED_AUTH_PATHS,
    demoStaffChangeError,
  } = await import("../../src/lib/demo");
  const previous = {
    mode: process.env.DEMO_MODE,
    email: process.env.DEMO_ADMIN_EMAIL,
    password: process.env.DEMO_ADMIN_PASSWORD,
    hosts: process.env.DEMO_ALLOWED_DB_HOSTS,
  };
  try {
    delete process.env.DEMO_MODE;
    delete process.env.DEMO_ALLOWED_DB_HOSTS;
    assert.doesNotThrow(() => assertDemoDatabaseIsolation("postgresql://u:p@real-client-db/x"));

    process.env.DEMO_MODE = "true";
    process.env.DEMO_ADMIN_EMAIL = "demo@nortebarberia.test";
    process.env.DEMO_ADMIN_PASSWORD = "Demo-Panel-2026!";
    assert.throws(() => assertDemoDatabaseIsolation("postgresql://u:p@demo-branch/x"), /DEMO_ALLOWED_DB_HOSTS/);
    process.env.DEMO_ALLOWED_DB_HOSTS = "demo-branch.example,ep-demo-pooler.example";
    assert.doesNotThrow(() =>
      assertDemoDatabaseIsolation("postgresql://u:p@demo-branch.example/x"),
    );
    assert.doesNotThrow(() =>
      assertDemoDatabaseIsolation("postgresql://u:p@ep-demo-pooler.example/x"),
    );
    assert.throws(
      () => assertDemoDatabaseIsolation("postgresql://u:p@real-client-db/x"),
      /base aislada de la demo/,
    );
    assert.ok(DEMO_BLOCKED_AUTH_PATHS.includes("/change-password"));
    assert.ok(DEMO_BLOCKED_AUTH_PATHS.includes("/reset-password"));
    assert.ok(DEMO_BLOCKED_AUTH_PATHS.includes("/update-user"));
    assert.ok(DEMO_BLOCKED_AUTH_PATHS.includes("/delete-user"));

    // Cambios de la cuenta demo: solo se permite guardar su ficha sin activarla.
    assert.equal(
      demoStaffChangeError({
        isDemoAdminTarget: true,
        desiredRole: "owner",
        staffEmail: "demo@nortebarberia.test",
        active: false,
        publiclyBookable: false,
      }),
      null,
    );
    assert.match(
      demoStaffChangeError({
        isDemoAdminTarget: false,
        desiredRole: "owner",
        staffEmail: "otro@nortebarberia.test",
      }) ?? "",
      /no se pueden crear ni ascender administradores/,
    );
    assert.match(
      demoStaffChangeError({
        isDemoAdminTarget: true,
        desiredRole: "staff",
        staffEmail: "demo@nortebarberia.test",
        active: false,
      }) ?? "",
      /no se puede modificar/,
    );
    assert.match(
      demoStaffChangeError({
        isDemoAdminTarget: true,
        desiredRole: "owner",
        staffEmail: "cambiada@nortebarberia.test",
        active: false,
      }) ?? "",
      /no se puede modificar/,
    );
    assert.match(
      demoStaffChangeError({
        isDemoAdminTarget: true,
        desiredRole: "owner",
        staffEmail: "demo@nortebarberia.test",
        active: true,
      }) ?? "",
      /no puede figurar como profesional activo/,
    );
  } finally {
    for (const [key, value] of [
      ["DEMO_MODE", previous.mode],
      ["DEMO_ADMIN_EMAIL", previous.email],
      ["DEMO_ADMIN_PASSWORD", previous.password],
      ["DEMO_ALLOWED_DB_HOSTS", previous.hosts],
    ] as const) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("el envío de correo real se suprime en modo demo", async () => {
  const { sendEmail } = await import("../../src/lib/email");
  const previousMode = process.env.DEMO_MODE;
  const previousFetch = globalThis.fetch;
  let fetchCalled = false;
  globalThis.fetch = (async () => {
    fetchCalled = true;
    throw new Error("no debería llamarse a Resend en demo");
  }) as typeof fetch;
  try {
    process.env.DEMO_MODE = "true";
    await sendEmail({
      to: "externo@example.test",
      subject: "Prueba demo",
      text: "No debe salir",
    });
    assert.equal(fetchCalled, false);
  } finally {
    globalThis.fetch = previousFetch;
    if (previousMode === undefined) delete process.env.DEMO_MODE;
    else process.env.DEMO_MODE = previousMode;
  }
});
