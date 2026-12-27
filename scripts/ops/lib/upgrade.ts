export interface UpgradePlanStep {
  id: "backup" | "migrate" | "build" | "smoke";
  description: string;
  skipped: boolean;
}

export function buildUpgradePlan(input: {
  skipBuild: boolean;
}): UpgradePlanStep[] {
  return [
    {
      id: "backup",
      description:
        "Backup lógico obligatorio (pg_dump --format=custom) verificado con pg_restore --list.",
      skipped: false,
    },
    {
      id: "migrate",
      description:
        "Aplicar migraciones pendientes con prisma migrate deploy (expand/contract).",
      skipped: false,
    },
    {
      id: "build",
      description:
        "Compilar la aplicación con pnpm build antes del smoke (omitido con --skip-build).",
      skipped: input.skipBuild,
    },
    {
      id: "smoke",
      description:
        "Smoke básico: verificación de integridad de BD y HTTP a / y /reservar si se indica URL.",
      skipped: false,
    },
  ];
}

export interface RollbackInstructionInput {
  backupPath: string | null;
  reason: string;
  failedStep: string;
  previousVersion?: string | null;
  changesApplied: boolean;
}

export function buildRollbackInstructions(
  input: RollbackInstructionInput,
): string[] {
  if (!input.changesApplied) {
    return [
      `No se aplicaron cambios en la base ni en la aplicación (paso fallido: ${input.failedStep}).`,
      "Revisa el error, corrige el entorno o el backup y vuelve a ejecutar pnpm ops:upgrade --dry-run antes de reintentar.",
    ];
  }
  const previous = input.previousVersion?.trim() || "<tag-o-commit-anterior>";
  const backup = input.backupPath || "<ruta-del-backup>";
  return [
    "No ejecutes más migraciones ni abras tráfico nuevo hasta completar el rollback.",
    `Motivo del fallo (paso ${input.failedStep}): ${input.reason}`,
    `Conserva el backup lógico previo: ${backup}. Fue creado y verificado con pg_restore --list, pero este comando no ha probado una restauración real.`,
    "Para restaurar en una base aislada de validación: define RESTORE_DATABASE_URL y ejecuta `pnpm ops:restore --file \"" +
      backup +
      "\" --create-db --yes --confirm <nombre-base-destino>`. Sin --yes y confirmación exacta el restore se rechaza.",
    "Para una ventana de mantenimiento autorizada sobre la base activa, añade `--replace-active` tras confirmar el destino (nunca lo ejecutes a ciegas sobre producción).",
    `Despliega la versión anterior de la aplicación (${previous}) sin tocar .env ni el volumen de backups: git checkout ${previous} && pnpm install --frozen-lockfile && pnpm build, o vuelve al despliegue/release anterior en Netlify/Docker.`,
    "Repite `pnpm ops:doctor` y el smoke de /, /reservar y /api/health antes de reabrir tráfico.",
    "Si la migración aplicada era compatible (expand) puedes valorar una migración compensatoria; restaurar el backup pierde las escrituras posteriores a su creación.",
  ];
}
