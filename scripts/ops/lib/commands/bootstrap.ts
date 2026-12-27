import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "@prisma/client";

import {
  createOwner,
  hasOwner,
  OwnerAlreadyExistsError,
  parseOwnerCredentials,
} from "../../../lib/owner";
import { parseBootstrapArgs } from "../args";
import {
  checkDatabaseConnection,
  checkMediaStorage,
  checkMigrations,
  checkOwner,
  checkTemplate,
  ensureBtreeGist,
  runMigrationVerification,
} from "../checks";
import type { CommandResult } from "../command";
import {
  checkNodeVersion,
  findPlaceholderSecrets,
  resolveEmailConfigReport,
  resolveSchedulerConfigReport,
  storageConfigReport,
  validateAuthSecret,
  validateDatabaseEnv,
  validateOpsHealthToken,
  validateTemplateEnv,
  type EnvIssue,
  type EnvRecord,
} from "../env";
import { readAppMeta } from "../meta";
import { withPgClient } from "../pg";
import { runPrismaMigrateDeploy, tailText } from "../process";
import { sanitizeError } from "../report";

export interface BootstrapOptions {
  env?: EnvRecord;
  argv?: readonly string[];
  cwd?: string;
}

export async function runBootstrap(
  options: BootstrapOptions = {},
): Promise<CommandResult<Record<string, unknown>>> {
  const env = options.env ?? process.env;
  const cwd = options.cwd ?? process.cwd();
  parseBootstrapArgs(options.argv ?? []);
  const startedAt = new Date().toISOString();
  const meta = readAppMeta(cwd);
  const errors: string[] = [];
  const warnings: string[] = [];
  const actions: string[] = [];

  const node = checkNodeVersion();
  const dbEnv = validateDatabaseEnv(env);
  const authSecret = validateAuthSecret(env);
  const templateEnv = validateTemplateEnv(env);
  const email = resolveEmailConfigReport(env);
  const scheduler = resolveSchedulerConfigReport(env);
  const placeholders = findPlaceholderSecrets(env);
  const healthToken = validateOpsHealthToken(env);

  const recordIssues = (issues: EnvIssue[]) => {
    for (const issue of issues) {
      if (issue.severity === "error") errors.push(issue.code);
      else warnings.push(issue.code);
    }
  };
  if (!node.ok) errors.push("node_version_unsupported");
  if (placeholders.length > 0) errors.push("env_placeholder_secret");
  recordIssues(dbEnv.errors);
  recordIssues(dbEnv.warnings);
  recordIssues(authSecret.issues);
  recordIssues(templateEnv.issues);
  recordIssues(email.issues);
  recordIssues(scheduler.issues);
  recordIssues(healthToken.issues);

  const report: Record<string, unknown> = {
    ok: false,
    command: "ops:bootstrap",
    startedAt,
    version: {
      app: meta.appVersion,
      node: process.versions.node,
      dashild: meta.dashild?.stackVersion ?? null,
    },
    checks: {
      node,
      databaseEnv: {
        ok: dbEnv.ok,
        hasDatabaseUrl: Boolean(dbEnv.databaseUrl),
        hasDirectUrl: Boolean(env.DIRECT_URL?.trim()),
        errors: dbEnv.errors,
        warnings: dbEnv.warnings,
      },
      authSecret,
      templateEnv,
      email,
      scheduler,
      healthcheckToken: healthToken,
      placeholders: {
        ok: placeholders.length === 0,
        keys: placeholders.map((finding) => finding.key),
      },
      storage: storageConfigReport(),
    },
    actions,
    warnings,
    errors,
  };

  const finish = (): CommandResult<Record<string, unknown>> => {
    const uniqueErrors = [...new Set(errors)];
    const uniqueWarnings = [...new Set(warnings)];
    const ok = uniqueErrors.length === 0;
    report.ok = ok;
    report.errors = uniqueErrors;
    report.warnings = uniqueWarnings;
    report.finishedAt = new Date().toISOString();
    return { report, exitCode: ok ? 0 : 1 };
  };

  if (
    !node.ok ||
    !dbEnv.ok ||
    !authSecret.ok ||
    !dbEnv.databaseUrl ||
    !dbEnv.directUrl ||
    placeholders.length > 0
  ) {
    return finish();
  }

  const databaseUrl = dbEnv.databaseUrl;
  const directUrl = dbEnv.directUrl;

  try {
    await withPgClient(directUrl, async (client) => {
      const connection = await checkDatabaseConnection(client);
      report.database = connection;
      if (!connection.ok) {
        errors.push("database_connect_failed");
        return;
      }

      const extension = await ensureBtreeGist(client);
      if (extension.created) actions.push("btree_gist_created");
      report.btreeGist = extension;
      if (!extension.ok) {
        errors.push("btree_gist_missing");
        return;
      }

      const before = await checkMigrations(client, cwd);
      report.migrationsBefore = {
        ok: before.ok,
        localCount: before.localCount,
        appliedCount: before.appliedCount,
        pending: before.pending,
      };
      const deploy = runPrismaMigrateDeploy({
        cwd,
        env,
        databaseUrl,
        directUrl,
      });
      report.migrations = {
        ok: deploy.ok,
        applied: deploy.ok ? before.pending : [],
        durationMs: deploy.durationMs,
        ...(deploy.ok
          ? {}
          : {
              exitCode: deploy.status,
              error: sanitizeError(
                tailText(deploy.stderr || deploy.stdout || deploy.error || "prisma migrate deploy falló"),
                env,
              ),
            }),
      };
      if (!deploy.ok) {
        errors.push("migrations_failed");
        return;
      }
      if (before.pending.length > 0) actions.push("migrations_applied");

      const verification = await runMigrationVerification(client);
      report.verification = verification;
      if (!verification.ok) errors.push("db_verify_failed");

      const ownerCheck = await checkOwner(client);
      if (!ownerCheck.ok) {
        report.owner = { status: "error" };
        errors.push("owner_check_failed");
      } else if (ownerCheck.exists) {
        report.owner = { status: "exists" };
      } else {
        const parsed = parseOwnerCredentials(env);
        if (!parsed.ok) {
          report.owner = {
            status: "missing_credentials",
            missing: parsed.missing,
            instruction: parsed.message,
          };
          warnings.push("owner_missing_credentials");
        } else {
          const prisma = new PrismaClient({
            adapter: new PrismaPg({
              connectionString: databaseUrl,
              max: 2,
              connectionTimeoutMillis: 10_000,
            }),
          });
          try {
            await createOwner(prisma, parsed.credentials);
            report.owner = { status: "created" };
            actions.push("owner_created");
          } catch (error) {
            if (
              error instanceof OwnerAlreadyExistsError ||
              (await hasOwner(prisma).catch(() => false))
            ) {
              report.owner = { status: "exists" };
            } else {
              report.owner = { status: "error" };
              errors.push("owner_create_failed");
            }
          } finally {
            await prisma.$disconnect().catch(() => undefined);
          }
        }
      }

      const template = await checkTemplate(client);
      const envSlug = templateEnv.slug;
      const envMatch =
        template.configured && envSlug
          ? template.slug === envSlug
          : null;
      report.template = {
        ...template,
        envTemplateSlug: envSlug,
        envMatch,
      };
      if (!template.ok) errors.push("template_check_failed");
      else if (!template.configured) warnings.push("template_not_configured");
      else if (!template.valid) errors.push("template_slug_invalid");
      if (envMatch === false) warnings.push("template_env_mismatch");

      const storage = await checkMediaStorage(client);
      report.storage = storage;
      if (!storage.ok) errors.push("media_storage_missing");
    });
  } catch (error) {
    report.databaseConnection = {
      ok: false,
      error: sanitizeError(error, env),
    };
    errors.push("database_connect_failed");
  }

  return finish();
}
