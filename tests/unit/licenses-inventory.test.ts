import assert from "node:assert/strict";
import test from "node:test";

import {
  classifyLicense,
  computeScopes,
  exitCodeForReport,
  normalizeLicense,
  parseLockfile,
  parseLockfileSnapshots,
  parseSnapshotKey,
  renderInventoryMarkdown,
  renderThirdPartyNotices,
  resolveDependencyKey,
  selectLockfileDocument,
  UNKNOWN_LICENSE,
  type InventoryReport,
} from "../../scripts/lib/licenses-inventory";

const TWO_DOC_LOCKFILE = `---
lockfileVersion: '9.0'

importers:

  .:
    configDependencies: {}
    packageManagerDependencies:
      pnpm:
        specifier: 12.29.0
        version: 12.29.0

packages:

  pnpm@12.29.0:
    resolution: {integrity: sha512-aaa}

snapshots:

  pnpm@12.29.0: {}

---
lockfileVersion: '9.0'

importers:

  .:
    dependencies:
      '@scope/app':
        specifier: 1.0.0
        version: 1.0.0(peer@2.0.0)
      only-runtime:
        specifier: ^2.0.0
        version: 2.1.0
    devDependencies:
      dev-tool:
        specifier: ^1.0.0
        version: 1.0.0

packages:

  '@scope/app@1.0.0':
    resolution: {integrity: sha512-bbb}

  only-runtime@2.1.0:
    resolution: {integrity: sha512-ccc}

  dev-tool@1.0.0:
    resolution: {integrity: sha512-ddd}

  shared@3.0.0:
    resolution: {integrity: sha512-eee}

  peer@2.0.0:
    resolution: {integrity: sha512-fff}

  runtime-transitive@0.5.0:
    resolution: {integrity: sha512-ggg}

  dev-transitive@0.5.0:
    resolution: {integrity: sha512-hhh}

snapshots:

  '@scope/app@1.0.0(peer@2.0.0)':
    dependencies:
      runtime-transitive: 0.5.0
      shared: 3.0.0
    optionalDependencies:
      peer: 2.0.0

  only-runtime@2.1.0:
    dependencies:
      shared: 3.0.0

  dev-tool@1.0.0:
    dependencies:
      dev-transitive: 0.5.0
      shared: 3.0.0

  shared@3.0.0: {}

  peer@2.0.0: {}

  runtime-transitive@0.5.0: {}

  dev-transitive@0.5.0: {}
`;

test("selecciona el documento principal del lockfile y no el bloque de pnpm", () => {
  const doc = selectLockfileDocument(TWO_DOC_LOCKFILE);
  assert.match(doc, /@scope\/app/);
  assert.doesNotMatch(doc, /pnpm@12\.29\.0/);
});

test("parsea importer y snapshots con sufijos de peers", () => {
  const doc = selectLockfileDocument(TWO_DOC_LOCKFILE);
  const graph = parseLockfile(TWO_DOC_LOCKFILE);

  assert.deepEqual(graph.direct.runtime, {
    "@scope/app": "1.0.0(peer@2.0.0)",
    "only-runtime": "2.1.0",
  });
  assert.deepEqual(graph.direct.dev, { "dev-tool": "1.0.0" });

  const snapshots = parseLockfileSnapshots(doc);
  assert.deepEqual(snapshots["@scope/app@1.0.0(peer@2.0.0)"], {
    dependencies: ["runtime-transitive@0.5.0", "shared@3.0.0"],
    optionalDependencies: ["peer@2.0.0"],
  });
  assert.equal(resolveDependencyKey(snapshots, "@scope/app", "1.0.0(peer@2.0.0)"), "@scope/app@1.0.0(peer@2.0.0)");
  assert.equal(resolveDependencyKey(snapshots, "@scope/app", "1.0.0"), "@scope/app@1.0.0(peer@2.0.0)");
  assert.equal(resolveDependencyKey(snapshots, "@scope/app", "9.9.9"), null);
});

test("separa runtime y desarrollo y permite filtrar peers opcionales", () => {
  const graph = parseLockfile(TWO_DOC_LOCKFILE);
  const scopes = computeScopes(graph);

  assert.deepEqual(
    [...scopes.runtime].sort(),
    [
      "@scope/app@1.0.0(peer@2.0.0)",
      "only-runtime@2.1.0",
      "peer@2.0.0",
      "runtime-transitive@0.5.0",
      "shared@3.0.0",
    ],
  );
  assert.deepEqual(
    [...scopes.dev].sort(),
    ["dev-tool@1.0.0", "dev-transitive@0.5.0"],
  );
  assert.deepEqual(scopes.unresolved, []);

  const filtered = computeScopes(graph, {
    follow: (_parent, dependency) => !dependency.startsWith("peer@"),
  });
  assert.equal(filtered.runtime.has("peer@2.0.0"), false);
  assert.equal(filtered.runtime.has("runtime-transitive@0.5.0"), true);
});

test("parseSnapshotKey admite nombres con scope y sufijos de peers", () => {
  assert.deepEqual(parseSnapshotKey("@scope/app@1.0.0(peer@2.0.0)"), {
    name: "@scope/app",
    version: "1.0.0",
  });
  assert.deepEqual(parseSnapshotKey("next@16.5.2(@babel/core@7.29.20)"), {
    name: "next",
    version: "16.5.2",
  });
  assert.equal(parseSnapshotKey("sin-version"), null);
});

