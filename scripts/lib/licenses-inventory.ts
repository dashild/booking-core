import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";

export type LicenseStatus = "permissive" | "review" | "blocked" | "unknown";
export type PackageRole =
  | "direct-runtime"
  | "direct-dev"
  | "transitive-runtime"
  | "transitive-dev";

export const UNKNOWN_LICENSE = "UNKNOWN/REVISAR";

export interface DirectDependencies {
  runtime: Record<string, string>;
  dev: Record<string, string>;
}

export interface LockSnapshot {
  dependencies: string[];
  optionalDependencies: string[];
}

export interface LockfileGraph {
  direct: DirectDependencies;
  snapshots: Record<string, LockSnapshot>;
}

export interface InstalledMetadata {
  name: string;
  version: string;
  license: string;
  licenseFile: boolean;
  author?: string;
  repository?: string;
  homepage?: string;
  declaredDependencies: string[];
}

export interface InventoryPackage {
  name: string;
  version: string;
  license: string;
  status: LicenseStatus;
  statusReason: string;
  scope: "runtime" | "development";
  role: PackageRole;
  direct: boolean;
  author?: string;
  repository?: string;
  homepage?: string;
  licenseFile: boolean;
  snapshotKey: string;
}

export interface MissingPackage {
  name: string;
  version: string;
  snapshotKey: string;
  scope: "runtime" | "development";
  role: PackageRole;
  reason: string;
}

export interface InventoryFinding {
  name: string;
  version: string;
  license: string;
  status: LicenseStatus;
  scope: "runtime" | "development";
  role: PackageRole;
  reason: string;
}

export interface InventorySummary {
  total: number;
  runtime: number;
  development: number;
  directRuntime: number;
  directDev: number;
  byStatus: Record<LicenseStatus, number>;
  runtimeByStatus: Record<LicenseStatus, number>;
  developmentByStatus: Record<LicenseStatus, number>;
  byLicense: Record<string, number>;
  runtimeByLicense: Record<string, number>;
  developmentByLicense: Record<string, number>;
}

export interface InventoryReport {
  schemaVersion: 1;
  generatedAt: string;
  command: string;
  lockfile: string;
  summary: InventorySummary;
  findings: InventoryFinding[];
  packages: InventoryPackage[];
  missingMetadata: MissingPackage[];
}

const PERMISSIVE_LICENSES = new Set([
  "MIT",
  "MIT-0",
  "ISC",
  "BSD-2-CLAUSE",
  "BSD-3-CLAUSE",
  "APACHE-2.0",
  "0BSD",
  "UNLICENSE",
  "CC0-1.0",
  "BLUEOAK-1.0.0",
  "PYTHON-2.0",
]);

export function unquote(value: string): string {
  const trimmed = value.trim();
  if (
    trimmed.length >= 2 &&
    ((trimmed.startsWith("'") && trimmed.endsWith("'")) ||
      (trimmed.startsWith('"') && trimmed.endsWith('"')))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

function indentOf(line: string): number {
  return line.length - line.trimStart().length;
}

/**
 * pnpm-lock.yaml puede contener más de un documento YAML (por ejemplo, el
 * bloque de packageManagerDependencies de pnpm y el árbol principal del
 * proyecto). Selecciona el documento cuyo importador "." declara dependencies.
 */
export function selectLockfileDocument(text: string): string {
  const docs = text
    .split(/^---\s*$/m)
    .map((doc) => doc.replace(/^\s+/, ""))
    .filter((doc) => doc.trim().length > 0);
  if (docs.length <= 1) return docs[0] ?? "";

  for (const doc of docs) {
    const importer = extractImporterSection(doc);
    if (importer && /^    dependencies:\s*$/m.test(importer)) {
      return doc;
    }
  }
  return docs[docs.length - 1] ?? "";
}

function extractImporterSection(doc: string): string | null {
  const lines = doc.split("\n");
  const start = lines.findIndex((line) => /^importers:\s*$/.test(line));
  if (start < 0) return null;
  const collected: string[] = [];
  for (let i = start + 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.length > 0 && indentOf(line) === 0 && !line.startsWith("#")) {
      break;
    }
    collected.push(line);
  }
  return collected.join("\n");
}

function parseKeyValueLine(trimmed: string): { key: string; value: string } | null {
  if (trimmed.length === 0) return null;
  let key: string;
  let rest: string;
  if (trimmed.startsWith("'") || trimmed.startsWith('"')) {
    const quote = trimmed[0];
    const end = trimmed.indexOf(quote, 1);
    if (end < 0) return null;
    key = trimmed.slice(1, end);
    rest = trimmed.slice(end + 1);
  } else {
    const colon = trimmed.indexOf(":");
    if (colon <= 0) return null;
    key = trimmed.slice(0, colon).trim();
    rest = trimmed.slice(colon);
  }
  if (!rest.startsWith(":")) return null;
  const value = unquote(rest.slice(1));
  return { key: key.trim(), value };
}

/**
 * Extrae las dependencias directas del importador "." (dependencies,
 * devDependencies y optionalDependencies) con la versión resuelta del lockfile.
 */
export function parseImporterDependencies(doc: string): DirectDependencies {
  const runtime: Record<string, string> = {};
  const dev: Record<string, string> = {};
  const importer = extractImporterSection(doc);
  if (!importer) return { runtime, dev };

  const lines = importer.split("\n");
  const dotStart = lines.findIndex((line) => /^  \.\s*:\s*$/.test(line));
  if (dotStart < 0) return { runtime, dev };

  let block: "dependencies" | "devDependencies" | "optionalDependencies" | null = null;
  let currentName: string | null = null;

  for (let i = dotStart + 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.trim().length === 0) continue;
    const indent = indentOf(line);
    if (indent <= 2) break;
    const trimmed = line.trim();

    if (indent === 4) {
      if (trimmed === "dependencies:" || trimmed === "optionalDependencies:") {
        block = trimmed === "dependencies:" ? "dependencies" : "optionalDependencies";
        currentName = null;
        continue;
      }
      if (trimmed === "devDependencies:") {
        block = "devDependencies";
        currentName = null;
        continue;
      }
      block = null;
      currentName = null;
      continue;
    }

    if (!block) continue;

    if (indent === 6) {
      const parsed = parseKeyValueLine(trimmed);
      currentName = parsed && parsed.value === "" ? parsed.key : null;
      continue;
    }

    if (indent === 8 && currentName && trimmed.startsWith("version:")) {
      const version = unquote(trimmed.slice("version:".length));
      if (block === "devDependencies") {
        dev[currentName] = version;
      } else {
        runtime[currentName] = version;
      }
      currentName = null;
    }
  }

  return { runtime, dev };
}

