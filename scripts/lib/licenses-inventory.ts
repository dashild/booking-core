import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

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
  packageDir: string;
  licenseFileName?: string;
  packageCopyright?: string;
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
  copyright: string[];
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
  "ZLIB",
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

function findLicenseFileName(packageDir: string): string | undefined {
  try {
    const candidates = readdirSync(packageDir)
      .filter((name) => /^(licen[cs]e|copying|notice)(\.|$)/i.test(name))
      .sort((a, b) => {
        const rank = (name: string): number => {
          const lower = name.toLowerCase();
          if (lower === "license" || lower === "licence") return 0;
          if (lower === "license.md" || lower === "license.txt" || lower === "licence.md" || lower === "licence.txt") return 1;
          if (lower.startsWith("copying")) return 2;
          if (lower.startsWith("notice")) return 3;
          return 4;
        };
        return rank(a) - rank(b) || a.localeCompare(b);
      });
    return candidates[0];
  } catch {
    return undefined;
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
    const licenseFileName = findLicenseFileName(packageDir);
    return {
      name,
      version,
      license: normalizeLicense(raw.license ?? raw.licenses),
      licenseFile: Boolean(licenseFileName),
      packageDir,
      licenseFileName,
      packageCopyright:
        typeof raw.copyright === "string" ? raw.copyright.trim() || undefined : undefined,
      author: formatAuthor(raw.author),
      repository: formatRepository(raw.repository),
      homepage: typeof raw.homepage === "string" ? raw.homepage.trim() || undefined : undefined,
      declaredDependencies: [...dependencyNames].sort(),
    };
  } catch {
    return null;
  }
}

const COPYRIGHT_PLACEHOLDER_PATTERNS = [
  /<year>/i,
  /<owner>/i,
  /<copyright holders?>/i,
  /\[yyyy\]/i,
  /\[name of copyright owner\]/i,
  /\{yyyy\}/i,
  /\{name of copyright owner\}/i,
];

const COPYRIGHT_PROSE_PREFIX =
  /^Copyright\s+(?:and\b|copyright\b|notice\b|holder\b|owner\b|in\b|to\b|of\b|for\b|is\b|shall\b|this\b|the\b|any\b|law\b|license\b|protection\b|interest\b|rights\b|claims\b|infringement\b|dispute\b|mean\b)/i;

/**
 * Extrae líneas de copyright reales de un texto LICENSE. Ignora prosa de la
 * propia licencia y marcadores genéricos (<year>, [yyyy], etc.): no inventa
 * titulares. Sólo considera líneas que empiezan por "Copyright"/"©" con forma
 * reconocible de aviso de copyright.
 */
export function extractCopyrightLines(licenseText: string): string[] {
  const lines: string[] = [];
  for (const raw of licenseText.split(/\r?\n/)) {
    const line = raw.trim().replace(/\s+/g, " ");
    if (!line) continue;
    if (!/^(?:Copyright\b|©)/.test(line)) continue;
    if (COPYRIGHT_PLACEHOLDER_PATTERNS.some((pattern) => pattern.test(line))) continue;
    if (COPYRIGHT_PROSE_PREFIX.test(line)) continue;
    if (!/^(?:Copyright\s+(?:\([cC]\)|©|\(C\)|\d{4}|[A-Z]|contributors\b)|©)/.test(line)) continue;
    if (line.length > 400) continue;
    if (!lines.includes(line)) lines.push(line);
    if (lines.length >= 8) break;
  }
  return lines;
}

