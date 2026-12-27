import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";

import {
  demoCleanupExpected,
  matchesDemoCleanupSettings,
  parseDemoCleanupTemplateArg,
  resolveDemoCleanupTargets,
} from "../../src/domain/demo-cleanup";

test("cleanup demo: selección por --template, entorno o ambas plantillas", () => {
  assert.equal(parseDemoCleanupTemplateArg([]), null);
  assert.equal(
    parseDemoCleanupTemplateArg(["--template", "centro-estetica"]),
    "centro-estetica",
  );
  assert.equal(parseDemoCleanupTemplateArg(["--template=all"]), "all");
  assert.throws(() => parseDemoCleanupTemplateArg(["--template"]), /Falta el valor/);
  assert.throws(() => parseDemoCleanupTemplateArg(["--template="]), /Falta el valor/);
  assert.throws(() => parseDemoCleanupTemplateArg(["--otro"]), /no reconocido/);

  assert.deepEqual(resolveDemoCleanupTargets(), [
    "norte-barberia",
    "centro-estetica",
  ]);
  assert.deepEqual(
    resolveDemoCleanupTargets({ envTemplate: "centro-estetica" }),
    ["centro-estetica"],
  );
  assert.deepEqual(
    resolveDemoCleanupTargets({ envTemplate: "norte-barberia" }),
    ["norte-barberia"],
  );
  assert.deepEqual(
    resolveDemoCleanupTargets({ envTemplate: "all" }),
    ["norte-barberia", "centro-estetica"],
  );
  assert.deepEqual(
    resolveDemoCleanupTargets({
      argv: ["--template", "norte-barberia"],
      envTemplate: "centro-estetica",
    }),
    ["norte-barberia"],
  );
  assert.deepEqual(
    resolveDemoCleanupTargets({ argv: ["--template=both"], envTemplate: "norte-barberia" }),
    ["norte-barberia", "centro-estetica"],
  );
  assert.throws(
    () => resolveDemoCleanupTargets({ argv: ["--template", "desconocida"] }),
    /no válido/,
  );
  assert.throws(
    () => resolveDemoCleanupTargets({ envTemplate: "desconocida" }),
    /no válido/,
  );
});

test("cleanup demo: marcadores BusinessSettings fail-closed por plantilla", () => {
  const norteDemo = {
    templateSlug: "norte-barberia",
    name: "Norte Barbería",
    email: "hola@nortebarberia.test",
    address: "Calle de la Demostración 0",
    taxId: "B00000000",
  };
  const centroDemo = {
    templateSlug: "centro-estetica",
    name: "Centro de Estética Lienzo",
    email: "hola@centroestetica.test",
    address: "Calle de la Demostración 0",
    taxId: "B00000002",
  };
  const negocioReal = {
    templateSlug: "norte-barberia",
    name: "Barbería Real",
    email: "hola@barberia-real.es",
    address: "Calle Mayor 1",
    taxId: "B99999999",
  };

  assert.equal(matchesDemoCleanupSettings(norteDemo, "norte-barberia"), true);
  assert.equal(matchesDemoCleanupSettings(centroDemo, "centro-estetica"), true);
  assert.equal(matchesDemoCleanupSettings(norteDemo, "centro-estetica"), false);
  assert.equal(matchesDemoCleanupSettings(negocioReal, "norte-barberia"), false);
  assert.equal(matchesDemoCleanupSettings(null, "norte-barberia"), false);
  // Un único marcador aislado no basta (p. ej. dirección genérica copiada).
  assert.equal(
    matchesDemoCleanupSettings(
      { templateSlug: "norte-barberia", address: "Calle de la Demostración 0" },
      "norte-barberia",
    ),
    false,
  );
});

test("cleanup demo: recuentos esperados por plantilla y guardas del script", () => {
  assert.deepEqual(demoCleanupExpected(["norte-barberia"]), {
    staff: 3,
    services: 6,
    resources: 0,
    packs: 0,
    resourceGroups: 0,
    categories: 0,
  });
  assert.deepEqual(demoCleanupExpected(["centro-estetica"]), {
    staff: 3,
    services: 6,
    resources: 5,
    packs: 1,
    resourceGroups: 1,
    categories: 3,
  });
  assert.deepEqual(
    demoCleanupExpected(["norte-barberia", "centro-estetica"]),
    {
      staff: 6,
      services: 12,
      resources: 5,
      packs: 1,
      resourceGroups: 1,
      categories: 3,
    },
  );

  const seedSource = readFileSync("scripts/seed-demo.ts", "utf8");
  assert.ok(seedSource.includes("DEMO_SEED"));
  assert.ok(seedSource.includes("isDemoMode"));
  assert.ok(seedSource.includes("assertDemoDatabaseIsolation"));
  assert.ok(seedSource.includes("DEMO_ALLOWED_DB_HOSTS"));
  assert.ok(seedSource.includes("DEMO_ALLOWED_DB_NAMES"));

  const cleanupScriptSource = readFileSync("scripts/cleanup-demo.ts", "utf8");
  assert.ok(cleanupScriptSource.includes("DEMO_CLEANUP"));
  assert.ok(cleanupScriptSource.includes("!isDemoMode()"));
  assert.ok(cleanupScriptSource.includes("assertDemoDatabaseIsolation()"));
  assert.ok(cleanupScriptSource.includes("resolveDemoCleanupTargets"));
  assert.ok(cleanupScriptSource.includes("cleanupDemoData"));
  assert.ok(cleanupScriptSource.includes("DEMO_TEMPLATE_SLUG"));
  assert.ok(cleanupScriptSource.includes("DEMO_ALLOWED_DB_HOSTS"));
  assert.ok(cleanupScriptSource.includes("DEMO_ALLOWED_DB_NAMES"));

  const demoSource = readFileSync("src/lib/demo.ts", "utf8");
  assert.ok(demoSource.includes("DEMO_ALLOWED_DB_HOSTS"));
  assert.ok(demoSource.includes("DEMO_ALLOWED_DB_NAMES"));

  const cleanupSource = readFileSync("src/domain/demo-cleanup.ts", "utf8");
  for (const marker of [
    "demo-customer-centro-",
    "demo-staff-centro-",
    "demo-centro-service-limpieza-facial",
    "demo-centro-waitlist-1",
    "demo-centro-series-1",
    "demo-centro-pack-facial-manicura",
    "demo-centro-resource-group-cabinas",
    "matchesDemoCleanupSettings",
  ]) {
    assert.ok(
      cleanupSource.includes(marker),
      `cleanup debe identificar datos ficticios de Centro: ${marker}`,
    );
  }
});
