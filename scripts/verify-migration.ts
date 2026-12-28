import { config } from "dotenv";
// @ts-expect-error pg no incluye declaraciones de tipos en este proyecto.
import { Client } from "pg";

import { verifyMigrationData } from "./lib/migration-verification";

config({ path: ".env.development.local", quiet: true });

async function main() {
  const connectionString = process.env.DIRECT_URL || process.env.DATABASE_URL;
  if (!connectionString) {
    throw new Error("Falta DATABASE_URL o DIRECT_URL.");
  }
  const client = new Client({ connectionString });
  await client.connect();
  try {
    const report = await verifyMigrationData(client);
    console.log(JSON.stringify(report, null, 2));
    if (!report.ok) process.exitCode = 1;
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  console.error(
    error instanceof Error
      ? error.message
      : "No se pudo verificar la línea base de migraciones.",
  );
  process.exitCode = 1;
});
