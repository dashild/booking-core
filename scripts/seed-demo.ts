/**
 * Seed de datos ficticios de demostración.
 *
 * Fail-closed: además de DEMO_SEED=true exige DEMO_MODE=true y una base
 * permitida por DEMO_ALLOWED_DB_HOSTS y DEMO_ALLOWED_DB_NAMES. Nunca debe
 * poder sembrar datos demo en una base real por olvidar una variable.
 */
import { config } from "dotenv";

import { seedDemoData } from "../src/domain/demo-seed";
import {
  assertDemoDatabaseIsolation,
  isDemoMode,
  resolveDemoTemplateSlug,
} from "../src/lib/demo";
import { prisma } from "../src/lib/prisma";

config({ path: ".env.development.local", quiet: true });

if (process.env.DEMO_SEED !== "true") {
  throw new Error(
    "Define DEMO_SEED=true para cargar los datos ficticios de demostración. " +
      "También exige DEMO_MODE=true, DEMO_ALLOWED_DB_HOSTS y DEMO_ALLOWED_DB_NAMES de la base aislada. " +
      "Usa DEMO_TEMPLATE_SLUG=norte-barberia|centro-estetica para elegir la plantilla (por defecto norte-barberia).",
  );
}

if (!isDemoMode()) {
  throw new Error(
    "El seed de demostración exige DEMO_MODE=true y una base aislada autorizada por DEMO_ALLOWED_DB_HOSTS y DEMO_ALLOWED_DB_NAMES. " +
      "No se siembran datos demo sin esas protecciones.",
  );
}

// Verifica el host permitido antes de abrir cualquier transacción de siembra.
assertDemoDatabaseIsolation();

// Plantilla demo: DEMO_TEMPLATE_SLUG=norte-barberia (defecto) o centro-estetica.
const templateSlug = resolveDemoTemplateSlug();

async function main() {
  await prisma.$transaction((tx) => seedDemoData(tx, templateSlug), {
    timeout: 60_000,
    maxWait: 10_000,
  });
  console.info(
    `Datos de demostración cargados (plantilla: ${templateSlug}).`,
  );
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "No se pudieron cargar los datos.");
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
