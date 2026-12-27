import { resolveSmtpConfig } from "../../../src/lib/email";
import type { EnvRecord } from "./report";

export type { EnvRecord };

export type Severity = "error" | "warning";

export interface EnvIssue {
  code: string;
  message: string;
  severity: Severity;
}

export const REQUIRED_NODE_MAJOR = 22;
export const MIN_AUTH_SECRET_LENGTH = 32;
export const MIN_OPS_HEALTH_TOKEN_LENGTH = 24;
export const TEMPLATE_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const PLACEHOLDER_SECRET_KEY_PATTERN =
  /(SECRET|PASSWORD|PASS$|_PASS|TOKEN|API_KEY|ENCRYPTION_KEY|DATABASE_URL|DIRECT_URL|RESTORE_DATABASE_URL|SMTP_URL)/i;

/**
 * Detecta placeholders conocidos de plantillas sin sustituir en secretos
 * (`cambia_*`, `cambia_password`, `REPLACE_ME`, `changeme`). No expone el
 * valor en los mensajes.
 */
export function isPlaceholderSecret(value: string | undefined): boolean {
  const trimmed = value?.trim().toLowerCase() ?? "";
  if (!trimmed) return false;
  if (
    trimmed === "cambia" ||
    trimmed.includes("cambia_") ||
    trimmed.includes("cambia-")
  ) {
    return true;
  }
  if (
    trimmed.includes("replace_me") ||
    trimmed.includes("replace-me") ||
    /(^|[^a-z0-9])replace[_-]?me([^a-z0-9]|$)/.test(trimmed)
  ) {
    return true;
  }
  if (trimmed === "changeme" || trimmed === "change_me" || trimmed === "change-me") {
    return true;
  }
  return false;
}

export interface PlaceholderSecretFinding {
  key: string;
  code: "env_placeholder_secret";
  message: string;
}

export function findPlaceholderSecrets(
  env: EnvRecord,
): PlaceholderSecretFinding[] {
  const findings: PlaceholderSecretFinding[] = [];
  for (const [key, raw] of Object.entries(env)) {
    if (typeof raw !== "string" || raw.trim().length === 0) continue;
    if (!PLACEHOLDER_SECRET_KEY_PATTERN.test(key)) continue;
    if (!isPlaceholderSecret(raw)) continue;
    findings.push({
      key,
      code: "env_placeholder_secret",
      message: `${key} contiene un placeholder conocido sin sustituir.`,
    });
  }
  return findings.sort((left, right) => left.key.localeCompare(right.key));
}

export interface NodeCheck {
  ok: boolean;
  version: string;
  major: number | null;
  required: string;
}

export function checkNodeVersion(
  version: string = process.versions.node,
): NodeCheck {
  const majorRaw = Number(version.split(".")[0]);
  const major = Number.isInteger(majorRaw) ? majorRaw : null;
  return {
    ok: major !== null && major >= REQUIRED_NODE_MAJOR,
    version,
    major,
    required: `>=${REQUIRED_NODE_MAJOR}`,
  };
}

