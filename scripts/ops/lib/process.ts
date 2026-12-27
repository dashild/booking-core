import { spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { join } from "node:path";

import type { EnvRecord } from "./report";

export interface CommandResult {
  ok: boolean;
  status: number | null;
  stdout: string;
  stderr: string;
  error: string | null;
  durationMs: number;
}

export function mergeEnv(
  base: EnvRecord,
  overrides: EnvRecord = {},
): NodeJS.ProcessEnv {
  const merged: EnvRecord = { ...base };
  for (const [key, value] of Object.entries(overrides)) {
    if (value !== undefined) merged[key] = value;
  }
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(merged)) {
    if (value !== undefined) result[key] = value;
  }
  return result as NodeJS.ProcessEnv;
}

export function runCommand(
  command: string,
  args: readonly string[],
  options: {
    cwd?: string;
    env?: EnvRecord;
    timeoutMs?: number;
    maxBuffer?: number;
  } = {},
): CommandResult {
  const startedAt = Date.now();
  const result = spawnSync(command, [...args], {
    cwd: options.cwd,
    env: mergeEnv(process.env, options.env),
    encoding: "utf8",
    timeout: options.timeoutMs,
    maxBuffer: options.maxBuffer ?? 10 * 1024 * 1024,
  });
  const durationMs = Date.now() - startedAt;
  if (result.error) {
    return {
      ok: false,
      status: null,
      stdout: "",
      stderr: "",
      error: result.error.message,
      durationMs,
    };
  }
  return {
    ok: result.status === 0,
    status: result.status,
    stdout: result.stdout ?? "",
    stderr: result.stderr ?? "",
    error: null,
    durationMs,
  };
}

export function resolveLocalBinary(
  cwd: string,
  name: string,
  fallback: {
    command: string;
    prefixArgs: readonly string[];
  },
): { command: string; prefixArgs: readonly string[] } {
  const local = join(cwd, "node_modules", ".bin", name);
  if (existsSync(local)) return { command: local, prefixArgs: [] };
  return fallback;
}

export function resolvePrismaCommand(cwd: string): {
  command: string;
  prefixArgs: readonly string[];
} {
  return resolveLocalBinary(cwd, "prisma", {
    command: "pnpm",
    prefixArgs: ["exec", "prisma"],
  });
}

export function runPrismaMigrateDeploy(input: {
  cwd: string;
  env: EnvRecord;
  databaseUrl: string;
  directUrl: string;
}): CommandResult {
  const prisma = resolvePrismaCommand(input.cwd);
  return runCommand(
    prisma.command,
    [...prisma.prefixArgs, "migrate", "deploy"],
    {
      cwd: input.cwd,
      env: {
        ...input.env,
        DATABASE_URL: input.databaseUrl,
        DIRECT_URL: input.directUrl,
      },
      timeoutMs: 300_000,
      maxBuffer: 20 * 1024 * 1024,
    },
  );
}

export function runBuild(input: {
  cwd: string;
  env: EnvRecord;
}): CommandResult {
  return runCommand("pnpm", ["build"], {
    cwd: input.cwd,
    env: input.env,
    timeoutMs: 600_000,
    maxBuffer: 20 * 1024 * 1024,
  });
}

export interface PrivacyRestoreCommandResult {
  result: CommandResult;
  report: unknown | null;
  parseError: string | null;
}

export function runPrivacyRestoreApply(input: {
  cwd: string;
  env: EnvRecord;
  targetUrl: string;
}): PrivacyRestoreCommandResult {
  const tsx = resolveLocalBinary(input.cwd, "tsx", {
    command: "pnpm",
    prefixArgs: ["exec", "tsx"],
  });
  const result = runCommand(
    tsx.command,
    [
      ...tsx.prefixArgs,
      join("scripts", "privacy-restore.ts"),
      "--apply",
    ],
    {
      cwd: input.cwd,
      env: {
        ...input.env,
        DATABASE_URL: input.targetUrl,
        DIRECT_URL: input.targetUrl,
      },
      timeoutMs: 180_000,
      maxBuffer: 10 * 1024 * 1024,
    },
  );
  if (!result.ok) {
    return { result, report: null, parseError: null };
  }
  try {
    const parsed: unknown = JSON.parse(result.stdout.trim());
    return { result, report: parsed, parseError: null };
  } catch (error) {
    return {
      result,
      report: null,
      parseError:
        error instanceof Error ? error.message : "Salida JSON no válida.",
    };
  }
}

export function tailText(
  text: string,
  maxLines = 20,
  maxChars = 2000,
): string {
  const lines = text
    .split(/\r?\n/)
    .map((line) => line.trimEnd())
    .filter((line) => line.length > 0);
  return lines.slice(-maxLines).join("\n").slice(-maxChars);
}
