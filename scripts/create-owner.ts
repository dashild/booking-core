import { config } from "dotenv";

import { prisma } from "../src/lib/prisma";
import {
  createOwner,
  OwnerAlreadyExistsError,
  parseOwnerCredentials,
} from "./lib/owner";

config({ path: ".env.development.local", quiet: true });

async function main() {
  const parsed = parseOwnerCredentials(process.env);
  if (!parsed.ok) {
    throw new Error(parsed.message);
  }
  await createOwner(prisma, parsed.credentials);
  console.info("Propietario creado.");
}

main()
  .catch((error: unknown) => {
    // Centinela para el entrypoint Docker: exit 3 = ya existe propietario
    // (caso esperado en reinicios). Nunca se imprimen valores de credenciales.
    if (error instanceof OwnerAlreadyExistsError) {
      process.exitCode = 3;
      return;
    }
    if (error instanceof Error && !("clientVersion" in error)) {
      console.error(error.message);
    } else {
      console.error("No se pudo crear el propietario en PostgreSQL.");
    }
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
