import { config } from "dotenv";

import { resetDemoData } from "../src/domain/demo-reset";
import {
  assertDemoDatabaseIsolation,
  isDemoMode,
  resolveDemoTemplateSlug,
} from "../src/lib/demo";
import { prisma } from "../src/lib/prisma";

config({ path: ".env.development.local", quiet: true });

if (!isDemoMode()) {
  throw new Error("Define DEMO_MODE=true para reiniciar la base de la demo.");
}

// Misma protección fail-closed que seed/cleanup; resetDemoData la revalida.
assertDemoDatabaseIsolation();

// Plantilla demo: DEMO_TEMPLATE_SLUG=norte-barberia (defecto) o centro-estetica.
const templateSlug = resolveDemoTemplateSlug();

async function main() {
  const result = await resetDemoData({ templateSlug });
  console.info("Demo reiniciada:", {
    demoEmail: result.demoEmail,
    templateSlug: result.templateSlug,
    durationMs: result.durationMs,
  });
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "No se pudo reiniciar la demo.");
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
