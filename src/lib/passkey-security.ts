import { createHash } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";

import { prisma } from "./prisma";
import {
  AUDIT_EVENT_TYPES,
  resolveAuditActor,
  systemAuditActor,
  writeAuditEvent,
  type AuditActorInput,
} from "../domain/audit";

type DbClient = Prisma.TransactionClient | PrismaClient;

const PASSKEY_NAME_MAX = 100;

export class PasskeySecurityError extends Error {
  readonly code = "passkey_security_error";

  constructor(message: string) {
    super(message);
    this.name = "PasskeySecurityError";
  }
}

export interface PasskeyDTO {
  id: string;
  name: string | null;
  deviceType: string;
  backedUp: boolean;
  transports: string[];
  createdAt: Date;
  aaguid: string | null;
}

export interface PasskeyAuditSnapshot {
  id: string;
  userId: string;
  name: string | null;
  credentialID: string;
}

export function hashPasskeyCredentialId(credentialID: string): string {
  return createHash("sha256").update(credentialID, "utf8").digest("hex");
}

export function parsePasskeyTransports(raw: string | null | undefined): string[] {
  if (!raw) return [];
  return raw
    .split(",")
    .map((entry) => entry.trim())
    .filter(Boolean);
}

export function normalizePasskeyName(value: string | null | undefined): string {
  return (value ?? "").trim();
}

export function validatePasskeyName(value: string | null | undefined): string {
  const name = normalizePasskeyName(value);
  if (!name) {
    throw new PasskeySecurityError("Indica un nombre para la clave de acceso.");
  }
  if (name.length > PASSKEY_NAME_MAX) {
    throw new PasskeySecurityError("El nombre de la clave de acceso es demasiado largo.");
  }
  return name;
}

export function passkeyToDTO(input: {
  id: string;
  name: string | null;
  deviceType: string;
  backedUp: boolean;
  transports: string | null;
  createdAt: Date;
  aaguid: string | null;
}): PasskeyDTO {
  return {
    id: input.id,
    name: input.name,
    deviceType: input.deviceType,
    backedUp: input.backedUp,
    transports: parsePasskeyTransports(input.transports),
    createdAt: input.createdAt,
    aaguid: input.aaguid,
  };
}

const passkeyDtoSelect = {
  id: true,
  name: true,
  deviceType: true,
  backedUp: true,
  transports: true,
  createdAt: true,
  aaguid: true,
} as const;

