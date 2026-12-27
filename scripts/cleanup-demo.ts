/**
 * Limpieza de datos ficticios de demostración.
 *
 * Fail-closed: exige DEMO_CLEANUP=true, DEMO_MODE=true y una base permitida por
 * DEMO_ALLOWED_DB_HOSTS y DEMO_ALLOWED_DB_NAMES (assertDemoDatabaseIsolation
 * siempre). Además,
 * cleanupDemoData solo borra si BusinessSettings acredita los marcadores demo
 * de la plantilla seleccionada.
 */
import { config } from "dotenv";

import {
  cleanupDemoData,
  demoCleanupExpected,
  resolveDemoCleanupTargets,
} from "../src/domain/demo-cleanup";
import { assertDemoDatabaseIsolation, isDemoMode } from "../src/lib/demo";
import { prisma } from "../src/lib/prisma";

config({ path: ".env.development.local", quiet: true });

if (process.env.DEMO_CLEANUP !== "true") {
  throw new Error(
    "Define DEMO_CLEANUP=true para eliminar los datos ficticios de demostración. " +
      "También exige DEMO_MODE=true, DEMO_ALLOWED_DB_HOSTS y DEMO_ALLOWED_DB_NAMES de la base aislada. " +
      "Selecciona plantilla con --template norte-barberia|centro-estetica|all o DEMO_TEMPLATE_SLUG (sin variable limpia ambas de forma segura).",
  );
}

if (!isDemoMode()) {
  throw new Error(
    "La limpieza de demostración exige DEMO_MODE=true y una base aislada autorizada por DEMO_ALLOWED_DB_HOSTS y DEMO_ALLOWED_DB_NAMES. " +
      "No se borran datos demo sin esas protecciones.",
  );
}

// Plantilla demo: --template (prioritario), DEMO_TEMPLATE_SLUG o ambas seguras.
const targets = resolveDemoCleanupTargets({
  argv: process.argv.slice(2),
  envTemplate: process.env.DEMO_TEMPLATE_SLUG,
});

// Verifica host y base permitidos siempre antes de abrir la transacción de borrado.
assertDemoDatabaseIsolation();

async function main() {
  const result = await prisma.$transaction((tx) => cleanupDemoData(tx, targets), {
    timeout: 60_000,
    maxWait: 10_000,
  });

  console.info(
    `Datos de demostración eliminados (${result.templates.join(", ")}):`,
    result,
  );
  if (result.skipped.length > 0) {
    console.info(
      `Se omitió la limpieza de ${result.skipped.join(", ")}: BusinessSettings no acredita los marcadores demo de la plantilla.`,
    );
  }
  const expected = demoCleanupExpected(targets);
  if (
    result.staff < expected.staff ||
    result.services < expected.services ||
    result.resources < expected.resources ||
    result.packs < expected.packs ||
    result.resourceGroups < expected.resourceGroups ||
    result.categories < expected.categories
  ) {
    console.info(
      "Se conservaron profesionales, servicios, recursos, packs o categorías de demo con datos reales asociados.",
    );
  }
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "No se pudo limpiar la demo.");
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
