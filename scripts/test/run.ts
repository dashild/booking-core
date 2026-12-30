#!/usr/bin/env bun
/**
 * Orquestador central de pruebas de BookingCore.
 *
 * Comandos:
 *   unit | unit-node | integration | integration-node
 *   quick | all | benchmark | coverage
 *
 * - Carga el entorno de pruebas (TEST_ENV_FILE, .env.test.local, .env.test o
 *   .env.spike) sin pisar variables ya exportadas (CI).
 * - Verifica que cualquier DATABASE_URL/DIRECT_URL usado por integración sea
 *   una base de pruebas local autorizada antes de crear/borrar bases.
 * - Escribe logs en .test-logs/ y limpia procesos/bases temporales.
 */
import { spawn, spawnSync, type ChildProcess } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  createWriteStream,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";

import { config as loadDotenv } from "dotenv";
// @ts-expect-error pg no incluye declaraciones de tipos en este proyecto.
import { Client } from "pg";

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..", "..");
const LOG_DIR = join(ROOT, process.env.TEST_LOG_DIR ?? ".test-logs");
const TSX = join(ROOT, "node_modules", ".bin", "tsx");
const DEFAULT_TIMEOUT_MS = 1_200_000;

interface RunResult {
  name: string;
  code: number;
  durationMs: number;
  logPath: string;
  timedOut: boolean;
}

interface PgClientLike {
  connect(): Promise<void>;
  end(): Promise<void>;
  query(sql: string, params?: unknown[]): Promise<{ rowCount?: number | null; rows: Array<Record<string, unknown>> }>;
}

const activeChildren = new Set<ChildProcess>();
let cleanupTask: (() => Promise<void>) | null = null;
let cleaningUp = false;

function logInfo(message: string): void {
  process.stdout.write(`[tests] ${message}\n`);
}

function logError(message: string): void {
  process.stderr.write(`[tests] ${message}\n`);
}

function ensureLogDir(): void {
  mkdirSync(LOG_DIR, { recursive: true });
}

function timestampSlug(): string {
  return `${process.pid}_${Date.now().toString(36)}_${randomBytes(2).toString("hex")}`;
}

function parsePositiveInt(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

function loadTestEnv(): string | null {
  const explicit = process.env.TEST_ENV_FILE?.trim();
  if (explicit) {
    const absolute = resolve(ROOT, explicit);
    if (!existsSync(absolute)) {
      throw new Error(`TEST_ENV_FILE no existe: ${explicit}`);
    }
    loadDotenv({ path: absolute, quiet: true });
    return explicit;
  }
  for (const candidate of [".env.test.local", ".env.test", ".env.spike"]) {
    const absolute = resolve(ROOT, candidate);
    if (!existsSync(absolute)) continue;
    loadDotenv({ path: absolute, quiet: true });
    return candidate;
  }
  return null;
}

function parseDbUrl(raw: string, label: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new Error(`${label} no es una URL válida.`);
  }
  if (!["postgres:", "postgresql:"].includes(url.protocol)) {
    throw new Error(`${label} debe usar protocolo PostgreSQL.`);
  }
  return url;
}

function databaseName(url: URL): string {
  return decodeURIComponent(url.pathname.replace(/^\/+/, ""));
}

function assertAuthorizedTestDatabase(
  raw: string | undefined,
  label: string,
): { url: URL; name: string } {
  if (!raw) {
    throw new Error(
      `Falta ${label}. Exporta DATABASE_URL de pruebas o define TEST_ENV_FILE (.env.test.local/.env.test/.env.spike).`,
    );
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error(
      `Rechazado ${label}: NODE_ENV=production no está permitido para ejecutar pruebas.`,
    );
  }
  const url = parseDbUrl(raw, label);
  const host = url.hostname.replace(/^\[|\]$/g, "");
  const allowedHosts = new Set(["127.0.0.1", "localhost", "::1"]);
  if (!allowedHosts.has(host)) {
    throw new Error(
      `${label} rechazado: host ${host || "(vacío)"} no es local de pruebas.`,
    );
  }
  const name = databaseName(url);
  if (!/^booking_core_testing(?:_[a-z0-9_]+)?$/.test(name)) {
    throw new Error(
      `${label} rechazado: la base "${name}" no es una base de pruebas autorizada (booking_core_testing*).`,
    );
  }
  if (!url.username) {
    throw new Error(`${label} rechazado: falta usuario de conexión.`);
  }
  const allowedParams = new Set(["sslmode"]);
  for (const key of url.searchParams.keys()) {
    if (!allowedParams.has(key)) {
      throw new Error(
        `${label} rechazado: parámetro de conexión no permitido "${key}".`,
      );
    }
  }
  return { url, name };
}

function assertSafeTestEnv(): { baseUrl: URL; baseName: string } {
  const db = assertAuthorizedTestDatabase(process.env.DATABASE_URL, "DATABASE_URL");
  if (process.env.DIRECT_URL) {
    assertAuthorizedTestDatabase(process.env.DIRECT_URL, "DIRECT_URL");
  }
  return { baseUrl: db.url, baseName: db.name };
}

function withDatabaseName(url: URL, name: string): string {
  const copy = new URL(url);
  copy.pathname = `/${name}`;
  return copy.toString();
}

function postgresAdminUrl(url: URL): string {
  return withDatabaseName(url, "postgres");
}

function quoteIdent(name: string): string {
  if (!/^[a-z0-9_]+$/.test(name)) {
    throw new Error(`Identificador SQL no válido: ${name}`);
  }
  return `"${name}"`;
}

async function withPg<T>(connectionString: string, fn: (client: PgClientLike) => Promise<T>): Promise<T> {
  const client = new Client({ connectionString }) as unknown as PgClientLike;
  await client.connect();
  try {
    return await fn(client);
  } finally {
    await client.end();
  }
}