export async function listUserPasskeys(
  userId: string,
  options: { db?: DbClient } = {},
): Promise<PasskeyDTO[]> {
  if (!userId) return [];
  const db = options.db ?? prisma;
  const rows = await db.passkey.findMany({
    where: { userId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: passkeyDtoSelect,
  });
  return rows.map(passkeyToDTO);
}

export async function countUserPasskeys(
  userId: string,
  db: DbClient = prisma,
): Promise<number> {
  if (!userId) return 0;
  return db.passkey.count({ where: { userId } });
}

export async function getPasskeyAuditSnapshot(
  passkeyId: string,
): Promise<PasskeyAuditSnapshot | null> {
  if (!passkeyId) return null;
  return prisma.passkey.findUnique({
    where: { id: passkeyId },
    select: { id: true, userId: true, name: true, credentialID: true },
  });
}

async function passkeyActor(
  db: DbClient,
  input: { userId?: string | null; actorUserId?: string | null; channel?: string | null },
): Promise<AuditActorInput> {
  const actorUserId = input.actorUserId ?? input.userId ?? null;
  if (!actorUserId) return systemAuditActor(input.channel ?? "security");
  return resolveAuditActor(db, {
    actorUserId,
    channel: input.channel ?? "security",
  });
}

export async function recordPasskeyRegistered(
  input: {
    userId?: string | null;
    passkeyId?: string | null;
    passkeyName?: string | null;
    credentialID?: string | null;
    passkeyCount?: number | null;
    actorUserId?: string | null;
    channel?: string | null;
    now?: Date;
  },
  db: DbClient = prisma,
): Promise<void> {
  const actor = await passkeyActor(db, input);
  await writeAuditEvent(db, {
    eventType: AUDIT_EVENT_TYPES.securityPasskeyRegistered,
    entityType: input.userId ? "User" : "AuthEndpoint",
    entityId: input.userId ?? "passkey_registration",
    actor,
    reason: "Clave de acceso registrada",
    newValues: {
      passkeyId: input.passkeyId ?? null,
      passkeyName: input.passkeyName ?? null,
      credentialIDHash: input.credentialID
        ? hashPasskeyCredentialId(input.credentialID)
        : null,
      passkeyCount: input.passkeyCount ?? null,
    },
    customerVisible: false,
    createdAt: input.now ?? new Date(),
  });
}

export async function recordPasskeyRemoved(
  input: {
    userId: string;
    passkeyId: string;
    passkeyName?: string | null;
    credentialID?: string | null;
    passkeyCount?: number | null;
    actorUserId?: string | null;
    reason?: string | null;
    channel?: string | null;
    now?: Date;
  },
  db: DbClient = prisma,
): Promise<void> {
  const now = input.now ?? new Date();
  const actor = await passkeyActor(db, input);
  const credentialIDHash = input.credentialID
    ? hashPasskeyCredentialId(input.credentialID)
    : null;
  const reason =
    input.reason?.trim().slice(0, 1000) || "Clave de acceso eliminada";
  await writeAuditEvent(db, {
    eventType: AUDIT_EVENT_TYPES.securityPasskeyRemoved,
    entityType: "User",
    entityId: input.userId,
    actor,
    reason,
    newValues: {
      passkeyId: input.passkeyId,
      passkeyName: input.passkeyName ?? null,
      credentialIDHash,
      passkeyCount: input.passkeyCount ?? null,
    },
    customerVisible: false,
    createdAt: now,
  });
  await writeAuditEvent(db, {
    eventType: AUDIT_EVENT_TYPES.securityAlert,
    entityType: "User",
    entityId: input.userId,
    actor,
    reason,
    newValues: {
      scope: "passkey_removed",
      passkeyId: input.passkeyId,
      credentialIDHash,
      passkeyCount: input.passkeyCount ?? null,
    },
    customerVisible: false,
    createdAt: now,
  });
}

export async function recordPasskeySignedIn(
  input: {
    userId?: string | null;
    passkeyId?: string | null;
    credentialID?: string | null;
    now?: Date;
  },
  db: DbClient = prisma,
): Promise<void> {
  const now = input.now ?? new Date();
  const actor = await passkeyActor(db, {
    userId: input.userId ?? null,
    actorUserId: input.userId ?? null,
    channel: "security",
  });
  const newValues: Record<string, unknown> = {
    scope: "passkey_login",
    passkeyId: input.passkeyId ?? null,
    credentialIDHash: input.credentialID
      ? hashPasskeyCredentialId(input.credentialID)
      : null,
  };
  await writeAuditEvent(db, {
    eventType: AUDIT_EVENT_TYPES.securityPasskeySignedIn,
    entityType: input.userId ? "User" : "AuthEndpoint",
    entityId: input.userId ?? "passkey_auth",
    actor,
    reason: "Inicio de sesión con clave de acceso",
    newValues,
    customerVisible: false,
    createdAt: now,
  });
  await writeAuditEvent(db, {
    eventType: AUDIT_EVENT_TYPES.securityAlert,
    entityType: input.userId ? "User" : "AuthEndpoint",
    entityId: input.userId ?? "passkey_auth",
    actor,
    reason: "Nuevo inicio de sesión con clave de acceso",
    newValues,
    customerVisible: false,
    createdAt: now,
  });
}

export async function recordPasskeyAuthFailure(
  input: { reason?: string; now?: Date } = {},
  db: DbClient = prisma,
): Promise<void> {
  await writeAuditEvent(db, {
    eventType: AUDIT_EVENT_TYPES.securityAlert,
    entityType: "AuthEndpoint",
    entityId: "/passkey/verify-authentication",
    actor: systemAuditActor("security"),
    reason:
      input.reason?.trim().slice(0, 1000) ||
      "Fallo de inicio de sesión con clave de acceso",
    newValues: {
      scope: "passkey_login_failed",
      method: "passkey",
    },
    customerVisible: false,
    createdAt: input.now ?? new Date(),
  });
}

export async function deleteUserPasskey(input: {
  userId: string;
  passkeyId: string;
  actorUserId?: string | null;
  reason?: string | null;
  channel?: string | null;
  now?: Date;
}): Promise<{ removed: boolean; passkeyId?: string }> {
  if (!input.userId || !input.passkeyId) return { removed: false };
  const now = input.now ?? new Date();
  return prisma.$transaction(async (tx) => {
    const row = await tx.passkey.findUnique({
      where: { id: input.passkeyId },
      select: { id: true, userId: true, name: true, credentialID: true },
    });
    if (!row || row.userId !== input.userId) return { removed: false };
    const deleted = await tx.passkey.deleteMany({
      where: { id: row.id, userId: input.userId },
    });
    if (deleted.count === 0) return { removed: false };
    const passkeyCount = await tx.passkey.count({
      where: { userId: input.userId },
    });
    await recordPasskeyRemoved(
      {
        userId: input.userId,
        passkeyId: row.id,
        passkeyName: row.name,
        credentialID: row.credentialID,
        passkeyCount,
        actorUserId: input.actorUserId ?? input.userId,
        reason: input.reason ?? "Clave de acceso eliminada",
        channel: input.channel ?? "security",
        now,
      },
      tx,
    );
    return { removed: true, passkeyId: row.id };
  });
}

export async function renameUserPasskey(input: {
  userId: string;
  passkeyId: string;
  name: string;
  actorUserId?: string | null;
  channel?: string | null;
  now?: Date;
}): Promise<{ updated: boolean; passkey?: PasskeyDTO }> {
  if (!input.userId || !input.passkeyId) return { updated: false };
  const name = validatePasskeyName(input.name);
  const now = input.now ?? new Date();
  return prisma.$transaction(async (tx) => {
    const existing = await tx.passkey.findUnique({
      where: { id: input.passkeyId },
      select: { id: true, userId: true },
    });
    if (!existing || existing.userId !== input.userId) {
      return { updated: false };
    }
    const updated = await tx.passkey.updateMany({
      where: { id: existing.id, userId: input.userId },
      data: { name },
    });
    if (updated.count === 0) return { updated: false };
    const row = await tx.passkey.findUniqueOrThrow({
      where: { id: existing.id },
      select: passkeyDtoSelect,
    });
    const actor = await passkeyActor(tx, {
      userId: input.userId,
      actorUserId: input.actorUserId ?? input.userId,
      channel: input.channel ?? "security",
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.securityAlert,
      entityType: "User",
      entityId: input.userId,
      actor,
      reason: "Clave de acceso renombrada",
      newValues: {
        scope: "passkey_renamed",
        passkeyId: row.id,
        passkeyName: name,
      },
      customerVisible: false,
      createdAt: now,
    });
    return { updated: true, passkey: passkeyToDTO(row) };
  });
}
