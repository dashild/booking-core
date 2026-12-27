import assert from "node:assert/strict";
import test from "node:test";

import { PDFDocument } from "pdf-lib";

import {
  buildReportAuditMetadata,
  formatReportCellValue,
  listReportDefinitions,
  parseReportFilters,
  reportColumnAlign,
  reportStatusLabel,
  ReportError,
  resolveReportAccess,
  resolveReportPeriod,
  type ReportDocument,
} from "../../src/domain/reports";
import { renderReportCsv } from "../../src/domain/reports/reporting-csv";
import { renderReportPdf } from "../../src/domain/reports/reporting-pdf";
import { BUILT_IN_ROLE_PERMISSIONS } from "../../src/domain/rbac";

test("BC-REP-01: permisos de informes y definiciones visibles por rol", () => {
  const owner = resolveReportAccess({
    id: "u-owner",
    permissions: [...BUILT_IN_ROLE_PERMISSIONS.owner],
  });
  assert.equal(owner.canView, true);
  assert.equal(owner.canExport, true);
  assert.equal(owner.canViewFinancial, true);
  assert.equal(owner.scope, "business");
  assert.equal(listReportDefinitions({ permissions: [...BUILT_IN_ROLE_PERMISSIONS.owner] }).length, 6);

  const reception = resolveReportAccess({
    id: "u-reception",
    permissions: [...BUILT_IN_ROLE_PERMISSIONS.receptionist],
  });
  assert.equal(reception.canView, true);
  assert.equal(reception.canExport, true);
  assert.equal(reception.canViewFinancial, false);
  assert.equal(reception.scope, "business");
  assert.deepEqual(
    listReportDefinitions({ permissions: [...BUILT_IN_ROLE_PERMISSIONS.receptionist] }).map((d) => d.key),
    ["overview", "staff", "resources", "sessions", "catalog"],
  );

  const staff = resolveReportAccess({
    id: "u-staff",
    permissions: [...BUILT_IN_ROLE_PERMISSIONS.staff],
  });
  assert.equal(staff.canView, true);
  assert.equal(staff.canExport, false);
  assert.equal(staff.canViewFinancial, false);
  assert.equal(staff.scope, "staff");

  const financialOnly = resolveReportAccess({
    id: "u-fin",
    permissions: ["booking.view", "report.financial"],
  });
  assert.equal(financialOnly.canView, false);
  assert.equal(financialOnly.canViewFinancial, false);

  const custom = resolveReportAccess({
    id: "u-custom",
    permissions: ["report.view", "report.export", "report.financial", "booking.view_others"],
  });
  assert.equal(custom.canView, true);
  assert.equal(custom.canExport, true);
  assert.equal(custom.canViewFinancial, true);
  assert.equal(custom.scope, "business");

  assert.equal(resolveReportAccess({ permissions: [] }).canView, false);
  assert.equal(listReportDefinitions({ permissions: [] }).length, 0);
});

test("BC-REP-01: validación estricta de filtros y periodo", () => {
  const parsed = parseReportFilters({
    from: "2027-03-01",
    to: "2027-03-31",
    staffId: "staff_1",
    serviceId: "svc-1",
    resourceId: "res-1",
    categoryId: "cat-1",
    status: "confirmed",
    compare: "1",
  });
  assert.deepEqual(parsed, {
    from: "2027-03-01",
    to: "2027-03-31",
    staffId: "staff_1",
    serviceId: "svc-1",
    resourceId: "res-1",
    categoryId: "cat-1",
    status: "confirmed",
    compare: true,
  });
  const defaults = parseReportFilters({});
  assert.deepEqual(defaults, {
    from: null,
    to: null,
    staffId: null,
    serviceId: null,
    resourceId: null,
    categoryId: null,
    status: null,
    compare: false,
  });

  const invalid = (input: Record<string, unknown>) =>
    assert.throws(
      () => parseReportFilters(input),
      (error: unknown) =>
        error instanceof ReportError && error.code === "invalid_filters",
    );
  invalid({ from: "2027-02-30", to: "2027-03-01" });
  invalid({ from: "2027-03-01", to: "2027-03-31", status: "inventado" });
  invalid({ from: "2027-03-01", to: "2027-03-31", compare: "quizá" });
  invalid({ from: "2027-03-01" });
  invalid({ to: "2027-03-31" });
  invalid({ from: "2027-03-31", to: "2027-03-01" });
  invalid({ staffId: "../otro" });
  invalid({ serviceId: "a b" });
  invalid({ resourceId: "x".repeat(65) });
  invalid({ categoryId: "c\\d" });
  invalid({ unknown: "x" });

  const period = resolveReportPeriod(
    parseReportFilters({
      from: "2027-03-01",
      to: "2027-03-31",
      compare: "true",
    }),
    "Europe/Madrid",
    new Date("2027-04-10T10:00:00.000Z"),
  );
  assert.equal(period.fromDate, "2027-03-01");
  assert.equal(period.toDate, "2027-03-31");
  assert.equal(period.compare, true);
  assert.ok(period.previous);
  assert.equal(period.previous.fromDate, "2027-01-29");
  assert.equal(period.previous.toDate, "2027-02-28");
});