test("normaliza y clasifica licencias permisivas, pocas copyleft y bloqueadas", () => {
  for (const license of [
    "MIT",
    "ISC",
    "Apache-2.0",
    "BSD-2-Clause",
    "BSD-3-Clause",
    "MIT-0",
    "BlueOak-1.0.0",
    "Unlicense",
    "CC0-1.0",
    "Python-2.0",
    "(MIT OR CC0-1.0)",
    "Apache-2.0 AND MIT",
    "MIT and ISC",
    "MIT AND ISC AND BSD-3-Clause",
  ]) {
    assert.equal(classifyLicense(license).status, "permissive", license);
  }

  for (const license of [
    "LGPL-3.0-or-later",
    "MPL-2.0",
    "EPL-2.0",
    "CC-BY-4.0",
  ]) {
    assert.equal(classifyLicense(license).status, "review", license);
  }

  for (const license of [
    "GPL-3.0-only",
    "GPL-2.0-or-later",
    "AGPL-3.0-or-later",
    "SSPL-1.0",
    "UNLICENSED",
    "BUSL-1.1",
    "MIT WITH Commons Clause",
  ]) {
    assert.equal(classifyLicense(license).status, "blocked", license);
  }

  assert.equal(normalizeLicense(undefined), UNKNOWN_LICENSE);
  assert.equal(normalizeLicense(null), UNKNOWN_LICENSE);
  assert.equal(normalizeLicense(""), UNKNOWN_LICENSE);
  assert.equal(normalizeLicense([{ type: "MIT" }]), "MIT");
  assert.equal(classifyLicense(UNKNOWN_LICENSE).status, "unknown");
});

test("códigos de salida: 0 permisivo, 1 review, 2 bloqueante/desconocido", () => {
  const base: InventoryReport = {
    schemaVersion: 1,
    generatedAt: "2026-12-27T00:00:00.000Z",
    command: "pnpm exec tsx scripts/licenses-inventory.ts",
    lockfile: "pnpm-lock.yaml",
    summary: {
      total: 0,
      runtime: 0,
      development: 0,
      directRuntime: 0,
      directDev: 0,
      byStatus: { permissive: 0, review: 0, blocked: 0, unknown: 0 },
      runtimeByStatus: { permissive: 0, review: 0, blocked: 0, unknown: 0 },
      developmentByStatus: { permissive: 0, review: 0, blocked: 0, unknown: 0 },
      byLicense: {},
      runtimeByLicense: {},
      developmentByLicense: {},
    },
    findings: [],
    packages: [],
    missingMetadata: [],
  };

  assert.equal(exitCodeForReport(base), 0);
  assert.equal(
    exitCodeForReport({
      ...base,
      findings: [
        {
          name: "x",
          version: "1.0.0",
          license: "LGPL-3.0-or-later",
          status: "review",
          scope: "runtime",
          role: "transitive-runtime",
          reason: "revisar",
        },
      ],
    }),
    1,
  );
  assert.equal(
    exitCodeForReport({
      ...base,
      findings: [
        {
          name: "y",
          version: "1.0.0",
          license: "UNKNOWN/REVISAR",
          status: "unknown",
          scope: "runtime",
          role: "transitive-runtime",
          reason: "sin licencia",
        },
      ],
    }),
    2,
  );
});

test("los informes renderizan hallazgos y textos pendientes sin declarar cumplimiento", () => {
  const report: InventoryReport = {
    schemaVersion: 1,
    generatedAt: "2026-12-27T00:00:00.000Z",
    command: "pnpm exec tsx scripts/licenses-inventory.ts",
    lockfile: "pnpm-lock.yaml",
    summary: {
      total: 1,
      runtime: 1,
      development: 0,
      directRuntime: 1,
      directDev: 0,
      byStatus: { permissive: 0, review: 1, blocked: 0, unknown: 0 },
      runtimeByStatus: { permissive: 0, review: 1, blocked: 0, unknown: 0 },
      developmentByStatus: { permissive: 0, review: 0, blocked: 0, unknown: 0 },
      byLicense: { "LGPL-3.0-or-later": 1 },
      runtimeByLicense: { "LGPL-3.0-or-later": 1 },
      developmentByLicense: {},
    },
    findings: [
      {
        name: "lib-test",
        version: "1.0.0",
        license: "LGPL-3.0-or-later",
        status: "review",
        scope: "runtime",
        role: "direct-runtime",
        reason: "revisar",
      },
    ],
    packages: [
      {
        name: "lib-test",
        version: "1.0.0",
        license: "LGPL-3.0-or-later",
        status: "review",
        statusReason: "revisar",
        scope: "runtime",
        role: "direct-runtime",
        direct: true,
        licenseFile: true,
        snapshotKey: "lib-test@1.0.0",
      },
    ],
    missingMetadata: [],
  };

  const markdown = renderInventoryMarkdown(report);
  assert.match(markdown, /Hallazgos que requieren revisión/);
  assert.match(markdown, /lib-test/);
  assert.match(markdown, /Códigos de salida/);

  const notices = renderThirdPartyNotices(report);
  assert.match(notices, /BORRADOR/);
  assert.match(notices, /Textos completos pendientes/);
  assert.match(notices, /MIT License/);
  assert.match(notices, /SIL Open Font License 1\.1/);
  assert.match(notices, /LGPL-3\.0-or-later/);
  assert.match(notices, /Unsplash/);
});
