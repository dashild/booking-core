import { readFileSync } from "node:fs";
import { join } from "node:path";

export interface AppMeta {
  appVersion: string;
  packages: Record<
    "next" | "prisma" | "@prisma/client" | "better-auth" | "@dashild/core",
    string | null
  >;
  dashild: {
    stackVersion: string | null;
    templateName: string | null;
    templateVersion: string | null;
  } | null;
}

function readJsonObject(path: string): Record<string, unknown> | null {
  try {
    const parsed: unknown = JSON.parse(readFileSync(path, "utf8"));
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : null;
  } catch {
    return null;
  }
}

function stringOrNull(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value : null;
}

export function readAppMeta(cwd: string): AppMeta {
  const pkg = readJsonObject(join(cwd, "package.json"));
  const deps = {
    ...((pkg?.dependencies as Record<string, unknown> | undefined) ?? {}),
    ...((pkg?.devDependencies as Record<string, unknown> | undefined) ?? {}),
  };
  const dashildRaw = readJsonObject(join(cwd, "dashild.json"));
  const template =
    dashildRaw?.template &&
    typeof dashildRaw.template === "object" &&
    !Array.isArray(dashildRaw.template)
      ? (dashildRaw.template as Record<string, unknown>)
      : null;
  return {
    appVersion: stringOrNull(pkg?.version) ?? "unknown",
    packages: {
      next: stringOrNull(deps.next),
      prisma: stringOrNull(deps.prisma),
      "@prisma/client": stringOrNull(deps["@prisma/client"]),
      "better-auth": stringOrNull(deps["better-auth"]),
      "@dashild/core": stringOrNull(deps["@dashild/core"]),
    },
    dashild: dashildRaw
      ? {
          stackVersion: stringOrNull(dashildRaw.stackVersion),
          templateName: stringOrNull(template?.name),
          templateVersion: stringOrNull(template?.version),
        }
      : null,
  };
}
