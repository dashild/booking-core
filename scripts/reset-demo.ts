import { config } from "dotenv";

import { resetDemoData } from "../src/domain/demo-reset";
import { isDemoMode } from "../src/lib/demo";
import { prisma } from "../src/lib/prisma";

config({ path: ".env.development.local", quiet: true });

if (!isDemoMode()) {
  throw new Error("Define DEMO_MODE=true para reiniciar la base de la demo.");
}

async function main() {
  const result = await resetDemoData();
  console.info("Demo reiniciada:", {
    demoEmail: result.demoEmail,
    durationMs: result.durationMs,
  });
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "No se pudo reiniciar la demo.");
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
