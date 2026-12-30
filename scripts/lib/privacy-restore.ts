/**
 * Utilidades puras (sin BD ni secretos) para `scripts/privacy-restore.ts`.
 *
 * El script es una herramienta operativa de post-restore. Este módulo solo
 * parsea argumentos y construye informes JSON con campos allowlisted, de modo
 * que nunca se serializan IDs, emails, teléfonos ni valores de cliente.
 */

export const PRIVACY_RESTORE_MODES = ["verify", "apply"] as const;
export type PrivacyRestoreMode = (typeof PRIVACY_RESTORE_MODES)[number];

export interface PrivacyRestoreOptions {
  mode: PrivacyRestoreMode;
  help: boolean;
}

export class PrivacyRestoreArgError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PrivacyRestoreArgError";
  }
}

const VERIFY_FLAGS = new Set(["--dry-run", "--verify"]);
const APPLY_FLAGS = new Set(["--apply"]);
const HELP_FLAGS = new Set(["--help", "-h"]);

/**
 * Modo por defecto: `verify` (solo lectura). Para modificar la base hay que
 * pasar `--apply` explícitamente. Nunca se aceptan ambos modos a la vez.
 */
export function parsePrivacyRestoreArgs(
  argv: readonly string[],
): PrivacyRestoreOptions {
  let mode: PrivacyRestoreMode = "verify";
  let sawVerify = false;
  let sawApply = false;
  let help = false;

  for (const arg of argv) {
    if (HELP_FLAGS.has(arg)) {
      help = true;
      continue;
    }
    if (VERIFY_FLAGS.has(arg)) {
      sawVerify = true;
      continue;
    }
    if (APPLY_FLAGS.has(arg)) {
      sawApply = true;
      continue;
    }
    throw new PrivacyRestoreArgError(
      `Argumento no reconocido: ${arg}. Usa --dry-run/--verify o --apply.`,
    );
  }

  if (sawVerify && sawApply) {
    throw new PrivacyRestoreArgError(
      "No combines --dry-run/--verify con --apply en la misma ejecución.",
    );
  }
  if (sawApply) mode = "apply";
  else if (sawVerify) mode = "verify";

  return { mode, help };
}

export const PRIVACY_RESTORE_USAGE = `Uso: pnpm exec tsx scripts/privacy-restore.ts [--dry-run|--verify|--apply]

  --dry-run, --verify  Solo lectura: comprueba si quedan PII residuales en
                       clientes con AnonymizationRecord. Es el modo por defecto.
  --apply              Reaplica reapplyPrivacyAnonymizations() en la base
                       apuntada por DATABASE_URL y escribe auditoría operativa.
  --help, -h           Muestra esta ayuda.

Variables de entorno:
  DATABASE_URL         Debe apuntar a la base restaurada (idealmente una copia
                       o rama de validación antes de abrir tráfico).
  DIRECT_URL           Se recomienda que apunte a la misma base que DATABASE_URL.

Salida: JSON con contadores y resumen del ledger, sin PII ni IDs de clientes.
Código de salida: 0 si la verificación no deja residuales; 1 si quedan
residuales o si hay error operativo.`;

export interface PrivacyScrubCounters {
  csvImportJobsDeleted: number;
  csvImportJobsSanitized: number;
  csvImportRowsSanitized: number;
  customerCsvExportTokensRevoked: number;
  privacyExportTokensRevoked: number;
  tokensRevoked: number;
}

export interface PrivacyRestoreLedgerSummary {
  anonymizationRecords: number;
  auditRedactions: number;
  redactedAuditEvents: number;
  privacyRequests: number;
  retentionRuns: number;
  revokedExportTokens: number;
  revokedBookingAccessTokens: number;
}

export interface PrivacyRestoreVerifyReport {
  mode: "verify";
  ok: boolean;
  checkedAt: string;
  recordsChecked: number;
  customersMissing: number;
  residualCustomers: number;
  residualChecks: Record<string, number>;
  ledger: PrivacyRestoreLedgerSummary;
}

export interface PrivacyRestoreApplyReport {
  mode: "apply";
  ok: boolean;
  checkedAt: string;
  checked: number;
  reapplied: number;
  counts: PrivacyScrubCounters;
  postVerify: {
    recordsChecked: number;
    customersMissing: number;
    residualCustomers: number;
    residualChecks: Record<string, number>;
  };
  ledger: PrivacyRestoreLedgerSummary;
  auditEventId: string | null;
  auditEventType: string;
}

export type PrivacyRestoreReport =
  | PrivacyRestoreVerifyReport
  | PrivacyRestoreApplyReport;

function safeCount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0
    ? Math.trunc(value)
    : 0;
}

function sanitizeCounters(
  counts: Partial<PrivacyScrubCounters> | null | undefined,
): PrivacyScrubCounters {
  return {
    csvImportJobsDeleted: safeCount(counts?.csvImportJobsDeleted),
    csvImportJobsSanitized: safeCount(counts?.csvImportJobsSanitized),
    csvImportRowsSanitized: safeCount(counts?.csvImportRowsSanitized),
    customerCsvExportTokensRevoked: safeCount(
      counts?.customerCsvExportTokensRevoked,
    ),
    privacyExportTokensRevoked: safeCount(counts?.privacyExportTokensRevoked),
    tokensRevoked: safeCount(counts?.tokensRevoked),
  };
}