test("BC-REP-01: metadata de auditoría de informes sin PII ni valores de filtros", () => {
  const filters = parseReportFilters({
    from: "2027-03-01",
    to: "2027-03-31",
    staffId: "staff-privado-1",
    serviceId: "svc-privado-2",
    status: "confirmed",
    compare: "1",
  });
  const metadata = buildReportAuditMetadata({
    reportKey: "staff",
    format: "csv",
    rowCount: 4,
    filters,
    fromDate: "2027-03-01",
    toDate: "2027-03-31",
    scope: "staff",
    locale: "es",
    includesFinancial: false,
  });
  assert.equal(metadata.reportKey, "staff");
  assert.equal(metadata.format, "csv");
  assert.equal(metadata.rowCount, 4);
  assert.deepEqual(metadata.filterKeys, ["compare", "serviceId", "staffId", "status"]);
  assert.match(String(metadata.filterHash), /^[0-9a-f]{64}$/);
  assert.equal(metadata.locale, "es");
  assert.equal(metadata.scope, "staff");
  assert.equal(metadata.includesFinancial, false);
  const serialized = JSON.stringify(metadata);
  assert.ok(!serialized.includes("staff-privado-1"));
  assert.ok(!serialized.includes("svc-privado-2"));
  assert.ok(!serialized.includes("confirmed"));

  const viewMetadata = buildReportAuditMetadata({
    reportKey: "overview",
    rowCount: 10,
    filters: parseReportFilters({}),
    fromDate: "2027-03-01",
    toDate: "2027-03-31",
    scope: "business",
    locale: "en",
    includesFinancial: true,
  });
  assert.equal("format" in viewMetadata, false);
  assert.equal(viewMetadata.locale, "en");
  assert.equal(viewMetadata.includesFinancial, true);
});

test("BC-REP-01: formato de celdas, estados y alineación", () => {
  const moneyColumn = {
    key: "amount",
    label: "Importe",
    format: "currency" as const,
  };
  const esMoney = formatReportCellValue(12.5, moneyColumn, {
    locale: "es",
    formatLocale: "es-ES",
    currency: "EUR",
  });
  assert.ok(esMoney.includes("€"));
  assert.ok(esMoney.includes("12,50"));
  const enMoney = formatReportCellValue(12.5, moneyColumn, {
    locale: "en",
    formatLocale: "en-GB",
    currency: "EUR",
  });
  assert.ok(enMoney.includes("€"));
  assert.ok(enMoney.includes("12.50"));
  assert.equal(
    formatReportCellValue(null, moneyColumn, { locale: "es" }),
    "—",
  );
  assert.equal(
    formatReportCellValue("—", moneyColumn, { locale: "es" }),
    "—",
  );
  const percent = formatReportCellValue(0.25, {
    format: "percent",
  }, { locale: "es", formatLocale: "es-ES" });
  assert.ok(percent.includes("25"));
  const date = formatReportCellValue(new Date("2027-03-10T09:30:00.000Z"), {
    format: "date",
  }, { locale: "es", formatLocale: "es-ES", timezone: "Europe/Madrid" });
  assert.equal(date, "10/3/27");
  assert.equal(reportColumnAlign({ key: "x", label: "X", format: "number" }), "right");
  assert.equal(reportColumnAlign({ key: "x", label: "X", align: "center" }), "center");
  assert.equal(reportColumnAlign({ key: "x", label: "X" }), "left");
  assert.equal(reportStatusLabel("no_show", "es"), "No presentada");
  assert.equal(reportStatusLabel("no_show", "en"), "No-show");
});

test("BC-REP-01: documento sintético PDF/CSV conserva metadatos y no mezcla importes", async () => {
  const document: ReportDocument = {
    locale: "es",
    brand: { name: "Negocio Informe", legalName: "Negocio S.L.", taxId: "B12345678" },
    title: "Resumen",
    subtitle: ["Período: 2027-03-01 — 2027-03-31"],
    generatedAt: new Date("2027-04-01T09:00:00.000Z"),
    timezone: "Europe/Madrid",
    currency: "EUR",
    tables: [
      {
        key: "summary",
        title: "Resumen",
        columns: [
          { key: "indicator", label: "Indicador" },
          { key: "value", label: "Valor", align: "right" },
        ],
        rows: [
          { indicator: "Servicios realizados", value: 3 },
          { indicator: "Cobros registrados", value: "—" },
        ],
      },
    ],
  };
  const pdf = await renderReportPdf(document);
  assert.equal(Buffer.from(pdf).subarray(0, 5).toString("latin1"), "%PDF-");
  const loaded = await PDFDocument.load(pdf);
  assert.equal(loaded.getTitle(), "Resumen");
  assert.equal(loaded.getAuthor(), "Negocio Informe");
  assert.equal(loaded.getPageCount(), 1);

  const csv = renderReportCsv({
    headers: ["Indicador", "Valor"],
    rows: [
      ["Servicios realizados", 3],
      ["Cobros registrados", "—"],
    ],
    filename: "informe.csv",
  });
  assert.ok(csv.content.startsWith("\uFEFF"));
  assert.ok(csv.content.includes("Servicios realizados,3"));
  assert.ok(csv.content.includes("Cobros registrados,—"));
});
