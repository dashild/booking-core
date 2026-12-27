import { parseDoctorArgs } from "../args";
import {
  checkBtreeGist,
  checkDatabaseConnection,
  checkMediaStorage,
  checkMigrations,
  checkOutbox,
  checkOwner,
  checkTemplate,
} from "../checks";
import type { CommandResult } from "../command";
import {
  checkNodeVersion,
  findPlaceholderSecrets,
  resolveEmailConfigReport,
  resolveRetentionMode,
  resolveSchedulerConfigReport,
  storageConfigReport,
  validateAuthSecret,
  validateAuthUrl,
  validateDatabaseEnv,
  validateOpsHealthToken,
  validateTemplateEnv,
  type EnvRecord,
} from "../env";
import { readAppMeta } from "../meta";
import { pgErrorCode, withPgClient } from "../pg";
import { renderChecksHuman, summarizeChecks, type OpsCheck } from "../status";

export interface DoctorOptions {
  env?: EnvRecord;
  argv?: readonly string[];
  cwd?: string;
}

export async function runDoctorCommand(
  options: DoctorOptions = {},
): Promise<CommandResult<Record<string, unknown>>> {
  const env = options.env ?? process.env;
  const cwd = options.cwd ?? process.cwd();
  const args = parseDoctorArgs(options.argv ?? []);
  const format = args.values.get("format");
  const human = args.flags.has("human") || format === "human";

  const meta = readAppMeta(cwd);
  const checks: OpsCheck[] = [];
  const add = (
    id: string,
    status: OpsCheck["status"],
    message: string,
    details?: Record<string, unknown>,
  ) => {
    checks.push({ id, status, message, ...(details ? { details } : {}) });
  };

  const node = checkNodeVersion();
  add(
    "node",
    node.ok ? "ok" : "error",
    node.ok
      ? `Node ${node.version} (requiere ${node.required}).`
      : `Node ${node.version} no cumple ${node.required}.`,
    { version: node.version, required: node.required },
  );

  const dbEnv = validateDatabaseEnv(env);
  add(
    "env_database",
    dbEnv.ok ? "ok" : "error",
    dbEnv.ok
      ? dbEnv.warnings.some((issue) => issue.code === "direct_url_missing")
        ? "DATABASE_URL válido; DIRECT_URL ausente (se usa DATABASE_URL)."
        : "DATABASE_URL y DIRECT_URL válidos."
      : dbEnv.errors.map((issue) => issue.message).join(" "),
    {
      hasDatabaseUrl: Boolean(dbEnv.databaseUrl),
      hasDirectUrl: Boolean(env.DIRECT_URL?.trim()),
      issues: [...dbEnv.errors, ...dbEnv.warnings],
    },
  );

  const authSecret = validateAuthSecret(env);
  add(
    "env_better_auth_secret",
    authSecret.ok ? "ok" : "error",
    authSecret.ok
      ? "BETTER_AUTH_SECRET definido con longitud suficiente."
      : authSecret.issues.map((issue) => issue.message).join(" "),
    { issues: authSecret.issues },
  );

  const authUrl = validateAuthUrl(env);
  const authUrlErrors = authUrl.issues.filter((issue) => issue.severity === "error");
  const authUrlWarnings = authUrl.issues.filter(
    (issue) => issue.severity === "warning",
  );
  add(
    "env_better_auth_url",
    authUrlErrors.length > 0
      ? "error"
      : authUrlWarnings.length > 0
        ? "warning"
        : "ok",
    authUrl.ok
      ? authUrlWarnings.length > 0
        ? authUrlWarnings.map((issue) => issue.message).join(" ")
        : "BETTER_AUTH_URL válido."
      : authUrl.issues.map((issue) => issue.message).join(" "),
    { issues: authUrl.issues },
  );

  const placeholders = findPlaceholderSecrets(env);
  add(
    "env_placeholders",
    placeholders.length > 0 ? "error" : "ok",
    placeholders.length > 0
      ? `Placeholders sin sustituir en: ${placeholders.map((finding) => finding.key).join(", ")}.`
      : "Sin placeholders conocidos en variables sensibles.",
    { keys: placeholders.map((finding) => finding.key) },
  );

  const healthToken = validateOpsHealthToken(env);
  const healthTokenErrors = healthToken.issues.filter(
    (issue) => issue.severity === "error",
  );
  const healthTokenWarnings = healthToken.issues.filter(
    (issue) => issue.severity === "warning",
  );
  add(
    "healthcheck_token",
    healthTokenErrors.length > 0
      ? "error"
      : healthTokenWarnings.length > 0
        ? "warning"
        : "ok",
    healthToken.issues.length > 0
      ? healthToken.issues.map((issue) => issue.message).join(" ")
      : "OPS_HEALTH_TOKEN configurado con longitud suficiente.",
    {
      configured: healthToken.configured,
      issues: healthToken.issues,
    },
  );

  const templateEnv = validateTemplateEnv(env);
  add(
    "template_env",
    templateEnv.issues.some((issue) => issue.severity === "error")
      ? "error"
      : "ok",
    templateEnv.slug
      ? templateEnv.issues.length > 0
        ? templateEnv.issues.map((issue) => issue.message).join(" ")
        : "TEMPLATE_SLUG válido."
      : "TEMPLATE_SLUG no definido; se valida BusinessSettings.templateSlug.",
    { slug: templateEnv.slug, issues: templateEnv.issues },
  );

  const email = resolveEmailConfigReport(env);
  const emailHasError = email.issues.some((issue) => issue.severity === "error");
  add(
    "email",
    emailHasError ? "error" : email.configured ? "ok" : "warning",
    `Proveedor: ${email.provider}; configurado: ${email.configured ? "sí" : "no"}.`,
    {
      provider: email.provider,
      configured: email.configured,
      fromConfigured: email.fromConfigured,
      issues: email.issues,
    },
  );

  const scheduler = resolveSchedulerConfigReport(env);
  const schedulerHasError = scheduler.issues.some(
    (issue) => issue.severity === "error",
  );
  const schedulerHasWarning = scheduler.issues.some(
    (issue) => issue.severity === "warning",
  );
  add(
    "scheduler",
    schedulerHasError ? "error" : schedulerHasWarning ? "warning" : "ok",
    `Modo: ${scheduler.mode}${scheduler.defaulted ? " (por defecto)" : ""}; secreto: ${
      scheduler.secretConfigured ? "configurado" : "no configurado"
    }; retención: ${resolveRetentionMode(env)}.`,
    {
      mode: scheduler.mode,
      defaulted: scheduler.defaulted,
      secretConfigured: scheduler.secretConfigured,
      retentionMode: resolveRetentionMode(env),
      issues: scheduler.issues,
    },
  );

  const storage = storageConfigReport();
  add(
    "storage_config",
    "ok",
    "Almacén 1.0: MediaAsset en PostgreSQL (sin filesystem local persistente).",
    { driver: storage.driver, localFilesystemRequired: false },
  );

  if (!dbEnv.databaseUrl) {
    add("database", "error", "No se puede comprobar: DATABASE_URL ausente o inválido.");
    for (const id of [
      "btree_gist",
      "migrations",
      "owner",
      "storage",
      "template",
      "outbox",
    ]) {
      add(id, "skipped", "Omitido por falta de conexión a PostgreSQL.");
    }
  } else {
    const connectionUrl = dbEnv.directUrl ?? dbEnv.databaseUrl;
    try {
      await withPgClient(connectionUrl, async (client) => {
        const connection = await checkDatabaseConnection(client);
        add(
          "database",
          connection.ok ? "ok" : "error",
          connection.ok
            ? `Conectado a PostgreSQL ${connection.serverVersion ?? "desconocido"}.`
            : "No se pudo consultar PostgreSQL.",
          {
            database: connection.database,
            serverVersion: connection.serverVersion,
            errorCode: connection.errorCode,
          },
        );
        if (!connection.ok) {
          for (const id of [
            "btree_gist",
            "migrations",
            "owner",
            "storage",
            "template",
            "outbox",
          ]) {
            add(id, "skipped", "Omitido: PostgreSQL no disponible.");
          }
          return;
        }

        const btree = await checkBtreeGist(client);
        add(
          "btree_gist",
          btree.ok ? "ok" : "error",
          btree.ok
            ? `Extensión btree_gist instalada (${btree.version ?? "versión desconocida"}).`
            : "Falta la extensión btree_gist.",
          { installed: btree.installed, version: btree.version },
        );

        const migrations = await checkMigrations(client, cwd);
        const migrationStatus: OpsCheck["status"] = !migrations.ok
          ? "error"
          : migrations.pending.length > 0
            ? "warning"
            : "ok";
        add(
          "migrations",
          migrationStatus,
          !migrations.ok
            ? "No se pudo leer _prisma_migrations."
            : migrations.pending.length > 0
              ? `${migrations.pending.length} migración(es) pendiente(s): ${migrations.pending.join(", ")}.`
              : `${migrations.appliedCount}/${migrations.localCount} migraciones aplicadas.`,
          {
            appliedCount: migrations.appliedCount,
            localCount: migrations.localCount,
            pending: migrations.pending,
            latestApplied: migrations.latestApplied,
            latestAppliedAt: migrations.latestAppliedAt,
            errorCode: migrations.errorCode,
          },
        );

        const owner = await checkOwner(client);
        add(
          "owner",
          !owner.ok ? "error" : owner.exists ? "ok" : "warning",
          !owner.ok
            ? "No se pudo comprobar el propietario."
            : owner.exists
              ? "Existe un usuario con rol owner."
              : "No existe usuario owner; ejecuta pnpm ops:bootstrap o pnpm owner:create.",
          { exists: owner.exists, errorCode: owner.errorCode },
        );

        const media = await checkMediaStorage(client, { withCount: true });
        add(
          "storage",
          media.ok ? "ok" : "error",
          media.ok
            ? `MediaAsset en PostgreSQL (${media.assets ?? 0} archivos, ${media.bytes ?? 0} bytes).`
            : "La tabla MediaAsset no existe o no se puede leer.",
          {
            tableExists: media.tableExists,
            assets: media.assets,
            bytes: media.bytes,
            errorCode: media.errorCode,
          },
        );

        const template = await checkTemplate(client);
        const envMatch =
          template.configured && templateEnv.slug
            ? template.slug === templateEnv.slug
            : null;
        const templateStatus: OpsCheck["status"] = !template.ok
          ? "error"
          : !template.configured
            ? "warning"
            : !template.valid
              ? "error"
              : envMatch === false
                ? "warning"
                : "ok";
        add(
          "template",
          templateStatus,
          !template.ok
            ? "No se pudo leer BusinessSettings.templateSlug."
            : !template.configured
              ? "BusinessSettings (id=1) aún no configurado."
              : !template.valid
                ? "BusinessSettings.templateSlug no es un slug válido."
                : envMatch === false
                  ? "TEMPLATE_SLUG no coincide con BusinessSettings.templateSlug."
                  : `Plantilla válida: ${template.slug}.`,
          {
            configured: template.configured,
            slug: template.slug,
            valid: template.valid,
            envTemplateSlug: templateEnv.slug,
            envMatch,
            errorCode: template.errorCode,
          },
        );

        const outbox = await checkOutbox(client);
        const outboxStatus: OpsCheck["status"] = !outbox.ok
          ? "error"
          : outbox.deadLetter > 0
            ? "warning"
            : "ok";
        add(
          "outbox",
          outboxStatus,
          !outbox.ok
            ? "No se pudo consultar NotificationMessage."
            : `Outbox: ${outbox.pending} pendientes, ${outbox.failed} fallidos, ${outbox.deadLetter} en DLQ.`,
          {
            pending: outbox.pending,
            failed: outbox.failed,
            deadLetter: outbox.deadLetter,
            sent: outbox.sent,
            superseded: outbox.superseded,
            errorCode: outbox.errorCode,
          },
        );
      });
    } catch (error) {
      const code = pgErrorCode(error);
      add(
        "database",
        "error",
        "No se pudo conectar a PostgreSQL.",
        { errorCode: code },
      );
      for (const id of [
        "btree_gist",
        "migrations",
        "owner",
        "storage",
        "template",
        "outbox",
      ]) {
        add(id, "skipped", "Omitido: PostgreSQL no disponible.");
      }
    }
  }

  const summary = summarizeChecks(checks);
  const checkedAt = new Date().toISOString();
  const report: Record<string, unknown> = {
    ok: summary.ok,
    command: "ops:doctor",
    checkedAt,
    version: {
      app: meta.appVersion,
      node: process.versions.node,
      dashild: meta.dashild?.stackVersion ?? null,
    },
    checks,
    summary,
  };

  return {
    report,
    exitCode: summary.ok ? 0 : 1,
    ...(human
      ? {
          human: renderChecksHuman(
            `Booking Core doctor — app ${meta.appVersion}`,
            checks,
          ),
        }
      : {}),
  };
}
