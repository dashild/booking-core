import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";

import {
  extractBusinessExportDefaultVersion,
  parseWorkspaceReleaseAgeExclude,
  verifyReleaseConsistency,
} from "../../scripts/verify-release-consistency";

function writeFixture(root: string, overrides: {
  packageVersion?: string;
  exportVersion?: string;
  dashildStackVersion?: string;
  adminVersion?: string;
  workspaceExclude?: string;
  inventoryAppVersion?: string;
  inventoryDashildVersion?: string;
} = {}): void {
  mkdirSync(join(root, "src", "domain"), { recursive: true });
  mkdirSync(join(root, "docs"), { recursive: true });

  const packageVersion = overrides.packageVersion ?? "1.0.0-dev.1";
  const dashildVersion = overrides.dashildStackVersion ?? "0.1.0-alpha.29";
  writeFileSync(
    join(root, "package.json"),
    JSON.stringify(
      {
        name: "fixture",
        version: packageVersion,
        dependencies: {
          "@dashild/admin": overrides.adminVersion ?? dashildVersion,
          "@dashild/core": dashildVersion,
        },
      },
      null,
      2,
    ),
  );
  writeFileSync(
    join(root, "dashild.json"),
    JSON.stringify({ stackVersion: dashildVersion }),
  );
  writeFileSync(
    join(root, "pnpm-workspace.yaml"),
    overrides.workspaceExclude ??
      [
        "minimumReleaseAgeExclude:",
        `  - "@dashild/admin@0.1.0-alpha.17 || ${dashildVersion}"`,
        `  - "@dashild/core@0.1.0-alpha.17 || ${dashildVersion}"`,
        "overrides:",
        '  mysql2: ">=3.27.0"',
        "",
      ].join("\n"),
  );
  writeFileSync(
    join(root, "src", "domain", "business-export-entities.ts"),
    `export const BUSINESS_EXPORT_DEFAULT_VERSION = "${overrides.exportVersion ?? packageVersion}";\n`,
  );
  writeFileSync(
    join(root, "docs", "installations-inventory.example.json"),
    JSON.stringify({
      schemaVersion: 1,
      installations: [
        {
          id: "cliente-ejemplo",
          hosting: {
            appVersion: overrides.inventoryAppVersion ?? packageVersion,
            dashildVersion: overrides.inventoryDashildVersion ?? dashildVersion,
          },
        },
      ],
    }),
  );
}

test("release consistency: extrae versión de export y entradas de pnpm-workspace.yaml", () => {
  assert.equal(
    extractBusinessExportDefaultVersion(
      'export const BUSINESS_EXPORT_DEFAULT_VERSION = "1.0.0-dev.1";',
    ),
    "1.0.0-dev.1",
  );
  assert.equal(
    extractBusinessExportDefaultVersion("export const OTHER = 1;"),
    null,
  );
  const entries = parseWorkspaceReleaseAgeExclude(
    [
      "allowBuilds:",
      "  prisma: true",
      "minimumReleaseAgeExclude:",
      '  - "@dashild/admin@0.1.0-alpha.17 || 0.1.0-alpha.29" # comentario',
      "  - @dashild/core@0.1.0-alpha.29",
      "overrides:",
      '  mysql2: ">=3.27.0"',
      "",
    ].join("\n"),
  );
  assert.deepEqual(entries, [
    {
      packageName: "@dashild/admin",
      versions: ["0.1.0-alpha.17", "0.1.0-alpha.29"],
    },
    {
      packageName: "@dashild/core",
      versions: ["0.1.0-alpha.29"],
    },
  ]);
});

test("release consistency: el repositorio actual es coherente", () => {
  const report = verifyReleaseConsistency(process.cwd());
  assert.deepEqual(report.errors, []);
  assert.equal(report.ok, true);
  assert.ok(report.checks.every((check) => check.ok));
});

test("release consistency: fixture válido pasa y desalineaciones fallan", () => {
  const root = mkdtempSync(join(tmpdir(), "release-consistency-"));
  try {
    writeFixture(root);
    const valid = verifyReleaseConsistency(root);
    assert.deepEqual(valid.errors, []);
    assert.equal(valid.ok, true);

    const cases: Array<{
      name: string;
      overrides: Parameters<typeof writeFixture>[1];
      expectedId: string;
    }> = [
      {
        name: "constante de export desalineada con package.json",
        overrides: { exportVersion: "1.0.0-dev.0" },
        expectedId: "business-export-version",
      },
      {
        name: "versión @dashild/admin desalineada con stackVersion",
        overrides: { adminVersion: "0.1.0-alpha.28" },
        expectedId: "dashild-package-versions",
      },
      {
        name: "versión @dashild ausente de minimumReleaseAgeExclude",
        overrides: {
          workspaceExclude: [
            "minimumReleaseAgeExclude:",
            '  - "@dashild/admin@0.1.0-alpha.17"',
            '  - "@dashild/core@0.1.0-alpha.17"',
            "",
          ].join("\n"),
        },
        expectedId: "workspace-release-age-exclude",
      },
      {
        name: "inventario de ejemplo con dashildVersion obsoleta",
        overrides: { inventoryDashildVersion: "0.1.0-alpha.27" },
        expectedId: "installations-inventory-example",
      },
      {
        name: "inventario de ejemplo con appVersion obsoleta",
        overrides: { inventoryAppVersion: "1.0.0-dev.0" },
        expectedId: "installations-inventory-example",
      },
    ];

    for (const testCase of cases) {
      writeFixture(root, testCase.overrides);
      const report = verifyReleaseConsistency(root);
      assert.equal(report.ok, false, testCase.name);
      const failed = report.checks.filter((check) => !check.ok);
      assert.ok(
        failed.some((check) => check.id === testCase.expectedId),
        `${testCase.name}: se esperaba fallo en ${testCase.expectedId}, fallos: ${failed.map((check) => check.id).join(", ")}`,
      );
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