export function parseLockfileSnapshots(doc: string): Record<string, LockSnapshot> {
  const snapshots: Record<string, LockSnapshot> = {};
  const lines = doc.split("\n");
  const start = lines.findIndex((line) => /^snapshots:\s*$/.test(line));
  if (start < 0) return snapshots;

  let currentKey: string | null = null;
  let block: "dependencies" | "optionalDependencies" | null = null;

  for (let i = start + 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (line.trim().length === 0 || line.trim().startsWith("#")) continue;
    const indent = indentOf(line);
    const trimmed = line.trim();

    if (indent === 0) break;

    if (indent === 2) {
      const parsed = parseKeyValueLine(trimmed);
      if (!parsed) continue;
      currentKey = parsed.key;
      if (!snapshots[currentKey]) {
        snapshots[currentKey] = { dependencies: [], optionalDependencies: [] };
      }
      block = null;
      continue;
    }

    if (!currentKey) continue;

    if (indent === 4) {
      if (trimmed === "dependencies:") {
        block = "dependencies";
      } else if (trimmed === "optionalDependencies:") {
        block = "optionalDependencies";
      } else {
        block = null;
      }
      continue;
    }

    if (indent === 6 && block) {
      const parsed = parseKeyValueLine(trimmed);
      if (parsed && parsed.value) {
        snapshots[currentKey][block].push(`${parsed.key}@${parsed.value}`);
      }
    }
  }

  return snapshots;
}

export function parseLockfile(text: string): LockfileGraph {
  const doc = selectLockfileDocument(text);
  return {
    direct: parseImporterDependencies(doc),
    snapshots: parseLockfileSnapshots(doc),
  };
}

export function parseSnapshotKey(
  key: string,
): { name: string; version: string } | null {
  const base = key.split("(")[0];
  const at = base.lastIndexOf("@");
  if (at <= 0) return null;
  return { name: base.slice(0, at), version: base.slice(at + 1) };
}

export function resolveDependencyKey(
  snapshots: Record<string, LockSnapshot>,
  name: string,
  version: string,
): string | null {
  const exact = `${name}@${version}`;
  if (snapshots[exact]) return exact;
  const prefix = `${exact}(`;
  for (const key of Object.keys(snapshots)) {
    if (key.startsWith(prefix)) return key;
  }
  return null;
}

export interface ResolvedScopes {
  runtime: Set<string>;
  dev: Set<string>;
  unresolved: string[];
}

export function computeScopes(
  graph: LockfileGraph,
  options?: { follow?: (parentKey: string, dependencyKey: string) => boolean },
): ResolvedScopes {
  const runtime = new Set<string>();
  const dev = new Set<string>();
  const unresolved = new Set<string>();

  const traverse = (
    initial: Record<string, string>,
    target: Set<string>,
    exclude?: Set<string>,
  ) => {
    const queue: string[] = [];
    for (const [name, version] of Object.entries(initial)) {
      const key = resolveDependencyKey(graph.snapshots, name, version);
      if (key) queue.push(key);
      else unresolved.add(`${name}@${version}`);
    }
    while (queue.length > 0) {
      const key = queue.shift() as string;
      if (target.has(key)) continue;
      if (exclude?.has(key)) continue;
      target.add(key);
      const snapshot = graph.snapshots[key];
      if (!snapshot) continue;
      for (const dep of [...snapshot.dependencies, ...snapshot.optionalDependencies]) {
        if (options?.follow && !options.follow(key, dep)) continue;
        if (!graph.snapshots[dep]) {
          unresolved.add(dep);
          continue;
        }
        if (!target.has(dep) && !exclude?.has(dep)) queue.push(dep);
      }
    }
  };

  traverse(graph.direct.runtime, runtime);
  traverse(graph.direct.dev, dev, runtime);
  return { runtime, dev, unresolved: [...unresolved].sort() };
}

export function normalizeLicense(raw: unknown): string {
  if (typeof raw === "string" && raw.trim()) return raw.trim();
  if (Array.isArray(raw)) {
    const parts = raw
      .map((entry: unknown) => {
        if (typeof entry === "string") return entry.trim();
        if (entry && typeof entry === "object" && "type" in entry) {
          const type = (entry as { type?: unknown }).type;
          return typeof type === "string" ? type.trim() : "";
        }
        return "";
      })
      .filter(Boolean);
    if (parts.length > 0) return parts.join(" OR ");
  }
  if (raw && typeof raw === "object" && "type" in raw) {
    const type = (raw as { type?: unknown }).type;
    if (typeof type === "string" && type.trim()) return type.trim();
  }
  return UNKNOWN_LICENSE;
}

export function classifyLicense(license: string): {
  status: LicenseStatus;
  reason: string;
} {
  const normalized = normalizeLicense(license);
  if (!normalized || normalized === UNKNOWN_LICENSE) {
    return { status: "unknown", reason: "Licencia no declarada en package.json" };
  }
  if (/UNLICENSED/i.test(normalized)) {
    return { status: "blocked", reason: "Paquete marcado UNLICENSED" };
  }
  if (/Commons Clause|BUSL|BSL-1\.1/i.test(normalized)) {
    return {
      status: "blocked",
      reason: "Licencia con restricciones comerciales (Commons Clause/BSL)",
    };
  }
  if (/(^|[^A-Z])(AGPL|GPL|SSPL|EUPL|OSL|CPAL)([- ]|$)/.test(normalized.toUpperCase())) {
    return {
      status: "blocked",
      reason: "Copyleft fuerte (GPL/AGPL/SSPL/EUPL/OSL/CPAL): requiere revisión legal y sustitución si aplica",
    };
  }
  if (/(^|[^A-Z])(LGPL|MPL|EPL|CC-BY)([- .]|$)/.test(normalized.toUpperCase())) {
    return {
      status: "review",
      reason: "Licencia con obligaciones de copyleft débil/atribución: revisar distribución y avisos",
    };
  }

  const tokens = normalized
    .replace(/[()]/g, " ")
    .split(/\s+(?:AND|OR|WITH)\s+/i)
    .flatMap((part) => part.split(/\s+/))
    .map((token) => token.trim())
    .filter(Boolean)
    .map((token) => token.toUpperCase());

  if (tokens.length > 0 && tokens.every((token) => PERMISSIVE_LICENSES.has(token))) {
    return { status: "permissive", reason: "Licencia permisiva" };
  }

  return {
    status: "review",
    reason: "Expresión de licencia no clasificada automáticamente: revisar SPDX",
  };
}

