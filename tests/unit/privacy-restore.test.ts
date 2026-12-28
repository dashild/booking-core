import assert from "node:assert/strict";
import test from "node:test";

import {
  PrivacyRestoreArgError,
  buildApplyReport,
  buildVerifyReport,
  exitCodeForReport,
  parsePrivacyRestoreArgs,
  renderPrivacyRestoreReport,
  sanitizeResidualChecks,
  type PrivacyRestoreLedgerSummary,
} from "../../scripts/lib/privacy-restore";

const ledger: PrivacyRestoreLedgerSummary = {
  anonymizationRecords: 3,
  auditRedactions: 2,
  redactedAuditEvents: 2,
  privacyRequests: 4,
  retentionRuns: 1,
  revokedExportTokens: 5,
  revokedBookingAccessTokens: 6,
};

test("privacy-restore: parseo de argumentos seguro y explícito", () => {
  assert.deepEqual(parsePrivacyRestoreArgs([]), {
    mode: "verify",
    help: false,
  });
  assert.deepEqual(parsePrivacyRestoreArgs(["--dry-run"]), {
    mode: "verify",
    help: false,
  });
  assert.deepEqual(parsePrivacyRestoreArgs(["--verify"]), {
    mode: "verify",
    help: false,
  });
  assert.deepEqual(parsePrivacyRestoreArgs(["--apply"]), {
    mode: "apply",
    help: false,
  });
  assert.deepEqual(parsePrivacyRestoreArgs(["--help"]), {
    mode: "verify",
    help: true,
  });
  assert.deepEqual(parsePrivacyRestoreArgs(["-h"]), {
    mode: "verify",
    help: true,
  });

  assert.throws(
    () => parsePrivacyRestoreArgs(["--apply", "--dry-run"]),
    PrivacyRestoreArgError,
  );
  assert.throws(
    () => parsePrivacyRestoreArgs(["--apply", "--verify"]),
    PrivacyRestoreArgError,
  );
  assert.throws(
    () => parsePrivacyRestoreArgs(["--desconocido"]),
    PrivacyRestoreArgError,
  );
});

test("privacy-restore: informe verify sin PII y código de salida por residuales", () => {
  const report = buildVerifyReport({
    recordsChecked: 2,
    customersMissing: 1,
    residualChecks: { Customer: 1, Booking: 1, ignorado: 0 },
    ledger,
    checkedAt: "2026-12-26T12:00:00.000Z",
    // Campos extra no permitidos que no deben filtrarse a la salida.
    ...({
      customerEmail: "cliente@example.test",
      customerPhone: "+34600111222",
      recordIds: ["cust-pii-1"],
      pii: "Lucía Pii",
    } as object),
  });

  assert.equal(report.mode, "verify");
  assert.equal(report.ok, false);
  assert.equal(report.recordsChecked, 2);
  assert.equal(report.customersMissing, 1);
  assert.equal(report.residualCustomers, 2);
  assert.deepEqual(report.residualChecks, { Customer: 1, Booking: 1 });
  assert.equal(exitCodeForReport(report), 1);

  const serialized = renderPrivacyRestoreReport(report);
  for (const needle of [
    "cliente@example.test",
    "+34600111222",
    "cust-pii-1",
    "Lucía Pii",
    "recordIds",
    "customerEmail",
    "ignorado",
  ]) {
    assert.equal(serialized.includes(needle), false, `Fuga en informe: ${needle}`);
  }
  assert.deepEqual(Object.keys(report).sort(), [
    "checkedAt",
    "customersMissing",
    "ledger",
    "mode",
    "ok",
    "recordsChecked",
    "residualChecks",
    "residualCustomers",
  ]);
});

test("privacy-restore: informe verify limpio sale con 0", () => {
  const report = buildVerifyReport({
    recordsChecked: 0,
    customersMissing: 0,
    residualChecks: {},
    ledger,
    checkedAt: "2026-12-26T12:00:00.000Z",
  });
  assert.equal(report.ok, true);
  assert.equal(report.residualCustomers, 0);
  assert.equal(exitCodeForReport(report), 0);
});

