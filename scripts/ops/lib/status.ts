export type CheckStatus = "ok" | "warning" | "error" | "skipped";

export interface OpsCheck {
  id: string;
  status: CheckStatus;
  message: string;
  details?: Record<string, unknown>;
}

export interface CheckSummary {
  ok: boolean;
  errorCount: number;
  warningCount: number;
  skippedCount: number;
  errors: string[];
  warnings: string[];
}

export function summarizeChecks(checks: readonly OpsCheck[]): CheckSummary {
  const errors = checks
    .filter((check) => check.status === "error")
    .map((check) => check.id);
  const warnings = checks
    .filter((check) => check.status === "warning")
    .map((check) => check.id);
  const skippedCount = checks.filter(
    (check) => check.status === "skipped",
  ).length;
  return {
    ok: errors.length === 0,
    errorCount: errors.length,
    warningCount: warnings.length,
    skippedCount,
    errors,
    warnings,
  };
}

const STATUS_LABEL: Record<CheckStatus, string> = {
  ok: "[OK]  ",
  warning: "[WARN]",
  error: "[ERR] ",
  skipped: "[SKIP]",
};

export function renderChecksHuman(
  title: string,
  checks: readonly OpsCheck[],
  extraLines: readonly string[] = [],
): string {
  const lines: string[] = [title];
  for (const check of checks) {
    lines.push(`${STATUS_LABEL[check.status]} ${check.id}: ${check.message}`);
  }
  for (const extra of extraLines) lines.push(extra);
  const summary = summarizeChecks(checks);
  lines.push(
    `Resultado: ${summary.ok ? "ok" : "error"} (${summary.errorCount} errores, ${summary.warningCount} avisos, ${summary.skippedCount} omitidos)`,
  );
  return lines.join("\n");
}
