import { isValidTemplateSlug } from "./env";

export interface InventoryValidationError {
  path: string;
  code: string;
  message: string;
}

export interface InventoryValidationResult {
  ok: boolean;
  errors: InventoryValidationError[];
  installationCount: number;
}

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function normalizeKey(key: string): string {
  return key.replace(/[_-]/g, "").toLowerCase();
}

const AUTH_METADATA_KEYS = new Set([
  "authurl",
  "authmethod",
  "authtype",
  "authmode",
  "authprovider",
  "authscheme",
  "authheader",
  "authflow",
]);

function keyTokens(key: string): string[] {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[^A-Za-z0-9]+/)
    .map((token) => token.toLowerCase())
    .filter((token) => token.length > 0);
}

/**
 * Un inventario no debe contener secretos, solo referencias (p. ej.
 * `connectionRef`, `schedulerSecretRef`). Los nombres terminados en
 * Ref/Name/Env/Path/Var se consideran referencias permitidas.
 *
 * Detecta `pass`/`smtp_pass`/`smtpPass`, `password`, `secret`, `token`,
 * `apiKey`, `privateKey`, `encryptionKey`/`encryption_key`, `credential` y
 * `auth` (token o `basicAuth`). Se excluyen metadatos legítimos de auth que no
 * son secretos: `authUrl`, `authMethod`, `authType`, `authMode`,
 * `authProvider`, `authScheme`, `authHeader`, `authFlow`.
 */
export function isSecretLikeKey(key: string): boolean {
  const normalized = normalizeKey(key);
  if (
    normalized.endsWith("ref") ||
    normalized.endsWith("name") ||
    normalized.endsWith("env") ||
    normalized.endsWith("path") ||
    normalized.endsWith("var")
  ) {
    return false;
  }
  if (AUTH_METADATA_KEYS.has(normalized)) return false;
  const tokens = keyTokens(key);
  const hasToken = (...names: string[]) =>
    names.some((name) => tokens.includes(name));
  return (
    normalized.includes("password") ||
    normalized.includes("passwd") ||
    hasToken("pass", "passwd", "pwd", "passphrase") ||
    (normalized.endsWith("pass") &&
      !["bypass", "compass", "encompass", "surpass"].includes(normalized)) ||
    normalized === "secret" ||
    normalized.endsWith("secret") ||
    normalized === "token" ||
    normalized.endsWith("token") ||
    normalized.includes("apikey") ||
    normalized.includes("privatekey") ||
    normalized.includes("encryptionkey") ||
    normalized.includes("signingkey") ||
    normalized.includes("credential") ||
    normalized === "auth" ||
    hasToken("auth") ||
    normalized.includes("databaseurl") ||
    normalized.includes("directurl") ||
    normalized.includes("connectionstring")
  );
}

function scanSecretLikeKeys(
  value: unknown,
  path: string,
  errors: InventoryValidationError[],
): void {
  if (Array.isArray(value)) {
    value.forEach((entry, index) =>
      scanSecretLikeKeys(entry, `${path}[${index}]`, errors),
    );
    return;
  }
  if (!isRecord(value)) return;
  for (const [key, entry] of Object.entries(value)) {
    const entryPath = path ? `${path}.${key}` : key;
    if (isSecretLikeKey(key)) {
      errors.push({
        path: entryPath,
        code: "secret_like_field",
        message:
          "El inventario no debe contener secretos; usa una referencia (Ref/Name/Env/Path).",
      });
    }
    scanSecretLikeKeys(entry, entryPath, errors);
  }
}

function requireRecord(
  parent: JsonRecord,
  key: string,
  path: string,
  errors: InventoryValidationError[],
): JsonRecord | null {
  const value = parent[key];
  const entryPath = path ? `${path}.${key}` : key;
  if (!isRecord(value)) {
    errors.push({
      path: entryPath,
      code: "invalid_type",
      message: "Debe ser un objeto.",
    });
    return null;
  }
  return value;
}

function requireString(
  parent: JsonRecord,
  key: string,
  path: string,
  errors: InventoryValidationError[],
): string | null {
  const value = parent[key];
  const entryPath = path ? `${path}.${key}` : key;
  if (typeof value !== "string" || value.trim().length === 0) {
    errors.push({
      path: entryPath,
      code: "required_string",
      message: "Debe ser un texto no vacío.",
    });
    return null;
  }
  return value;
}

function requireNullableString(
  parent: JsonRecord,
  key: string,
  path: string,
  errors: InventoryValidationError[],
): void {
  const value = parent[key];
  const entryPath = path ? `${path}.${key}` : key;
  if (!(value === null || typeof value === "string")) {
    errors.push({
      path: entryPath,
      code: "invalid_type",
      message: "Debe ser texto o null.",
    });
  }
}

