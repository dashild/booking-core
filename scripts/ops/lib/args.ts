export class OpsArgError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OpsArgError";
  }
}

export interface OpsArgSpec {
  booleans?: readonly string[];
  strings?: readonly string[];
  allowPositionals?: boolean;
  maxPositionals?: number;
}

export interface ParsedOpsArgs {
  flags: Set<string>;
  values: Map<string, string>;
  positionals: string[];
}

export function parseOpsArgs(
  argv: readonly string[],
  spec: OpsArgSpec,
): ParsedOpsArgs {
  const booleanNames = new Set(spec.booleans ?? []);
  const stringNames = new Set(spec.strings ?? []);
  const flags = new Set<string>();
  const values = new Map<string, string>();
  const positionals: string[] = [];
  let optionsEnded = false;

  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index] ?? "";
    if (!optionsEnded && arg === "--") {
      optionsEnded = true;
      continue;
    }
    if (!optionsEnded && arg.startsWith("--")) {
      const body = arg.slice(2);
      const equalsIndex = body.indexOf("=");
      const name = equalsIndex === -1 ? body : body.slice(0, equalsIndex);
      const inlineValue = equalsIndex === -1 ? null : body.slice(equalsIndex + 1);
      if (!name) throw new OpsArgError("Argumento vacío no válido.");
      if (booleanNames.has(name)) {
        if (inlineValue !== null) {
          throw new OpsArgError(`El flag --${name} no admite valor.`);
        }
        flags.add(name);
        continue;
      }
      if (stringNames.has(name)) {
        if (inlineValue !== null) {
          if (inlineValue.length === 0) {
            throw new OpsArgError(`El argumento --${name} requiere un valor.`);
          }
          values.set(name, inlineValue);
          continue;
        }
        const next = argv[index + 1];
        if (next === undefined || next.startsWith("--")) {
          throw new OpsArgError(`El argumento --${name} requiere un valor.`);
        }
        values.set(name, next);
        index += 1;
        continue;
      }
      throw new OpsArgError(`Argumento no reconocido: --${name}.`);
    }
    if (!optionsEnded && arg.startsWith("-") && arg !== "-") {
      throw new OpsArgError(`Argumento no reconocido: ${arg}.`);
    }
    positionals.push(arg);
  }

  if (!spec.allowPositionals && positionals.length > 0) {
    throw new OpsArgError(`Argumento posicional no esperado: ${positionals[0]}.`);
  }
  if (
    spec.maxPositionals !== undefined &&
    positionals.length > spec.maxPositionals
  ) {
    throw new OpsArgError("Demasiados argumentos posicionales.");
  }

  return { flags, values, positionals };
}

const COMMON_STRINGS = ["ops-env-file"] as const;

export function parseBootstrapArgs(argv: readonly string[]): ParsedOpsArgs {
  return parseOpsArgs(argv, {
    booleans: ["human"],
    strings: [...COMMON_STRINGS, "format"],
  });
}

export function parseDoctorArgs(argv: readonly string[]): ParsedOpsArgs {
  const parsed = parseOpsArgs(argv, {
    booleans: ["human", "json"],
    strings: [...COMMON_STRINGS, "format"],
  });
  const format = parsed.values.get("format");
  if (format && format !== "json" && format !== "human") {
    throw new OpsArgError("--format debe ser json o human.");
  }
  return parsed;
}

export function parseVersionArgs(argv: readonly string[]): ParsedOpsArgs {
  return parseOpsArgs(argv, {
    booleans: ["human", "json"],
    strings: [...COMMON_STRINGS, "format"],
  });
}

export function parseHealthArgs(argv: readonly string[]): ParsedOpsArgs {
  const parsed = parseOpsArgs(argv, {
    booleans: ["human", "json", "strict"],
    strings: [...COMMON_STRINGS, "format", "url"],
  });
  const format = parsed.values.get("format");
  if (format && format !== "json" && format !== "human") {
    throw new OpsArgError("--format debe ser json o human.");
  }
  return parsed;
}

export interface BackupArgs {
  stdout: boolean;
  backupDir: string | null;
  file: string | null;
}

