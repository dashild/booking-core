import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";

import {
  buildInventory,
  exitCodeForReport,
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
  const checkOnly = args.includes("--check");

  const report = buildInventory(rootDir);
  const exitCode = exitCodeForReport(report);

  if (!checkOnly) {
    write(jsonPath, `${JSON.stringify(report, null, 2)}\n`);
    write(markdownPath, `${renderInventoryMarkdown(report)}\n`);
    write(noticesPath, `${renderThirdPartyNotices(report)}\n`);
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
  } else {
    console.log("Modo --check: no se escriben archivos.");
  }
  console.log(
    `Código de salida: ${exitCode} (0=ok, 1=requiere revisión, 2=bloqueante/desconocida)`,
  );
  process.exitCode = exitCode;
}

main();