function killChildren(): void {
  for (const child of activeChildren) {
    if (!child.killed) {
      signalChildTree(child, "SIGTERM");
      setTimeout(() => {
        if (activeChildren.has(child)) signalChildTree(child, "SIGKILL");
      }, 2000).unref();
    }
  }
}

async function runCleanup(exitCode = 1): Promise<never> {
  if (cleaningUp) process.exit(exitCode);
  cleaningUp = true;
  killChildren();
  try {
    if (cleanupTask) await cleanupTask();
  } catch (error) {
    logError(
      `Error durante limpieza: ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  process.exit(exitCode);
}

function installSignalHandlers(): void {
  for (const signal of ["SIGINT", "SIGTERM"] as const) {
    process.on(signal, () => {
      logError(`Recibido ${signal}; deteniendo pruebas y limpiando recursos...`);
      void runCleanup(130);
    });
  }
}

function redactSensitive(text: string): string {
  return text
    .replace(
      /(postgres(?:ql)?:\/\/)[^:@\s/]+:[^@\s/]+@/gi,
      "$1***:***@",
    )
    .replace(/(Bearer\s+)[A-Za-z0-9._~+\/-]+/gi, "$1***");
}

function signalChildTree(child: ChildProcess, signal: NodeJS.Signals): void {
  if (process.platform !== "win32" && child.pid) {
    try {
      process.kill(-child.pid, signal);
      return;
    } catch {
      // grupo ya terminado; intentar por PID directo
    }
  }
  try {
    child.kill(signal);
  } catch {
    // proceso ya terminado
  }
}

export function workspaceFingerprint(root: string, template: string, demoMode: boolean): string {
  const files = spawnSync("git", [
    "ls-files", "-z", "--cached", "--others", "--exclude-standard", "--",
    "src", "prisma", "public", "package.json", "pnpm-lock.yaml",
    "pnpm-workspace.yaml", "next.config.ts", "tsconfig.json",
    "postcss.config.mjs", "prisma.config.ts",
  ], { cwd: root, encoding: "buffer", maxBuffer: 16 * 1024 * 1024 });
  if (files.status !== 0 || !files.stdout) {
    throw new Error("No se pudo enumerar el contenido para el fingerprint E2E.");
  }
  const hash = createHash("sha256");
  hash.update(`booking-core-e2e-v2\0${template}\0${demoMode}\0`);
  const paths = [...new Set(files.stdout.toString("utf8").split("\0").filter(Boolean))].sort();
  for (const path of paths) {
    const parts = path.split("/");
    const name = parts[parts.length - 1]!;
    if (parts.some((part) => part === "node_modules" || part === ".next") ||
        /(?:~|\.sw[op]|\.tmp|\.temp|\.tsbuildinfo)$/i.test(name)) continue;
    if (/^\.env(?:\.|$)/i.test(name) || /\.(?:pem|key|p12|pfx)$/i.test(name)) {
      throw new Error("Archivo de credenciales detectado en entradas del fingerprint E2E.");
    }
    hash.update(`${Buffer.byteLength(path)}:${path}\0`);
    const fullPath = join(root, path);
    let stat;
    try {
      stat = lstatSync(fullPath);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      hash.update("deleted\0");
      continue;
    }
    if (!stat.isFile()) {
      throw new Error(`Entrada E2E no regular: ${path}`);
    }
    const contents = readFileSync(fullPath);
    hash.update(`${contents.length}:`);
    hash.update(contents);
    hash.update("\0");
  }
  return hash.digest("hex");
}

function runCommand(
  name: string,
  command: string,
  args: string[],
  options: {
    env?: NodeJS.ProcessEnv;
    timeoutMs?: number;
    extraLogPath?: string;
    echo?: boolean;
  } = {},
): Promise<RunResult> {
  ensureLogDir();
  const logPath = options.extraLogPath ?? join(LOG_DIR, `${name}.log`);
  const stream = createWriteStream(logPath, { flags: "w" });
  const started = performance.now();
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  let timedOut = false;

  return new Promise((resolvePromise) => {
    const child = spawn(command, args, {
      cwd: ROOT,
      env: options.env ?? process.env,
      stdio: ["ignore", "pipe", "pipe"],
      detached: process.platform !== "win32",
    });
    activeChildren.add(child);
    let settled = false;
    const timeout = setTimeout(() => {
      timedOut = true;
      logError(
        `[${name}] timeout de ${Math.round(timeoutMs / 1000)}s alcanzado; terminando proceso.`,
      );
      signalChildTree(child, "SIGTERM");
      setTimeout(() => {
        if (activeChildren.has(child)) signalChildTree(child, "SIGKILL");
      }, 5000).unref();
    }, timeoutMs);
    child.stdout?.on("data", (chunk: Buffer) => {
      const text = redactSensitive(chunk.toString());
      stream.write(text);
      if (options.echo !== false) process.stdout.write(text);
    });
    child.stderr?.on("data", (chunk: Buffer) => {
      const text = redactSensitive(chunk.toString());
      stream.write(text);
      if (options.echo !== false) process.stderr.write(text);
    });
    const finish = (code: number | null, signal: NodeJS.Signals | null) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      activeChildren.delete(child);
      stream.end();
      const durationMs = performance.now() - started;
      resolvePromise({
        name,
        code: code ?? (signal ? 1 : timedOut ? 124 : 1),
        durationMs,
        logPath,
        timedOut,
      });
    };
    child.on("error", (error) => {
      stream.write(`[${name}] error al iniciar ${command}: ${error.message}\n`);
      finish(127, null);
    });
    child.on("close", finish);
  });
}

function printResult(result: RunResult): void {
  const seconds = (result.durationMs / 1000).toFixed(2);
  const code = result.timedOut ? 124 : result.code;
  const status = code === 0 ? "OK" : result.timedOut ? "FALLO (timeout)" : `FALLO (exit ${code})`;
  logInfo(`${result.name}: ${status} en ${seconds}s — log: ${result.logPath}`);
}

async function runUnit(): Promise<number> {
  const result = await runCommand(
    "unit",
    "bun",
    ["--no-env-file", "test", "--isolate", "--timeout=0", ...unitFiles()],
    {
      env: { ...process.env, NODE_ENV: "test" },
      timeoutMs: parsePositiveInt(process.env.TEST_UNIT_TIMEOUT_MS, 120_000),
    },
  );
  printResult(result);
  return result.code;
}

function unitFiles(): string[] {
  return readdirSync(join(ROOT, "tests/unit"))
    .filter((file) => file.endsWith(".test.ts"))
    .sort()
    .map((file) => `tests/unit/${file}`);
}

function integrationFiles(): string[] {
  return readdirSync(join(ROOT, "tests/integration"))
    .filter((file) => file.endsWith(".test.ts"))
    .sort()
    .map((file) => `tests/integration/${file}`);
}

async function runUnitNode(): Promise<number> {
  const result = await runCommand(
    "unit-node",
    TSX,
    ["--test", ...unitFiles()],
    {
      env: { ...process.env, NODE_ENV: "test" },
      timeoutMs: parsePositiveInt(process.env.TEST_UNIT_TIMEOUT_MS, 180_000),
    },
  );
  printResult(result);
  return result.code;
}

async function runCoverage(): Promise<number> {
  const result = await runCommand(
    "coverage",
    "bun",
    ["--no-env-file", "test", "--coverage", "--isolate", "--timeout=0", ...unitFiles()],
    {
      env: { ...process.env, NODE_ENV: "test" },
      timeoutMs: parsePositiveInt(process.env.TEST_UNIT_TIMEOUT_MS, 180_000),
    },
  );
  printResult(result);
  return result.code;
}

async function runTypecheck(): Promise<number> {
  const result = await runCommand("typecheck", "pnpm", ["typecheck"], {
    timeoutMs: parsePositiveInt(process.env.TEST_TYPECHECK_TIMEOUT_MS, 300_000),
  });
  printResult(result);
  return result.code;
}

function integrationTimingWeights(): Record<string, number> {
  const path = join(LOG_DIR, "integration-timings.json");
  if (!existsSync(path)) return {};
  try {
    const parsed = JSON.parse(readFileSync(path, "utf8")) as Record<string, number>;
    return Object.fromEntries(
      Object.entries(parsed).filter(
        ([key, value]) => typeof key === "string" && typeof value === "number" && value > 0,
      ),
    );
  } catch {
    return {};
  }
}

function parseJunitFileTimes(path: string): Record<string, number> {
  if (!existsSync(path)) return {};
  const xml = readFileSync(path, "utf8");
  const times: Record<string, number> = {};
  const pattern = /<testsuite\b[^>]*\bname="([^"]+)"[^>]*\btime="([0-9.]+)"/g;
  for (const match of xml.matchAll(pattern)) {
    const file = match[1];
    const seconds = Number.parseFloat(match[2]!);
    if (!file || !Number.isFinite(seconds)) continue;
    times[file.startsWith("tests/") ? file : `tests/integration/${file}`] = Math.round(seconds * 1000);
  }
  return times;
}

function partitionFiles(files: string[], workers: number): string[][] {
  const buckets: string[][] = Array.from({ length: workers }, () => []);
  const loads = Array.from({ length: workers }, () => 0);
  const cached = integrationTimingWeights();
  const weighted = files
    .map((file) => ({
      file,
      weight: cached[file] ?? statSync(join(ROOT, file)).size,
    }))
    .sort((a, b) => b.weight - a.weight || a.file.localeCompare(b.file));
  for (const entry of weighted) {
    let target = 0;
    for (let i = 1; i < workers; i += 1) {
      if (loads[i]! < loads[target]!) target = i;
    }
    buckets[target]!.push(entry.file);
    loads[target]! += entry.weight;
  }
  return buckets.filter((bucket) => bucket.length > 0);
}

async function runIntegration(options: {
  node: boolean;
  filter?: string[];
}): Promise<number> {
  loadTestEnv();
  const { baseUrl, baseName } = assertSafeTestEnv();
  const suffix = timestampSlug();
  const templateName = `booking_core_testing_tpl_${suffix}`;
  const templateUrl = withDatabaseName(baseUrl, templateName);
  const adminUrl = postgresAdminUrl(baseUrl);
  const timeoutMs = parsePositiveInt(
    process.env.TEST_INTEGRATION_TIMEOUT_MS,
    DEFAULT_TIMEOUT_MS,
  );

  let lockClient: PgClientLike | null = null;
  const requestedWorkers = options.node
    ? 1
    : Math.min(parsePositiveInt(process.env.TEST_INTEGRATION_WORKERS, 2), 4);
  const allFiles = integrationFiles();
  const filters = (options.filter ?? []).filter((value) => value.length > 0);
  const files =
    filters.length === 0
      ? allFiles
      : allFiles.filter((file) =>
          filters.some((filter) => file.includes(filter)),
        );
  if (files.length === 0) {
    logError(`Ningún archivo de integración coincide con: ${filters.join(", ")}`);
    return 2;
  }
  const partition = partitionFiles(files, Math.min(requestedWorkers, files.length));
  const workerNames = partition.map(
    (_bucket, index) => `booking_core_testing_it_${suffix}_${index + 1}`,
  );
  const workerUrls = workerNames.map((name) => withDatabaseName(baseUrl, name));

  ensureLogDir();
  logInfo(
    `${options.node ? "Integración (referencia Node)" : "Integración (Bun)"}: ${files.length} archivos, ${partition.length} worker(s).`,
  );

  let cleaned = false;
  const dropDatabase = async (name: string) => {
    try {
      await withPg(adminUrl, async (admin) => {
        await admin.query(
          `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
          [name],
        );
        await admin.query(`DROP DATABASE IF EXISTS ${quoteIdent(name)} WITH (FORCE)`);
      });
    } catch (error) {
      logError(
        `No se pudo eliminar la base temporal ${name}: ${error instanceof Error ? error.message : String(error)}`,
      );
    }
  };
  const cleanup = async () => {
    if (cleaned) return;
    cleaned = true;
    for (const name of [...workerNames, templateName]) {
      await dropDatabase(name);
    }
    if (lockClient) {
      try {
        await lockClient.query(
          "SELECT pg_advisory_unlock(918273645)::boolean AS unlocked",
        );
      } catch {
        // el cierre de sesión libera el advisory lock igualmente
      }
      try {
        await lockClient.end();
      } catch {
        // conexión ya cerrada
      }
      lockClient = null;
    }
  };
  cleanupTask = cleanup;

  try {
    lockClient = new Client({ connectionString: adminUrl }) as unknown as PgClientLike;
    await lockClient.connect();
    await lockClient.query("SELECT pg_advisory_lock(918273645)::text AS locked");
    // Preferir clonar la base de pruebas ya migrada (rápido); si tiene
    // conexiones activas o no existe, crear una plantilla migrada desde cero.
    let clonedFromBase = false;
    try {
      await withPg(adminUrl, async (admin) => {
        for (const workerName of workerNames) {
          await admin.query(
            `CREATE DATABASE ${quoteIdent(workerName)} TEMPLATE ${quoteIdent(baseName)}`,
          );
        }
      });
      clonedFromBase = true;
      logInfo(`Integración: ${workerNames.length} base(s) clonada(s) de ${baseName}.`);
    } catch {
      // Limpiar clones parciales y caer al camino de plantilla migrada.
      for (const workerName of workerNames) {
        await dropDatabase(workerName);
      }
    }
    if (!clonedFromBase) {
      await withPg(adminUrl, async (admin) => {
        await admin.query(`DROP DATABASE IF EXISTS ${quoteIdent(templateName)} WITH (FORCE)`);
        await admin.query(`CREATE DATABASE ${quoteIdent(templateName)}`);
      });
      const setupEnv = {
        ...process.env,
        DATABASE_URL: templateUrl,
        DIRECT_URL: templateUrl,
        PRISMA_HIDE_UPDATE_MESSAGE: "1",
      };
      const setupLog = join(LOG_DIR, "integration-setup.log");
      writeFileSync(setupLog, "");
      const migrate = await runCommand(
        "integration-migrate",
        "pnpm",
        ["prisma", "migrate", "deploy"],
        { env: setupEnv, timeoutMs: 180_000, extraLogPath: setupLog, echo: false },
      );
      if (migrate.code !== 0) {
        logError(`Falló prisma migrate deploy en la base plantilla (log: ${setupLog}).`);
        return migrate.code;
      }
      if (
        process.env.OWNER_EMAIL &&
        process.env.OWNER_PASSWORD &&
        process.env.OWNER_NAME
      ) {
        const owner = await runCommand(
          "integration-owner",
          "pnpm",
          ["owner:create"],
          {
            env: setupEnv,
            timeoutMs: 120_000,
            extraLogPath: setupLog,
            echo: false,
          },
        );
        if (owner.code !== 0) {
          logError(`Falló owner:create en la base plantilla (log: ${setupLog}).`);
          return owner.code;
        }
      }
      await withPg(adminUrl, async (admin) => {
        for (const workerName of workerNames) {
          await admin.query(
            `CREATE DATABASE ${quoteIdent(workerName)} TEMPLATE ${quoteIdent(templateName)}`,
          );
        }
        await admin.query(`DROP DATABASE IF EXISTS ${quoteIdent(templateName)} WITH (FORCE)`);
      });
    }

    const junitPaths = partition.map((_bucket, index) =>
      join(LOG_DIR, `integration-w${index + 1}-junit.xml`),
    );
    for (const junitPath of junitPaths) rmSync(junitPath, { force: true });
    const results = await Promise.all(
      partition.map(async (bucket, index) => {
        const workerUrl = workerUrls[index]!;
        const workerLog = join(LOG_DIR, `integration-w${index + 1}.log`);
        const outbox = join(tmpdir(), `booking-core-it-${suffix}-w${index + 1}-mail`);
        rmSync(outbox, { recursive: true, force: true });
        const workerEnv: NodeJS.ProcessEnv = {
          ...process.env,
          NODE_ENV: "test",
          DATABASE_URL: workerUrl,
          DIRECT_URL: workerUrl,
          EMAIL_OUTBOX: outbox,
        };
        const configuredPerTestTimeout = Number.parseInt(
          process.env.TEST_INTEGRATION_TEST_TIMEOUT_MS ?? "",
          10,
        );
        const timeoutFlag =
          Number.isFinite(configuredPerTestTimeout) && configuredPerTestTimeout > 0
            ? `--timeout=${configuredPerTestTimeout}`
            : "--timeout=0";
        const args = options.node
          ? ["--test", "--test-concurrency=1", ...bucket]
          : [
              "--no-env-file",
              "test",
              "--isolate",
              timeoutFlag,
              "--reporter=junit",
              `--reporter-outfile=${junitPaths[index]}`,
              ...bucket,
            ];
        const result = await runCommand(
          `integration-w${index + 1}`,
          options.node ? TSX : "bun",
          args,
          { env: workerEnv, timeoutMs, extraLogPath: workerLog, echo: partition.length === 1 },
        );
        rmSync(outbox, { recursive: true, force: true });
        printResult(result);
        return result;
      }),
    );
    if (!options.node) {
      const merged = { ...integrationTimingWeights() };
      for (const junitPath of junitPaths) {
        Object.assign(merged, parseJunitFileTimes(junitPath));
      }
      writeFileSync(
        join(LOG_DIR, "integration-timings.json"),
        `${JSON.stringify(merged, null, 2)}\n`,
      );
    }
    const failed = results.filter((result) => result.code !== 0 || result.timedOut);
    const totalMs = results.reduce((max, result) => Math.max(max, result.durationMs), 0);
    logInfo(
      `Integración: ${failed.length === 0 ? "OK" : "FALLO"} (${results.length} worker(s), pared ${(totalMs / 1000).toFixed(2)}s).`,
    );
    writeFileSync(
      join(LOG_DIR, "integration-summary.json"),
      `${JSON.stringify(
        {
          mode: options.node ? "node" : "bun",
          workers: results.length,
          durationMs: Math.round(totalMs),
          workersResult: results.map((r) => ({
            name: r.name,
            code: r.code,
            durationMs: Math.round(r.durationMs),
            logPath: r.logPath,
          })),
        },
        null,
        2,
      )}\n`,
    );
    return failed.length === 0 ? 0 : 1;
  } finally {
    await cleanup();
    cleanupTask = null;
  }
}

