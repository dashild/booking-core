import { config } from "dotenv";

import { importBusinessData } from "../src/domain/business-export";
import {
  BusinessCliArgError,
  DirectoryBusinessImportReader,
  IMPORT_BUSINESS_USAGE,
  hasOpsConfirmation,
  parseImportBusinessCliArgs,
  sanitizeCliErrorMessage,
} from "./lib/business-export-cli";

config({ path: ".env.development.local", quiet: true });

async function main(): Promise<void> {
  const options = parseImportBusinessCliArgs(process.argv.slice(2));
  if (options.help) {
    console.info(IMPORT_BUSINESS_USAGE);
    return;
  }
  if (!options.inDir) {
    throw new BusinessCliArgError("Indica --in <dir>.");
  }

  const confirmed = hasOpsConfirmation({ yes: options.yes });
  if (!options.dryRun && !confirmed) {
    throw new BusinessCliArgError(
      "La importación escribe datos. Confirma con --yes o OPS_CONFIRM=1 (o usa --dry-run para validar).",
    );
  }

  const reader = new DirectoryBusinessImportReader(options.inDir);
  const summary = await importBusinessData({
    reader,
    dryRun: options.dryRun,
    replace: options.replace,
    confirmed,
    ...(options.actorUserId
      ? { actorUserId: options.actorUserId }
      : { system: true }),
  });
  console.info(JSON.stringify(summary, null, 2));
}

main().catch((error: unknown) => {
  console.error(sanitizeCliErrorMessage(error));
  process.exitCode = 1;
});