export function isValidPostgresUrl(value: string): boolean {
  try {
    const url = new URL(value);
    if (url.protocol !== "postgres:" && url.protocol !== "postgresql:") {
      return false;
    }
    if (!url.hostname) return false;
    const database = url.pathname.replace(/^\//, "");
    return database.length > 0;
  } catch {
    return false;
  }
}

export interface DatabaseEnvValidation {
  ok: boolean;
  databaseUrl: string | null;
  directUrl: string | null;
  errors: EnvIssue[];
  warnings: EnvIssue[];
}

export function validateDatabaseEnv(env: EnvRecord): DatabaseEnvValidation {
  const errors: EnvIssue[] = [];
  const warnings: EnvIssue[] = [];
  const rawDatabase = env.DATABASE_URL?.trim() ?? "";
  const rawDirect = env.DIRECT_URL?.trim() ?? "";
  let databaseUrl: string | null = null;
  let directUrl: string | null = null;

  if (!rawDatabase) {
    errors.push({
      code: "database_url_missing",
      message: "Falta DATABASE_URL.",
      severity: "error",
    });
  } else if (!isValidPostgresUrl(rawDatabase)) {
    errors.push({
      code: "database_url_invalid",
      message: "DATABASE_URL no es una URL PostgreSQL válida.",
      severity: "error",
    });
  } else if (isPlaceholderSecret(rawDatabase)) {
    errors.push({
      code: "database_url_placeholder",
      message: "DATABASE_URL contiene un placeholder conocido sin sustituir.",
      severity: "error",
    });
  } else {
    databaseUrl = rawDatabase;
  }

  if (rawDirect && !isValidPostgresUrl(rawDirect)) {
    errors.push({
      code: "direct_url_invalid",
      message: "DIRECT_URL no es una URL PostgreSQL válida.",
      severity: "error",
    });
  } else if (rawDirect && isPlaceholderSecret(rawDirect)) {
    errors.push({
      code: "direct_url_placeholder",
      message: "DIRECT_URL contiene un placeholder conocido sin sustituir.",
      severity: "error",
    });
  } else if (rawDirect) {
    directUrl = rawDirect;
  } else if (databaseUrl) {
    directUrl = databaseUrl;
    warnings.push({
      code: "direct_url_missing",
      message:
        "DIRECT_URL no está definido; las migraciones usan DATABASE_URL.",
      severity: "warning",
    });
  }

  return {
    ok: errors.length === 0,
    databaseUrl,
    directUrl,
    errors,
    warnings,
  };
}

export interface AuthSecretValidation {
  ok: boolean;
  issues: EnvIssue[];
}

export function validateAuthSecret(env: EnvRecord): AuthSecretValidation {
  const issues: EnvIssue[] = [];
  const secret = env.BETTER_AUTH_SECRET?.trim() ?? "";
  if (!secret) {
    issues.push({
      code: "better_auth_secret_missing",
      message: "Falta BETTER_AUTH_SECRET.",
      severity: "error",
    });
  } else if (isPlaceholderSecret(secret)) {
    issues.push({
      code: "better_auth_secret_placeholder",
      message: "BETTER_AUTH_SECRET contiene un placeholder conocido sin sustituir.",
      severity: "error",
    });
  } else if (secret.length < MIN_AUTH_SECRET_LENGTH) {
    issues.push({
      code: "better_auth_secret_too_short",
      message: `BETTER_AUTH_SECRET debe tener al menos ${MIN_AUTH_SECRET_LENGTH} caracteres.`,
      severity: "error",
    });
  }
  return { ok: issues.length === 0, issues };
}

export interface AuthUrlValidation {
  ok: boolean;
  issues: EnvIssue[];
}

export function validateAuthUrl(env: EnvRecord): AuthUrlValidation {
  const issues: EnvIssue[] = [];
  const raw = env.BETTER_AUTH_URL?.trim() ?? "";
  if (!raw) {
    issues.push({
      code: "better_auth_url_missing",
      message: "Falta BETTER_AUTH_URL.",
      severity: "error",
    });
    return { ok: false, issues };
  }
  let parsed: URL;
  try {
    parsed = new URL(raw);
  } catch {
    issues.push({
      code: "better_auth_url_invalid",
      message: "BETTER_AUTH_URL no es una URL absoluta válida.",
      severity: "error",
    });
    return { ok: false, issues };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    issues.push({
      code: "better_auth_url_protocol",
      message: "BETTER_AUTH_URL debe usar http:// o https://.",
      severity: "error",
    });
  }
  if (parsed.protocol === "http:" && env.NODE_ENV === "production") {
    issues.push({
      code: "better_auth_url_insecure_production",
      message: "BETTER_AUTH_URL usa http:// con NODE_ENV=production.",
      severity: "warning",
    });
  }
  return {
    ok: !issues.some((issue) => issue.severity === "error"),
    issues,
  };
}

export function isValidTemplateSlug(slug: string): boolean {
  return slug.length > 0 && slug.length <= 100 && TEMPLATE_SLUG_PATTERN.test(slug);
}

export function validateTemplateEnv(env: EnvRecord): {
  slug: string | null;
  issues: EnvIssue[];
} {
  const raw = env.TEMPLATE_SLUG?.trim() ?? "";
  if (!raw) return { slug: null, issues: [] };
  if (!isValidTemplateSlug(raw)) {
    return {
      slug: raw,
      issues: [
        {
          code: "template_slug_invalid",
          message:
            "TEMPLATE_SLUG debe ser un slug en minúsculas (a-z, 0-9 y guiones).",
          severity: "error",
        },
      ],
    };
  }
  return { slug: raw, issues: [] };
}

export type EmailProviderKind =
  | "demo"
  | "resend"
  | "smtp"
  | "outbox"
  | "none";

export interface EmailConfigReport {
  provider: EmailProviderKind;
  configured: boolean;
  fromConfigured: boolean;
  issues: EnvIssue[];
}

/**
 * Refleja el orden de `resolveEmailProvider` en `src/lib/email.ts` sin
 * construir credenciales ni exponer claves/URLs.
 */
export function resolveEmailConfigReport(env: EnvRecord): EmailConfigReport {
  const issues: EnvIssue[] = [];
  if (env.DEMO_MODE === "true") {
    if (env.NODE_ENV === "production") {
      issues.push({
        code: "email_demo_in_production",
        message: "DEMO_MODE=true suprime los correos reales en producción.",
        severity: "warning",
      });
    }
    return { provider: "demo", configured: true, fromConfigured: false, issues };
  }

  const resendKey = env.RESEND_API_KEY?.trim() ?? "";
  const emailFrom = env.EMAIL_FROM?.trim() ?? "";
  if (resendKey && isPlaceholderSecret(resendKey)) {
    issues.push({
      code: "email_resend_key_placeholder",
      message: "RESEND_API_KEY contiene un placeholder conocido sin sustituir.",
      severity: "error",
    });
    return {
      provider: "resend",
      configured: false,
      fromConfigured: Boolean(emailFrom),
      issues,
    };
  }
  if (resendKey && emailFrom) {
    return { provider: "resend", configured: true, fromConfigured: true, issues };
  }
  if (resendKey && !emailFrom) {
    issues.push({
      code: "email_from_missing",
      message: "RESEND_API_KEY está definido pero falta EMAIL_FROM.",
      severity: "error",
    });
  }

  let smtpConfigured = false;
  let smtpFromConfigured = false;
  try {
    const smtp = resolveSmtpConfig({
      SMTP_URL: env.SMTP_URL,
      SMTP_HOST: env.SMTP_HOST,
      SMTP_PORT: env.SMTP_PORT,
      SMTP_USER: env.SMTP_USER,
      SMTP_PASS: env.SMTP_PASS,
      SMTP_SECURE: env.SMTP_SECURE,
      SMTP_FROM: env.SMTP_FROM,
      EMAIL_FROM: env.EMAIL_FROM,
    });
    if (smtp) {
      smtpConfigured = true;
      smtpFromConfigured = Boolean(
        env.SMTP_FROM?.trim() || env.EMAIL_FROM?.trim(),
      );
      if (!smtpFromConfigured) {
        issues.push({
          code: "smtp_from_missing",
          message:
            "SMTP configurado sin SMTP_FROM/EMAIL_FROM; se usará no-reply@localhost.",
          severity: "warning",
        });
      }
    }
  } catch (error) {
    issues.push({
      code: "smtp_config_invalid",
      message:
        error instanceof Error
          ? error.message
          : "La configuración SMTP no es válida.",
      severity: "error",
    });
  }

  if (smtpConfigured) {
    if (
      isPlaceholderSecret(env.SMTP_PASS) ||
      isPlaceholderSecret(env.SMTP_URL)
    ) {
      issues.push({
        code: "email_smtp_pass_placeholder",
        message:
          "La configuración SMTP contiene un placeholder conocido sin sustituir.",
        severity: "error",
      });
    }
    const hasError = issues.some((issue) => issue.severity === "error");
    return {
      provider: "smtp",
      configured: !hasError,
      fromConfigured: smtpFromConfigured,
      issues,
    };
  }

  const hasError = issues.some((issue) => issue.severity === "error");
  if (hasError) {
    return { provider: "none", configured: false, fromConfigured: false, issues };
  }

  if (env.EMAIL_OUTBOX?.trim()) {
    if (env.NODE_ENV === "production") {
      issues.push({
        code: "email_outbox_in_production",
        message:
          "EMAIL_OUTBOX está pensado solo para desarrollo/tests; no envía correo real.",
        severity: "warning",
      });
    }
    return { provider: "outbox", configured: true, fromConfigured: false, issues };
  }

  if (!resendKey) {
    issues.push({
      code: "email_not_configured",
      message:
        "Sin proveedor de correo configurado (Resend, SMTP o EMAIL_OUTBOX de desarrollo).",
      severity: "warning",
    });
  }
  return { provider: "none", configured: false, fromConfigured: false, issues };
}

export type SchedulerMode = "netlify" | "external" | "none";

export interface SchedulerConfigReport {
  mode: SchedulerMode;
  rawMode: string | null;
  defaulted: boolean;
  secretConfigured: boolean;
  issues: EnvIssue[];
}

export function resolveSchedulerConfigReport(env: EnvRecord): SchedulerConfigReport {
  const issues: EnvIssue[] = [];
  const raw = env.SCHEDULER_MODE?.trim().toLowerCase() ?? "";
  let mode: SchedulerMode;
  let defaulted = false;
  if (!raw) {
    mode = "netlify";
    defaulted = true;
  } else if (raw === "netlify" || raw === "external" || raw === "none") {
    mode = raw;
  } else {
    mode = "none";
    issues.push({
      code: "scheduler_mode_invalid",
      message:
        "SCHEDULER_MODE no es válido; la aplicación falla cerrado a none. Usa netlify, external o none.",
      severity: "error",
    });
  }
  const secret = env.SCHEDULER_SECRET?.trim() ?? "";
  if (mode === "external" && !secret) {
    issues.push({
      code: "scheduler_secret_missing",
      message: "SCHEDULER_MODE=external requiere SCHEDULER_SECRET.",
      severity: "error",
    });
  } else if (mode === "external" && isPlaceholderSecret(secret)) {
    issues.push({
      code: "scheduler_secret_placeholder",
      message: "SCHEDULER_SECRET contiene un placeholder conocido sin sustituir.",
      severity: "error",
    });
  } else if (mode === "external" && secret && secret.length < 16) {
    issues.push({
      code: "scheduler_secret_short",
      message: "SCHEDULER_SECRET es corto; usa un secreto aleatorio largo.",
      severity: "warning",
    });
  }
  if (mode === "none" && !issues.some((issue) => issue.severity === "error")) {
    issues.push({
      code: "scheduler_disabled",
      message: "Scheduler desactivado (SCHEDULER_MODE=none).",
      severity: "warning",
    });
  }
  return {
    mode,
    rawMode: raw || null,
    defaulted,
    secretConfigured: Boolean(secret),
    issues,
  };
}

export interface OpsHealthTokenValidation {
  configured: boolean;
  ok: boolean;
  issues: EnvIssue[];
}

/**
 * `OPS_HEALTH_TOKEN` protege `GET /api/health` (Bearer). El endpoint sigue
 * fallando cerrado con 404 si no hay token; aquí se avisa/erría sobre tokens
 * ausentes, cortos (<24) o placeholders sin sustituir.
 */
export function validateOpsHealthToken(
  env: EnvRecord,
): OpsHealthTokenValidation {
  const issues: EnvIssue[] = [];
  const token = env.OPS_HEALTH_TOKEN?.trim() ?? "";
  if (!token) {
    issues.push({
      code: "ops_health_token_missing",
      message:
        "OPS_HEALTH_TOKEN no configurado; /api/health responderá 404 hasta definirlo.",
      severity: "warning",
    });
    return { configured: false, ok: true, issues };
  }
  if (isPlaceholderSecret(token)) {
    issues.push({
      code: "ops_health_token_placeholder",
      message:
        "OPS_HEALTH_TOKEN contiene un placeholder conocido sin sustituir.",
      severity: "error",
    });
  } else if (token.length < MIN_OPS_HEALTH_TOKEN_LENGTH) {
    issues.push({
      code: "ops_health_token_short",
      message: `OPS_HEALTH_TOKEN debe tener al menos ${MIN_OPS_HEALTH_TOKEN_LENGTH} caracteres.`,
      severity: "warning",
    });
  }
  return {
    configured: true,
    ok: !issues.some((issue) => issue.severity === "error"),
    issues,
  };
}

export function resolveRetentionMode(
  env: EnvRecord,
): "dry_run" | "execute" | "off" {
  const raw = env.RETENTION_SCHEDULER_MODE?.trim();
  if (raw === "execute" || raw === "off") return raw;
  return "dry_run";
}

export function storageConfigReport(): {
  driver: "postgresql-media-asset";
  localFilesystemRequired: false;
  issues: EnvIssue[];
} {
  return {
    driver: "postgresql-media-asset",
    localFilesystemRequired: false,
    issues: [],
  };
}