async function findFreePort(start: number): Promise<number> {
  for (let port = start; port < start + 20; port += 1) {
    const free = await new Promise<boolean>((resolvePromise) => {
      const server = createServer();
      server.once("error", () => resolvePromise(false));
      server.once("listening", () => {
        server.close(() => resolvePromise(true));
      });
      server.listen(port, "127.0.0.1");
    });
    if (free) return port;
  }
  throw new Error(`No hay puerto libre desde ${start}.`);
}

function assertAuthorizedE2eDatabase(
  base: { url: URL; name: string },
  name: string,
): { url: URL; name: string } {
  const url = new URL(withDatabaseName(base.url, name));
  assertAuthorizedTestDatabase(url.toString(), "E2E database");
  const expectedPrefix = `${base.name}_e2e`;
  if (name === base.name || !name.startsWith(expectedPrefix)) {
    throw new Error(
      `Base E2E rechazada: "${name}" debe empezar por "${expectedPrefix}".`,
    );
  }
  return { url, name };
}

async function waitForHttp(url: string, timeoutMs: number): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url, { redirect: "manual" });
      if (response.status >= 200 && response.status < 500) return true;
    } catch {
      // servidor aún no disponible
    }
    await new Promise((resolvePromise) => setTimeout(resolvePromise, 500));
  }
  return false;
}

