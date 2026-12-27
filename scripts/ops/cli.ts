import { existsSync } from "node:fs";

import { extractEnvFileArg, OpsArgError } from "./lib/args";
import type { CommandResult } from "./lib/command";
import { renderJson, sanitizeError } from "./lib/report";

export interface RunOpsCliOptions<T> {
  argv: readonly string[];
  run: (argv: readonly string[]) => Promise<CommandResult<T>>;
}

export async function runOpsCli<T>(
  options: RunOpsCliOptions<T>,
): Promise<void> {
  const binaryStdout = options.argv.includes("--stdout");
  try {
    const envFile = extractEnvFileArg(options.argv);
    if (envFile) {
      if (!existsSync(envFile)) {
        throw new OpsArgError("El archivo indicado en --ops-env-file no existe.");
      }
      const { config } = await import("dotenv");
      config({ path: envFile, override: false, quiet: true });
    }
    const result = await options.run(options.argv);
    if (result.streamed) {
      if (result.human) {
        process.stderr.write(`${result.human}\n`);
      } else {
        process.stderr.write(`${renderJson(result.report, process.env)}\n`);
      }
    } else if (result.human) {
      console.log(result.human);
    } else {
      console.log(renderJson(result.report, process.env));
    }
    process.exitCode = result.exitCode;
  } catch (error) {
    const isArgError = error instanceof OpsArgError;
    const report = {
      ok: false,
      error: {
        code: isArgError ? "invalid_arguments" : "ops_command_failed",
        message: sanitizeError(error, process.env),
      },
    };
    const rendered = renderJson(report, process.env);
    if (binaryStdout) process.stderr.write(`${rendered}\n`);
    else console.log(rendered);
    process.exitCode = 1;
  }
}
