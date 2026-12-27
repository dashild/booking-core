import assert from "node:assert/strict";
import test from "node:test";

import { parseCsv } from "../../src/domain/csv";
import {
  REPORT_CSV_CONTENT_TYPE,
  REPORT_CSV_LIMITS,
  ReportCsvError,
  renderReportCsv,
} from "../../src/domain/reports";

test("BC-REP-01 CSV: BOM, RFC 4180, acentos/€, neutralización de fórmulas y headers seguros", () => {
  const result = renderReportCsv({
    headers: ["Cliente", "Importe €", "Notas"],
    rows: [
      ["María José", 1234.56, 'Dice "hola",\nlínea 2'],
      ["=SUM(A1:A2)", -12.5, "  @peligro"],
      ["\t+cmd", 0, "Acento: ñ €"],
      [null, null, undefined],
    ],
    filename: "../../informe caja ñ.csv",
  });

  assert.equal(result.content.charCodeAt(0), 0xfeff, "Debe llevar BOM UTF-8");
  assert.ok(result.content.includes("\r\n"), "Debe usar CRLF");
  assert.equal(result.byteLength, Buffer.byteLength(result.content, "utf8"));
  assert.equal(result.contentType, REPORT_CSV_CONTENT_TYPE);
  assert.equal(result.rowCount, 4);
  assert.equal(result.columnCount, 3);

  const parsed = parseCsv(result.content, {
    maxRows: 100,
    maxBytes: 10_000,
  });
  assert.deepEqual(parsed.headers, ["Cliente", "Importe €", "Notas"]);
  assert.deepEqual(parsed.rows[0].cells, [
    "María José",
    "1234.56",
    'Dice "hola",\r\nlínea 2',
  ]);
  assert.equal(parsed.rows[1].cells[0], "'=SUM(A1:A2)");
  assert.equal(parsed.rows[1].cells[1], "-12.5");
  assert.ok(parsed.rows[1].cells[2].startsWith("'"), "Debe neutralizar @");
  assert.ok(parsed.rows[1].cells[2].includes("@peligro"));
  assert.ok(
    parsed.rows[2].cells[0].startsWith("'"),
    "Debe neutralizar fórmulas precedidas de tabulador",
  );
  assert.equal(parsed.rows[2].cells[1], "0");
  assert.equal(parsed.rows[2].cells[2], "Acento: ñ €");
  assert.deepEqual(parsed.rows[3].cells, ["", "", ""]);

  assert.equal(result.headers["Content-Type"], REPORT_CSV_CONTENT_TYPE);
  assert.match(result.headers["Cache-Control"], /no-store/);
  assert.equal(result.headers.Pragma, "no-cache");
  assert.equal(result.headers["X-Content-Type-Options"], "nosniff");
  assert.equal(
    result.headers["Content-Disposition"],
    "attachment; filename=\"informe-caja.csv\"; filename*=UTF-8''informe-caja-%C3%B1.csv",
  );
  assert.ok(!result.headers["Content-Disposition"].includes(".."));
  assert.ok(!result.headers["Content-Disposition"].includes("/"));
});

test("BC-REP-01 CSV: fechas ISO, booleanos, cabecera sin filas y límites configurables", () => {
  const headerOnly = renderReportCsv({
    headers: ["=Cabecera", "Fecha", "Activo"],
    rows: [],
  });
  assert.equal(
    headerOnly.content,
    `\uFEFF'=Cabecera,Fecha,Activo\r\n`,
  );
  assert.equal(headerOnly.rowCount, 0);

  const typed = renderReportCsv({
    headers: ["Fecha", "Activo", "Inactivo"],
    rows: [[new Date("2026-12-27T10:11:12.000Z"), true, false]],
  });
  assert.ok(
    typed.content.includes("2026-12-27T10:11:12.000Z,true,false"),
  );

  const exactResult = renderReportCsv({
    headers: ["A"],
    rows: [["x"]],
    limits: {
      maxRows: 1,
      maxColumns: 1,
      maxCellChars: 1,
      maxBytes: Buffer.byteLength("\uFEFFA\r\nx\r\n", "utf8"),
    },
  });
  assert.equal(exactResult.rowCount, 1);
  assert.equal(
    REPORT_CSV_LIMITS.maxRows,
    50_000,
  );
  assert.equal(REPORT_CSV_LIMITS.maxColumns, 100);
  assert.equal(REPORT_CSV_LIMITS.maxCellChars, 10_000);
  assert.equal(REPORT_CSV_LIMITS.maxBytes, 25 * 1024 * 1024);

  const assertCode = (
    input: Parameters<typeof renderReportCsv>[0],
    code: string,
  ) => {
    assert.throws(
      () => renderReportCsv(input),
      (error: unknown) =>
        error instanceof ReportCsvError && error.code === code,
    );
  };
  assertCode(
    { headers: ["A"], rows: [["1"], ["2"]], limits: { maxRows: 1 } },
    "too_many_rows",
  );
  assertCode(
    {
      headers: ["A", "A"],
      rows: [],
    },
    "duplicate_header",
  );
  assertCode(
    {
      headers: ["A", "b", "c"],
      rows: [],
      limits: { maxColumns: 2 },
    },
    "too_many_columns",
  );
  assertCode(
    {
      headers: [""],
      rows: [],
    },
    "invalid_headers",
  );
  assertCode(
    {
      headers: ["A"],
      rows: [["abcdef"]],
      limits: { maxCellChars: 5 },
    },
    "cell_too_long",
  );
  assertCode(
    {
      headers: ["A"],
      rows: [["x"]],
      limits: { maxBytes: 5 },
    },
    "too_large",
  );
  assertCode(
    {
      headers: ["A", "B"],
      rows: [["x"]],
    },
    "invalid_row",
  );
});