function requireBoolean(
  parent: JsonRecord,
  key: string,
  path: string,
  errors: InventoryValidationError[],
): void {
  if (typeof parent[key] !== "boolean") {
    errors.push({
      path: path ? `${path}.${key}` : key,
      code: "invalid_type",
      message: "Debe ser booleano.",
    });
  }
}

function requireNumber(
  parent: JsonRecord,
  key: string,
  path: string,
  errors: InventoryValidationError[],
  options: { integer?: boolean; min?: number; nullable?: boolean } = {},
): void {
  const value = parent[key];
  const entryPath = path ? `${path}.${key}` : key;
  if (options.nullable && value === null) return;
  if (typeof value !== "number" || !Number.isFinite(value)) {
    errors.push({
      path: entryPath,
      code: "invalid_type",
      message: "Debe ser un número.",
    });
    return;
  }
  if (options.integer && !Number.isInteger(value)) {
    errors.push({
      path: entryPath,
      code: "invalid_type",
      message: "Debe ser un entero.",
    });
  }
  if (options.min !== undefined && value < options.min) {
    errors.push({
      path: entryPath,
      code: "out_of_range",
      message: `Debe ser mayor o igual que ${options.min}.`,
    });
  }
}

function requireArray(
  parent: JsonRecord,
  key: string,
  path: string,
  errors: InventoryValidationError[],
): unknown[] | null {
  const value = parent[key];
  const entryPath = path ? `${path}.${key}` : key;
  if (!Array.isArray(value)) {
    errors.push({
      path: entryPath,
      code: "invalid_type",
      message: "Debe ser un array.",
    });
    return null;
  }
  return value;
}

