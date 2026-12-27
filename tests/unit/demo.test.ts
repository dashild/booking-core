import assert from "node:assert/strict";
import test from "node:test";

import {
  DEMO_RESET_HOURS,
  DEMO_TEMPLATE_SLUGS,
  getDemoAdminCredentials,
  isDemoMode,
  requireDemoAdminCredentials,
  resolveDemoTemplateSlug,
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
    names: process.env.DEMO_ALLOWED_DB_NAMES,
  };
  try {
    delete process.env.DEMO_MODE;
    delete process.env.DEMO_ALLOWED_DB_HOSTS;
    delete process.env.DEMO_ALLOWED_DB_NAMES;
    assert.doesNotThrow(() => assertDemoDatabaseIsolation("postgresql://u:p@real-client-db/x"));

    process.env.DEMO_MODE = "true";
    process.env.DEMO_ADMIN_EMAIL = "demo@nortebarberia.test";
    process.env.DEMO_ADMIN_PASSWORD = "Demo-Panel-2026!";
    assert.throws(() => assertDemoDatabaseIsolation("postgresql://u:p@demo-branch/x"), /DEMO_ALLOWED_DB_HOSTS/);
    process.env.DEMO_ALLOWED_DB_HOSTS = "demo-branch.example,ep-demo-pooler.example";
    // El host por sí solo no basta: sin DEMO_ALLOWED_DB_NAMES falla cerrado.
    assert.throws(
      () => assertDemoDatabaseIsolation("postgresql://u:p@demo-branch.example/demo_isolated"),
      /DEMO_ALLOWED_DB_NAMES/,
    );
    process.env.DEMO_ALLOWED_DB_NAMES = "demo_isolated";
    assert.doesNotThrow(() =>
      assertDemoDatabaseIsolation("postgresql://u:p@demo-branch.example/demo_isolated"),
    );
    assert.doesNotThrow(() =>
      assertDemoDatabaseIsolation("postgresql://u:p@ep-demo-pooler.example/demo_isolated"),
    );
    // M8: host permitido pero nombre de base incorrecto (misma instancia).
    assert.throws(
      () => assertDemoDatabaseIsolation("postgresql://u:p@demo-branch.example/real_client_db"),
      /base aislada de la demo/,
    );
    // Host incorrecto aunque el nombre coincida.
    assert.throws(
      () => assertDemoDatabaseIsolation("postgresql://u:p@real-client-db/demo_isolated"),
      /base aislada de la demo/,
    );
    // URL sin nombre de base: falla cerrado.
    assert.throws(
      () => assertDemoDatabaseIsolation("postgresql://u:p@demo-branch.example"),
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
      ["DEMO_ALLOWED_DB_NAMES", previous.names],
    ] as const) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("plantilla de demo: selección fail-closed y protecciones intactas", async () => {
  const previous = {
    mode: process.env.DEMO_MODE,
    email: process.env.DEMO_ADMIN_EMAIL,
    password: process.env.DEMO_ADMIN_PASSWORD,
    hosts: process.env.DEMO_ALLOWED_DB_HOSTS,
    names: process.env.DEMO_ALLOWED_DB_NAMES,
    template: process.env.DEMO_TEMPLATE_SLUG,
  };
  try {
    delete process.env.DEMO_TEMPLATE_SLUG;
    assert.deepEqual([...DEMO_TEMPLATE_SLUGS], ["norte-barberia", "centro-estetica"]);
    assert.equal(resolveDemoTemplateSlug(), "norte-barberia");
    assert.equal(resolveDemoTemplateSlug("  Centro-Estetica "), "centro-estetica");
    assert.throws(() => resolveDemoTemplateSlug("otra-plantilla"), /Plantilla de demo no válida/);

    process.env.DEMO_TEMPLATE_SLUG = "centro-estetica";
    assert.equal(resolveDemoTemplateSlug(), "centro-estetica");

    process.env.DEMO_MODE = "true";
    process.env.DEMO_ADMIN_EMAIL = "demo@centroestetica.test";
    process.env.DEMO_ADMIN_PASSWORD = "Demo-Panel-2026!";
    delete process.env.DEMO_ALLOWED_DB_HOSTS;
    delete process.env.DEMO_ALLOWED_DB_NAMES;
    const { assertDemoDatabaseIsolation, DEMO_BLOCKED_AUTH_PATHS, demoStaffChangeError } =
      await import("../../src/lib/demo");
    // La variable de plantilla no relaja el aislamiento ni los bloqueos demo.
    assert.throws(
      () => assertDemoDatabaseIsolation("postgresql://u:p@real-client-db/x"),
      /DEMO_ALLOWED_DB_HOSTS/,
    );
    process.env.DEMO_ALLOWED_DB_HOSTS = "demo-branch.example";
    process.env.DEMO_ALLOWED_DB_NAMES = "demo_isolated";
    assert.throws(
      () => assertDemoDatabaseIsolation("postgresql://u:p@real-client-db/x"),
      /base aislada de la demo/,
    );
    assert.throws(
      () => assertDemoDatabaseIsolation("postgresql://u:p@demo-branch.example/otra_base"),
      /base aislada de la demo/,
    );
    assert.ok(DEMO_BLOCKED_AUTH_PATHS.includes("/change-password"));
    assert.ok(DEMO_BLOCKED_AUTH_PATHS.includes("/set-password"));
    assert.ok(DEMO_BLOCKED_AUTH_PATHS.includes("/delete-user"));
    assert.match(
      demoStaffChangeError({
        isDemoAdminTarget: false,
        desiredRole: "owner",
        staffEmail: "otro@centroestetica.test",
      }) ?? "",
      /no se pueden crear ni ascender administradores/,
    );
    assert.equal(
      demoStaffChangeError({
        isDemoAdminTarget: true,
        desiredRole: "owner",
        staffEmail: "demo@centroestetica.test",
        active: false,
        publiclyBookable: false,
      }),
      null,
    );

    const { readFileSync } = await import("node:fs");
    for (const path of [
      "scripts/seed-demo.ts",
      "scripts/reset-demo.ts",
      "netlify/functions/demo-reset.mts",
    ]) {
      const source = readFileSync(path, "utf8");
      assert.ok(
        source.includes("DEMO_TEMPLATE_SLUG") || source.includes("resolveDemoTemplateSlug"),
        `${path} debe documentar/leer DEMO_TEMPLATE_SLUG`,
      );
    }
  } finally {
    for (const [key, value] of [
      ["DEMO_MODE", previous.mode],
      ["DEMO_ADMIN_EMAIL", previous.email],
      ["DEMO_ADMIN_PASSWORD", previous.password],
      ["DEMO_ALLOWED_DB_HOSTS", previous.hosts],
      ["DEMO_ALLOWED_DB_NAMES", previous.names],
      ["DEMO_TEMPLATE_SLUG", previous.template],
    ] as const) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

test("demoStaffChangeError falla cerrado sin credenciales demo válidas", async () => {
  const previous = {
    mode: process.env.DEMO_MODE,
    email: process.env.DEMO_ADMIN_EMAIL,
    password: process.env.DEMO_ADMIN_PASSWORD,
  };
  try {
    process.env.DEMO_MODE = "true";
    delete process.env.DEMO_ADMIN_EMAIL;
    delete process.env.DEMO_ADMIN_PASSWORD;
    const { demoStaffChangeError } = await import("../../src/lib/demo");

    assert.match(
      demoStaffChangeError({
        isDemoAdminTarget: false,
        desiredRole: "owner",
        staffEmail: "otro@example.test",
      }) ?? "",
      /credenciales de administrador válidas|bloqueados/,
    );
    assert.match(
      demoStaffChangeError({
        isDemoAdminTarget: false,
        desiredRole: "staff",
        staffEmail: "staff@example.test",
      }) ?? "",
      /credenciales de administrador válidas|bloqueados/,
    );

    process.env.DEMO_ADMIN_EMAIL = "demo@nortebarberia.test";
    process.env.DEMO_ADMIN_PASSWORD = "corta";
    assert.match(
      demoStaffChangeError({
        isDemoAdminTarget: false,
        desiredRole: "owner",
        staffEmail: "otro@example.test",
      }) ?? "",
      /credenciales de administrador válidas|bloqueados/,
    );

    process.env.DEMO_ADMIN_PASSWORD = "Demo-Panel-2026!";
    assert.equal(
      demoStaffChangeError({
        isDemoAdminTarget: false,
        desiredRole: "staff",
        staffEmail: "staff@example.test",
      }),
      null,
    );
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