function formatAuthor(author: unknown): string | undefined {
  if (typeof author === "string") return author.trim() || undefined;
  if (author && typeof author === "object") {
    const record = author as { name?: unknown; email?: unknown };
    const name = typeof record.name === "string" ? record.name.trim() : "";
    const email = typeof record.email === "string" ? record.email.trim() : "";
    if (name && email) return `${name} <${email}>`;
    return name || email || undefined;
  }
  return undefined;
}

function formatRepository(repository: unknown): string | undefined {
  let url: unknown;
  if (typeof repository === "string") url = repository;
  else if (repository && typeof repository === "object" && "url" in repository) {
    url = (repository as { url?: unknown }).url;
  }
  if (typeof url !== "string" || !url.trim()) return undefined;
  return url.trim().replace(/^git\+/, "").replace(/\.git$/, "");
}

function hasLicenseFile(packageDir: string): boolean {
  try {
    return readdirSync(packageDir).some((name) =>
      /^(licen[cs]e|copying|notice)(\.|$)/i.test(name),
    );
  } catch {
    return false;
  }
}

function readPackageMetadata(packageDir: string): InstalledMetadata | null {
  const pkgPath = join(packageDir, "package.json");
  if (!existsSync(pkgPath)) return null;
  try {
    const raw = JSON.parse(readFileSync(pkgPath, "utf8")) as Record<string, unknown>;
    const name = typeof raw.name === "string" ? raw.name : "";
    const version = typeof raw.version === "string" ? raw.version : "";
    if (!name || !version) return null;
    const dependencyNames = new Set<string>();
    for (const field of ["dependencies", "optionalDependencies"]) {
      const value = raw[field];
      if (value && typeof value === "object") {
        for (const depName of Object.keys(value as Record<string, unknown>)) {
          dependencyNames.add(depName);
        }
      }
    }
    return {
      name,
      version,
      license: normalizeLicense(raw.license ?? raw.licenses),
      licenseFile: hasLicenseFile(packageDir),
      author: formatAuthor(raw.author),
      repository: formatRepository(raw.repository),
      homepage: typeof raw.homepage === "string" ? raw.homepage.trim() || undefined : undefined,
      declaredDependencies: [...dependencyNames].sort(),
    };
  } catch {
    return null;
  }
}

function collectFromNodeModulesDir(
  nodeModulesDir: string,
  into: Map<string, InstalledMetadata>,
): void {
  if (!existsSync(nodeModulesDir)) return;
  for (const entry of readdirSync(nodeModulesDir)) {
    if (entry.startsWith(".")) continue;
    if (entry === "node_modules") continue;
    if (entry.startsWith("@")) {
      const scopeDir = join(nodeModulesDir, entry);
      let isDir = false;
      try {
        isDir = statSync(scopeDir).isDirectory();
      } catch {
        continue;
      }
      if (!isDir) continue;
      for (const sub of readdirSync(scopeDir)) {
        const metadata = readPackageMetadata(join(scopeDir, sub));
        if (metadata) into.set(`${metadata.name}@${metadata.version}`, metadata);
      }
    } else {
      const metadata = readPackageMetadata(join(nodeModulesDir, entry));
      if (metadata) into.set(`${metadata.name}@${metadata.version}`, metadata);
    }
  }
}

export function scanInstalledMetadata(rootDir: string): Map<string, InstalledMetadata> {
  const result = new Map<string, InstalledMetadata>();
  const pnpmDir = join(rootDir, "node_modules", ".pnpm");
  if (existsSync(pnpmDir)) {
    for (const entry of readdirSync(pnpmDir)) {
      collectFromNodeModulesDir(join(pnpmDir, entry, "node_modules"), result);
    }
  }
  collectFromNodeModulesDir(join(rootDir, "node_modules"), result);
  return result;
}