function packageCopyrightNotices(
  meta: InstalledMetadata,
  cache: Map<string, string[]>,
): string[] {
  const lines: string[] = [];
  if (meta.packageDir && meta.licenseFileName) {
    const filePath = join(meta.packageDir, meta.licenseFileName);
    let extracted = cache.get(filePath);
    if (!extracted) {
      try {
        extracted = extractCopyrightLines(
          readFileSync(filePath, "utf8").slice(0, 40000),
        );
      } catch {
        extracted = [];
      }
      cache.set(filePath, extracted);
    }
    lines.push(...extracted);
  }
  if (meta.packageCopyright && !lines.includes(meta.packageCopyright)) {
    lines.push(meta.packageCopyright);
  }
  return lines;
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
  const copyrightCache = new Map<string, string[]>();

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
      copyright: packageCopyrightNotices(meta, copyrightCache),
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

export interface LicenseDocuments {
  mit: string;
  isc: string;
  apache2: string;
  ofl11: string;
}

/**
 * Lee los textos estándar completos desde `licenses/` (raíz indicada o la del
 * repositorio). Son ficheros versionados procedentes de SPDX license-list-data.
 */
export function loadLicenseDocuments(rootDir?: string): LicenseDocuments {
  const bundledDir = resolve(dirname(fileURLToPath(import.meta.url)), "../../licenses");
  const dirs = [
    rootDir ? join(rootDir, "licenses") : null,
    bundledDir,
  ].filter((dir): dir is string => Boolean(dir));
  const read = (name: string): string => {
    for (const dir of dirs) {
      const file = join(dir, name);
      if (existsSync(file)) {
        return readFileSync(file, "utf8").replace(/\r\n/g, "\n").replace(/\s+$/, "");
      }
    }
    throw new Error(`No se encontró licenses/${name}`);
  };
  return {
    mit: read("MIT.txt"),
    isc: read("ISC.txt"),
    apache2: read("Apache-2.0.txt"),
    ofl11: read("OFL-1.1.txt"),
  };
}

const OFL_FONTS = [
  ["Bebas Neue", "Ryoichi Tsunekawa", "public/fonts/bebas-neue-latin.woff2", "Copyright 2019 The Bebas Neue Project Authors", "https://github.com/google/fonts/tree/main/ofl/bebasneue"],
  ["Manrope", "Mikhail Sharanda", "public/fonts/manrope-latin.woff2", "Copyright 2019 The Manrope Project Authors", "https://github.com/google/fonts/tree/main/ofl/manrope"],
  ["Inter", "Rasmus Andersson", "public/fonts/panel/inter-latin-400-700.woff2", "Copyright 2016 The Inter Project Authors", "https://github.com/google/fonts/tree/main/ofl/inter"],
  ["Roboto", "Christian Robertson, ParaType, Font Bureau", "public/fonts/panel/roboto-latin-400-700.woff2", "Copyright 2011 The Roboto Project Authors", "https://github.com/google/fonts/tree/main/ofl/roboto"],
  ["Open Sans", "Steve Matteson", "public/fonts/panel/open-sans-latin-400-700.woff2", "Copyright 2020 The Open Sans Project Authors", "https://github.com/google/fonts/tree/main/ofl/opensans"],
  ["Lato", "Łukasz Dziedzic", "public/fonts/panel/lato-latin-400.woff2, public/fonts/panel/lato-latin-700.woff2", "Copyright (c) 2011-2015 by tyPoland Lukasz Dziedzic (http://www.typoland.com/), Reserved Font Name \"Lato\"", "https://github.com/google/fonts/tree/main/ofl/lato"],
  ["Montserrat", "Julieta Ulanovsky, Sol Matas, Juan Pablo del Peral, Jacques Le Bailly", "public/fonts/panel/montserrat-latin-400-700.woff2", "Copyright 2011 The Montserrat Project Authors", "https://github.com/google/fonts/tree/main/ofl/montserrat"],
  ["Poppins", "Indian Type Foundry, Jonny Pinhorn, Ninad Kale", "public/fonts/panel/poppins-latin-400.woff2, public/fonts/panel/poppins-latin-700.woff2", "Copyright 2020 The Poppins Project Authors", "https://github.com/google/fonts/tree/main/ofl/poppins"],
  ["Raleway", "Matt McInerney, Pablo Impallari, Rodrigo Fuenzalida", "public/fonts/panel/raleway-latin-400-700.woff2", "Copyright 2010 The Raleway Project Authors (impallari@gmail.com), Reserved Font Name \"Raleway\"", "https://github.com/google/fonts/tree/main/ofl/raleway"],
  ["Nunito", "Vernon Adams, Cyreal, Jacques Le Bailly", "public/fonts/panel/nunito-latin-400-700.woff2", "Copyright 2014 The Nunito Project Authors", "https://github.com/google/fonts/tree/main/ofl/nunito"],
  ["Oswald", "Vernon Adams, Kalapi Gajjar, Cyreal", "public/fonts/panel/oswald-latin-400-700.woff2", "Copyright 2016 The Oswald Project Authors", "https://github.com/google/fonts/tree/main/ofl/oswald"],
  ["Playfair Display", "Claus Eggers Sørensen", "public/fonts/panel/playfair-display-latin-400-700.woff2", "Copyright 2017 The Playfair Display Project Authors, Reserved Font Name \"Playfair Display\"", "https://github.com/google/fonts/tree/main/ofl/playfairdisplay"],
] as const;

const REVIEW_LICENSE_NOTICES: Record<string, { url: string; notice: string }> = {
  "LGPL-3.0-or-later": {
    url: "https://www.gnu.org/licenses/lgpl-3.0.html",
    notice:
      "Copyleft débil. Si el binario se distribuye, conservar avisos y cumplir obligaciones de licencia (incluida la posibilidad de relink/código fuente según LGPL); confirmar alcance con revisión legal/DJ.",
  },
  "MPL-2.0": {
    url: "https://www.mozilla.org/en-US/MPL/2.0/",
    notice:
      "Copyleft por archivo. Conservar avisos y licencia de los archivos MPL; las modificaciones propias de esos archivos quedan bajo MPL. Actualmente en herramientas de desarrollo.",
  },
  "EPL-2.0": {
    url: "https://www.eclipse.org/legal/epl-2.0/",
    notice:
      "Copyleft débil. Revisar si se distribuye el paquete y conservar avisos; actualmente en herramientas de desarrollo.",
  },
  "CC-BY-4.0": {
    url: "https://creativecommons.org/licenses/by/4.0/",
    notice:
      "Atribución obligatoria si se redistribuye el dataset: conservar autoría, licencia, enlace y cambios. `caniuse-lite` declara autor Ben Briggs en package.json.",
  },
};

const EXTRA_LICENSE_URLS: Record<string, string> = {
  "BSD-2-Clause": "https://opensource.org/license/bsd-2-clause",
  "BSD-3-Clause": "https://opensource.org/license/bsd-3-clause",
  "0BSD": "https://opensource.org/license/0bsd",
  "MIT-0": "https://opensource.org/license/mit-0",
  "Unlicense": "https://unlicense.org/",
  "CC0-1.0": "https://creativecommons.org/publicdomain/zero/1.0/",
  "BlueOak-1.0.0": "https://blueoakcouncil.org/license/1.0.0",
  "Python-2.0": "https://www.python.org/psf/license/",
  "(MIT AND Zlib)": "https://zlib.net/zlib_license.html",
  "(MIT OR CC0-1.0)": "https://opensource.org/license/mit",
  "Apache-2.0 AND MIT": "https://www.apache.org/licenses/LICENSE-2.0",
  "MIT and ISC": "https://opensource.org/license/mit",
  "MIT AND ISC AND BSD-3-Clause": "https://opensource.org/license/mit",
};

function codeSpan(value: string): string {
  return `\`${value.replace(/`/g, "'").replace(/\|/g, "\\|")}\``;
}