async function runE2e(
  cliArgs: string[],
  options: { configFile?: string; logPrefix?: string } = {},
): Promise<number> {
  const logPrefix = options.logPrefix ?? "e2e";
  loadTestEnv();
  const base = assertSafeTestEnv();
  const baseDb = { url: base.baseUrl, name: base.baseName };
  const configuredName = process.env.E2E_DATABASE_NAME?.trim();
  const e2eName =
    configuredName ||
    (baseDb.name === "booking_core_testing"
      ? "booking_core_testing_e2e"
      : `${baseDb.name}_e2e`);
  const e2eDb = assertAuthorizedE2eDatabase(baseDb, e2eName);
  const adminUrl = postgresAdminUrl(baseDb.url);
  const slug = process.env.E2E_TEMPLATE_SLUG?.trim() || "norte-barberia";
  if (!["norte-barberia", "centro-estetica"].includes(slug)) {
    throw new Error(`E2E_TEMPLATE_SLUG no válido: ${slug}`);
  }
  const ownerEmail = process.env.E2E_OWNER_EMAIL ?? process.env.OWNER_EMAIL;
  const ownerPassword =
    process.env.E2E_OWNER_PASSWORD ?? process.env.OWNER_PASSWORD;
  if (!ownerEmail || !ownerPassword) {
    throw new Error(
      "Faltan E2E_OWNER_EMAIL/E2E_OWNER_PASSWORD (o OWNER_EMAIL/OWNER_PASSWORD).",
    );
  }
  const ownerName = process.env.OWNER_NAME ?? "Propietario E2E";
  const timeoutMs = parsePositiveInt(
    process.env.E2E_TIMEOUT_MS,
    1_800_000,
  );
  const reuseDb = process.env.E2E_REUSE_DB === "1";
  const keepDb = process.env.E2E_KEEP_DB === "1" || reuseDb;
  const skipBuild = process.env.E2E_SKIP_BUILD === "1";
  const demoMode = process.env.DEMO_MODE === "true";
  if (process.env.E2E_DEMO_MODE === "true" && !demoMode) {
    throw new Error("E2E_DEMO_MODE=true exige DEMO_MODE=true.");
  }
  if (demoMode && (reuseDb || keepDb)) {
    throw new Error("El E2E demo exige bases efímeras, sin E2E_REUSE_DB ni E2E_KEEP_DB.");
  }
  const requestedShards = parsePositiveInt(process.env.E2E_SHARDS, 1);
  const shards = options.configFile
    ? 1
    : reuseDb
      ? 1
      : Math.min(requestedShards, 6);
  const runSuffix = timestampSlug();

  ensureLogDir();
  logInfo(
    `E2E: plantilla ${slug}, base ${e2eDb.name}${shards > 1 ? `, ${shards} shards aislados` : ""}.`,
  );

  const templateName = `${e2eName}_tpl_${runSuffix}`;
  const shardDbNames =
    shards === 1
      ? [reuseDb ? e2eName : `${e2eName}_${runSuffix}`]
      : Array.from({ length: shards }, (_value, index) => `${e2eName}_s${index + 1}_${runSuffix}`);
  for (const name of shardDbNames) {
    assertAuthorizedE2eDatabase(baseDb, name);
  }
  if (shards > 1) assertAuthorizedE2eDatabase(baseDb, templateName);

  const servers: ChildProcess[] = [];
  const outboxes: string[] = [];
  let cleaned = false;
  const cleanup = async () => {
    if (cleaned) return;
    cleaned = true;
    for (const proc of servers) {
      if (!activeChildren.has(proc)) continue;
      signalChildTree(proc, "SIGTERM");
      await new Promise<void>((resolvePromise) => {
        const timer = setTimeout(() => {
          if (activeChildren.has(proc)) signalChildTree(proc, "SIGKILL");
          resolvePromise();
        }, 5000);
        proc.once("close", () => {
          clearTimeout(timer);
          resolvePromise();
        });
      });
      activeChildren.delete(proc);
    }
    for (const dir of outboxes) rmSync(dir, { recursive: true, force: true });
    if (!keepDb) {
      const names = shards > 1 ? [...shardDbNames, templateName] : [shardDbNames[0]!];
      try {
        await withPg(adminUrl, async (admin) => {
          for (const name of names) {
            await admin.query(
              `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
              [name],
            );
            await admin.query(
              `DROP DATABASE IF EXISTS ${quoteIdent(name)} WITH (FORCE)`,
            );
          }
        });
      } catch (error) {
        logError(
          `No se pudo eliminar la base E2E: ${error instanceof Error ? error.message : String(error)}`,
        );
      }
    }
  };
  cleanupTask = cleanup;

  try {
    const setupLog = join(LOG_DIR, `${logPrefix}-setup.log`);
    if (!reuseDb) {
      const setupDbName = shards === 1 ? shardDbNames[0]! : templateName;
      const setupUrl = withDatabaseName(baseDb.url, setupDbName);
      await withPg(adminUrl, async (admin) => {
        for (const name of [setupDbName, ...shardDbNames.filter((n) => n !== setupDbName)]) {
          await admin.query(
            `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
            [name],
          );
          await admin.query(
            `DROP DATABASE IF EXISTS ${quoteIdent(name)} WITH (FORCE)`,
          );
        }
        await admin.query(`CREATE DATABASE ${quoteIdent(setupDbName)}`);
      });
      const setupEnv = {
        ...process.env,
        DATABASE_URL: setupUrl,
        DIRECT_URL: setupUrl,
        PRISMA_HIDE_UPDATE_MESSAGE: "1",
        OWNER_NAME: ownerName,
        OWNER_EMAIL: ownerEmail,
        OWNER_PASSWORD: ownerPassword,
      };
      const migrate = await runCommand(
        "e2e-migrate",
        "pnpm",
        ["prisma", "migrate", "deploy"],
        { env: setupEnv, timeoutMs: 180_000, extraLogPath: setupLog, echo: false },
      );
      if (migrate.code !== 0) {
        logError(`Falló migrate deploy de E2E (log: ${setupLog}).`);
        return migrate.code;
      }
      if (!demoMode) {
        const owner = await runCommand(
          "e2e-owner",
          "pnpm",
          ["owner:create"],
          { env: setupEnv, timeoutMs: 120_000, extraLogPath: setupLog, echo: false },
        );
        if (owner.code !== 0) {
          logError(`Falló owner:create de E2E (log: ${setupLog}).`);
          return owner.code;
        }
      }
      const host = new URL(setupUrl).hostname;
      const seedEnv = {
        ...setupEnv,
        DEMO_MODE: "true",
        DEMO_SEED: "true",
        DEMO_TEMPLATE_SLUG: slug,
        DEMO_ALLOWED_DB_HOSTS: host,
        DEMO_ALLOWED_DB_NAMES: setupDbName,
      };
      const demoSetup = demoMode ? "demo:reset" : "demo:seed";
      const seed = await runCommand("e2e-seed", "pnpm", [demoSetup], {
        env: seedEnv,
        timeoutMs: 180_000,
        extraLogPath: setupLog,
        echo: false,
      });
      if (seed.code !== 0) {
        logError(`Falló ${demoSetup} de E2E (log: ${setupLog}).`);
        return seed.code;
      }
      if (shards > 1) {
        await withPg(adminUrl, async (admin) => {
          for (const shardName of shardDbNames) {
            await admin.query(
              `CREATE DATABASE ${quoteIdent(shardName)} TEMPLATE ${quoteIdent(templateName)}`,
            );
          }
          await admin.query(
            `DROP DATABASE IF EXISTS ${quoteIdent(templateName)} WITH (FORCE)`,
          );
        });
      }
    }

    logInfo(
      `E2E: base(s) ${shardDbNames.join(", ")}${keepDb ? " (se conservan al terminar)" : ""}.`,
    );

    const markerPath = join(ROOT, ".next", "e2e-build.json");
    const fingerprint = workspaceFingerprint(ROOT, slug, demoMode);
    // Los archivos generados ignorados y el entorno de build pueden influir en
    // Next. No se leen secretos para crear la clave: hasta modelar esas
    // entradas no es seguro reutilizar un build de otra ejecución.
    if (skipBuild) {
      throw new Error("E2E_SKIP_BUILD=1 no es seguro: el entorno y los archivos generados no se incluyen en el fingerprint.");
    } else {
      const buildDbName = shardDbNames[0]!;
      const buildLog = join(LOG_DIR, `${logPrefix}-build.log`);
      // Un build fallido o interrumpido no debe conservar un marcador válido.
      rmSync(markerPath, { force: true });
      const build = await runCommand(
        "e2e-build",
        "pnpm",
        ["build"],
        {
          env: {
            ...process.env,
            TEMPLATE_SLUG: slug,
            DATABASE_URL: withDatabaseName(baseDb.url, buildDbName),
            DIRECT_URL: withDatabaseName(baseDb.url, buildDbName),
            ...(demoMode ? {
              DEMO_ALLOWED_DB_HOSTS: baseDb.url.hostname,
              DEMO_ALLOWED_DB_NAMES: buildDbName,
            } : {}),
          },
          timeoutMs: 900_000,
          extraLogPath: buildLog,
          echo: false,
        },
      );
      if (build.code !== 0) {
        logError(`Falló el build de E2E (log: .test-logs/${logPrefix}-build.log).`);
        return build.code;
      }
      if (workspaceFingerprint(ROOT, slug, demoMode) !== fingerprint) {
        throw new Error("Los archivos del build cambiaron durante E2E; no se reutilizará el build.");
      }
      if (existsSync(join(ROOT, ".next"))) {
        writeFileSync(
          markerPath,
          `${JSON.stringify({ templateSlug: slug, fingerprint, demoMode, builtAt: new Date().toISOString() }, null, 2)}\n`,
        );
      }
      logInfo(`E2E: build completado en ${(build.durationMs / 1000).toFixed(1)}s.`);
    }

    const preferredPort = parsePositiveInt(process.env.E2E_PORT, 3118);
    const bases: Array<{ dbName: string; dbUrl: string; baseUrl: string; outbox: string; serverLog: string }> = [];
    for (let index = 0; index < shards; index += 1) {
      const dbName = shardDbNames[index]!;
      const dbUrl = withDatabaseName(baseDb.url, dbName);
      const port = await findFreePort(preferredPort + index);
      // WebAuthn exige un dominio como RP ID: `localhost` es válido, una IP
      // literal (127.0.0.1) no. El servidor sigue escuchando solo en loopback.
      const baseUrl = `http://localhost:${port}`;
      const serverLog = join(LOG_DIR, `${logPrefix}-server${shards > 1 ? `-w${index + 1}` : ""}.log`);
      const serverStream = createWriteStream(serverLog, { flags: "w" });
      const nextBin = join(ROOT, "node_modules", ".bin", "next");
      const proc = spawn(
        nextBin,
        ["start", "--hostname", "127.0.0.1", "--port", String(port)],
        {
          cwd: ROOT,
          env: {
            ...process.env,
            DATABASE_URL: dbUrl,
            DIRECT_URL: dbUrl,
            TEMPLATE_SLUG: slug,
            BETTER_AUTH_URL: baseUrl,
            ...(demoMode ? {
              DEMO_ALLOWED_DB_HOSTS: baseDb.url.hostname,
              DEMO_ALLOWED_DB_NAMES: dbName,
            } : {}),
            EMAIL_OUTBOX: join(tmpdir(), `booking-core-${logPrefix}-${runSuffix}-w${index + 1}-mail`),
            EMAIL_OUTBOX_ALLOW_PRODUCTION: "true",
          },
          stdio: ["ignore", "pipe", "pipe"],
          detached: process.platform !== "win32",
        },
      );
      activeChildren.add(proc);
      servers.push(proc);
      proc.stdout?.on("data", (chunk: Buffer) => {
        const text = redactSensitive(chunk.toString());
        serverStream.write(text);
      });
      proc.stderr?.on("data", (chunk: Buffer) => {
        const text = redactSensitive(chunk.toString());
        serverStream.write(text);
      });
      proc.on("close", () => {
        activeChildren.delete(proc);
        serverStream.end();
      });
      proc.on("error", (error) => {
        serverStream.write(
          `[e2e-server] error al iniciar next: ${error.message}\n`,
        );
        activeChildren.delete(proc);
      });
      const outbox = join(tmpdir(), `booking-core-${logPrefix}-${runSuffix}-w${index + 1}-mail`);
      rmSync(outbox, { recursive: true, force: true });
      outboxes.push(outbox);
      bases.push({ dbName, dbUrl, baseUrl, outbox, serverLog });
      const ready = await waitForHttp(`${baseUrl}/login`, 30_000);
      if (!ready) {
        logError(`El servidor E2E no respondió (log: ${serverLog}).`);
        return 1;
      }
    }

    const playwright = join(ROOT, "node_modules", ".bin", "playwright");
    const results = await Promise.all(
      bases.map(async (entry, index) => {
        const hasShardArg = cliArgs.some((arg) => arg.startsWith("--shard"));
        const shardArgs = shards > 1 && !hasShardArg ? [`--shard=${index + 1}/${shards}`] : [];
        const artifactPrefix = logPrefix === "e2e" ? "playwright" : logPrefix;
        const outputArgs = shards > 1
          ? [`--output=${join(LOG_DIR, `${artifactPrefix}-shard-${index + 1}`)}`]
          : [];
        const playwrightArgs = [
          "test",
          ...(options.configFile ? [`--config=${options.configFile}`] : []),
          ...shardArgs,
          ...outputArgs,
          ...cliArgs,
        ];
        const result = await runCommand(
          shards > 1 ? `${logPrefix}-w${index + 1}` : logPrefix,
          playwright,
          playwrightArgs,
          {
            env: {
              ...process.env,
              DATABASE_URL: entry.dbUrl,
              DIRECT_URL: entry.dbUrl,
              E2E_BASE_URL: entry.baseUrl,
              E2E_OWNER_EMAIL: ownerEmail,
              E2E_OWNER_PASSWORD: ownerPassword,
              EMAIL_OUTBOX: entry.outbox,
              BETTER_AUTH_URL: entry.baseUrl,
            },
            timeoutMs,
            extraLogPath: join(LOG_DIR, shards > 1 ? `${logPrefix}-w${index + 1}.log` : `${logPrefix}.log`),
            echo: shards === 1,
          },
        );
        printResult(result);
        return result;
      }),
    );
    const failed = results.filter((result) => result.code !== 0 || result.timedOut);
    const maxDuration = results.reduce((max, result) => Math.max(max, result.durationMs), 0);
    writeFileSync(
      join(LOG_DIR, `${logPrefix}-summary.json`),
      `${JSON.stringify(
        {
          templateSlug: slug,
          shards,
          databases: shardDbNames,
          keepDb,
          durationMs: Math.round(maxDuration),
          workers: results.map((result) => ({
            name: result.name,
            code: result.code,
            durationMs: Math.round(result.durationMs),
            logPath: result.logPath,
          })),
        },
        null,
        2,
      )}\n`,
    );
    logInfo(
      `E2E: ${failed.length === 0 ? "OK" : "FALLO"} (${shards} shard(s), pared ${(maxDuration / 1000).toFixed(2)}s).`,
    );
    return failed.length === 0 ? 0 : 1;
  } finally {
    await cleanup();
    cleanupTask = null;
  }
}

function stripScriptSeparator(args: string[]): string[] {
  return args[0] === "--" ? args.slice(1) : args;
}

async function runE2eCrossBrowser(cliArgs: string[]): Promise<number> {
  return runE2e(stripScriptSeparator(cliArgs), {
    configFile: "playwright.cross-browser.config.ts",
    logPrefix: "e2e-cross-browser",
  });
}

async function runQuick(): Promise<number> {
  const unitCode = await runUnit();
  if (unitCode !== 0) return unitCode;
  return runTypecheck();
}

async function runAll(): Promise<number> {
  const quickCode = await runQuick();
  if (quickCode !== 0) return quickCode;
  const integrationCode = await runIntegration({ node: false });
  if (integrationCode !== 0) return integrationCode;
  return runE2e([]);
}

async function runBenchmark(flags: string[]): Promise<number> {
  const suite = flags.find((flag) => flag.startsWith("--suite="))?.split("=")[1] ?? "unit";
  const runsArg = flags.find((flag) => flag.startsWith("--runs="))?.split("=")[1];
  const runs = parsePositiveInt(runsArg, parsePositiveInt(process.env.TEST_BENCHMARK_RUNS, 3));
  if (suite !== "unit") {
    logError(
      "benchmark soporta de momento --suite=unit; para integración usa TEST_INTEGRATION_WORKERS y el resumen de .test-logs/integration-summary.json.",
    );
    return 2;
  }
  const samples: Record<string, number[]> = { "unit-bun": [], "unit-node": [] };
  for (let index = 0; index < runs; index += 1) {
    const bun = await runCommand(
      `bench-unit-bun-${index + 1}`,
      "bun",
      ["--no-env-file", "test", "--isolate", "--timeout=0", ...unitFiles()],
      {
        env: { ...process.env, NODE_ENV: "test" },
        echo: false,
        timeoutMs: 120_000,
      },
    );
    if (bun.code !== 0) {
      logError(`Fallo benchmark Bun en ejecución ${index + 1}; log: ${bun.logPath}`);
      return 1;
    }
    samples["unit-bun"]!.push(bun.durationMs);
    const node = await runCommand(
      `bench-unit-node-${index + 1}`,
      TSX,
      ["--test", ...unitFiles()],
      {
        env: { ...process.env, NODE_ENV: "test" },
        echo: false,
        timeoutMs: 180_000,
      },
    );
    if (node.code !== 0) {
      logError(`Fallo benchmark Node en ejecución ${index + 1}; log: ${node.logPath}`);
      return 1;
    }
    samples["unit-node"]!.push(node.durationMs);
    logInfo(
      `Benchmark unitarias ${index + 1}/${runs}: Bun ${(bun.durationMs / 1000).toFixed(2)}s, Node ${(node.durationMs / 1000).toFixed(2)}s.`,
    );
  }
  const stats = Object.fromEntries(
    Object.entries(samples).map(([key, values]) => {
      const sorted = [...values].sort((a, b) => a - b);
      const median = sorted[Math.floor(sorted.length / 2)]!;
      return [
        key,
        {
          runs: values.map((value) => Math.round(value)),
          min: Math.round(sorted[0]!),
          median: Math.round(median),
          max: Math.round(sorted[sorted.length - 1]!),
        },
      ];
    }),
  );
  const outPath = join(LOG_DIR, `benchmark-unit-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  writeFileSync(outPath, `${JSON.stringify(stats, null, 2)}\n`);
  logInfo(`Resultado benchmark guardado en ${outPath}`);
  return 0;
}

async function main(): Promise<number> {
  installSignalHandlers();
  ensureLogDir();
  const [command, ...rest] = process.argv.slice(2);
  switch (command) {
    case "unit":
      return runUnit();
    case "unit-node":
      return runUnitNode();
    case "integration":
      return runIntegration({ node: false, filter: rest });
    case "integration-node":
      return runIntegration({ node: true, filter: rest });
    case "quick":
      return runQuick();
    case "all":
      return runAll();
    case "coverage":
      return runCoverage();
    case "e2e":
      return runE2e(stripScriptSeparator(rest));
    case "e2e-cross-browser":
      return runE2eCrossBrowser(rest);
    case "benchmark":
      return runBenchmark(rest);
    default:
      logError(
        "Uso: bun scripts/test/run.ts <unit|unit-node|integration|integration-node|e2e|e2e-cross-browser|quick|all|coverage|benchmark> [filtro-o-args]",
      );
      return 2;
  }
}

if (resolve(process.argv[1] ?? "") === fileURLToPath(import.meta.url)) {
  main()
    .then((code) => {
      process.exitCode = code;
    })
    .catch((error: unknown) => {
      logError(error instanceof Error ? error.stack ?? error.message : String(error));
      process.exitCode = 1;
    });
}
