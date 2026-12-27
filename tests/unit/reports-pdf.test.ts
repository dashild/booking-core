import assert from "node:assert/strict";
import test from "node:test";

import { PDFDocument } from "pdf-lib";

import {
  REPORT_PDF_FONT_LICENSE,
  REPORT_PDF_FONT_NAME,
  REPORT_PDF_FONT_SHA256,
  ReportPdfError,
  renderReportPdf,
} from "../../src/domain/reports";
import type { ReportDocument } from "../../src/domain/reports";

const PNG_1X1_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";

function baseDocument(overrides: Partial<ReportDocument> = {}): ReportDocument {
  return {
    locale: "es",
    brand: {
      name: "Peluquería Ñandú",
      legalName: "Peluquería Ñandú S.L.",
      taxId: "B12345678",
      accentColor: "#315FAA",
    },
    title: "Informe de caja — Diciembre",
    subtitle: [
      "Período: 01/12/2026 – 31/12/2026",
      "Filtros: servicio = Corte + barba · sede = Centro",
    ],
    generatedAt: new Date("2026-12-27T10:30:00.000Z"),
    timezone: "Europe/Madrid",
    currency: "EUR",
    tables: [
      {
        key: "summary",
        title: "Resumen",
        columns: [
          { key: "label", label: "Concepto" },
          { key: "amount", label: "Importe (€)", format: "currency" },
          { key: "count", label: "Cantidad", format: "number" },
          { key: "date", label: "Fecha", format: "date" },
        ],
        rows: [
          {
            label: "Cortes — María José",
            amount: 1234.56,
            count: 12,
            date: new Date("2026-12-27T10:00:00.000Z"),
          },
          {
            label: "Productos / English · ñ €",
            amount: -45.5,
            count: 1,
            date: "2026-12-26T09:00:00.000Z",
          },
        ],
      },
    ],
    ...overrides,
  };
}

test("BC-REP-01 PDF: cabecera, metadatos, logo, acentos/€ y salida %PDF válida", async () => {
  assert.equal(REPORT_PDF_FONT_NAME, "Lato");
  assert.equal(REPORT_PDF_FONT_LICENSE, "SIL Open Font License 1.1");
  assert.match(REPORT_PDF_FONT_SHA256, /^[0-9a-f]{64}$/);

  const doc = baseDocument({
    brand: {
      ...baseDocument().brand,
      logo: {
        bytes: Buffer.from(PNG_1X1_BASE64, "base64"),
        mimeType: "image/png",
      },
    },
  });
  const bytes = await renderReportPdf(doc, { maxRowsPerPage: 10 });
  assert.ok(bytes instanceof Uint8Array);
  const raw = Buffer.from(bytes);
  assert.equal(raw.subarray(0, 5).toString("latin1"), "%PDF-");
  assert.match(raw.subarray(0, 8).toString("latin1"), /^%PDF-1\.\d/);

  const loaded = await PDFDocument.load(bytes);
  assert.ok(loaded.getPageCount() >= 1);
  assert.equal(loaded.getTitle(), "Informe de caja — Diciembre");
  assert.equal(loaded.getAuthor(), "Peluquería Ñandú");
  assert.ok(
    (loaded.getSubject() ?? "").includes("Período"),
    "El asunto debe incluir el subtítulo del informe",
  );
  assert.equal(
    loaded.getCreationDate()?.getTime(),
    new Date("2026-12-27T10:30:00.000Z").getTime(),
  );
});

test("BC-REP-01 PDF: paginación con límite de filas y cabecera repetida sin romper filas", async () => {
  const rows = Array.from({ length: 75 }, (_, index) => ({
    label: `Fila ${index + 1}`,
    amount: (index + 1) * 10.5,
    count: index + 1,
    date: "2026-12-27",
  }));
  const doc = baseDocument({
    subtitle: "Listado extenso",
    tables: [
      {
        key: "long",
        title: "Detalle",
        columns: [
          { key: "label", label: "Concepto" },
          { key: "amount", label: "Importe (€)", format: "currency" },
          { key: "count", label: "Cantidad", format: "number" },
          { key: "date", label: "Fecha" },
        ],
        rows,
      },
    ],
  });
  const bytes = await renderReportPdf(doc, { maxRowsPerPage: 10 });
  const loaded = await PDFDocument.load(bytes);
  assert.equal(
    loaded.getPageCount(),
    8,
    "75 filas con máximo 10 por página => 8 páginas",
  );

  const few = await renderReportPdf(
    baseDocument({
      tables: [
        {
          key: "few",
          columns: [{ key: "label", label: "Concepto" }],
          rows: Array.from({ length: 5 }, (_, index) => ({
            label: `Fila ${index + 1}`,
          })),
        },
      ],
    }),
    { maxRowsPerPage: 10 },
  );
  assert.equal((await PDFDocument.load(few)).getPageCount(), 1);
});

test("BC-REP-01 PDF: inglés, apaisado, tablas vacías y validaciones", async () => {
  const landscapeDoc = baseDocument({
    locale: "en",
    title: "Cash report",
    subtitle: "Period: 2026-12-01 — 2026-12-31",
    orientation: "landscape",
    timezone: "UTC",
    tables: [],
  });
  const bytes = await renderReportPdf(landscapeDoc);
  const loaded = await PDFDocument.load(bytes);
  const [page] = loaded.getPages();
  assert.ok(page.getWidth() > page.getHeight(), "Orientación apaisada");
  assert.equal(loaded.getAuthor(), "Peluquería Ñandú");

  const emptyRows = await renderReportPdf(
    baseDocument({
      tables: [
        {
          key: "empty",
          title: "Sin resultados",
          columns: [{ key: "label", label: "Concepto" }],
          rows: [],
          emptyText: "No hay datos para los filtros seleccionados",
        },
      ],
    }),
  );
  assert.equal((await PDFDocument.load(emptyRows)).getPageCount(), 1);

  const badLogo = await renderReportPdf(
    baseDocument({
      brand: {
        ...baseDocument().brand,
        logo: { bytes: new Uint8Array([1, 2, 3]), mimeType: "image/png" },
      },
    }),
  );
  assert.equal((await PDFDocument.load(badLogo)).getPageCount(), 1);

  await assert.rejects(
    () => renderReportPdf(baseDocument(), { maxRowsPerPage: 0 }),
    (error: unknown) =>
      error instanceof ReportPdfError && error.code === "invalid_option",
  );
  await assert.rejects(
    () =>
      renderReportPdf(
        baseDocument({
          tables: [
            {
              key: "bad",
              columns: [],
              rows: [],
            },
          ],
        }),
      ),
    (error: unknown) =>
      error instanceof ReportPdfError && error.code === "invalid_document",
  );
  await assert.rejects(
    () =>
      renderReportPdf(
        baseDocument({
          tables: [
            {
              key: "dup",
              columns: [
                { key: "a", label: "A" },
                { key: "a", label: "B" },
              ],
              rows: [],
            },
          ],
        }),
      ),
    (error: unknown) =>
      error instanceof ReportPdfError && error.code === "invalid_document",
  );
  await assert.rejects(
    () =>
      renderReportPdf(
        baseDocument({ generatedAt: "no-es-fecha" }),
      ),
    (error: unknown) =>
      error instanceof ReportPdfError && error.code === "invalid_document",
  );
});
