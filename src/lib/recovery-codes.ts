import { createHmac, randomBytes, randomUUID } from "node:crypto";

import {
  symmetricDecrypt,
  symmetricEncrypt,
} from "better-auth/crypto";

import { prisma } from "./prisma";

const RECOVERY_CODE_CHARSET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const RECOVERY_CODE_GROUP = 5;
const RECOVERY_CODE_LENGTH = 10;
const RECOVERY_HASH_PREFIX = "hmac-sha256:";
const HASH_CONTEXT = "recovery-code:v1:";
const TOTP_PERIOD_SECONDS = 30;
const TOTP_DIGITS = 6;

export class RecoveryCodeError extends Error {
  readonly code = "recovery_code_error";

  constructor(message: string) {
    super(message);
    this.name = "RecoveryCodeError";
  }
}

/**
 * Secreto HMAC/cifrado. Fail-closed en producción; fallback solo documentado
 * para desarrollo y pruebas locales (coherente con customer-csv/auth).
 */
function recoverySecret(): string {
  const configured = (
    process.env.BETTER_AUTH_SECRET ??
    process.env.AUTH_SECRET
  )?.trim();
  if (configured) return configured;
  if (
    process.env.NODE_ENV === "production" ||
    process.env.VERCEL_ENV === "production"
  ) {
    throw new RecoveryCodeError(
      "Falta BETTER_AUTH_SECRET para los códigos de recuperación.",
    );
  }
  // En desarrollo/test sin secreto, Better Auth usa su DEFAULT_SECRET
  // ("better-auth-secret-12345678901234567890"); debemos usar el mismo
  // material para descifrar TwoFactor.secret y cifrar backupCodes "[]".
  return "better-auth-secret-12345678901234567890";
}

export function normalizeRecoveryCode(code: string): string {
  return code.trim().toUpperCase().replace(/[\s-]+/g, "");
}

export function hashRecoveryCode(code: string): string {
  const normalized = normalizeRecoveryCode(code);
  const digest = createHmac("sha256", recoverySecret())
    .update(`${HASH_CONTEXT}${normalized}`, "utf8")
    .digest("hex");
  return `${RECOVERY_HASH_PREFIX}${digest}`;
}

export function generateRecoveryCodes(count = 10): string[] {
  const total = Math.max(1, Math.floor(count));
  const codes = new Set<string>();
  while (codes.size < total) {
    const chars = Math.ceil((total - codes.size) * RECOVERY_CODE_LENGTH * 1.5);
    const bytes = randomBytes(chars);
    let raw = "";
    for (const byte of bytes) {
      // 256 % 32 === 0: sin sesgo de módulo.
      raw += RECOVERY_CODE_CHARSET[byte % RECOVERY_CODE_CHARSET.length];
      if (raw.length % RECOVERY_CODE_LENGTH === 0) {
        const code = `${raw.slice(0, RECOVERY_CODE_GROUP)}-${raw.slice(
          RECOVERY_CODE_GROUP,
          RECOVERY_CODE_LENGTH,
        )}`;
        codes.add(code);
        raw = "";
        if (codes.size >= total) break;
      }
    }
  }
  return [...codes];
}

/**
 * Sustituye los códigos de recuperación del usuario (hash HMAC en
 * RecoveryCode) y deja vacíos los backup codes internos del plugin Better Auth
 * cifrados como "[]" para que no queden códigos reversibles/utilizables.
 */
