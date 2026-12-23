import { config } from "dotenv";

import { seedDemoData } from "../src/domain/demo-seed";
import { prisma } from "../src/lib/prisma";

config({ path: ".env.development.local", quiet: true });

if (process.env.DEMO_SEED !== "true") {
  throw new Error("Define DEMO_SEED=true para cargar los datos ficticios de demostración.");
}

async function main() {
  await prisma.$transaction((tx) => seedDemoData(tx), {
    timeout: 60_000,
    maxWait: 10_000,
  });
  console.info("Datos de demostración de Norte Barbería cargados.");
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "No se pudieron cargar los datos.");
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
