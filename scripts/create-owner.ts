import { config } from "dotenv";

import { prisma } from "../src/lib/prisma";
import {
  createOwner,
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
    if (error instanceof Error && !("clientVersion" in error)) {
      console.error(error.message);
    } else {
      console.error("No se pudo crear el propietario en PostgreSQL.");
    }
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