export function buildInventory(
  rootDir: string,
  options?: { generatedAt?: string; lockfileText?: string },
): InventoryReport {
  const lockfileText =
    options?.lockfileText ?? readFileSync(join(rootDir, "pnpm-lock.yaml"), "utf8");
  const graph = parseLockfile(lockfileText);
  const metadata = scanInstalledMetadata(rootDir);
  // El snapshot de pnpm incluye peers opcionales dentro de optionalDependencies
  // (p. ej. Next.js declara @playwright/test como peer opcional). Para separar
  // runtime real de herramientas de desarrollo, seguir sólo dependencias y
  // optionalDependencies declaradas en el package.json instalado del padre.
  const scopes = computeScopes(graph, {
    follow: (parentKey, dependencyKey) => {
      const parentParsed = parseSnapshotKey(parentKey);
      const depParsed = parseSnapshotKey(dependencyKey);
      if (!parentParsed || !depParsed) return true;
      const parentMeta = metadata.get(
        `${parentParsed.name}@${parentParsed.version}`,
      );
      if (!parentMeta) return true;
      return parentMeta.declaredDependencies.includes(depParsed.name);
    },
  });

  const directRuntimeKeys = new Set<string>();
  const directDevKeys = new Set<string>();
  for (const [name, version] of Object.entries(graph.direct.runtime)) {
    const key = resolveDependencyKey(graph.snapshots, name, version);
    if (key) directRuntimeKeys.add(key);
  }
  for (const [name, version] of Object.entries(graph.direct.dev)) {
    const key = resolveDependencyKey(graph.snapshots, name, version);
    if (key) directDevKeys.add(key);
  }

  const packages: InventoryPackage[] = [];
  const missingMetadata: MissingPackage[] = [];

  const append = (key: string, scope: "runtime" | "development") => {
    const parsed = parseSnapshotKey(key);
    if (!parsed) return;
    const isDirect = scope === "runtime"
      ? directRuntimeKeys.has(key)
      : directDevKeys.has(key);
    const role: PackageRole = isDirect
      ? scope === "runtime"
        ? "direct-runtime"
        : "direct-dev"
      : scope === "runtime"
        ? "transitive-runtime"
        : "transitive-dev";
    const meta = metadata.get(`${parsed.name}@${parsed.version}`);
    if (!meta) {
      missingMetadata.push({
        name: parsed.name,
        version: parsed.version,
        snapshotKey: key,
        scope,
        role,
        reason: "Sin package.json en node_modules (opcional de otra plataforma o árbol incompleto)",
      });
      return;
    }
    const status = classifyLicense(meta.license);
    packages.push({
      name: meta.name,
      version: meta.version,
      license: meta.license,
      status: status.status,
      statusReason: status.reason,
      scope,
      role,
      direct: isDirect,
      author: meta.author,
      repository: meta.repository,
      homepage: meta.homepage,
      licenseFile: meta.licenseFile,
      snapshotKey: key,
    });
  };

  for (const key of scopes.runtime) append(key, "runtime");
  for (const key of scopes.dev) append(key, "development");

  const roleOrder: Record<PackageRole, number> = {
    "direct-runtime": 0,
    "transitive-runtime": 1,
    "direct-dev": 2,
    "transitive-dev": 3,
  };
  packages.sort((a, b) => {
    const roleDiff = roleOrder[a.role] - roleOrder[b.role];
    if (roleDiff !== 0) return roleDiff;
    const nameDiff = a.name.localeCompare(b.name);
    if (nameDiff !== 0) return nameDiff;
    return a.version.localeCompare(b.version);
  });
  missingMetadata.sort((a, b) => {
    const roleDiff = roleOrder[a.role] - roleOrder[b.role];
    if (roleDiff !== 0) return roleDiff;
    return a.snapshotKey.localeCompare(b.snapshotKey);
  });

  const byStatus: Record<LicenseStatus, number> = {
    permissive: 0,
    review: 0,
    blocked: 0,
    unknown: 0,
  };
  const runtimeByStatus: Record<LicenseStatus, number> = { ...byStatus };
  const developmentByStatus: Record<LicenseStatus, number> = { ...byStatus };
  const byLicense: Record<string, number> = {};
  const runtimeByLicense: Record<string, number> = {};
  const developmentByLicense: Record<string, number> = {};

  for (const pkg of packages) {
    byStatus[pkg.status] += 1;
    byLicense[pkg.license] = (byLicense[pkg.license] ?? 0) + 1;
    if (pkg.scope === "runtime") {
      runtimeByStatus[pkg.status] += 1;
      runtimeByLicense[pkg.license] = (runtimeByLicense[pkg.license] ?? 0) + 1;
    } else {
      developmentByStatus[pkg.status] += 1;
      developmentByLicense[pkg.license] = (developmentByLicense[pkg.license] ?? 0) + 1;
    }
  }

  const findings: InventoryFinding[] = packages
    .filter((pkg) => pkg.status !== "permissive")
    .map((pkg) => ({
      name: pkg.name,
      version: pkg.version,
      license: pkg.license,
      status: pkg.status,
      scope: pkg.scope,
      role: pkg.role,
      reason: pkg.statusReason,
    }));

  const sortRecord = (record: Record<string, number>): Record<string, number> =>
    Object.fromEntries(
      Object.entries(record).sort(([a], [b]) => a.localeCompare(b)),
    );

  const summary: InventorySummary = {
    total: packages.length,
    runtime: packages.filter((pkg) => pkg.scope === "runtime").length,
    development: packages.filter((pkg) => pkg.scope === "development").length,
    directRuntime: packages.filter((pkg) => pkg.role === "direct-runtime").length,
    directDev: packages.filter((pkg) => pkg.role === "direct-dev").length,
    byStatus,
    runtimeByStatus,
    developmentByStatus,
    byLicense: sortRecord(byLicense),
    runtimeByLicense: sortRecord(runtimeByLicense),
    developmentByLicense: sortRecord(developmentByLicense),
  };

  return {
    schemaVersion: 1,
    generatedAt: options?.generatedAt ?? new Date().toISOString(),
    command: "pnpm exec tsx scripts/licenses-inventory.ts",
    lockfile: "pnpm-lock.yaml",
    summary,
    findings,
    packages,
    missingMetadata,
  };
}

export function exitCodeForReport(report: InventoryReport): number {
  if (report.findings.some((f) => f.status === "blocked" || f.status === "unknown")) {
    return 2;
  }
  if (report.findings.some((f) => f.status === "review")) return 1;
  return 0;
}

function mdEscape(value: string): string {
  return value.replace(/\|/g, "\\|").replace(/\n/g, " ");
}

function formatAuthorRepo(pkg: {
  author?: string;
  repository?: string;
  homepage?: string;
}): string {
  const repo = pkg.repository ?? pkg.homepage ?? "—";
  if (pkg.author) return `${pkg.author} — ${repo}`;
  return repo;
}