export async function replaceRecoveryCodes(
  userId: string,
  count = 10,
): Promise<string[]> {
  if (!userId) throw new RecoveryCodeError("Usuario no válido.");
  const codes = generateRecoveryCodes(count);
  const hashes = codes.map((code) => hashRecoveryCode(code));
  if (new Set(hashes).size !== hashes.length) {
    throw new RecoveryCodeError("No se pudieron generar códigos únicos.");
  }
  const secret = recoverySecret();
  let encryptedEmptyCodes: string;
  try {
    encryptedEmptyCodes = await symmetricEncrypt({ key: secret, data: "[]" });
    const check = await symmetricDecrypt({
      key: secret,
      data: encryptedEmptyCodes,
    });
    if (check !== "[]") {
      throw new Error("roundtrip");
    }
  } catch {
    throw new RecoveryCodeError(
      "No se pudieron preparar los códigos internos de Better Auth.",
    );
  }

  await prisma.$transaction(async (tx) => {
    await tx.recoveryCode.deleteMany({ where: { userId } });
    await tx.recoveryCode.createMany({
      data: hashes.map((codeHash) => ({
        id: randomUUID(),
        userId,
        codeHash,
      })),
    });
    await tx.twoFactor.updateMany({
      where: { userId },
      data: { backupCodes: encryptedEmptyCodes },
    });
  });
  return codes;
}

export async function consumeRecoveryCode(
  code: string,
): Promise<{ id: string; userId: string } | null> {
  const normalized = normalizeRecoveryCode(code);
  if (!normalized) return null;
  const codeHash = hashRecoveryCode(normalized);
  const row = await prisma.recoveryCode.findUnique({
    where: { codeHash },
    select: { id: true, userId: true, usedAt: true },
  });
  if (!row || row.usedAt) return null;
  const updated = await prisma.recoveryCode.updateMany({
    where: { id: row.id, userId: row.userId, usedAt: null },
    data: { usedAt: new Date() },
  });
  return updated.count === 1 ? { id: row.id, userId: row.userId } : null;
}

export async function restoreRecoveryCode(
  id: string,
  userId: string,
): Promise<boolean> {
  if (!id || !userId) return false;
  const restored = await prisma.recoveryCode.updateMany({
    where: { id, userId },
    data: { usedAt: null },
  });
  return restored.count === 1;
}

export async function clearRecoveryCodes(userId: string): Promise<number> {
  if (!userId) return 0;
  const deleted = await prisma.recoveryCode.deleteMany({ where: { userId } });
  return deleted.count;
}

export async function consumeRecoveryCodeForUser(
  userId: string,
  code: string,
): Promise<boolean> {
  if (!userId) return false;
  const normalized = normalizeRecoveryCode(code);
  if (!normalized) return false;
  const codeHash = hashRecoveryCode(normalized);
  const row = await prisma.recoveryCode.findUnique({
    where: { codeHash },
    select: { id: true, userId: true, usedAt: true },
  });
  if (!row || row.userId !== userId || row.usedAt) return false;
  const updated = await prisma.recoveryCode.updateMany({
    where: { id: row.id, userId, usedAt: null },
    data: { usedAt: new Date() },
  });
  return updated.count === 1;
}

function generateTotp(secret: string, nowMs: number): string {
  const counter = BigInt(Math.floor(nowMs / (TOTP_PERIOD_SECONDS * 1000)));
  const buffer = Buffer.alloc(8);
  buffer.writeBigUInt64BE(counter);
  const digest = createHmac("sha1", Buffer.from(secret, "utf8"))
    .update(buffer)
    .digest();
  const offset = digest[digest.length - 1] & 0x0f;
  const code =
    (((digest[offset] & 0x7f) << 24) |
      (digest[offset + 1] << 16) |
      (digest[offset + 2] << 8) |
      digest[offset + 3]) %
    10 ** TOTP_DIGITS;
  return String(code).padStart(TOTP_DIGITS, "0");
}

/**
 * Genera el TOTP actual del usuario a partir del secreto del plugin
 * (twoFactor.secret cifrado con symmetricEncrypt). Devuelve null si no hay
 * MFA o no se puede descifrar.
 */
export async function currentTotpForUser(
  userId: string,
  nowMs: number = Date.now(),
): Promise<{ totp: string | null }> {
  if (!userId) return { totp: null };
  const row = await prisma.twoFactor.findFirst({
    where: { userId },
    orderBy: { createdAt: "desc" },
    select: { secret: true },
  });
  if (!row?.secret) return { totp: null };
  try {
    const secret = await symmetricDecrypt({
      key: recoverySecret(),
      data: row.secret,
    });
    return { totp: generateTotp(secret, nowMs) };
  } catch {
    return { totp: null };
  }
}