export function renderFontNotices(): string {
  const lines: string[] = [];
  lines.push("# Avisos de fuentes — BookingCore");
  lines.push("");
  lines.push("> Generado por `scripts/licenses-inventory.ts`; no editar a mano. Acompaña a las fuentes servidas localmente desde `public/fonts/`.");
  lines.push("");
  lines.push("Las 12 familias se distribuyen bajo **SIL Open Font License 1.1 (OFL-1.1)**. Texto íntegro: [`licenses/OFL-1.1.txt`](OFL-1.1.txt) (también incrustado en [`THIRD_PARTY_NOTICES.md`](../THIRD_PARTY_NOTICES.md)). Metadatos de familia, diseñadores y copyright verificados el 2026-12-27 contra `https://github.com/google/fonts` (`ofl/<familia>/METADATA.pb`).");
  lines.push("");
  lines.push("| Fuente | Archivo(s) | Diseñadores | Aviso de copyright | Origen |");
  lines.push("|---|---|---|---|---|");
  for (const [family, authors, files, copyright, source] of OFL_FONTS) {
    lines.push(
      `| ${family} | ${mdEscape(files)} | ${mdEscape(authors)} | ${mdEscape(copyright)} | ${source} |`,
    );
  }
  lines.push("");
  lines.push("## Reserved Font Names");
  lines.push("");
  lines.push("- **Lato**, **Raleway** y **Playfair Display** declaran Reserved Font Name; una versión modificada no puede usar esos nombres sin permiso escrito del titular.");
  lines.push("- Conservar este aviso y el texto completo de OFL-1.1 junto a las fuentes (o en el paquete de distribución) y en los créditos públicos cuando corresponda.");
  lines.push("- Cualquier modificación o subconjunto de las fuentes debe revisarse contra OFL-1.1 antes de distribuir.");
  lines.push("");
  return lines.join("\n");
}

