import assert from "node:assert/strict";
import test from "node:test";

import {
  CSV_MAX_ROWS,
  CSV_UTF8_BOM,
  CsvError,
  escapeCsvCell,
  neutralizeCsvFormula,
  parseCsv,
  sanitizeCsvFilename,
  serializeCsv,
} from "../../src/domain/csv";
import {
  CustomerCsvError,
  hashCustomerCsvFileContent,
  hashCustomerCsvRowData,
  markIntraFileDuplicates,
  parseCustomerCsvRows,
  resolveCustomerCsvMapping,
} from "../../src/domain/customer-csv";

test("parseCsv: BOM UTF-8, comillas escapadas, comas y saltos dentro de comillas, CRLF/LF", () => {
  const csv =
    `${CSV_UTF8_BOM}firstName,lastName,phone,email\r\n` +
    `"Ana","García ""La Grande""","+34600111222","ana@example.test"\r\n` +
    `"Luis","Pérez, Jr.","611222333","luis@example.test"\n` +
    `"Marta","Linea\nDos","622333444",""\n`;

  const parsed = parseCsv(csv);
  assert.deepEqual(parsed.headers, ["firstName", "lastName", "phone", "email"]);
  assert.equal(parsed.rows.length, 3);
  assert.deepEqual(parsed.rows.map((row) => row.rowNumber), [2, 3, 4]);
  assert.deepEqual(parsed.rows[0].cells, [
    "Ana",
    'García "La Grande"',
    "+34600111222",
    "ana@example.test",
  ]);
  assert.deepEqual(parsed.rows[1].cells, [
    "Luis",
    "Pérez, Jr.",
    "611222333",
    "luis@example.test",
  ]);
  assert.deepEqual(parsed.rows[2].cells, [
    "Marta",
    "Linea\nDos",
    "622333444",
    "",
  ]);
});

test("parseCsv: rechaza cabeceras vacías, duplicadas, comillas sin cerrar y filas ausentes", () => {
  assert.throws(
    () => parseCsv("firstName,lastName,\nAna,Uno,+34600111222"),
    (error: unknown) => error instanceof CsvError && error.code === "empty_header",
  );
  assert.throws(
    () => parseCsv("firstName,FirstName,phone\nAna,Uno,+34600111222"),
    (error: unknown) =>
      error instanceof CsvError && error.code === "duplicate_header",
  );
  assert.throws(
    () => parseCsv('firstName,lastName\n"Ana,Uno'),
    (error: unknown) =>
      error instanceof CsvError && error.code === "unterminated_quote",
  );
  assert.throws(
    () => parseCsv('firstName,lastName\n"Ana"x,Uno'),
    (error: unknown) => error instanceof CsvError && error.code === "malformed_row",
  );
  assert.throws(
    () => parseCsv("firstName,lastName,phone"),
    (error: unknown) => error instanceof CsvError && error.code === "empty_file",
  );
  assert.throws(
    () => parseCsv("   \n  "),
    (error: unknown) => error instanceof CsvError && error.code === "empty_file",
  );
});

test("parseCsv: límites duros de 1.000 filas y 2 MB", () => {
  const header = "firstName,lastName,phone\n";
  const rows = Array.from(
    { length: CSV_MAX_ROWS + 1 },
    (_, index) => `Nombre${index},Apellido,+34600${String(100000 + index)}`,
  ).join("\n");
  assert.throws(
    () => parseCsv(`${header}${rows}`),
    (error: unknown) => error instanceof CsvError && error.code === "too_many_rows",
  );

  const manyRows = Array.from(
    { length: CSV_MAX_ROWS },
    (_, index) => `Nombre${index},Apellido,+34600${String(100000 + index)}`,
  ).join("\n");
  assert.equal(parseCsv(`${header}${manyRows}`).rows.length, CSV_MAX_ROWS);

  const huge = `firstName,lastName,phone\n${"a".repeat(2 * 1024 * 1024)}`;
  assert.throws(
    () => parseCsv(huge),
    (error: unknown) => error instanceof CsvError && error.code === "too_large",
  );
});