function sanitizeLedger(
  ledger: Partial<PrivacyRestoreLedgerSummary> | null | undefined,
): PrivacyRestoreLedgerSummary {
  return {
    anonymizationRecords: safeCount(ledger?.anonymizationRecords),
    auditRedactions: safeCount(ledger?.auditRedactions),
    redactedAuditEvents: safeCount(ledger?.redactedAuditEvents),
    privacyRequests: safeCount(ledger?.privacyRequests),
    retentionRuns: safeCount(ledger?.retentionRuns),
    revokedExportTokens: safeCount(ledger?.revokedExportTokens),
    revokedBookingAccessTokens: safeCount(
      ledger?.revokedBookingAccessTokens,
    ),
  };
}

/**
 * Categorías allowlisted que puede emitir la detección local de residuos
 * (nombres de tabla/chequeo, nunca valores de columnas).
 */
export const PRIVACY_RESIDUAL_CATEGORIES = [
  "Customer",
  "CustomerContact",
  "CustomerContactVerification",
  "CustomerCustomFieldValue",
  "CustomerConsent",
  "CustomerPreference",
  "CustomerBlockEvent",
  "CustomerIdentityVerification",
  "CustomerAccountLink",
  "CustomerMerge",
  "Booking",
  "BookingItem",
  "StaffAllocation",
  "BookingGap",
  "BookingEvent",
  "BookingBeneficiary",
  "NotificationMessage",
  "GuestVerification",
  "BookingAccessToken",
  "Series",
  "GroupSessionEnrollment",
  "GroupSessionSeat",
  "WaitlistEntry",
  "WaitlistOfferEmail",
  "WaitlistAccessToken",
  "Hold",
  "InternalNotification",
  "IdempotencyRecord",
  "CsvExportToken",
  "CsvImportJob",
  "CsvImportRow",
  "User",
  "UserSession",
  "Verification",
] as const;

const RESIDUAL_CATEGORY_SET = new Set<string>(PRIVACY_RESIDUAL_CATEGORIES);

/**
 * Normaliza los contadores por categoría de comprobación usando allowlist y
 * elimina claves no esperadas.
 */
export function sanitizeResidualChecks(
  checks: Record<string, unknown> | null | undefined,
): Record<string, number> {
  const result: Record<string, number> = {};
  if (!checks || typeof checks !== "object" || Array.isArray(checks)) {
    return result;
  }
  for (const [key, value] of Object.entries(checks)) {
    if (!RESIDUAL_CATEGORY_SET.has(key)) continue;
    const count = safeCount(value);
    if (count > 0) result[key] = count;
  }
  return result;
}

export interface VerifyReportInput {
  recordsChecked: number;
  customersMissing: number;
  residualChecks: Record<string, number>;
  ledger: PrivacyRestoreLedgerSummary;
  checkedAt?: string;
}

export function buildVerifyReport(
  input: VerifyReportInput,
): PrivacyRestoreVerifyReport {
  const residualChecks = sanitizeResidualChecks(input.residualChecks);
  const residualCustomers = Object.values(residualChecks).reduce(
    (total, count) => total + count,
    0,
  );
  return {
    mode: "verify",
    ok: residualCustomers === 0,
    checkedAt: input.checkedAt ?? new Date().toISOString(),
    recordsChecked: safeCount(input.recordsChecked),
    customersMissing: safeCount(input.customersMissing),
    residualCustomers,
    residualChecks,
    ledger: sanitizeLedger(input.ledger),
  };
}

export interface ApplyReportInput {
  checked: number;
  reapplied: number;
  counts: Partial<PrivacyScrubCounters> | null | undefined;
  postVerify: {
    recordsChecked: number;
    customersMissing: number;
    residualChecks: Record<string, number>;
  };
  ledger: PrivacyRestoreLedgerSummary;
  auditEventId: string | null;
  auditEventType: string;
  checkedAt?: string;
}

export function buildApplyReport(
  input: ApplyReportInput,
): PrivacyRestoreApplyReport {
  const residualChecks = sanitizeResidualChecks(
    input.postVerify.residualChecks,
  );
  const residualCustomers = Object.values(residualChecks).reduce(
    (total, count) => total + count,
    0,
  );
  return {
    mode: "apply",
    ok: residualCustomers === 0,
    checkedAt: input.checkedAt ?? new Date().toISOString(),
    checked: safeCount(input.checked),
    reapplied: safeCount(input.reapplied),
    counts: sanitizeCounters(input.counts),
    postVerify: {
      recordsChecked: safeCount(input.postVerify.recordsChecked),
      customersMissing: safeCount(input.postVerify.customersMissing),
      residualCustomers,
      residualChecks,
    },
    ledger: sanitizeLedger(input.ledger),
    auditEventId: input.auditEventId ?? null,
    auditEventType: input.auditEventType,
  };
}

export function exitCodeForReport(report: PrivacyRestoreReport): number {
  return report.ok ? 0 : 1;
}

/** Serializa únicamente el informe allowlisted, con indentación estable. */
export function renderPrivacyRestoreReport(report: PrivacyRestoreReport): string {
  return JSON.stringify(report, null, 2);
}