export interface NoticesOptions {
  licenseDocuments?: LicenseDocuments;
}

export function renderThirdPartyNotices(
  report: InventoryReport,
  options?: NoticesOptions,
): string {
  const licenseDocuments = options?.licenseDocuments ?? loadLicenseDocuments();
  const lines: string[] = [];
  const runtime = report.packages.filter((p) => p.scope === "runtime");
  const development = report.packages.filter((p) => p.scope === "development");
  const directRuntime = report.packages.filter((p) => p.role === "direct-runtime");
  const directDev = report.packages.filter((p) => p.role === "direct-dev");
  const runtimeTransitive = runtime.filter((p) => !p.direct);
  const devTransitive = development.filter((p) => !p.direct);

  lines.push("# THIRD_PARTY_NOTICES — BookingCore");
  lines.push("");
  lines.push("> **ESTADO: BORRADOR GENERADO PARA REVISIÓN LEGAL/DJ (`BC-LIC-01`).** Este archivo recopila el inventario de licencias de terceros a partir de `pnpm-lock.yaml`, `package.json` y `node_modules`, los avisos de copyright/atribución declarados por cada paquete (sin inventar titulares), los textos estándar completos de MIT, ISC, Apache-2.0 y OFL-1.1, y enlaces/avisos de licencias en revisión. No constituye dictamen legal ni certifica cumplimiento. El `LICENSE`/EULA definitivo, la validación legal de avisos y textos, y los assets pendientes (estado de sustitución de imágenes Norte Barbería y autoría/cesión de assets propios) siguen requiriendo revisión legal y aprobación de Daljomar antes de distribuir o comercializar BookingCore.");
  lines.push("");
  lines.push("- **Documento:** `THIRD_PARTY_NOTICES.md` (generado por `scripts/licenses-inventory.ts`; no editar a mano: regenerar con el comando indicado).");
  lines.push(`- **Generado (referencia):** ${report.generatedAt}`);
  lines.push(`- **Comando de regeneración:** \`${report.command}\``);
  lines.push("- **Inventario completo (JSON/Markdown):** `docs/licenses-inventory.json`, `docs/licenses-inventory.md`.");
  lines.push("- **Borrador de licencia/EULA propia:** `LICENSE-DRAFT.md` (no vinculante, pendiente de validación legal y aprobación de Daljomar; BookingCore no es open source salvo decisión expresa del titular).");
  lines.push("- **Procedencia de assets y fuentes:** `docs/asset-provenance.md` y `docs/demo-assets.md`; **pendientes legales abiertos:** `docs/legal-open-items.md`.");
  lines.push("- **Textos de licencia:** `licenses/MIT.txt`, `licenses/ISC.txt`, `licenses/Apache-2.0.txt`, `licenses/OFL-1.1.txt`; avisos de fuentes: `licenses/FONT-NOTICES.md`; índice: `licenses/README.md`.");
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
  const dashildVersions = [...new Set(
    report.packages
      .filter((pkg) => ["@dashild/core", "@dashild/admin", "@dashild/cli", "@dashild/prisma"].includes(pkg.name))
      .map((pkg) => pkg.version),
  )].sort();
  const dashildVersionLabel = dashildVersions.length > 0
    ? dashildVersions.map((version) => `\`${mdEscape(version)}\``).join(", ")
    : "versión no identificada";
  lines.push(`- **Dashild** (\`@dashild/core\`, \`@dashild/admin\`, \`@dashild/cli\`, \`@dashild/prisma\`) ${dashildVersionLabel}: MIT; copyright 2026 Daljomar Morillo (archivo \`LICENSE\` observado en node_modules).`);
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
  lines.push("- **Texto OFL-1.1 completo** incluido más abajo y en `licenses/OFL-1.1.txt`; avisos de fuentes también en `licenses/FONT-NOTICES.md`. **Pendiente legal/DJ:** validar la inclusión y acompañar las fuentes con este aviso y licencia en el paquete de distribución.");
  lines.push("- **Lato, Raleway y Playfair Display** declaran Reserved Font Names; no renombrar ficheros modificados con esos nombres sin revisar OFL.");
  lines.push("");
  lines.push("### Assets y plantillas");
  lines.push("");
  lines.push("- Logotipo/iconos/favicon originales de BookingCore (ver `docs/asset-provenance.md`); autoría/cesión formal pendiente de confirmación por Daljomar.");
  lines.push("- Imágenes de `public/images/barber/`: estado de sustitución del stock Unsplash original y criterios en `docs/asset-provenance.md`; **pendientes de confirmación formal de autoría/cesión por Daljomar** (`BC-LIC-01`). Si la sustitución observada no se consolida, el stock Unsplash original sigue pendiente de sustitución.");
  lines.push("- Segunda plantilla Centro de estética (`public/images/estetica/`): original declarado para BookingCore; autoría/cesión pendiente de confirmación formal de Daljomar (ver `docs/asset-provenance.md`).");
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
  lines.push("## Avisos de copyright y atribución por paquete");
  lines.push("");
  lines.push("Copyright extraído de las líneas `Copyright`/`©` del `LICENSE` del paquete cuando existen; autoría tomada de `author`/`copyright` de `package.json`. No se inventan titulares: si el paquete no declara copyright ni autor, se indica expresamente.");
  lines.push("");
  const renderNoticeList = (pkgs: InventoryPackage[]) => {
    for (const pkg of pkgs) {
      const parts: string[] = [];
      const copyright = pkg.copyright ?? [];
      if (copyright.length > 0) {
        parts.push(`Copyright (LICENSE): ${copyright.map(codeSpan).join("; ")}`);
      }
      if (pkg.author) {
        parts.push(`Autor (package.json): ${codeSpan(pkg.author)}`);
      }
      if (parts.length === 0) {
        parts.push("sin copyright ni autor explícito en package.json/LICENSE; titular a confirmar upstream");
      }
      lines.push(
        `- **${pkg.name}@${pkg.version}** (${pkg.license}, ${pkg.role}): ${parts.join("; ")}`,
      );
    }
  };
  lines.push("### Runtime");
  lines.push("");
  renderNoticeList(runtime);
  lines.push("");
  lines.push("### Desarrollo");
  lines.push("");
  renderNoticeList(development);
  lines.push("");
  lines.push("## Textos completos de licencias principales");
  lines.push("");
  lines.push("Los textos siguientes se incluyen íntegros y proceden de SPDX license-list-data (`https://github.com/spdx/license-list-data`), copiados en `licenses/`. Los avisos de copyright concretos por paquete figuran en la sección anterior.");
  lines.push("");
  lines.push("### MIT");
  lines.push("");
  lines.push("Archivo: [`licenses/MIT.txt`](licenses/MIT.txt). El texto estándar contiene marcadores `<year> <copyright holders>`; los titulares concretos de cada paquete se listan en los avisos por paquete.");
  lines.push("");
  lines.push("```text");
  lines.push(licenseDocuments.mit);
  lines.push("```");
  lines.push("");
  lines.push("### ISC");
  lines.push("");
  lines.push("Archivo: [`licenses/ISC.txt`](licenses/ISC.txt).");
  lines.push("");
  lines.push("```text");
  lines.push(licenseDocuments.isc);
  lines.push("```");
  lines.push("");
  lines.push("### Apache License 2.0");
  lines.push("");
  lines.push("Archivo: [`licenses/Apache-2.0.txt`](licenses/Apache-2.0.txt). Aplicable a Prisma (`@prisma/client`, `@prisma/adapter-pg`, `prisma`) y resto de paquetes Apache-2.0; conservar avisos/NOTICE por paquete si existen.");
  lines.push("");
  lines.push("```text");
  lines.push(licenseDocuments.apache2);
  lines.push("```");
  lines.push("");
  lines.push("### SIL Open Font License 1.1 (OFL-1.1)");
  lines.push("");
  lines.push("Archivos: [`licenses/OFL-1.1.txt`](licenses/OFL-1.1.txt) y avisos de las 12 familias en [`licenses/FONT-NOTICES.md`](licenses/FONT-NOTICES.md).");
  lines.push("");
  lines.push("```text");
  lines.push(licenseDocuments.ofl11);
  lines.push("```");
  lines.push("");
  lines.push("## Licencias en revisión (aviso y URL)");
  lines.push("");
  const reviewByLicense = new Map<string, InventoryPackage[]>();
  for (const pkg of report.packages) {
    if (pkg.status === "permissive") continue;
    const list = reviewByLicense.get(pkg.license) ?? [];
    list.push(pkg);
    reviewByLicense.set(pkg.license, list);
  }
  if (reviewByLicense.size === 0) {
    lines.push("Sin licencias en revisión.");
  } else {
    lines.push("| Licencia | Paquetes | URL | Aviso / obligaciones |");
    lines.push("|---|---|---|---|");
    for (const license of [...reviewByLicense.keys()].sort()) {
      const pkgs = reviewByLicense.get(license) ?? [];
      const info = REVIEW_LICENSE_NOTICES[license];
      const pkgList = pkgs
        .map((p) => `${p.name}@${p.version} (${p.scope})`)
        .join(", ");
      lines.push(
        `| ${mdEscape(license)} | ${mdEscape(pkgList)} | ${info?.url ?? "—"} | ${mdEscape(info?.notice ?? "Revisar licencia y obligaciones con asesoría legal.")} |`,
      );
    }
    lines.push("");
    lines.push("Los textos completos de estas licencias **no se incrustan aquí**; consultar la URL indicada. Si el release final incluye esos paquetes en el artefacto distribuido, añadir sus textos y avisos íntegros antes de publicar (`BC-LIC-01`/`BC-REL-01`).");
  }
  lines.push("");
  lines.push("## Otras licencias permisivas presentes");
  lines.push("");
  const otherLicenses = Object.keys(report.summary.byLicense).filter(
    (license) =>
      !["MIT", "ISC", "Apache-2.0"].includes(license) &&
      !Object.prototype.hasOwnProperty.call(REVIEW_LICENSE_NOTICES, license),
  );
  if (otherLicenses.length === 0) {
    lines.push("Sin otras licencias.");
  } else {
    lines.push("| Licencia | Total | URL de referencia |");
    lines.push("|---|---:|---|");
    for (const license of otherLicenses) {
      const url = EXTRA_LICENSE_URLS[license] ?? "ver texto en `node_modules/<pkg>/LICENSE*`";
      lines.push(`| ${mdEscape(license)} | ${report.summary.byLicense[license]} | ${url} |`);
    }
    lines.push("");
    lines.push("Los avisos de copyright por paquete están en la sección anterior. Los textos íntegros de estas licencias secundarias permanecen en los `LICENSE` de cada paquete en `node_modules`; si el release debe ser autocontenido para ellas, archivarlos junto a este documento antes de publicar.");
  }
  lines.push("");
  lines.push("## Textos y avisos pendientes");
  lines.push("");
  lines.push("- [x] Textos completos MIT, ISC, Apache-2.0 y OFL-1.1 incluidos en este archivo y en `licenses/`.");
  lines.push("- [x] Avisos de copyright/atribución por paquete incluidos cuando constan en `package.json` o `LICENSE`.");
  lines.push("- [x] Avisos de las 12 familias de fuentes OFL en este archivo y en `licenses/FONT-NOTICES.md`.");
  lines.push("- [ ] Validación legal/DJ de `THIRD_PARTY_NOTICES.md`, `licenses/` y avisos; `LICENSE`/EULA definitivo (`LICENSE-DRAFT.md` es borrador no vinculante).");
  lines.push("- [ ] Revisión legal de LGPL `@img/sharp-libvips-linux-x64`, CC-BY `caniuse-lite` y MPL/EPL de desarrollo; añadir textos completos si se distribuyen.");
  lines.push("- [ ] Archivar textos `LICENSE` íntegros por paquete si legal lo exige (actualmente textos principales + avisos de copyright; los originales están en `node_modules`).");
  lines.push("- [ ] Textos completos de licencias permisivas secundarias (BSD-2/3, MIT-0, 0BSD, Unlicense, CC0, BlueOak, Python-2.0) si se exige autocontenido.");
  lines.push("- [ ] Consolidar la sustitución de imágenes Norte Barbería y confirmar autoría/cesión de assets propios por Daljomar (si no se consolida, sustituir el stock Unsplash original).");
  lines.push("");
  return lines.join("\n");
}
