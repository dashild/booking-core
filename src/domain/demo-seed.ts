import type { Prisma } from "@prisma/client";

import { resolveDemoTemplateSlug } from "../lib/demo";
import { seedCentroEsteticaData } from "./demo-seed-centro";
import { seedNorteBarberiaData } from "./demo-seed-norte";

export { seedCentroEsteticaData, seedNorteBarberiaData };

/**
 * Carga los datos ficticios de la plantilla indicada. Si no se pasa plantilla
 * se usa DEMO_TEMPLATE_SLUG y, si está vacío, Norte Barbería.
 */
export async function seedDemoData(
  tx: Prisma.TransactionClient,
  templateSlug: string = resolveDemoTemplateSlug(),
): Promise<void> {
  const slug = resolveDemoTemplateSlug(templateSlug);
  if (slug === "centro-estetica") {
    await seedCentroEsteticaData(tx);
    return;
  }
  await seedNorteBarberiaData(tx);
}