test("resolveCustomerCsvMapping: mapeo explícito y rechazo de columnas prohibidas o desconocidas", () => {
  const headers = ["nombre", "apellidos", "telefono", "correo"];
  const resolved = resolveCustomerCsvMapping(headers, {
    firstName: "nombre",
    lastName: "apellidos",
    phone: "telefono",
    email: "correo",
  });
  assert.deepEqual(resolved.columns, ["firstName", "lastName", "phone", "email"]);
  assert.equal(resolved.mapping.firstName, "nombre");

  for (const protectedHeader of [
    "userId",
    "identityStatus",
    "mergedIntoId",
    "onlineBookingBlocked",
  ]) {
    assert.throws(
      () =>
        resolveCustomerCsvMapping(
          ["firstName", "lastName", "phone", protectedHeader],
          {
            firstName: "firstName",
            lastName: "lastName",
            phone: "phone",
            email: protectedHeader,
          },
        ),
      (error: unknown) =>
        error instanceof CustomerCsvError && error.code === "protected_column",
    );
  }

  assert.throws(
    () =>
      resolveCustomerCsvMapping(["firstName", "lastName", "phone", "customField"], {
        firstName: "firstName",
        lastName: "lastName",
        phone: "phone",
      }),
    (error: unknown) =>
      error instanceof CustomerCsvError && error.code === "unknown_column",
  );
  assert.throws(
    () => resolveCustomerCsvMapping(["firstName", "phone"]),
    (error: unknown) =>
      error instanceof CustomerCsvError &&
      error.code === "missing_required_column",
  );
  // Un mapeo explícito completo con columnas estándar es válido.
  const exact = resolveCustomerCsvMapping(
    ["firstName", "lastName", "phone", "email"],
    {
      firstName: "firstName",
      lastName: "lastName",
      phone: "phone",
      email: "email",
    },
  );
  assert.deepEqual(exact.columns, ["firstName", "lastName", "phone", "email"]);
  assert.throws(
    () =>
      resolveCustomerCsvMapping(
        ["firstName", "lastName", "phone", "email"],
        {
          firstName: "firstName",
          lastName: "firstName",
          phone: "phone",
          email: "email",
        },
      ),
    (error: unknown) =>
      error instanceof CustomerCsvError && error.code === "invalid_mapping",
  );
});

test("parseCustomerCsvRows: normaliza teléfono/email/booleano y reporta códigos sin PII", () => {
  const parsed = parseCsv(
    [
      "firstName,lastName,phone,email,active,internalNotes",
      "Ana,Uno,600 111 222,ANA@Example.TEST,true,Nota válida",
      "Luis,Dos,abc,no-es-email,quizá,",
      ",Tres,600333444,,false,",
      "Eva,Cuatro,600555666,,,",
    ].join("\n"),
  );
  const resolved = resolveCustomerCsvMapping(parsed.headers);
  const rows = parseCustomerCsvRows(parsed, resolved.mapping);
  assert.equal(rows[0].status, "valid");
  assert.deepEqual(rows[0].data, {
    firstName: "Ana",
    lastName: "Uno",
    phone: "600111222",
    email: "ana@example.test",
    active: true,
    internalNotes: "Nota válida",
  });

  assert.equal(rows[1].status, "error");
  assert.deepEqual(rows[1].errorCodes.sort(), [
    "invalid_active",
    "invalid_email",
    "invalid_phone",
  ]);
  assert.ok(rows[1].errorMessage);
  assert.ok(!rows[1].errorMessage?.includes("abc"));

  assert.equal(rows[2].status, "error");
  assert.deepEqual(rows[2].errorCodes, ["missing_first_name"]);

  assert.equal(rows[3].status, "valid");
  assert.equal(rows[3].data?.active, true);
  assert.equal(rows[3].data?.email, null);
  assert.equal(rows[3].data?.internalNotes, null);

  const hash = hashCustomerCsvRowData(rows[0].data!);
  assert.match(hash, /^[0-9a-f]{64}$/);
  assert.ok(!hash.includes("ana@example.test"));
  assert.ok(!hash.includes("600111222"));
});

test("markIntraFileDuplicates: detecta email/teléfono duplicados y conserva la primera fila", () => {
  const parsed = parseCsv(
    [
      "firstName,lastName,phone,email",
      "Ana,Uno,600111222,ana@example.test",
      "Bea,Dos,600333444,ANA@example.test",
      "Carla,Tres,600 111 222,carla@example.test",
      "Dani,Cuatro,600888999,dani@example.test",
    ].join("\n"),
  );
  const resolved = resolveCustomerCsvMapping(parsed.headers);
  const rows = parseCustomerCsvRows(parsed, resolved.mapping);
  markIntraFileDuplicates(rows);
  assert.deepEqual(rows.map((row) => row.status), [
    "valid",
    "duplicate",
    "duplicate",
    "valid",
  ]);
  assert.deepEqual(rows[1].errorCodes, ["duplicate_in_file"]);
  assert.deepEqual(rows[2].errorCodes, ["duplicate_in_file"]);
  assert.ok(rows[1].errorMessage?.includes("fila 2"));
  assert.ok(!rows[1].errorMessage?.includes("ana@example.test"));
});