test("privacy-restore: informe apply solo expone contadores allowlisted", () => {
  const report = buildApplyReport({
    checked: 3,
    reapplied: 2,
    counts: {
      csvImportJobsDeleted: 1,
      csvImportJobsSanitized: 2,
      csvImportRowsSanitized: 4,
      customerCsvExportTokensRevoked: 1,
      privacyExportTokensRevoked: 2,
      tokensRevoked: 3,
    },
    postVerify: {
      recordsChecked: 3,
      customersMissing: 0,
      residualChecks: {},
    },
    ledger,
    auditEventId: "audit-run-1",
    auditEventType: "privacy.retention_run",
    checkedAt: "2026-12-26T12:05:00.000Z",
    ...({
      recordIds: ["cust-secreto"],
      customerEmail: "cliente@example.test",
    } as object),
  });

  assert.equal(report.mode, "apply");
  assert.equal(report.ok, true);
  assert.equal(report.checked, 3);
  assert.equal(report.reapplied, 2);
  assert.equal(report.counts.tokensRevoked, 3);
  assert.equal(report.postVerify.residualCustomers, 0);
  assert.equal(report.auditEventType, "privacy.retention_run");
  assert.equal(exitCodeForReport(report), 0);

  const serialized = renderPrivacyRestoreReport(report);
  for (const needle of ["cliente@example.test", "cust-secreto", "recordIds"]) {
    assert.equal(serialized.includes(needle), false, `Fuga en informe: ${needle}`);
  }
  assert.deepEqual(Object.keys(report).sort(), [
    "auditEventId",
    "auditEventType",
    "checked",
    "checkedAt",
    "counts",
    "ledger",
    "mode",
    "ok",
    "postVerify",
    "reapplied",
  ]);
});

test("privacy-restore: informe apply con residual post-verificación falla", () => {
  const report = buildApplyReport({
    checked: 1,
    reapplied: 1,
    counts: null,
    postVerify: {
      recordsChecked: 1,
      customersMissing: 0,
      residualChecks: { Booking: 1 },
    },
    ledger,
    auditEventId: null,
    auditEventType: "privacy.retention_run",
    checkedAt: "2026-12-26T12:05:00.000Z",
  });
  assert.equal(report.ok, false);
  assert.equal(report.postVerify.residualCustomers, 1);
  assert.equal(report.counts.tokensRevoked, 0);
  assert.equal(exitCodeForReport(report), 1);
});

test("privacy-restore: sanitizeResidualChecks descarta claves y valores inválidos", () => {
  assert.deepEqual(
    sanitizeResidualChecks({
      Customer: 2,
      "email:cliente@example.test": 1,
      Booking: -1,
      CsvImportJob: "3",
      null: 4,
    } as Record<string, unknown>),
    { Customer: 2 },
  );
});

test("privacy-restore: categorías del modelo único se conservan y siguen sin incluir PII", () => {
  assert.deepEqual(
    sanitizeResidualChecks({
      Customer: 2,
      BookingItem: 1,
      StaffAllocation: 1,
      BookingGap: 1,
      "Customer.email": 1,
      LiberationReason: "PII",
    } as Record<string, unknown>),
    {
      Customer: 2,
      BookingItem: 1,
      StaffAllocation: 1,
      BookingGap: 1,
    },
  );
  const report = buildVerifyReport({
    recordsChecked: 1,
    customersMissing: 0,
    residualChecks: { StaffAllocation: 1, BookingGap: 1 },
    ledger,
    checkedAt: "2026-12-26T12:00:00.000Z",
  });
  assert.equal(report.ok, false);
  assert.equal(report.residualCustomers, 2);
  assert.deepEqual(report.residualChecks, { StaffAllocation: 1, BookingGap: 1 });
});
