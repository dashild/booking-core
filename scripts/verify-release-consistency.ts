import { existsSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";

export interface ReleaseConsistencyCheck {
  id: string;
  ok: boolean;
  detail: string;
}

export interface ReleaseConsistencyReport {
  ok: boolean;
  checks: ReleaseConsistencyCheck[];
  errors: string[];
}

interface PackageJsonShape {
  version?: unknown;
  dependencies?: Record<string, unknown>;
  devDependencies?: Record<string, unknown>;
}

interface DashildJsonShape {
  stackVersion?: unknown;
}

interface InventoryExampleShape {
  installations?: Array<{
    id?: unknown;
    hosting?: {
      appVersion?: unknown;
      dashildVersion?: unknown;
    };
  }>;
}

function readJsonFile<T>(path: string, errors: string[]): T | null {
  if (!existsSync(path)) {
    errors.push(`No existe el archivo requerido: ${path}`);
    return null;
  }
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch (error) {
    errors.push(
      `JSON inválido en ${path}: ${error instanceof Error ? error.message : String(error)}`,
    );
    return null;
  }
}

function asNonEmptyString(value: unknown): string | null {
  return typeof value === "string" && value.trim().length > 0 ? value.trim() : null;
}

/** Extrae la constante de versión de exportación desde el código fuente sin importarlo. */
export function extractBusinessExportDefaultVersion(source: string): string | null {
  const match = source.match(
    /export\s+const\s+BUSINESS_EXPORT_DEFAULT_VERSION\s*(?::[^=;]+)?=\s*["']([^"']+)["']/,
  );
  return match?.[1] ?? null;
}

export interface WorkspaceReleaseAgeExcludeEntry {
  packageName: string;
  versions: string[];
}

/**
 * Parsea las entradas de `minimumReleaseAgeExclude` de `pnpm-workspace.yaml`.
 * Cada entrada tiene la forma `"@scope/pkg@1.0.0 || 1.0.1 || ..."`.
 */
export function parseWorkspaceReleaseAgeExclude(
  yaml: string,
): WorkspaceReleaseAgeExcludeEntry[] {
  const entries: WorkspaceReleaseAgeExcludeEntry[] = [];
  const lines = yaml.split(/\r?\n/);
  let inSection = false;

  for (const line of lines) {
    if (/^minimumReleaseAgeExclude\s*:\s*(#.*)?$/.test(line)) {
      inSection = true;
      continue;
    }
    if (!inSection) continue;

    // Otra clave de primer nivel cierra la sección.
    if (/^\S/.test(line)) break;

    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const itemMatch = trimmed.match(/^-\s+(.*)$/);
    if (!itemMatch) continue;
    let raw = itemMatch[1].trim();
    raw = raw.replace(/\s+#.*$/, "").trim();
    if (
      (raw.startsWith('"') && raw.endsWith('"')) ||
      (raw.startsWith("'") && raw.endsWith("'"))
    ) {
      raw = raw.slice(1, -1);
    }
    if (!raw) continue;
    const parts = raw.split(/\s*\|\|\s*/).map((part) => part.trim());
    const first = parts.shift() ?? "";
    const atIndex = first.startsWith("@")
      ? first.indexOf("@", 1)
      : first.indexOf("@");
    if (atIndex <= 0) continue;
    const packageName = first.slice(0, atIndex);
    const versions = [first.slice(atIndex + 1), ...parts].filter(Boolean);
    entries.push({ packageName, versions });
  }
  return entries;
}

/** Comprueba la coherencia de versión y metadatos de release del repositorio. */
export function verifyReleaseConsistency(rootDir: string): ReleaseConsistencyReport {
  const checks: ReleaseConsistencyCheck[] = [];
  const errors: string[] = [];
  const addCheck = (id: string, ok: boolean, detail: string) => {
    checks.push({ id, ok, detail });
    if (!ok) errors.push(detail);
  };

  const packagePath = join(rootDir, "package.json");
  const dashildPath = join(rootDir, "dashild.json");
  const workspacePath = join(rootDir, "pnpm-workspace.yaml");
  const exportEntitiesPath = join(rootDir, "src", "domain", "business-export-entities.ts");
  const inventoryPath = join(rootDir, "docs", "installations-inventory.example.json");

  const pkg = readJsonFile<PackageJsonShape>(packagePath, errors);
  const dashild = readJsonFile<DashildJsonShape>(dashildPath, errors);
  const inventory = readJsonFile<InventoryExampleShape>(inventoryPath, errors);

  const packageVersion = asNonEmptyString(pkg?.version);
  addCheck(
    "package-version",
    packageVersion !== null,
    packageVersion
      ? `package.json version = ${packageVersion}`
      : "package.json no define una versión válida",
  );

  if (!existsSync(exportEntitiesPath)) {
    errors.push(`No existe el archivo requerido: ${exportEntitiesPath}`);
    addCheck(
      "business-export-version",
      false,
      `No existe ${exportEntitiesPath}`,
    );
  } else {
    const exportVersion = extractBusinessExportDefaultVersion(
      readFileSync(exportEntitiesPath, "utf8"),
    );
    const matches =
      exportVersion !== null &&
      packageVersion !== null &&
      exportVersion === packageVersion;
    addCheck(
      "business-export-version",
      matches,
      matches
        ? `BUSINESS_EXPORT_DEFAULT_VERSION = ${exportVersion} coincide con package.json`
        : `BUSINESS_EXPORT_DEFAULT_VERSION (${exportVersion ?? "no encontrado"}) no coincide con package.json (${packageVersion ?? "no encontrado"})`,
    );
  }

  const stackVersion = asNonEmptyString(dashild?.stackVersion);
  addCheck(
    "dashild-stack-version",
    stackVersion !== null,
    stackVersion
      ? `dashild.json stackVersion = ${stackVersion}`
      : "dashild.json no define stackVersion",
  );

  const allDeps: Record<string, unknown> = {
    ...(pkg?.dependencies ?? {}),
    ...(pkg?.devDependencies ?? {}),
  };
  const dashildPackages = Object.entries(allDeps)
    .filter(([name]) => name.startsWith("@dashild/"))
    .sort(([a], [b]) => a.localeCompare(b));

  if (dashildPackages.length === 0) {
    addCheck(
      "dashild-package-versions",
      false,
      "package.json no declara dependencias @dashild/*",
    );
  } else if (!stackVersion) {
    addCheck(
      "dashild-package-versions",
      false,
      "No se pueden comparar dependencias @dashild/* sin dashild.json stackVersion",
    );
  } else {
    const mismatched: string[] = [];
    for (const [name, rawVersion] of dashildPackages) {
      const version = asNonEmptyString(rawVersion);
      if (version !== stackVersion) {
        mismatched.push(`${name}@${version ?? "desconocida"} != ${stackVersion}`);
      }
    }
    addCheck(
      "dashild-package-versions",
      mismatched.length === 0,
      mismatched.length === 0
        ? `Dependencias @dashild/* alineadas con stackVersion ${stackVersion}: ${dashildPackages.map(([name]) => name).join(", ")}`
        : `Dependencias @dashild/* desalineadas con dashild.json stackVersion ${stackVersion}: ${mismatched.join("; ")}`,
    );
  }

  if (!existsSync(workspacePath)) {
    errors.push(`No existe el archivo requerido: ${workspacePath}`);
    addCheck(
      "workspace-release-age-exclude",
      false,
      `No existe ${workspacePath}`,
    );
  } else {
    const excludeEntries = parseWorkspaceReleaseAgeExclude(
      readFileSync(workspacePath, "utf8"),
    );
    const missing: string[] = [];
    for (const [name, rawVersion] of dashildPackages) {
      const version = asNonEmptyString(rawVersion);
      if (!version || !stackVersion || version !== stackVersion) continue;
      const entry = excludeEntries.find((candidate) => candidate.packageName === name);
      if (!entry || !entry.versions.includes(version)) {
        missing.push(`${name}@${version}`);
      }
    }
    addCheck(
      "workspace-release-age-exclude",
      dashildPackages.length > 0 && missing.length === 0,
      missing.length === 0
        ? "pnpm-workspace.yaml minimumReleaseAgeExclude incluye las versiones @dashild/* actuales"
        : `pnpm-workspace.yaml minimumReleaseAgeExclude no incluye: ${missing.join(", ")}`,
    );
  }

  if (inventory) {
    const installations = Array.isArray(inventory.installations)
      ? inventory.installations
      : [];
    const inventoryErrors: string[] = [];
    if (installations.length === 0) {
      inventoryErrors.push("no contiene instalaciones");
    }
    installations.forEach((entry, index) => {
      const label = asNonEmptyString(entry.id) ?? `installations[${index}]`;
      const hosting = entry.hosting;
      if (!hosting) {
        inventoryErrors.push(`${label}: falta hosting`);
        return;
      }
      const inventoryDashild = asNonEmptyString(hosting.dashildVersion);
      const inventoryApp = asNonEmptyString(hosting.appVersion);
      if (stackVersion && inventoryDashild !== stackVersion) {
        inventoryErrors.push(
          `${label}.hosting.dashildVersion (${inventoryDashild ?? "vacío"}) != stackVersion (${stackVersion})`,
        );
      }
      if (packageVersion && inventoryApp !== packageVersion) {
        inventoryErrors.push(
          `${label}.hosting.appVersion (${inventoryApp ?? "vacío"}) != package.json (${packageVersion})`,
        );
      }
    });
    addCheck(
      "installations-inventory-example",
      inventoryErrors.length === 0,
      inventoryErrors.length === 0
        ? "docs/installations-inventory.example.json alineado con las versiones actuales"
        : `docs/installations-inventory.example.json desalineado: ${inventoryErrors.join("; ")}`,
    );
  }

  return { ok: errors.length === 0, checks, errors };
}

function parseRootArg(argv: string[]): string {
  const index = argv.indexOf("--root");
  if (index >= 0 && argv[index + 1]) return resolve(argv[index + 1]);
  const prefixed = argv.find((arg) => arg.startsWith("--root="));
  if (prefixed) return resolve(prefixed.slice("--root=".length));
  return process.cwd();
}

function main(): void {
  const rootDir = parseRootArg(process.argv.slice(2));
  const report = verifyReleaseConsistency(rootDir);
  for (const check of report.checks) {
    console.log(`${check.ok ? "OK" : "ERROR"} [${check.id}] ${check.detail}`);
  }
  if (!report.ok) {
    console.error(
      `\nVerificación de coherencia de release fallida (${report.errors.length} error/es).`,
    );
    process.exitCode = 1;
  } else {
    console.log("\nCoherencia de release verificada.");
  }
}

const invokedPath = process.argv[1] ? pathToFileURL(resolve(process.argv[1])).href : "";
if (import.meta.url === invokedPath) {
  main();
}