test("serializeCsv: BOM, comillas, escapes y neutralización de inyección en todas las celdas peligrosas", () => {
  assert.equal(neutralizeCsvFormula("=1+1"), "'=1+1");
  assert.equal(neutralizeCsvFormula("+34600111222"), "'+34600111222");
  assert.equal(neutralizeCsvFormula("-2+3"), "'-2+3");
  assert.equal(neutralizeCsvFormula("@SUM(A1)"), "'@SUM(A1)");
  assert.equal(neutralizeCsvFormula("\tcmd"), "'\tcmd");
  assert.equal(neutralizeCsvFormula("\rcmd"), "'\rcmd");
  assert.equal(neutralizeCsvFormula(" =SUM(A1)"), "' =SUM(A1)");
  assert.equal(neutralizeCsvFormula("  +34600111222"), "'  +34600111222");
  assert.equal(neutralizeCsvFormula(" -2"), "' -2");
  assert.equal(neutralizeCsvFormula(" @cmd"), "' @cmd");
  assert.equal(neutralizeCsvFormula("\n=cmd"), "'\n=cmd");
  assert.equal(neutralizeCsvFormula(" \n\t=cmd"), "' \n\t=cmd");
  assert.equal(neutralizeCsvFormula("normal"), "normal");
  assert.equal(neutralizeCsvFormula(" normal "), " normal ");
  assert.equal(neutralizeCsvFormula("\nnormal"), "\nnormal");
  assert.equal(escapeCsvCell("  =SUM(A1)"), "'  =SUM(A1)");

  const csv = serializeCsv([
    ["firstName", "lastName", "phone", "active"],
    ["=HYPERLINK(\"http://evil\")", 'Pérez, "Q"', "+34600111222", true],
    ["Linea\nDos", "-2", "@cmd", false],
  ]);
  assert.ok(csv.startsWith(CSV_UTF8_BOM));
  const body = csv.slice(1);
  assert.ok(body.endsWith("\r\n"));
  const lines = body.split("\r\n");
  assert.equal(lines[0], "firstName,lastName,phone,active");
  assert.equal(
    lines[1],
    `"'=HYPERLINK(""http://evil"")","Pérez, ""Q""",'+34600111222,true`,
  );
  assert.ok(body.includes('"Linea\nDos"'));
  // La fórmula neutralizada no empieza por = en el CSV resultante.
  const reparsed = parseCsv(csv);
  assert.equal(reparsed.rows[0].cells[0], "'=HYPERLINK(\"http://evil\")");
  assert.equal(reparsed.rows[0].cells[2], "'+34600111222");
  assert.equal(reparsed.rows[1].cells[1], "'-2");
  assert.equal(escapeCsvCell("  espacio  "), '"  espacio  "');
});

test("hash CSV: HMAC-SHA256 con secreto y fail-closed en producción sin BETTER_AUTH_SECRET", () => {
  const env = process.env as Record<string, string | undefined>;
  const previousNodeEnv = env.NODE_ENV;
  const previousVercelEnv = env.VERCEL_ENV;
  const previousSecret = env.BETTER_AUTH_SECRET;
  try {
    env.NODE_ENV = "test";
    delete env.VERCEL_ENV;
    env.BETTER_AUTH_SECRET = "secret-csv-unit";
    const hash = hashCustomerCsvFileContent("firstName,lastName,phone\nAna,Uno,+34600111222");
    assert.match(hash, /^[0-9a-f]{64}$/);
    assert.equal(
      hash,
      hashCustomerCsvFileContent("firstName,lastName,phone\nAna,Uno,+34600111222"),
    );

    delete env.BETTER_AUTH_SECRET;
    assert.match(
      hashCustomerCsvFileContent("dev-fallback"),
      /^[0-9a-f]{64}$/,
    );

    env.NODE_ENV = "production";
    assert.throws(
      () => hashCustomerCsvFileContent("produccion"),
      (error: unknown) =>
        error instanceof CustomerCsvError && error.code === "server_misconfigured",
    );

    env.NODE_ENV = "test";
    env.VERCEL_ENV = "production";
    assert.throws(
      () => hashCustomerCsvFileContent("vercel-produccion"),
      (error: unknown) =>
        error instanceof CustomerCsvError && error.code === "server_misconfigured",
    );
  } finally {
    if (previousNodeEnv === undefined) delete env.NODE_ENV;
    else env.NODE_ENV = previousNodeEnv;
    if (previousVercelEnv === undefined) delete env.VERCEL_ENV;
    else env.VERCEL_ENV = previousVercelEnv;
    if (previousSecret === undefined) delete env.BETTER_AUTH_SECRET;
    else env.BETTER_AUTH_SECRET = previousSecret;
  }
});

test("sanitizeCsvFilename: elimina rutas, control, comillas y fuerza .csv", () => {
  assert.equal(sanitizeCsvFilename("../../clientes\r\nX.csv"), "clientes-X.csv");
  assert.equal(sanitizeCsvFilename('mi "archivo".csv'), "mi-archivo-.csv");
  assert.equal(sanitizeCsvFilename("exportación"), "exportaci-n.csv");
  assert.equal(sanitizeCsvFilename(null), "exportacion.csv");
});