export function renderInventoryMarkdown(report: InventoryReport): string {
  const lines: string[] = [];
  lines.push("# Inventario de licencias de dependencias");
  lines.push("");
  lines.push("> Generado automáticamente por `scripts/licenses-inventory.ts`. No editar a mano.");
  lines.push("> Herramienta de apoyo técnico; no constituye dictamen legal. Estado `UNKNOWN/REVISAR` o materiales en `review`/`blocked` requieren revisión de Daljomar y asesoría legal.");
  lines.push("");
  lines.push(`- **Generado:** ${report.generatedAt}`);
  lines.push(`- **Comando:** \`${report.command}\``);
  lines.push(`- **Lockfile:** \`${report.lockfile}\``);
  lines.push(`- **Paquetes inventariados:** ${report.summary.total} (${report.summary.runtime} runtime / ${report.summary.development} desarrollo)`);
  lines.push("");
  lines.push("## Resumen por estado");
  lines.push("");
  lines.push("| Estado | Runtime | Desarrollo | Total |");
  lines.push("|---|---:|---:|---:|");
  for (const status of ["permissive", "review", "blocked", "unknown"] as const) {
    lines.push(
      `| ${status} | ${report.summary.runtimeByStatus[status]} | ${report.summary.developmentByStatus[status]} | ${report.summary.byStatus[status]} |`,
    );
  }
  lines.push("");
  lines.push("## Licencias detectadas");
  lines.push("");
  lines.push("| Licencia | Runtime | Desarrollo | Total |");
  lines.push("|---|---:|---:|---:|");
  const licenses = Object.keys(report.summary.byLicense);
  const sortedLicenses = licenses.sort((a, b) => {
    const countDiff = report.summary.byLicense[b] - report.summary.byLicense[a];
    return countDiff !== 0 ? countDiff : a.localeCompare(b);
  });
  for (const license of sortedLicenses) {
    lines.push(
      `| ${mdEscape(license)} | ${report.summary.runtimeByLicense[license] ?? 0} | ${report.summary.developmentByLicense[license] ?? 0} | ${report.summary.byLicense[license]} |`,
    );
  }
  lines.push("");
  lines.push("## Hallazgos que requieren revisión");
  lines.push("");
  if (report.findings.length === 0) {
    lines.push("Sin hallazgos: todas las licencias detectadas son permisivas.");
  } else {
    lines.push("| Estado | Paquete | Versión | Licencia | Ámbito | Motivo |");
    lines.push("|---|---|---|---|---|---|");
    for (const finding of report.findings) {
      lines.push(
        `| ${finding.status} | ${mdEscape(finding.name)} | ${finding.version} | ${mdEscape(finding.license)} | ${finding.scope} (${finding.role}) | ${mdEscape(finding.reason)} |`,
      );
    }
  }
  lines.push("");
  lines.push("### Criterio de clasificación y códigos de salida");
  lines.push("");
  lines.push("- `permissive`: MIT, MIT-0, ISC, BSD-2/3, Apache-2.0, 0BSD, Unlicense, CC0, BlueOak, Python-2.0 y combinaciones `AND`/`OR` de esas licencias.");
  lines.push("- `review`: copyleft débil o atribución obligatoria (LGPL, MPL, EPL, CC-BY) o expresión SPDX no clasificada.");
  lines.push("- `blocked`: GPL, AGPL, SSPL, EUPL, OSL, CPAL, BSL/Commons Clause, `UNLICENSED`.");
  lines.push("- `unknown`: licencia no declarada en `package.json` (`UNKNOWN/REVISAR`).");
  lines.push("- Códigos de salida del script: `0` sin hallazgos; `1` hay elementos `review`; `2` hay elementos `blocked`/`unknown`.");
  lines.push("");
  lines.push("## Dependencias directas de producción");
  lines.push("");
  lines.push("| Paquete | Versión | Licencia | Estado | Autor / Repositorio |");
  lines.push("|---|---|---|---|---|");
  for (const pkg of report.packages.filter((p) => p.role === "direct-runtime")) {
    lines.push(
      `| ${mdEscape(pkg.name)} | ${pkg.version} | ${mdEscape(pkg.license)} | ${pkg.status} | ${mdEscape(formatAuthorRepo(pkg))} |`,
    );
  }
  lines.push("");
  lines.push("## Dependencias directas de desarrollo");
  lines.push("");
  lines.push("| Paquete | Versión | Licencia | Estado | Autor / Repositorio |");
  lines.push("|---|---|---|---|---|");
  for (const pkg of report.packages.filter((p) => p.role === "direct-dev")) {
    lines.push(
      `| ${mdEscape(pkg.name)} | ${pkg.version} | ${mdEscape(pkg.license)} | ${pkg.status} | ${mdEscape(formatAuthorRepo(pkg))} |`,
    );
  }
  lines.push("");
  lines.push("## Inventario completo: runtime");
  lines.push("");
  lines.push("| Paquete | Versión | Licencia | Estado | Directo | Autor / Repositorio |");
  lines.push("|---|---|---|---|---|---|");
  for (const pkg of report.packages.filter((p) => p.scope === "runtime")) {
    lines.push(
      `| ${mdEscape(pkg.name)} | ${pkg.version} | ${mdEscape(pkg.license)} | ${pkg.status} | ${pkg.direct ? "sí" : "no"} | ${mdEscape(formatAuthorRepo(pkg))} |`,
    );
  }
  lines.push("");
  lines.push("## Inventario completo: desarrollo");
  lines.push("");
  lines.push("| Paquete | Versión | Licencia | Estado | Directo | Autor / Repositorio |");
  lines.push("|---|---|---|---|---|---|");
  for (const pkg of report.packages.filter((p) => p.scope === "development")) {
    lines.push(
      `| ${mdEscape(pkg.name)} | ${pkg.version} | ${mdEscape(pkg.license)} | ${pkg.status} | ${pkg.direct ? "sí" : "no"} | ${mdEscape(formatAuthorRepo(pkg))} |`,
    );
  }
  lines.push("");
  if (report.missingMetadata.length > 0) {
    lines.push("## Paquetes en lockfile sin metadatos instalados");
    lines.push("");
    lines.push("Entradas del lockfile no presentes en `node_modules` (normalmente opcionales de otra plataforma o arquitectura). No se incluyen en el recuento de licencias.");
    lines.push("");
    lines.push("| Paquete | Versión | Ámbito | Motivo |");
    lines.push("|---|---|---|---|");
    for (const missing of report.missingMetadata) {
      lines.push(
        `| ${mdEscape(missing.name)} | ${missing.version} | ${missing.scope} (${missing.role}) | ${mdEscape(missing.reason)} |`,
      );
    }
    lines.push("");
  }
  return lines.join("\n");
}

const MIT_TEXT = `MIT License

Copyright (c) <año> <titular del copyright>

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.`;

const ISC_TEXT = `ISC License

Copyright (c) <año> <titular del copyright>

Permission to use, copy, modify, and/or distribute this software for any
purpose with or without fee is hereby granted, provided that the above
copyright notice and this permission notice appear in all copies.

THE SOFTWARE IS PROVIDED "AS IS" AND THE AUTHOR DISCLAIMS ALL WARRANTIES
WITH REGARD TO THIS SOFTWARE INCLUDING ALL IMPLIED WARRANTIES OF
MERCHANTABILITY AND FITNESS. IN NO EVENT SHALL THE AUTHOR BE LIABLE FOR
ANY SPECIAL, DIRECT, INDIRECT, OR CONSEQUENTIAL DAMAGES OR ANY DAMAGES
WHATSOEVER RESULTING FROM LOSS OF USE, DATA OR PROFITS, WHETHER IN AN
ACTION OF CONTRACT, NEGLIGENCE OR OTHER TORTIOUS ACTION, ARISING OUT OF
OR IN CONNECTION WITH THE USE OR PERFORMANCE OF THIS SOFTWARE.`;

