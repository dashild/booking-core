import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

import {
  buildInventory,
  exitCodeForReport,
  loadLicenseDocuments,
  renderFontNotices,
  renderInventoryMarkdown,
  renderThirdPartyNotices,
} from "./lib/licenses-inventory";

function argValue(args: string[], flag: string): string | undefined {
  const index = args.indexOf(flag);
  if (index >= 0 && index + 1 < args.length) return args[index + 1];
  const prefixed = args.find((arg) => arg.startsWith(`${flag}=`));
  return prefixed ? prefixed.slice(flag.length + 1) : undefined;
}

function write(path: string, content: string): void {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content, "utf8");
}

function resolveGeneratedAt(rootDir: string, args: string[]): string {
  const explicit =
    argValue(args, "--generated-at") ?? process.env.LICENSES_INVENTORY_GENERATED_AT;
  if (explicit) return explicit;
  const epoch = process.env.SOURCE_DATE_EPOCH;
  if (epoch && /^\d+$/.test(epoch)) {
    return new Date(Number(epoch) * 1000).toISOString();
  }
  try {
    const gitDate = execFileSync("git", ["log", "-1", "--format=%cI"], {
      cwd: rootDir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
    if (gitDate) return gitDate;
  } catch {
    // Sin git disponible: fecha fija determinista.
  }
  return "1970-01-01T00:00:00.000Z";
}

function main(): void {
  const args = process.argv.slice(2);
  const rootDir = resolve(argValue(args, "--root") ?? process.cwd());
  const jsonPath = resolve(rootDir, argValue(args, "--json") ?? "docs/licenses-inventory.json");
  const markdownPath = resolve(
    rootDir,
    argValue(args, "--markdown") ?? "docs/licenses-inventory.md",
  );
  const noticesPath = resolve(
    rootDir,
    argValue(args, "--notices") ?? "THIRD_PARTY_NOTICES.md",
  );
  const fontNoticesPath = resolve(
    rootDir,
    argValue(args, "--font-notices") ?? "licenses/FONT-NOTICES.md",
  );
  const checkOnly = args.includes("--check");

  const report = buildInventory(rootDir, {
    generatedAt: resolveGeneratedAt(rootDir, args),
  });
  const licenseDocuments = loadLicenseDocuments(rootDir);
  const exitCode = exitCodeForReport(report);

  if (!checkOnly) {
    write(jsonPath, `${JSON.stringify(report, null, 2)}\n`);
    write(markdownPath, `${renderInventoryMarkdown(report)}\n`);
    write(
      noticesPath,
      `${renderThirdPartyNotices(report, { licenseDocuments })}\n`,
    );
    write(fontNoticesPath, `${renderFontNotices()}\n`);
  }

  const summary = report.summary;
  console.log(
    `Inventario de licencias: ${summary.total} paquetes (${summary.runtime} runtime / ${summary.development} desarrollo)`,
  );
  console.log(
    `Runtime: ${summary.runtimeByStatus.permissive} permisivas, ${summary.runtimeByStatus.review} review, ${summary.runtimeByStatus.blocked} blocked, ${summary.runtimeByStatus.unknown} unknown`,
  );
  console.log(
    `Desarrollo: ${summary.developmentByStatus.permissive} permisivas, ${summary.developmentByStatus.review} review, ${summary.developmentByStatus.blocked} blocked, ${summary.developmentByStatus.unknown} unknown`,
  );
  for (const finding of report.findings) {
    console.log(
      `[${finding.status}] ${finding.name}@${finding.version} (${finding.scope}) ${finding.license} — ${finding.reason}`,
    );
  }
  if (report.missingMetadata.length > 0) {
    console.log(
      `Entradas del lockfile sin metadatos instalados (opcionales de otras plataformas): ${report.missingMetadata.length}`,
    );
  }
  if (!checkOnly) {
    console.log(`Escrito: ${jsonPath}`);
    console.log(`Escrito: ${markdownPath}`);
    console.log(`Escrito: ${noticesPath}`);
    console.log(`Escrito: ${fontNoticesPath}`);
  } else {
    console.log("Modo --check: no se escriben archivos.");
  }
  console.log(
    `Código de salida: ${exitCode} (0=ok, 1=requiere revisión, 2=bloqueante/desconocida)`,
  );
  process.exitCode = exitCode;
}

main();
