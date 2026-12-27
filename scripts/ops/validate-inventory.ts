import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { runOpsCli } from "./cli";
import { parseInventoryArgs } from "./lib/args";
import { validateInventory } from "./lib/inventory";
import { sanitizeError } from "./lib/report";
import type { CommandResult } from "./lib/command";

void runOpsCli({
  argv: process.argv.slice(2),
  run: async (argv): Promise<CommandResult<Record<string, unknown>>> => {
    const args = parseInventoryArgs(argv);
    const filePath = resolve(process.cwd(), args.file);
    let parsed: unknown;
    try {
      parsed = JSON.parse(readFileSync(filePath, "utf8"));
    } catch (error) {
      return {
        report: {
          ok: false,
          command: "ops:inventory",
          errors: [
            {
              path: "$",
              code: "read_failed",
              message: sanitizeError(error, process.env),
            },
          ],
        },
        exitCode: 1,
      };
    }
    const result = validateInventory(parsed);
    const report = {
      ok: result.ok,
      command: "ops:inventory",
      file: args.file,
      installationCount: result.installationCount,
      errors: result.errors,
    };
    if (!args.human) return { report, exitCode: result.ok ? 0 : 1 };
    const humanLines = [
      `Inventario ${args.file}: ${result.ok ? "válido" : "inválido"} (${result.installationCount} instalaciones)`,
      ...result.errors.map(
        (error) => `- ${error.path}: ${error.message} (${error.code})`,
      ),
    ];
    return { report, exitCode: result.ok ? 0 : 1, human: humanLines.join("\n") };
  },
});