export function parseBackupArgs(argv: readonly string[]): BackupArgs {
  const parsed = parseOpsArgs(argv, {
    booleans: ["stdout", "human"],
    strings: [...COMMON_STRINGS, "backup-dir", "dir", "file", "format"],
  });
  const backupDir =
    parsed.values.get("backup-dir") ?? parsed.values.get("dir") ?? null;
  const file = parsed.values.get("file") ?? null;
  if (backupDir && file) {
    throw new OpsArgError("No combines --backup-dir con --file.");
  }
  if (parsed.flags.has("stdout") && file) {
    throw new OpsArgError("No combines --stdout con --file.");
  }
  if (parsed.flags.has("stdout") && backupDir) {
    throw new OpsArgError("No combines --stdout con --backup-dir.");
  }
  return {
    stdout: parsed.flags.has("stdout"),
    backupDir,
    file,
  };
}

export interface RestoreArgs {
  file: string;
  targetUrl: string | null;
  yes: boolean;
  confirm: string | null;
  createDb: boolean;
  dryRun: boolean;
  skipMigrate: boolean;
  skipVerify: boolean;
  skipPrivacyReapply: boolean;
  replaceActive: boolean;
}

export function parseRestoreArgs(argv: readonly string[]): RestoreArgs {
  const parsed = parseOpsArgs(argv, {
    booleans: [
      "yes",
      "create-db",
      "dry-run",
      "skip-migrate",
      "skip-verify",
      "skip-privacy-reapply",
      "replace-active",
      "human",
    ],
    strings: [...COMMON_STRINGS, "file", "target-url", "confirm", "format"],
    allowPositionals: true,
    maxPositionals: 1,
  });
  const file =
    parsed.values.get("file") ?? parsed.positionals[0] ?? null;
  if (!file) {
    throw new OpsArgError("Falta --file <ruta-del-backup>.");
  }
  return {
    file,
    targetUrl: parsed.values.get("target-url") ?? null,
    yes: parsed.flags.has("yes"),
    confirm: parsed.values.get("confirm") ?? null,
    createDb: parsed.flags.has("create-db"),
    dryRun: parsed.flags.has("dry-run"),
    skipMigrate: parsed.flags.has("skip-migrate"),
    skipVerify: parsed.flags.has("skip-verify"),
    skipPrivacyReapply: parsed.flags.has("skip-privacy-reapply"),
    replaceActive: parsed.flags.has("replace-active"),
  };
}

export interface UpgradeArgs {
  dryRun: boolean;
  skipBuild: boolean;
  backupDir: string | null;
  smokeUrl: string | null;
  human: boolean;
}

export function parseUpgradeArgs(argv: readonly string[]): UpgradeArgs {
  const parsed = parseOpsArgs(argv, {
    booleans: ["dry-run", "skip-build", "human", "json"],
    strings: [
      ...COMMON_STRINGS,
      "backup-dir",
      "dir",
      "smoke-url",
      "format",
    ],
  });
  return {
    dryRun: parsed.flags.has("dry-run"),
    skipBuild: parsed.flags.has("skip-build"),
    backupDir:
      parsed.values.get("backup-dir") ?? parsed.values.get("dir") ?? null,
    smokeUrl: parsed.values.get("smoke-url") ?? null,
    human: parsed.flags.has("human") || parsed.values.get("format") === "human",
  };
}

export function parseInventoryArgs(argv: readonly string[]): {
  file: string;
  human: boolean;
} {
  const parsed = parseOpsArgs(argv, {
    booleans: ["human", "json"],
    strings: [...COMMON_STRINGS, "format"],
    allowPositionals: true,
    maxPositionals: 1,
  });
  const value =
    parsed.values.get("file") ?? parsed.positionals[0] ?? null;
  if (!value) {
    throw new OpsArgError("Falta la ruta del inventario JSON.");
  }
  return { file: value, human: parsed.flags.has("human") };
}

/**
 * Extrae `--ops-env-file` de argv antes de cargar dotenv. Devuelve null si no se
 * indicó; la CLI operativa nunca carga `.env.development.local` por defecto.
 * (No se usa `--env-file` porque Node/tsx lo intercepta como opción propia.)
 */
export function extractEnvFileArg(argv: readonly string[]): string | null {
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index] ?? "";
    if (arg === "--ops-env-file") {
      return argv[index + 1] ?? null;
    }
    if (arg.startsWith("--ops-env-file=")) {
      return arg.slice("--ops-env-file=".length) || null;
    }
  }
  return null;
}