function validateInstallation(
  installation: unknown,
  index: number,
  errors: InventoryValidationError[],
): void {
  const base = `installations[${index}]`;
  if (!isRecord(installation)) {
    errors.push({
      path: base,
      code: "invalid_type",
      message: "Cada instalación debe ser un objeto.",
    });
    return;
  }

  requireString(installation, "id", base, errors);
  requireString(installation, "businessName", base, errors);
  requireString(installation, "domain", base, errors);
  const url = requireString(installation, "url", base, errors);
  if (url) {
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
        errors.push({
          path: `${base}.url`,
          code: "invalid_url",
          message: "Debe ser una URL http(s).",
        });
      }
    } catch {
      errors.push({
        path: `${base}.url`,
        code: "invalid_url",
        message: "Debe ser una URL absoluta válida.",
      });
    }
  }
  requireString(installation, "environment", base, errors);

  const hosting = requireRecord(installation, "hosting", base, errors);
  if (hosting) {
    const hostingPath = `${base}.hosting`;
    requireString(hosting, "provider", hostingPath, errors);
    requireString(hosting, "appVersion", hostingPath, errors);
    requireString(hosting, "dashildVersion", hostingPath, errors);
    const templateSlug = requireString(hosting, "templateSlug", hostingPath, errors);
    if (templateSlug && !isValidTemplateSlug(templateSlug)) {
      errors.push({
        path: `${hostingPath}.templateSlug`,
        code: "invalid_template_slug",
        message: "Debe ser un slug en minúsculas (a-z, 0-9 y guiones).",
      });
    }
    requireNumber(hosting, "schemaVersion", hostingPath, errors, {
      integer: true,
      min: 1,
    });
    requireString(hosting, "latestMigration", hostingPath, errors);
    requireNumber(hosting, "migrationsApplied", hostingPath, errors, {
      integer: true,
      min: 0,
    });
  }

  const database = requireRecord(installation, "database", base, errors);
  if (database) {
    const dbPath = `${base}.database`;
    requireString(database, "provider", dbPath, errors);
    requireString(database, "engineVersion", dbPath, errors);
    requireBoolean(database, "btreeGist", dbPath, errors);
    requireString(database, "connectionRef", dbPath, errors);
    const pitr = requireRecord(database, "pitr", dbPath, errors);
    if (pitr) {
      requireBoolean(pitr, "enabled", `${dbPath}.pitr`, errors);
      requireNumber(pitr, "retentionDays", `${dbPath}.pitr`, errors, {
        integer: true,
        min: 0,
      });
    }
  }

  const contract = requireRecord(installation, "contract", base, errors);
  if (contract) {
    const contractPath = `${base}.contract`;
    requireString(contract, "reference", contractPath, errors);
    requireString(contract, "licenseType", contractPath, errors);
    requireBoolean(contract, "maintenanceActive", contractPath, errors);
    requireNullableString(contract, "maintenanceUntil", contractPath, errors);
    requireBoolean(contract, "dataExportAvailable", contractPath, errors);
  }

  const backups = requireRecord(installation, "backups", base, errors);
  if (backups) {
    const backupsPath = `${base}.backups`;
    const logical = requireRecord(backups, "logical", backupsPath, errors);
    if (logical) {
      const logicalPath = `${backupsPath}.logical`;
      requireBoolean(logical, "enabled", logicalPath, errors);
      requireBoolean(logical, "encrypted", logicalPath, errors);
      requireBoolean(logical, "offsite", logicalPath, errors);
      requireNumber(logical, "retentionDays", logicalPath, errors, {
        integer: true,
        min: 0,
      });
      requireString(logical, "frequency", logicalPath, errors);
      requireNullableString(logical, "lastBackupAt", logicalPath, errors);
      requireNullableString(logical, "lastBackupVerifiedAt", logicalPath, errors);
    }
    const drill = requireRecord(backups, "restoreDrill", backupsPath, errors);
    if (drill) {
      const drillPath = `${backupsPath}.restoreDrill`;
      requireNullableString(drill, "lastAt", drillPath, errors);
      requireBoolean(drill, "isolatedDatabase", drillPath, errors);
      requireBoolean(drill, "verified", drillPath, errors);
      requireBoolean(drill, "privacyReapplied", drillPath, errors);
      requireNumber(drill, "rpoMinutes", drillPath, errors, {
        min: 0,
        nullable: true,
      });
      requireNumber(drill, "rtoMinutes", drillPath, errors, {
        min: 0,
        nullable: true,
      });
      requireString(drill, "notes", drillPath, errors);
    }
  }

  const operations = requireRecord(installation, "operations", base, errors);
  if (operations) {
    const opsPath = `${base}.operations`;
    const schedulerMode = requireString(operations, "schedulerMode", opsPath, errors);
    if (
      schedulerMode &&
      schedulerMode !== "netlify" &&
      schedulerMode !== "external" &&
      schedulerMode !== "none"
    ) {
      errors.push({
        path: `${opsPath}.schedulerMode`,
        code: "invalid_scheduler_mode",
        message: "Debe ser netlify, external o none.",
      });
    }
    requireNullableString(operations, "schedulerSecretRef", opsPath, errors);
    requireNullableString(operations, "lastSchedulerRunAt", opsPath, errors);
    const outbox = requireRecord(operations, "outbox", opsPath, errors);
    if (outbox) {
      const outboxPath = `${opsPath}.outbox`;
      requireNumber(outbox, "pending", outboxPath, errors, {
        integer: true,
        min: 0,
      });
      requireNumber(outbox, "failed", outboxPath, errors, {
        integer: true,
        min: 0,
      });
      requireNumber(outbox, "deadLetter", outboxPath, errors, {
        integer: true,
        min: 0,
      });
    }
    const alerts = requireArray(operations, "alerts", opsPath, errors);
    if (alerts) {
      alerts.forEach((alert, alertIndex) => {
        const alertPath = `${opsPath}.alerts[${alertIndex}]`;
        if (!isRecord(alert)) {
          errors.push({
            path: alertPath,
            code: "invalid_type",
            message: "Cada alerta debe ser un objeto.",
          });
          return;
        }
        requireString(alert, "name", alertPath, errors);
        requireString(alert, "target", alertPath, errors);
        requireBoolean(alert, "enabled", alertPath, errors);
      });
    }
    requireNullableString(operations, "healthcheckUrl", opsPath, errors);
  }

  const responsibility = requireRecord(
    installation,
    "responsibility",
    base,
    errors,
  );
  if (responsibility) {
    const respPath = `${base}.responsibility`;
    requireString(responsibility, "owner", respPath, errors);
    requireString(responsibility, "operationsContact", respPath, errors);
    requireString(responsibility, "supportWindow", respPath, errors);
  }

  requireArray(installation, "incidents", base, errors);
}

export function validateInventory(value: unknown): InventoryValidationResult {
  const errors: InventoryValidationError[] = [];
  if (!isRecord(value)) {
    return {
      ok: false,
      errors: [
        {
          path: "$",
          code: "invalid_type",
          message: "El inventario debe ser un objeto JSON.",
        },
      ],
      installationCount: 0,
    };
  }
  if (value.schemaVersion !== 1) {
    errors.push({
      path: "schemaVersion",
      code: "unsupported_schema_version",
      message: "schemaVersion debe ser 1.",
    });
  }
  requireString(value, "updatedAt", "", errors);
  const installations = requireArray(value, "installations", "", errors);
  if (installations) {
    installations.forEach((installation, index) =>
      validateInstallation(installation, index, errors),
    );
  }
  scanSecretLikeKeys(value, "", errors);
  return {
    ok: errors.length === 0,
    errors,
    installationCount: installations?.length ?? 0,
  };
}