const OFL_FONTS = [
  ["Bebas Neue", "Ryoichi Tsunekawa", "public/fonts/bebas-neue-latin.woff2", "Copyright 2019 The Bebas Neue Project Authors"],
  ["Manrope", "Mikhail Sharanda", "public/fonts/manrope-latin.woff2", "Copyright 2019 The Manrope Project Authors"],
  ["Inter", "Rasmus Andersson", "public/fonts/panel/inter-latin-400-700.woff2", "Copyright 2016 The Inter Project Authors"],
  ["Roboto", "Christian Robertson, ParaType, Font Bureau", "public/fonts/panel/roboto-latin-400-700.woff2", "Copyright 2011 The Roboto Project Authors"],
  ["Open Sans", "Steve Matteson", "public/fonts/panel/open-sans-latin-400-700.woff2", "Copyright 2020 The Open Sans Project Authors"],
  ["Lato", "Łukasz Dziedzic", "public/fonts/panel/lato-latin-400.woff2, public/fonts/panel/lato-latin-700.woff2", "Copyright (c) 2011-2015 by tyPoland Lukasz Dziedzic, Reserved Font Name \"Lato\""],
  ["Montserrat", "Julieta Ulanovsky, Sol Matas, Juan Pablo del Peral, Jacques Le Bailly", "public/fonts/panel/montserrat-latin-400-700.woff2", "Copyright 2011 The Montserrat Project Authors"],
  ["Poppins", "Indian Type Foundry, Jonny Pinhorn, Ninad Kale", "public/fonts/panel/poppins-latin-400.woff2, public/fonts/panel/poppins-latin-700.woff2", "Copyright 2020 The Poppins Project Authors"],
  ["Raleway", "Matt McInerney, Pablo Impallari, Rodrigo Fuenzalida", "public/fonts/panel/raleway-latin-400-700.woff2", "Copyright 2010 The Raleway Project Authors, Reserved Font Name \"Raleway\""],
  ["Nunito", "Vernon Adams, Cyreal, Jacques Le Bailly", "public/fonts/panel/nunito-latin-400-700.woff2", "Copyright 2014 The Nunito Project Authors"],
  ["Oswald", "Vernon Adams, Kalapi Gajjar, Cyreal", "public/fonts/panel/oswald-latin-400-700.woff2", "Copyright 2016 The Oswald Project Authors"],
  ["Playfair Display", "Claus Eggers Sørensen", "public/fonts/panel/playfair-display-latin-400-700.woff2", "Copyright 2017 The Playfair Display Project Authors, Reserved Font Name \"Playfair Display\""],
] as const;

export function renderThirdPartyNotices(report: InventoryReport): string {
  const lines: string[] = [];
  const runtime = report.packages.filter((p) => p.scope === "runtime");
  const development = report.packages.filter((p) => p.scope === "development");
  const directRuntime = report.packages.filter((p) => p.role === "direct-runtime");
  const directDev = report.packages.filter((p) => p.role === "direct-dev");
  const runtimeTransitive = runtime.filter((p) => !p.direct);
  const devTransitive = development.filter((p) => !p.direct);

  lines.push("# THIRD_PARTY_NOTICES — BookingCore");
  lines.push("");
  lines.push("> **ESTADO: BORRADOR GENERADO PARA REVISIÓN LEGAL/DJ (`BC-LIC-01`).** Este archivo recopila el inventario de licencias de terceros a partir de `pnpm-lock.yaml`, `package.json` y `node_modules`. No constituye dictamen legal ni certifica cumplimiento. Los textos completos de licencia y avisos de copyright por paquete, así como los avisos OFL de fuentes y el `LICENSE`/EULA definitivo, quedan **pendientes de revisión legal y aprobación de Daljomar** antes de distribuir o comercializar BookingCore.");
  lines.push("");
  lines.push("- **Documento:** `THIRD_PARTY_NOTICES.md` (generado por `scripts/licenses-inventory.ts`; no editar a mano: regenerar con el comando indicado).");
  lines.push(`- **Generado:** ${report.generatedAt}`);
  lines.push(`- **Comando de regeneración:** \`${report.command}\``);
  lines.push("- **Inventario completo (JSON/Markdown):** `docs/licenses-inventory.json`, `docs/licenses-inventory.md`.");
  lines.push("- **Borrador de licencia/EULA propia:** `LICENSE-DRAFT.md` (no vinculante, pendiente de validación legal y aprobación de Daljomar; BookingCore no es open source salvo decisión expresa del titular).");
  lines.push("- **Procedencia de assets y fuentes:** `docs/asset-provenance.md` y `docs/demo-assets.md`.");
  lines.push("");
  lines.push("## Resumen del inventario");
  lines.push("");
  lines.push(`- Dependencias de producción (runtime): **${report.summary.runtime}** (${report.summary.directRuntime} directas, ${runtimeTransitive.length} transitivas).`);
  lines.push(`- Dependencias de desarrollo: **${report.summary.development}** (${report.summary.directDev} directas, ${devTransitive.length} transitivas; herramientas de build/pruebas no incluidas como runtime).`);
  lines.push(`- Clasificación runtime: ${report.summary.runtimeByStatus.permissive} permisivas, ${report.summary.runtimeByStatus.review} en revisión, ${report.summary.runtimeByStatus.blocked} bloqueadas, ${report.summary.runtimeByStatus.unknown} desconocidas.`);
  lines.push(`- Clasificación desarrollo: ${report.summary.developmentByStatus.permissive} permisivas, ${report.summary.developmentByStatus.review} en revisión, ${report.summary.developmentByStatus.blocked} bloqueadas, ${report.summary.developmentByStatus.unknown} desconocidas.`);
  lines.push("");
  lines.push("### Licencias presentes");
  lines.push("");
  lines.push("| Licencia | Runtime | Desarrollo | Total |");
  lines.push("|---|---:|---:|---:|");
  const sortedLicenses = Object.keys(report.summary.byLicense).sort((a, b) => {
    const diff = report.summary.byLicense[b] - report.summary.byLicense[a];
    return diff !== 0 ? diff : a.localeCompare(b);
  });
  for (const license of sortedLicenses) {
    lines.push(
      `| ${mdEscape(license)} | ${report.summary.runtimeByLicense[license] ?? 0} | ${report.summary.developmentByLicense[license] ?? 0} | ${report.summary.byLicense[license]} |`,
    );
  }
  lines.push("");
  lines.push("## Hallazgos que requieren revisión legal/DJ");
  lines.push("");
  if (report.findings.length === 0) {
    lines.push("Sin hallazgos automáticos: todas las licencias detectadas son permisivas.");
  } else {
    lines.push("| Estado | Paquete | Versión | Licencia | Ámbito | Motivo |");
    lines.push("|---|---|---|---|---|---|");
    for (const finding of report.findings) {
      lines.push(
        `| ${finding.status} | ${mdEscape(finding.name)} | ${finding.version} | ${mdEscape(finding.license)} | ${finding.scope} (${finding.role}) | ${mdEscape(finding.reason)} |`,
      );
    }
    lines.push("");
    lines.push("**Notas de revisión:**");
    const lgpl = report.findings.filter((f) => /LGPL/i.test(f.license));
    if (lgpl.length > 0) {
      lines.push("- `LGPL-3.0-or-later` detectado en dependencia nativa opcional (`@img/sharp-libvips-linux-x64`, cadena de `sharp` usada por Next.js para optimización de imágenes). Confirmar si se distribuye el binario y obligaciones LGPL (avisos, código fuente/binario, reemplazo); considerar desactivar optimización de imágenes o excluir el binario si no se considera aceptable.");
    }
    const mpl = report.findings.filter((f) => /MPL/i.test(f.license));
    if (mpl.length > 0) {
      lines.push("- `MPL-2.0` en herramientas de desarrollo (`axe-core`, `@axe-core/playwright`, `lightningcss`): permisiva a nivel de archivo; conservar avisos si se redistribuye el paquete tal cual y no mezclar código propio en esos archivos.");
    }
    const ccby = report.findings.filter((f) => /CC-BY/i.test(f.license));
    if (ccby.length > 0) {
      lines.push("- `CC-BY-4.0` en datos de `caniuse-lite` (pertenece a la cadena de build de Next.js): requiere atribución si se redistribuye ese dataset; verificar si queda incluido en el artefacto distribuido.");
    }
    const epl = report.findings.filter((f) => /EPL/i.test(f.license));
    if (epl.length > 0) {
      lines.push("- `EPL-2.0` detectado (p. ej. `elkjs` en desarrollo): revisar si se usa solo en build/pruebas y conservar avisos aplicables.");
    }
    const unknown = report.findings.filter((f) => f.status === "unknown");
    if (unknown.length > 0) {
      lines.push("- Paquetes con licencia `UNKNOWN/REVISAR` (no declarada): **no distribuir** hasta acreditar licencia.");
    }
  }
  lines.push("");
  lines.push("## Componentes destacados");
  lines.push("");
  lines.push("### Framework, panel y dominio");
  lines.push("");
  lines.push("| Paquete | Versión | Licencia declarada | Ámbito | Autor / Repositorio |");
  lines.push("|---|---|---|---|---|");
  const highlight = new Set([
    "@dashild/core",
    "@dashild/admin",
    "@dashild/cli",
    "@dashild/prisma",
    "calendarkit-pro",
    "better-auth",
    "@better-auth/passkey",
    "next-intl",
    "nodemailer",
    "@prisma/client",
    "@prisma/adapter-pg",
    "prisma",
    "next",
    "react",
    "react-dom",
  ]);
  for (const pkg of report.packages.filter((p) => highlight.has(p.name))) {
    lines.push(
      `| ${mdEscape(pkg.name)} | ${pkg.version} | ${mdEscape(pkg.license)} | ${pkg.role} | ${mdEscape(formatAuthorRepo(pkg))} |`,
    );
  }
  lines.push("");
  lines.push("- **Dashild** (`@dashild/core`, `@dashild/admin`, `@dashild/cli`, `@dashild/prisma`) `0.1.0-alpha.27`: MIT; copyright 2026 Daljomar Morillo (archivo `LICENSE` observado en node_modules).");
  lines.push("- **CalendarKit Pro** `calendarkit-pro@2.0.0`: MIT; copyright 2024 Zesor (archivo `LICENSE` observado en node_modules; repositorio declarado `https://github.com/Zesor/calendarkit-pro`).");
  lines.push("- **Better Auth** `better-auth@1.7.32` y `@better-auth/passkey@1.7.32`: MIT.");
  lines.push("- **next-intl** `4.17.5`: MIT.");
  lines.push("- **Nodemailer** `11.2.0`: `package.json` declara `MIT-0`; el archivo `LICENSE` observado en node_modules muestra texto estilo MIT (Copyright 2011-2023 Andris Reinman). Se registra la licencia declarada y se marca la discrepancia para revisión legal.");
  lines.push("- **Prisma** (`prisma`, `@prisma/client`, `@prisma/adapter-pg`) `7.10.1`: Apache-2.0.");
  lines.push("- **Next.js** `16.5.2`, **React**/**React DOM** `19.3.1`: MIT.");
  lines.push("");
  lines.push("### Fuentes OFL servidas localmente");
  lines.push("");
  lines.push("| Fuente | Autoría / diseñadores | Archivos | Licencia | Copyright / aviso |");
  lines.push("|---|---|---|---|---|");
  for (const [family, authors, files, copyright] of OFL_FONTS) {
    lines.push(
      `| ${family} | ${mdEscape(authors)} | ${mdEscape(files)} | SIL Open Font License 1.1 (OFL-1.1) | ${mdEscape(copyright)} |`,
    );
  }
  lines.push("");
  lines.push("- Metadatos verificados contra `google/fonts` (carpeta `ofl/<familia>/METADATA.pb`) el 2026-12-27; las 12 familias declaran `license: OFL`.");
  lines.push("- **Pendiente legal:** incluir el texto completo de OFL-1.1 y los avisos de copyright/reserved font names por fuente en `public/fonts/` o en el paquete de distribución. Este archivo recoge el aviso resumido, no el texto íntegro.");
  lines.push("- **Lato, Raleway y Playfair Display** declaran Reserved Font Names; no renombrar ficheros modificados con esos nombres sin revisar OFL.");
  lines.push("");
  lines.push("### Assets y plantillas");
  lines.push("");
  lines.push("- Logotipo/iconos/favicon originales de BookingCore (ver `docs/asset-provenance.md`).");
  lines.push("- Fotografías de `public/images/barber/`: stock Unsplash para demo; **pendientes de sustitución por assets propios/licenciados para plantilla comercial** (`BC-LIC-01`).");
  lines.push("- Segunda plantilla Centro de estética (`public/images/estetica/`): pendiente de creación por Francisco y de documentar procedencia/licencia en `docs/asset-provenance.md`.");
  lines.push("");
  lines.push("## Dependencias directas de producción");
  lines.push("");
  lines.push("| Paquete | Versión | Licencia | Estado | Autor / Repositorio |");
  lines.push("|---|---|---|---|---|");
  for (const pkg of directRuntime) {
    lines.push(
      `| ${mdEscape(pkg.name)} | ${pkg.version} | ${mdEscape(pkg.license)} | ${pkg.status} | ${mdEscape(formatAuthorRepo(pkg))} |`,
    );
  }
  lines.push("");
  lines.push("## Dependencias directas de desarrollo");
  lines.push("");
  lines.push("Solo herramientas de build, tipado, lint y pruebas; no forman parte del runtime de producción, aunque algunas pueden intervenir en el build.");
  lines.push("");
  lines.push("| Paquete | Versión | Licencia | Estado | Autor / Repositorio |");
  lines.push("|---|---|---|---|---|");
  for (const pkg of directDev) {
    lines.push(
      `| ${mdEscape(pkg.name)} | ${pkg.version} | ${mdEscape(pkg.license)} | ${pkg.status} | ${mdEscape(formatAuthorRepo(pkg))} |`,
    );
  }
  lines.push("");
  lines.push("## Dependencias transitivas de producción (runtime)");
  lines.push("");
  lines.push("| Paquete | Versión | Licencia | Autor / Repositorio |");
  lines.push("|---|---|---|---|");
  for (const pkg of runtimeTransitive) {
    lines.push(
      `| ${mdEscape(pkg.name)} | ${pkg.version} | ${mdEscape(pkg.license)} | ${mdEscape(formatAuthorRepo(pkg))} |`,
    );
  }
  lines.push("");
  lines.push("## Dependencias transitivas de desarrollo");
  lines.push("");
  lines.push("| Paquete | Versión | Licencia | Autor / Repositorio |");
  lines.push("|---|---|---|---|");
  for (const pkg of devTransitive) {
    lines.push(
      `| ${mdEscape(pkg.name)} | ${pkg.version} | ${mdEscape(pkg.license)} | ${mdEscape(formatAuthorRepo(pkg))} |`,
    );
  }
  lines.push("");
  if (report.missingMetadata.length > 0) {
    lines.push("## Paquetes del lockfile no instalados en esta plataforma");
    lines.push("");
    lines.push("Entradas del lockfile sin `package.json` en `node_modules` (normalmente binarios opcionales de macOS/Windows/otras arquitecturas). Si se distribuye otra plataforma, regenerar el inventario allí.");
    lines.push("");
    lines.push("| Paquete | Versión | Ámbito |");
    lines.push("|---|---|---|");
    for (const missing of report.missingMetadata) {
      lines.push(`| ${mdEscape(missing.name)} | ${missing.version} | ${missing.scope} |`);
    }
    lines.push("");
  }
  lines.push("## Textos y avisos de licencia");
  lines.push("");
  lines.push("### MIT (avisos textuales; copyright por paquete pendiente de inclusión)");
  lines.push("");
  lines.push("```text");
  lines.push(MIT_TEXT);
  lines.push("```");
  lines.push("");
  lines.push("### ISC");
  lines.push("");
  lines.push("```text");
  lines.push(ISC_TEXT);
  lines.push("```");
  lines.push("");
  lines.push("### Apache-2.0");
  lines.push("");
  lines.push("Los paquetes con Apache-2.0 (Prisma y dependencias) se rigen por Apache License 2.0. Texto completo y `NOTICE` por paquete: https://www.apache.org/licenses/LICENSE-2.0. **Pendiente:** incluir el texto íntegro y los avisos de copyright/NOTICE de cada paquete en el paquete de distribución.");
  lines.push("");
  lines.push("### SIL Open Font License 1.1 (OFL-1.1)");
  lines.push("");
  lines.push("Las fuentes listadas se rigen por SIL Open Font License 1.1: https://openfontlicense.org / https://scripts.sil.org/OFL. **Pendiente:** incluir el texto íntegro de OFL-1.1 y los avisos de copyright/reserved font names por fuente en el paquete de distribución.");
  lines.push("");
  lines.push("### Otras licencias presentes");
  lines.push("");
  lines.push("BSD-2-Clause, BSD-3-Clause, 0BSD, BlueOak-1.0.0, Unlicense, CC0-1.0, Python-2.0, MIT-0 y combinaciones SPDX (`MIT OR CC0-1.0`, `Apache-2.0 AND MIT`, etc.). **Pendiente:** recopilar textos íntegros y avisos de copyright por paquete mediante generación automática desde `node_modules/<pkg>/LICENSE*` antes del release (`BC-LIC-01`, `BC-REL-01`).");
  lines.push("");
  lines.push("## Textos completos pendientes");
  lines.push("");
  lines.push("- [ ] Texto íntegro de licencia y aviso de copyright individual por cada paquete distribuido (MIT, ISC, BSD, Apache-2.0, MIT-0, Unlicense, CC0, BlueOak, Python-2.0, 0BSD).");
  lines.push("- [ ] `NOTICE`/texto Apache-2.0 completo de Prisma y dependencias.");
  lines.push("- [ ] Texto OFL-1.1 completo + avisos de copyright/reserved font names por fuente en `public/fonts/`.");
  lines.push("- [ ] Aviso de atribución CC-BY-4.0 de `caniuse-lite` si su dataset se redistribuye.");
  lines.push("- [ ] Revisión legal del hallazgo LGPL (`@img/sharp-libvips-linux-x64`) y de MPL/EPL en herramientas de desarrollo.");
  lines.push("- [ ] Sustitución de fotos Unsplash por assets propios/licenciados y documentación de assets de la segunda plantilla.");
  lines.push("- [ ] `LICENSE`/EULA definitivo y aprobación de Daljomar (`LICENSE-DRAFT.md` es borrador no vinculante).");
  lines.push("");
  return lines.join("\n");
}
