import {
  createHash,
  createHmac,
  randomInt,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import type {
  CustomerAccountLinkMethod,
  Prisma,
  PrismaClient,
} from "@prisma/client";

import { prisma } from "../lib/prisma";
import {
  AUDIT_EVENT_TYPES,
  customerAuditActor,
  resolveAuditActor,
  writeAuditEvent,
} from "./audit";
import { isCustomerOnlineBlocked } from "./customer-contacts";
import { PermissionDeniedError, requireUserPermission } from "./rbac";

type DbClient = Prisma.TransactionClient | PrismaClient;

export const CUSTOMER_CLAIM_OTP_TTL_MS = 15 * 60_000;
export const CUSTOMER_CLAIM_MAX_ATTEMPTS = 5;
export const ACCOUNT_MERGE_CONFIRMATION_TTL_MS = 15 * 60_000;
export const ACCOUNT_MERGE_CONFIRMATION_MAX_ATTEMPTS = 5;

export class CustomerIdentityError extends Error {
  constructor(
    message: string,
    readonly code: string = "invalid",
  ) {
    super(message);
    this.name = "CustomerIdentityError";
  }
}

function authSecret(): string {
  return process.env.BETTER_AUTH_SECRET ?? "development-only";
}

export function hashIdentityVerificationCode(
  verificationId: string,
  code: string,
): string {
  return createHmac("sha256", authSecret())
    .update(`customer-identity:${verificationId}:${code}`)
    .digest("hex");
}

export function hashIdentityVerificationToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function safeEqualHex(left: string, right: string): boolean {
  const a = Buffer.from(left, "hex");
  const b = Buffer.from(right, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

function normalizeEmail(value: string | null | undefined): string | null {
  const email = value?.trim().toLowerCase() ?? "";
  return email || null;
}

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2002"
  );
}

/**
 * Un vínculo manual exige correo de la cuenta verificado Y contacto de correo
 * del cliente verificado. Un correo legacy sin verificar no acredita titularidad.
 */
export function isVerifiedIdentityLink(input: {
  userEmailVerified: boolean;
  contactVerifiedAt: Date | null | undefined;
}): boolean {
  return Boolean(input.userEmailVerified && input.contactVerifiedAt);
}

/** Dos cuentas registradas distintas siempre requieren confirmación de ambos. */
export function mergeRequiresDualConfirmation(
  source: { userId: string | null },
  target: { userId: string | null },
): boolean {
  return Boolean(
    source.userId && target.userId && source.userId !== target.userId,
  );
}

export function claimNeedsReview(
  matchingOtherCustomerIds: readonly string[],
): boolean {
  return matchingOtherCustomerIds.length > 0;
}

async function lockCustomers(
  tx: Prisma.TransactionClient,
  ids: readonly string[],
): Promise<void> {
  // Orden canónico por id para evitar deadlocks entre fusiones/reclamaciones.
  for (const id of [...new Set(ids)].sort()) {
    await tx.$queryRaw`SELECT "id" FROM "Customer" WHERE "id" = ${id} FOR UPDATE`;
  }
}

async function requireIdentityPermission(
  db: DbClient,
  actorUserId: string | null | undefined,
  permission: string,
): Promise<{ id: string; role: string }> {
  if (!actorUserId) {
    throw new CustomerIdentityError(
      "No tienes permiso para gestionar la identidad de clientes.",
      "forbidden",
    );
  }
  try {
    const authorization = await requireUserPermission(
      db,
      actorUserId,
      permission,
    );
    return { id: authorization.userId, role: authorization.role };
  } catch (error) {
    if (error instanceof PermissionDeniedError) {
      throw new CustomerIdentityError(
        "No tienes permiso para gestionar la identidad de clientes.",
        "forbidden",
      );
    }
    throw error;
  }
}

export async function createOrUpdatePendingAccountLink(
  db: DbClient,
  input: {
    customerId: string;
    userId: string;
    method: CustomerAccountLinkMethod;
    evidence?: string | null;
    now?: Date;
  },
): Promise<void> {
  const existing = await db.customerAccountLink.findFirst({
    where: {
      customerId: input.customerId,
      userId: input.userId,
      status: { in: ["pending", "verified"] },
    },
    select: { id: true, status: true },
  });
  if (existing) {
    if (existing.status === "verified") return;
    await db.customerAccountLink.update({
      where: { id: existing.id },
      data: {
        method: input.method,
        evidence: input.evidence ?? undefined,
      },
    });
    return;
  }
  const otherForCustomer = await db.customerAccountLink.findFirst({
    where: {
      customerId: input.customerId,
      status: { in: ["pending", "verified"] },
    },
    select: { id: true },
  });
  if (otherForCustomer) {
    throw new CustomerIdentityError(
      "El cliente ya tiene otra cuenta web vinculada.",
      "conflict",
    );
  }
  const otherForUser = await db.customerAccountLink.findFirst({
    where: {
      userId: input.userId,
      status: { in: ["pending", "verified"] },
    },
    select: { id: true },
  });
  if (otherForUser) {
    throw new CustomerIdentityError(
      "La cuenta ya está vinculada a otro cliente.",
      "conflict",
    );
  }
  await db.customerAccountLink.create({
    data: {
      customerId: input.customerId,
      userId: input.userId,
      status: "pending",
      method: input.method,
      evidence: input.evidence ?? null,
    },
  });
}

export async function verifyCustomerAccountLink(
  db: DbClient,
  input: {
    customerId: string;
    userId: string;
    method: CustomerAccountLinkMethod;
    evidence?: string | null;
    now?: Date;
  },
): Promise<void> {
  const now = input.now ?? new Date();
  const activeForCustomer = await db.customerAccountLink.findFirst({
    where: {
      customerId: input.customerId,
      status: { in: ["pending", "verified"] },
    },
    select: { id: true, userId: true, status: true, verifiedAt: true },
  });
  if (activeForCustomer && activeForCustomer.userId !== input.userId) {
    throw new CustomerIdentityError(
      "El cliente ya tiene otra cuenta web vinculada.",
      "conflict",
    );
  }
  const activeForUser = await db.customerAccountLink.findFirst({
    where: {
      userId: input.userId,
      status: { in: ["pending", "verified"] },
    },
    select: { id: true, customerId: true },
  });
  if (activeForUser && activeForUser.customerId !== input.customerId) {
    throw new CustomerIdentityError(
      "La cuenta ya está vinculada a otro cliente.",
      "conflict",
    );
  }
  if (activeForCustomer) {
    if (activeForCustomer.status === "verified") {
      return;
    }
    await db.customerAccountLink.update({
      where: { id: activeForCustomer.id },
      data: {
        status: "verified",
        verifiedAt: activeForCustomer.verifiedAt ?? now,
        evidence: input.evidence ?? undefined,
      },
    });
    return;
  }
  await db.customerAccountLink.create({
    data: {
      customerId: input.customerId,
      userId: input.userId,
      status: "verified",
      method: input.method,
      evidence: input.evidence ?? null,
      verifiedAt: now,
    },
  });
}

export async function revokeCustomerAccountLinks(
  db: DbClient,
  input: {
    customerId?: string | null;
    userId?: string | null;
    actorUserId?: string | null;
    now?: Date;
  },
): Promise<void> {
  if (!input.customerId && !input.userId) return;
  const now = input.now ?? new Date();
  await db.customerAccountLink.updateMany({
    where: {
      ...(input.customerId ? { customerId: input.customerId } : {}),
      ...(input.userId ? { userId: input.userId } : {}),
      status: { in: ["pending", "verified"] },
    },
    data: {
      status: "revoked",
      revokedAt: now,
      revokedByUserId: input.actorUserId ?? null,
    },
  });
}

export async function cancelPendingIdentityVerifications(
  db: DbClient,
  input: {
    customerId?: string | null;
    userId?: string | null;
    purpose?:
      | "claim_customer"
      | "claim_booking"
      | "merge_accounts"
      | readonly ("claim_customer" | "claim_booking" | "merge_accounts")[];
    exceptIds?: readonly string[];
    now?: Date;
  },
): Promise<void> {
  const purposes = input.purpose
    ? Array.isArray(input.purpose)
      ? [...input.purpose]
      : [input.purpose]
    : undefined;
  const now = input.now ?? new Date();
  await db.customerIdentityVerification.updateMany({
    where: {
      ...(input.customerId ? { customerId: input.customerId } : {}),
      ...(input.userId ? { userId: input.userId } : {}),
      ...(purposes ? { purpose: { in: purposes } } : {}),
      ...(input.exceptIds && input.exceptIds.length > 0
        ? { id: { notIn: [...input.exceptIds] } }
        : {}),
      status: { in: ["pending", "awaiting_review"] },
    },
    data: { status: "cancelled", updatedAt: now },
  });
}

async function markCustomerEmailContactVerified(
  db: DbClient,
  customerId: string,
  email: string | null | undefined,
  source: string,
  now: Date,
): Promise<void> {
  const value = normalizeEmail(email);
  if (!value) return;
  await db.customerContact.updateMany({
    where: {
      customerId,
      type: "email",
      value,
      verifiedAt: null,
    },
    data: { verifiedAt: now, verificationSource: source },
  });
}

/**
 * Verifica (sin crear vínculos nuevos por email) la identidad de un usuario
 * verificado que ya tiene su propia ficha. Nunca busca ni reclama fichas
 * legacy por coincidencia de correo: eso requiere verificación/claim.
 */
export async function verifyCustomerIdentityInTransaction(
  tx: Prisma.TransactionClient,
  input: {
    userId: string;
    method: CustomerAccountLinkMethod;
    evidence?: string | null;
    now?: Date;
  },
): Promise<{ customerId: string } | null> {
  const now = input.now ?? new Date();
  const user = await tx.user.findUnique({
    where: { id: input.userId },
    select: {
      id: true,
      email: true,
      emailVerified: true,
      role: true,
      customer: { select: { id: true } },
    },
  });
  if (!user || user.role !== "customer" || !user.emailVerified || !user.customer) {
    return null;
  }
  await lockCustomers(tx, [user.customer.id]);
  const customer = await tx.customer.findUnique({
    where: { id: user.customer.id },
    select: { id: true, userId: true, mergedIntoId: true },
  });
  if (!customer || customer.mergedIntoId || customer.userId !== user.id) {
    return null;
  }
  await tx.customer.update({
    where: { id: customer.id },
    data: { identityStatus: "verified" },
  });
  await verifyCustomerAccountLink(tx, {
    customerId: customer.id,
    userId: user.id,
    method: input.method,
    evidence: input.evidence ?? "verified_email",
    now,
  });
  await markCustomerEmailContactVerified(
    tx,
    customer.id,
    user.email,
    input.method === "invitation" ? "invitation_accepted" : "email_verification",
    now,
  );
  return { customerId: customer.id };
}

/**
 * Vínculo manual desde el panel: exige cuenta verificada y contacto de correo
 * del cliente verificado. Sin evidencia, indica usar verificación/reclamación.
 */
export async function linkCustomerManually(input: {
  customerId: string;
  rawEmail: string;
  actorUserId?: string | null;
  now?: Date;
}): Promise<{ userId: string; email: string; verified: boolean }> {
  const email = normalizeEmail(input.rawEmail);
  const now = input.now ?? new Date();
  if (!email) {
    throw new CustomerIdentityError("Indica el correo de la cuenta.");
  }
  try {
    return await prisma.$transaction(async (tx) => {
      await requireIdentityPermission(tx, input.actorUserId, "customer.manage_accounts");
      const user = await tx.user.findUnique({
        where: { email },
        select: {
          id: true,
          email: true,
          emailVerified: true,
          role: true,
          customer: { select: { id: true } },
        },
      });
      if (!user) {
        throw new CustomerIdentityError(
          "No existe una cuenta de cliente con ese correo.",
        );
      }
      if (user.role !== "customer") {
        throw new CustomerIdentityError(
          "Ese correo pertenece a una cuenta del equipo.",
        );
      }
      if (!user.emailVerified) {
        throw new CustomerIdentityError(
          "La cuenta debe tener el correo verificado antes de vincularse.",
        );
      }
      if (user.customer) {
        throw new CustomerIdentityError(
          "Esa cuenta ya está vinculada a otro cliente.",
          "conflict",
        );
      }
      await lockCustomers(tx, [input.customerId]);
      const customer = await tx.customer.findUnique({
        where: { id: input.customerId },
        select: { id: true, userId: true, mergedIntoId: true, identityStatus: true },
      });
      if (!customer) {
        throw new CustomerIdentityError("Cliente no encontrado.");
      }
      if (customer.mergedIntoId) {
        throw new CustomerIdentityError(
          "La ficha está fusionada en otro cliente; opera sobre la ficha destino.",
          "conflict",
        );
      }
      if (customer.userId) {
        throw new CustomerIdentityError(
          "Este cliente ya tiene una cuenta web vinculada.",
        );
      }
      const contact = await tx.customerContact.findFirst({
        where: { customerId: customer.id, type: "email", value: email },
        select: { verifiedAt: true },
      });
      if (
        !isVerifiedIdentityLink({
          userEmailVerified: user.emailVerified,
          contactVerifiedAt: contact?.verifiedAt,
        })
      ) {
        throw new CustomerIdentityError(
          "El correo del cliente no está verificado. Inicia una verificación o reclamación antes de vincularlo.",
          "evidence_required",
        );
      }
      const existingLink = await tx.customerAccountLink.findFirst({
        where: {
          userId: user.id,
          status: { in: ["pending", "verified"] },
        },
        select: { id: true },
      });
      if (existingLink) {
        throw new CustomerIdentityError(
          "La cuenta ya está vinculada a otro cliente.",
          "conflict",
        );
      }
      const linked = await tx.customer.updateMany({
        where: { id: customer.id, userId: null, mergedIntoId: null },
        data: { userId: user.id, identityStatus: "verified" },
      });
      if (linked.count !== 1) {
        throw new CustomerIdentityError(
          "Este cliente ya tiene una cuenta web vinculada.",
          "conflict",
        );
      }
      await verifyCustomerAccountLink(tx, {
        customerId: customer.id,
        userId: user.id,
        method: "manual_verified",
        evidence: "verified_email_contact",
        now,
      });
      await cancelPendingIdentityVerifications(tx, {
        customerId: customer.id,
        now,
      });
      await writeAuditEvent(tx, {
        eventType: AUDIT_EVENT_TYPES.customerIdentityLinked,
        entityType: "Customer",
        entityId: customer.id,
        actor: await resolveAuditActor(tx, {
          actorUserId: input.actorUserId ?? null,
          channel: "panel",
        }),
        reason: "Vinculación manual con cuenta verificada",
        oldValues: { userId: null, identityStatus: customer.identityStatus },
        newValues: { userId: user.id, identityStatus: "verified" },
        customerVisible: false,
        createdAt: now,
      });
      return { userId: user.id, email: user.email, verified: true };
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new CustomerIdentityError(
        "Este cliente o esta cuenta ya están vinculados.",
        "conflict",
      );
    }
    throw error;
  }
}

type ClaimContact = {
  type: string;
  value: string;
  isPrimary: boolean;
};

async function findOtherMatchingCustomers(
  db: DbClient,
  input: {
    customerId: string;
    contacts: ClaimContact[];
    excludeCustomerId?: string | null;
  },
): Promise<string[]> {
  const emails = new Set<string>();
  const phones = new Set<string>();
  for (const contact of input.contacts) {
    if (contact.type === "email") {
      const value = normalizeEmail(contact.value);
      if (value) emails.add(value);
    } else if (contact.type === "phone") {
      const value = contact.value.trim();
      if (value) phones.add(value);
    }
  }
  if (emails.size === 0 && phones.size === 0) return [];

  const exclude = new Set<string>([
    input.customerId,
    ...(input.excludeCustomerId ? [input.excludeCustomerId] : []),
  ]);
  const matches = new Set<string>();

  const contactMatches = await db.customerContact.findMany({
    where: {
      customerId: { notIn: [...exclude] },
      OR: [
        ...(emails.size > 0
          ? [{ type: "email" as const, value: { in: [...emails] } }]
          : []),
        ...(phones.size > 0
          ? [{ type: "phone" as const, value: { in: [...phones] } }]
          : []),
      ],
      customer: { mergedIntoId: null },
    },
    select: { customerId: true },
  });
  for (const row of contactMatches) matches.add(row.customerId);

  const legacyMatches = await db.customer.findMany({
    where: {
      id: { notIn: [...exclude] },
      mergedIntoId: null,
      OR: [
        ...(emails.size > 0
          ? [{ email: { in: [...emails], mode: "insensitive" as const } }]
          : []),
        ...(phones.size > 0 ? [{ phone: { in: [...phones] } }] : []),
      ],
    },
    select: { id: true },
  });
  for (const row of legacyMatches) matches.add(row.id);

  return [...matches].sort();
}

async function customerClaimContacts(
  db: DbClient,
  customer: { id: string; email: string | null; phone: string },
): Promise<{ contacts: ClaimContact[]; email: string | null }> {
  const rows = await db.customerContact.findMany({
    where: { customerId: customer.id },
    select: { type: true, value: true, isPrimary: true },
    orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
  });
  const contacts: ClaimContact[] = rows.map((row) => ({
    type: row.type,
    value: row.value,
    isPrimary: row.isPrimary,
  }));
  if (!contacts.some((contact) => contact.type === "phone") && customer.phone) {
    contacts.push({
      type: "phone",
      value: customer.phone,
      isPrimary: true,
    });
  }
  const legacyEmail = normalizeEmail(customer.email);
  if (!contacts.some((contact) => contact.type === "email") && legacyEmail) {
    contacts.push({ type: "email", value: legacyEmail, isPrimary: true });
  }
  const email =
    contacts.find((contact) => contact.type === "email" && contact.isPrimary)
      ?.value ??
    contacts.find((contact) => contact.type === "email")?.value ??
    legacyEmail;
  return { contacts, email: normalizeEmail(email) };
}

export interface StartedCustomerClaim {
  verificationId: string;
  email: string;
  code: string;
  expiresAt: Date;
  requiresReview: boolean;
}

/**
 * Inicia una reclamación por OTP sobre el correo de una ficha legacy sin
 * vincular. Si hay otras fichas que comparten contacto, queda pendiente de
 * revisión manual tras verificar el OTP.
 */
export async function startCustomerClaim(input: {
  userId: string;
  customerId: string;
  now?: Date;
}): Promise<StartedCustomerClaim> {
  const now = input.now ?? new Date();
  return prisma.$transaction(async (tx) => {
    const user = await tx.user.findUnique({
      where: { id: input.userId },
      select: {
        id: true,
        role: true,
        emailVerified: true,
        customer: { select: { id: true, mergedIntoId: true } },
      },
    });
    if (!user || user.role !== "customer" || !user.emailVerified) {
      throw new CustomerIdentityError(
        "Activa tu cuenta antes de reclamar un historial.",
        "forbidden",
      );
    }
    await lockCustomers(tx, [
      input.customerId,
      ...(user.customer && !user.customer.mergedIntoId
        ? [user.customer.id]
        : []),
    ]);
    const customer = await tx.customer.findUnique({
      where: { id: input.customerId },
      select: {
        id: true,
        userId: true,
        mergedIntoId: true,
        email: true,
        phone: true,
      },
    });
    if (!customer) {
      throw new CustomerIdentityError("Cliente no encontrado.");
    }
    if (customer.mergedIntoId) {
      throw new CustomerIdentityError(
        "La ficha ya fue fusionada; reclama la ficha destino.",
        "conflict",
      );
    }
    if (customer.userId === user.id) {
      throw new CustomerIdentityError(
        "Esta ficha ya está vinculada a tu cuenta.",
        "conflict",
      );
    }
    if (customer.userId) {
      throw new CustomerIdentityError(
        "La ficha pertenece a otra cuenta. Usa la fusión con confirmación de ambos titulares.",
        "conflict",
      );
    }
    const { contacts, email } = await customerClaimContacts(tx, customer);
    if (!email) {
      throw new CustomerIdentityError(
        "La ficha no tiene correo electrónico para verificar la titularidad.",
      );
    }
    const otherMatches = await findOtherMatchingCustomers(tx, {
      customerId: customer.id,
      contacts,
      excludeCustomerId: user.customer?.mergedIntoId
        ? null
        : (user.customer?.id ?? null),
    });
    const requiresReview = claimNeedsReview(otherMatches);

    await cancelPendingIdentityVerifications(tx, {
      customerId: customer.id,
      userId: user.id,
      purpose: "claim_customer",
      now,
    });

    const verificationId = randomUUID();
    const code = randomInt(0, 1_000_000).toString().padStart(6, "0");
    const expiresAt = new Date(now.getTime() + CUSTOMER_CLAIM_OTP_TTL_MS);
    await tx.customerIdentityVerification.create({
      data: {
        id: verificationId,
        customerId: customer.id,
        userId: user.id,
        purpose: "claim_customer",
        channel: "email_otp",
        status: "pending",
        codeHash: hashIdentityVerificationCode(verificationId, code),
        expiresAt,
        maxAttempts: CUSTOMER_CLAIM_MAX_ATTEMPTS,
        requiresReview,
        evidence: "primary_email_contact",
      },
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.customerClaimRequested,
      entityType: "Customer",
      entityId: customer.id,
      actor: customerAuditActor(user.id, "web"),
      reason: "Reclamación de historial iniciada por OTP",
      newValues: { verificationId, status: "pending" },
      customerVisible: false,
      createdAt: now,
    });
    return { verificationId, email, code, expiresAt, requiresReview };
  });
}

/**
 * Inicia una reclamación por OTP permitiendo identificar la ficha legacy por
 * su correo o por su identificador. No revela si el correo pertenece a otra
 * cuenta ni devuelve datos personales.
 */
export async function startCustomerClaimByIdentifier(input: {
  userId: string;
  identifier: string;
  now?: Date;
}): Promise<StartedCustomerClaim> {
  const identifier = input.identifier.trim();
  if (!identifier) {
    throw new CustomerIdentityError(
      "Indica el correo o el identificador de tu ficha.",
    );
  }
  let customerId: string | null = null;
  if (!identifier.includes("@")) {
    const byId = await prisma.customer.findUnique({
      where: { id: identifier },
      select: { id: true },
    });
    if (byId) customerId = byId.id;
  } else {
    const email = normalizeEmail(identifier);
    if (email) {
      const matches = await prisma.customer.findMany({
        where: {
          mergedIntoId: null,
          userId: null,
          OR: [
            { email: { equals: email, mode: "insensitive" } },
            { contacts: { some: { type: "email", value: email } } },
          ],
        },
        select: { id: true },
        take: 2,
      });
      if (matches.length > 1) {
        throw new CustomerIdentityError(
          "Hay varias fichas con esos datos. Contacta con el negocio para reclamarlas.",
          "conflict",
        );
      }
      if (matches.length === 1) customerId = matches[0].id;
    }
  }
  if (!customerId) {
    throw new CustomerIdentityError(
      "No se encontró una ficha reclamable con esos datos.",
    );
  }
  return startCustomerClaim({
    userId: input.userId,
    customerId,
    now: input.now,
  });
}

export interface PendingCustomerClaimSummary {
  verificationId: string;
  customerId: string;
  purpose: "claim_customer" | "claim_booking";
  createdAt: Date;
  expiresAt: Date;
}

/**
 * Listado sanitizado de reclamaciones pendientes de revisión para el panel.
 * No expone correos, teléfonos ni códigos.
 */
export async function listPendingCustomerClaims(
  input: { limit?: number; now?: Date } = {},
): Promise<PendingCustomerClaimSummary[]> {
  const now = input.now ?? new Date();
  const limit = Math.min(Math.max(input.limit ?? 20, 1), 50);
  const rows = await prisma.customerIdentityVerification.findMany({
    where: {
      status: "awaiting_review",
      purpose: { in: ["claim_customer", "claim_booking"] },
      expiresAt: { gt: now },
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: limit,
    select: {
      id: true,
      customerId: true,
      purpose: true,
      createdAt: true,
      expiresAt: true,
    },
  });
  return rows.map((row) => ({
    verificationId: row.id,
    customerId: row.customerId,
    purpose: row.purpose as "claim_customer" | "claim_booking",
    createdAt: row.createdAt,
    expiresAt: row.expiresAt,
  }));
}

type LockedVerification = {
  id: string;
  customerId: string;
  userId: string | null;
  bookingId: string | null;
  purpose: string;
  channel: string;
  status: string;
  codeHash: string | null;
  expiresAt: Date;
  attempts: number;
  maxAttempts: number;
  consumedAt: Date | null;
  requiresReview: boolean;
};

async function lockVerification(
  tx: Prisma.TransactionClient,
  id: string,
): Promise<LockedVerification | undefined> {
  const rows = await tx.$queryRaw<
    Array<{
      id: string;
      customerId: string;
      userId: string | null;
      bookingId: string | null;
      purpose: string;
      channel: string;
      status: string;
      codeHash: string | null;
      expiresAt: Date;
      attempts: number;
      maxAttempts: number;
      consumedAt: Date | null;
      requiresReview: boolean;
    }>
  >`
    SELECT "id", "customerId", "userId", "bookingId", "purpose", "channel",
           "status", "codeHash", "expiresAt", "attempts", "maxAttempts",
           "consumedAt", "requiresReview"
    FROM "CustomerIdentityVerification"
    WHERE "id" = ${id}
    FOR UPDATE
  `;
  return rows[0];
}

function identitiesMergeEvidence(
  sourceCustomerId: string,
  targetCustomerId: string,
): string {
  return `merge:${[sourceCustomerId, targetCustomerId].sort().join(":")}`;
}

async function mergeCustomerRowsTx(
  tx: Prisma.TransactionClient,
  input: {
    sourceId: string;
    targetId: string;
    actorUserId: string | null;
    reason: string;
    now: Date;
    idempotencyKey: string | null;
    inheritedLinkMethod?: CustomerAccountLinkMethod;
    inheritedLinkEvidence?: string;
  },
): Promise<MergeSummary> {
  const { sourceId, targetId, now } = input;
  if (sourceId === targetId) {
    throw new CustomerIdentityError(
      "No se puede fusionar un cliente consigo mismo.",
    );
  }
  await lockCustomers(tx, [sourceId, targetId]);
  const [source, target] = await Promise.all([
    tx.customer.findUnique({
      where: { id: sourceId },
      select: {
        id: true,
        userId: true,
        mergedIntoId: true,
        identityStatus: true,
        internalNotes: true,
        onlineBookingBlocked: true,
        onlineBookingBlockedUntil: true,
        onlineBookingBlockReason: true,
        onlineBookingBlockedAt: true,
        onlineBookingBlockedById: true,
      },
    }),
    tx.customer.findUnique({
      where: { id: targetId },
      select: {
        id: true,
        userId: true,
        mergedIntoId: true,
        identityStatus: true,
        internalNotes: true,
      },
    }),
  ]);
  if (!source || !target) {
    throw new CustomerIdentityError("Cliente no encontrado.");
  }
  if (source.mergedIntoId === target.id) {
    const existing = await tx.customerMerge.findUnique({
      where: { sourceCustomerId: source.id },
      select: { id: true, summary: true },
    });
    if (existing) {
      const stored = existing.summary as unknown as Omit<
        MergeSummary,
        "mergeId" | "sourceCustomerId" | "targetCustomerId"
      >;
      return {
        mergeId: existing.id,
        sourceCustomerId: source.id,
        targetCustomerId: target.id,
        movedBookings: stored.movedBookings ?? 0,
        movedContacts: stored.movedContacts ?? 0,
        movedSeries: stored.movedSeries ?? 0,
        movedEnrollments: stored.movedEnrollments ?? 0,
        movedWaitlistEntries: stored.movedWaitlistEntries ?? 0,
        movedHolds: stored.movedHolds ?? 0,
        mergedNotes: stored.mergedNotes ?? false,
        transferredUserId: stored.transferredUserId ?? null,
        absorbedUserId: stored.absorbedUserId ?? null,
      };
    }
    throw new CustomerIdentityError(
      "La ficha ya está fusionada en otro cliente.",
      "conflict",
    );
  }
  if (source.mergedIntoId) {
    throw new CustomerIdentityError(
      "La ficha origen ya está fusionada en otro cliente.",
      "conflict",
    );
  }
  if (target.mergedIntoId) {
    throw new CustomerIdentityError(
      "La ficha destino está fusionada en otro cliente.",
      "conflict",
    );
  }

  const dual = mergeRequiresDualConfirmation(source, target);
  let transferredUserId: string | null = null;
  let absorbedUserId: string | null = null;
  const confirmationIds: string[] = [];

  if (dual) {
    const expectedEvidence = identitiesMergeEvidence(source.id, target.id);
    const users = await tx.user.findMany({
      where: { id: { in: [source.userId!, target.userId!] } },
      select: { id: true, emailVerified: true },
    });
    if (
      users.length !== 2 ||
      users.some((user) => !user.emailVerified) ||
      source.identityStatus !== "verified" ||
      target.identityStatus !== "verified"
    ) {
      throw new CustomerIdentityError(
        "Ambas cuentas deben tener identidad verificada para fusionarse.",
        "identity_unverified",
      );
    }
    const confirmations = await tx.customerIdentityVerification.findMany({
      where: {
        purpose: "merge_accounts",
        status: "verified",
        consumedAt: null,
        expiresAt: { gt: now },
        evidence: expectedEvidence,
        userId: { in: [source.userId!, target.userId!] },
      },
      select: { id: true, userId: true },
    });
    const confirmedUsers = new Set(confirmations.map((row) => row.userId));
    if (
      !confirmedUsers.has(source.userId!) ||
      !confirmedUsers.has(target.userId!)
    ) {
      throw new CustomerIdentityError(
        "Fusionar dos cuentas requiere la confirmación verificada de ambos titulares.",
        "dual_confirmation_required",
      );
    }
    confirmationIds.push(...confirmations.map((row) => row.id));
    await tx.customerIdentityVerification.updateMany({
      where: { id: { in: confirmationIds } },
      data: { consumedAt: now },
    });
    absorbedUserId = source.userId;
  } else if (source.userId && !target.userId) {
    transferredUserId = source.userId;
    const linkedUser = await tx.user.findUnique({
      where: { id: source.userId },
      select: { id: true, emailVerified: true },
    });
    if (!linkedUser || !linkedUser.emailVerified) {
      throw new CustomerIdentityError(
        "La cuenta vinculada a la ficha origen no está verificada.",
        "identity_unverified",
      );
    }
  }

  const sourceBookings = await tx.booking.findMany({
    where: { customerId: source.id },
    select: { id: true },
  });
  const sourceBookingIds = sourceBookings.map((row) => row.id);
  if (sourceBookingIds.length > 0) {
    await tx.booking.updateMany({
      where: { id: { in: sourceBookingIds } },
      data: { customerId: target.id },
    });
    await tx.bookingAccessToken.updateMany({
      where: { bookingId: { in: sourceBookingIds }, revokedAt: null },
      data: { revokedAt: now },
    });
  }

  // Mueve el resto de relaciones del cliente origen para que el tombstone no
  // conserve historial operativo (series, inscripciones, lista de espera,
  // retenciones). Se hace dentro de la misma transacción que la fusión.
  const [seriesMove, enrollmentMove, waitlistMove, holdMove] = await Promise.all([
    tx.series.updateMany({
      where: { customerId: source.id },
      data: { customerId: target.id },
    }),
    tx.groupSessionEnrollment.updateMany({
      where: { customerId: source.id },
      data: { customerId: target.id },
    }),
    tx.waitlistEntry.updateMany({
      where: { customerId: source.id },
      data: { customerId: target.id },
    }),
    tx.hold.updateMany({
      where: { customerId: source.id },
      data: { customerId: target.id },
    }),
  ]);
  const movedSeries = seriesMove.count;
  const movedEnrollments = enrollmentMove.count;
  const movedWaitlistEntries = waitlistMove.count;
  const movedHolds = holdMove.count;

  const [sourceContacts, targetContacts] = await Promise.all([
    tx.customerContact.findMany({
      where: { customerId: source.id },
      orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
    }),
    tx.customerContact.findMany({
      where: { customerId: target.id },
    }),
  ]);
  const targetByKey = new Map(
    targetContacts.map((contact) => [
      `${contact.type}:${contact.value}`,
      contact,
    ]),
  );
  const primaryTypes = new Set(
    targetContacts
      .filter((contact) => contact.isPrimary)
      .map((contact) => contact.type),
  );
  let movedContacts = 0;
  for (const contact of sourceContacts) {
    const key = `${contact.type}:${contact.value}`;
    const existing = targetByKey.get(key);
    if (existing) {
      if (contact.verifiedAt && !existing.verifiedAt) {
        await tx.customerContact.update({
          where: { id: existing.id },
          data: {
            verifiedAt: contact.verifiedAt,
            verificationSource: contact.verificationSource,
          },
        });
      }
      await tx.customerContact.delete({ where: { id: contact.id } });
      continue;
    }
    const keepPrimary = contact.isPrimary && !primaryTypes.has(contact.type);
    if (keepPrimary) primaryTypes.add(contact.type);
    await tx.customerContact.update({
      where: { id: contact.id },
      data: { customerId: target.id, isPrimary: keepPrimary },
    });
    targetByKey.set(key, { ...contact, isPrimary: keepPrimary });
    movedContacts += 1;
  }
  const remainingTargetContacts = await tx.customerContact.findMany({
    where: { customerId: target.id },
    select: { id: true, type: true, isPrimary: true, verifiedAt: true },
  });
  for (const type of ["phone", "email"] as const) {
    const ofType = remainingTargetContacts.filter(
      (contact) => contact.type === type,
    );
    if (
      ofType.length > 0 &&
      !ofType.some((contact) => contact.isPrimary)
    ) {
      const preferred =
        ofType.find((contact) => contact.verifiedAt) ?? ofType[0];
      await tx.customerContact.update({
        where: { id: preferred.id },
        data: { isPrimary: true },
      });
    }
  }

  await tx.customerBlockEvent.updateMany({
    where: { customerId: source.id },
    data: { customerId: target.id },
  });

  let mergedNotes = false;
  let nextNotes = target.internalNotes;
  if (source.internalNotes?.trim()) {
    mergedNotes = true;
    nextNotes = target.internalNotes?.trim()
      ? `${target.internalNotes}\n\n[Fusión de ficha ${source.id}]\n${source.internalNotes}`
      : source.internalNotes;
  }
  await tx.customer.update({
    where: { id: target.id },
    data: {
      ...(nextNotes !== target.internalNotes
        ? { internalNotes: nextNotes }
        : {}),
      // Conserva un bloqueo online activo al fusionar (nunca lo debilita).
      ...(isCustomerOnlineBlocked(source, now)
        ? {
            onlineBookingBlocked: source.onlineBookingBlocked,
            onlineBookingBlockedUntil: source.onlineBookingBlockedUntil,
            onlineBookingBlockReason: source.onlineBookingBlockReason,
            onlineBookingBlockedAt: source.onlineBookingBlockedAt,
            onlineBookingBlockedById: source.onlineBookingBlockedById,
          }
        : {}),
    },
  });

  await cancelPendingIdentityVerifications(tx, {
    customerId: source.id,
    now,
  });
  await cancelPendingIdentityVerifications(tx, {
    customerId: target.id,
    now,
    exceptIds: confirmationIds,
  });

  if (transferredUserId) {
    await revokeCustomerAccountLinks(tx, {
      customerId: source.id,
      actorUserId: input.actorUserId,
      now,
    });
    await tx.customer.update({
      where: { id: source.id },
      data: { userId: null, identityStatus: "legacy_unverified" },
    });
    await tx.customer.update({
      where: { id: target.id },
      data: { userId: transferredUserId, identityStatus: "verified" },
    });
    await verifyCustomerAccountLink(tx, {
      customerId: target.id,
      userId: transferredUserId,
      method: input.inheritedLinkMethod ?? "merge",
      evidence: input.inheritedLinkEvidence ?? `merge:${source.id}->${target.id}`,
      now,
    });
  } else if (absorbedUserId) {
    await revokeCustomerAccountLinks(tx, {
      userId: absorbedUserId,
      actorUserId: input.actorUserId,
      now,
    });
    await revokeCustomerAccountLinks(tx, {
      customerId: source.id,
      actorUserId: input.actorUserId,
      now,
    });
    await tx.customer.update({
      where: { id: source.id },
      data: { userId: null, identityStatus: "legacy_unverified" },
    });
    const mergeActor = await resolveAuditActor(tx, {
      actorUserId: input.actorUserId,
      channel: input.actorUserId ? "panel" : "system",
    });
    const sessionsRevoked = await tx.session.deleteMany({
      where: { userId: absorbedUserId },
    });
    if (sessionsRevoked.count > 0) {
      await writeAuditEvent(tx, {
        eventType: AUDIT_EVENT_TYPES.securitySessionsRevokedAll,
        entityType: "User",
        entityId: absorbedUserId,
        actor: mergeActor,
        reason: "Fusión de cuentas: sesiones de la cuenta absorbida revocadas",
        newValues: {
          sessionCount: sessionsRevoked.count,
          scope: "customer_merge",
        },
        customerVisible: false,
        createdAt: now,
      });
    }
    await tx.verification.deleteMany({
      where: { value: absorbedUserId },
    });
    await tx.user.delete({ where: { id: absorbedUserId } });
  }

  if (input.inheritedLinkMethod && isCustomerIdentityClaimMethod(input.inheritedLinkMethod)) {
    await tx.customer.update({
      where: { id: target.id },
      data: { identityStatus: "verified" },
    });
  }

  await tx.customer.update({
    where: { id: source.id },
    data: {
      mergedIntoId: target.id,
      mergedAt: now,
      active: false,
    },
  });

  const summaryData = {
    movedBookings: sourceBookingIds.length,
    movedContacts,
    movedSeries,
    movedEnrollments,
    movedWaitlistEntries,
    movedHolds,
    mergedNotes,
    transferredUserId,
    absorbedUserId,
  };
  const merge = await tx.customerMerge.create({
    data: {
      sourceCustomerId: source.id,
      targetCustomerId: target.id,
      actorUserId: input.actorUserId,
      reason: input.reason,
      absorbedUserId,
      idempotencyKey: input.idempotencyKey,
      summary: summaryData,
    },
    select: { id: true },
  });
  const customerMergeActor = await resolveAuditActor(tx, {
    actorUserId: input.actorUserId,
    channel: input.actorUserId ? "panel" : "system",
  });
  await writeAuditEvent(tx, {
    eventType: AUDIT_EVENT_TYPES.customerMerged,
    entityType: "Customer",
    entityId: source.id,
    actor: customerMergeActor,
    reason: input.reason,
    oldValues: {
      active: true,
      mergedIntoId: null,
      userId: source.userId,
    },
    newValues: {
      active: false,
      mergedIntoId: target.id,
      movedBookings: sourceBookingIds.length,
      movedContacts,
      movedSeries,
      movedEnrollments,
      movedWaitlistEntries,
      movedHolds,
      mergedNotes,
      sourceCustomerId: source.id,
      targetCustomerId: target.id,
      transferredUserId,
      absorbedUserId,
    },
    customerVisible: false,
    createdAt: now,
  });
  await writeAuditEvent(tx, {
    eventType: AUDIT_EVENT_TYPES.securityAlert,
    entityType: "Customer",
    entityId: source.id,
    actor: customerMergeActor,
    reason: "Fusión de cuentas de cliente",
    newValues: {
      scope: "customer_merge",
      sourceCustomerId: source.id,
      targetCustomerId: target.id,
      absorbedUserId,
      transferredUserId,
    },
    customerVisible: false,
    createdAt: now,
  });
  return {
    mergeId: merge.id,
    sourceCustomerId: source.id,
    targetCustomerId: target.id,
    ...summaryData,
  };
}

function isCustomerIdentityClaimMethod(
  method: CustomerAccountLinkMethod,
): boolean {
  return (
    method === "claim_contact" ||
    method === "claim_booking" ||
    method === "claim_review"
  );
}

export interface MergeSummary {
  mergeId: string;
  sourceCustomerId: string;
  targetCustomerId: string;
  movedBookings: number;
  movedContacts: number;
  movedSeries: number;
  movedEnrollments: number;
  movedWaitlistEntries: number;
  movedHolds: number;
  mergedNotes: boolean;
  transferredUserId: string | null;
  absorbedUserId: string | null;
}

async function applyVerifiedClaimTx(
  tx: Prisma.TransactionClient,
  input: {
    verificationId: string;
    customerId: string;
    userId: string;
    method: CustomerAccountLinkMethod;
    evidence: string;
    actorUserId?: string | null;
    now: Date;
  },
): Promise<string> {
  const recordIdentityLinked = async (customerId: string) => {
    const actor = input.actorUserId
      ? await resolveAuditActor(tx, {
          actorUserId: input.actorUserId,
          channel: "panel",
        })
      : customerAuditActor(input.userId, "web");
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.customerIdentityLinked,
      entityType: "Customer",
      entityId: customerId,
      actor,
      reason: `Identidad verificada (${input.method})`,
      oldValues: { userId: null },
      newValues: {
        userId: input.userId,
        identityStatus: "verified",
        verificationId: input.verificationId,
        method: input.method,
      },
      customerVisible: false,
      createdAt: input.now,
    });
  };
  const user = await tx.user.findUnique({
    where: { id: input.userId },
    select: {
      id: true,
      email: true,
      role: true,
      emailVerified: true,
      customer: { select: { id: true, mergedIntoId: true } },
    },
  });
  if (!user || user.role !== "customer" || !user.emailVerified) {
    throw new CustomerIdentityError(
      "La cuenta debe estar verificada para reclamar historial.",
      "forbidden",
    );
  }
  const ownCustomerId =
    user.customer && !user.customer.mergedIntoId ? user.customer.id : null;
  await lockCustomers(tx, [
    input.customerId,
    ...(ownCustomerId ? [ownCustomerId] : []),
  ]);
  const target = await tx.customer.findUnique({
    where: { id: input.customerId },
    select: { id: true, userId: true, mergedIntoId: true },
  });
  if (!target) {
    throw new CustomerIdentityError("Cliente no encontrado.");
  }
  if (target.mergedIntoId) {
    throw new CustomerIdentityError(
      "La ficha ya fue fusionada en otro cliente.",
      "conflict",
    );
  }
  if (target.userId === user.id) {
    await tx.customer.update({
      where: { id: target.id },
      data: { identityStatus: "verified" },
    });
    await markCustomerEmailContactVerified(
      tx,
      target.id,
      user.email,
      input.method,
      input.now,
    );
    await recordIdentityLinked(target.id);
    return target.id;
  }
  if (target.userId) {
    throw new CustomerIdentityError(
      "La ficha pertenece a otra cuenta; requiere fusión con confirmación.",
      "conflict",
    );
  }
  if (ownCustomerId) {
    const summary = await mergeCustomerRowsTx(tx, {
      sourceId: target.id,
      targetId: ownCustomerId,
      actorUserId: input.actorUserId ?? null,
      reason: `Reclamación verificada (${input.method})`,
      now: input.now,
      idempotencyKey: `claim:${input.verificationId}`,
      inheritedLinkMethod: input.method,
      inheritedLinkEvidence: input.evidence,
    });
    await markCustomerEmailContactVerified(
      tx,
      summary.targetCustomerId,
      user.email,
      input.method,
      input.now,
    );
    await recordIdentityLinked(summary.targetCustomerId);
    return summary.targetCustomerId;
  }
  const linked = await tx.customer.updateMany({
    where: { id: target.id, userId: null, mergedIntoId: null },
    data: { userId: user.id, identityStatus: "verified" },
  });
  if (linked.count !== 1) {
    throw new CustomerIdentityError(
      "La ficha cambió durante la reclamación. Inténtalo de nuevo.",
      "conflict",
    );
  }
  await verifyCustomerAccountLink(tx, {
    customerId: target.id,
    userId: user.id,
    method: input.method,
    evidence: input.evidence,
    now: input.now,
  });
  await markCustomerEmailContactVerified(
    tx,
    target.id,
    user.email,
    input.method,
    input.now,
  );
  await cancelPendingIdentityVerifications(tx, {
    customerId: target.id,
    now: input.now,
    exceptIds: [input.verificationId],
  });
  await recordIdentityLinked(target.id);
  return target.id;
}

export type ClaimVerificationResult =
  | { status: "verified"; customerId: string; verificationId: string }
  | { status: "awaiting_review"; customerId: string; verificationId: string };

export async function verifyCustomerClaimCode(input: {
  userId: string;
  verificationId: string;
  code: string;
  now?: Date;
}): Promise<ClaimVerificationResult> {
  const now = input.now ?? new Date();
  const code = input.code.trim();
  if (!/^\d{6}$/.test(code)) {
    throw new CustomerIdentityError("Código no válido o caducado.");
  }
  const outcome = await prisma.$transaction(
    async (
      tx,
    ): Promise<
      | { ok: true; result: ClaimVerificationResult }
      | { ok: false; kind: "invalid" | "too_many" }
    > => {
      const verification = await lockVerification(tx, input.verificationId);
      if (
        !verification ||
        verification.userId !== input.userId ||
        verification.purpose !== "claim_customer" ||
        verification.channel !== "email_otp" ||
        verification.consumedAt
      ) {
        return { ok: false, kind: "invalid" };
      }
      if (verification.expiresAt.getTime() <= now.getTime()) {
        await tx.customerIdentityVerification.update({
          where: { id: verification.id },
          data: { status: "expired" },
        });
        return { ok: false, kind: "invalid" };
      }
      if (verification.status !== "pending") {
        return { ok: false, kind: "invalid" };
      }
      if (verification.attempts >= verification.maxAttempts) {
        return { ok: false, kind: "too_many" };
      }
      const suppliedHash = hashIdentityVerificationCode(
        verification.id,
        code,
      );
      if (
        !verification.codeHash ||
        !safeEqualHex(suppliedHash, verification.codeHash)
      ) {
        const nextAttempts = verification.attempts + 1;
        await tx.customerIdentityVerification.update({
          where: { id: verification.id },
          data: {
            attempts: nextAttempts,
            ...(nextAttempts >= verification.maxAttempts
              ? { status: "expired" }
              : {}),
          },
        });
        return {
          ok: false,
          kind: nextAttempts >= verification.maxAttempts ? "too_many" : "invalid",
        };
      }
      const nextStatus = verification.requiresReview
        ? "awaiting_review"
        : "verified";
      await tx.customerIdentityVerification.update({
        where: { id: verification.id },
        data: {
          status: nextStatus,
          consumedAt: now,
          codeHash: null,
        },
      });
      if (verification.requiresReview) {
        await writeAuditEvent(tx, {
          eventType: AUDIT_EVENT_TYPES.customerClaimRequested,
          entityType: "Customer",
          entityId: verification.customerId,
          actor: customerAuditActor(input.userId, "web"),
          reason: "Reclamación de historial pendiente de revisión",
          newValues: {
            verificationId: verification.id,
            status: "awaiting_review",
          },
          customerVisible: false,
          createdAt: now,
        });
        return {
          ok: true,
          result: {
            status: "awaiting_review",
            customerId: verification.customerId,
            verificationId: verification.id,
          },
        };
      }
      const customerId = await applyVerifiedClaimTx(tx, {
        verificationId: verification.id,
        customerId: verification.customerId,
        userId: input.userId,
        method: "claim_contact",
        evidence: `claim_otp:${verification.id}`,
        now,
      });
      return {
        ok: true,
        result: {
          status: "verified",
          customerId,
          verificationId: verification.id,
        },
      };
    },
  );
  if (!outcome.ok) {
    if (outcome.kind === "too_many") {
      throw new CustomerIdentityError(
        "Demasiados intentos. Solicita un nuevo código de verificación.",
        "too_many",
      );
    }
    throw new CustomerIdentityError("Código no válido o caducado.");
  }
  return outcome.result;
}

export async function reviewCustomerClaim(input: {
  verificationId: string;
  reviewerUserId: string;
  approve: boolean;
  note?: string | null;
  now?: Date;
}): Promise<{ status: "verified" | "rejected"; customerId: string }> {
  const now = input.now ?? new Date();
  const note = input.note?.trim().slice(0, 500) || null;
  return prisma.$transaction(async (tx) => {
    const reviewer = await requireIdentityPermission(tx, input.reviewerUserId, "customer.review_claim");
    const verification = await lockVerification(tx, input.verificationId);
    if (
      !verification ||
      !["claim_customer", "claim_booking"].includes(verification.purpose) ||
      verification.status !== "awaiting_review"
    ) {
      throw new CustomerIdentityError(
        "La reclamación no está pendiente de revisión.",
        "conflict",
      );
    }
    if (verification.expiresAt.getTime() <= now.getTime()) {
      await tx.customerIdentityVerification.update({
        where: { id: verification.id },
        data: { status: "expired" },
      });
      throw new CustomerIdentityError(
        "La reclamación ha caducado. El cliente debe iniciar una nueva.",
        "expired",
      );
    }
    if (!verification.userId) {
      throw new CustomerIdentityError("Reclamación sin titular.");
    }
    if (!input.approve) {
      await tx.customerIdentityVerification.update({
        where: { id: verification.id },
        data: {
          status: "rejected",
          reviewedByUserId: reviewer.id,
          reviewedAt: now,
          reviewNote: note,
        },
      });
      await writeAuditEvent(tx, {
        eventType: AUDIT_EVENT_TYPES.customerClaimRejected,
        entityType: "Customer",
        entityId: verification.customerId,
        actor: await resolveAuditActor(tx, {
          actorUserId: input.reviewerUserId,
          channel: "panel",
        }),
        reason: note || "Reclamación rechazada",
        oldValues: { verificationId: verification.id, status: "awaiting_review" },
        newValues: { verificationId: verification.id, status: "rejected" },
        customerVisible: false,
        createdAt: now,
      });
      return { status: "rejected", customerId: verification.customerId };
    }
    const customerId = await applyVerifiedClaimTx(tx, {
      verificationId: verification.id,
      customerId: verification.customerId,
      userId: verification.userId,
      method: "claim_review",
      evidence: `claim_review:${verification.id}`,
      actorUserId: reviewer.id,
      now,
    });
    await tx.customerIdentityVerification.update({
      where: { id: verification.id },
      data: {
        status: "verified",
        consumedAt: now,
        reviewedByUserId: reviewer.id,
        reviewedAt: now,
        reviewNote: note,
      },
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.customerClaimApproved,
      entityType: "Customer",
      entityId: verification.customerId,
      actor: await resolveAuditActor(tx, {
        actorUserId: input.reviewerUserId,
        channel: "panel",
      }),
      reason: note || "Reclamación aprobada",
      oldValues: { verificationId: verification.id, status: "awaiting_review" },
      newValues: { verificationId: verification.id, status: "verified" },
      customerVisible: false,
      createdAt: now,
    });
    return { status: "verified", customerId };
  });
}

/**
 * Reclama la ficha de una reserva de invitado solo si la reserva tiene la
 * verificación de correo completada y la cuenta verificada comparte ese correo.
 */
export async function claimCustomerFromVerifiedBooking(input: {
  userId: string;
  reference: string;
  now?: Date;
}): Promise<ClaimVerificationResult & { alreadyLinked?: boolean }> {
  const now = input.now ?? new Date();
  const reference = input.reference.trim();
  if (!reference) {
    throw new CustomerIdentityError("Indica la referencia de una reserva.");
  }
  try {
    return await prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({
        where: { id: input.userId },
        select: {
          id: true,
          email: true,
          role: true,
          emailVerified: true,
          customer: { select: { id: true, mergedIntoId: true } },
        },
      });
      if (!user || user.role !== "customer" || !user.emailVerified) {
        throw new CustomerIdentityError(
          "Verifica tu correo antes de reclamar una reserva.",
          "forbidden",
        );
      }
      const booking = await tx.booking.findUnique({
        where: { reference },
        select: {
          id: true,
          customerId: true,
          guestEmailVerifiedAt: true,
          customer: {
            select: {
              id: true,
              userId: true,
              mergedIntoId: true,
              email: true,
              phone: true,
            },
          },
        },
      });
      if (!booking) {
        throw new CustomerIdentityError("No se pudo verificar la reserva.");
      }
      if (!booking.guestEmailVerifiedAt) {
        throw new CustomerIdentityError(
          "La reserva aún no tiene el correo verificado.",
          "booking_unverified",
        );
      }
      if (booking.customer.mergedIntoId) {
        throw new CustomerIdentityError(
          "La ficha de la reserva ya está fusionada.",
          "conflict",
        );
      }
      if (booking.customer.userId && booking.customer.userId !== user.id) {
        throw new CustomerIdentityError(
          "La reserva pertenece a otra cuenta.",
          "conflict",
        );
      }
      const { contacts } = await customerClaimContacts(tx, booking.customer);
      const email = normalizeEmail(user.email);
      const emailMatches = contacts.some(
        (contact) =>
          contact.type === "email" &&
          normalizeEmail(contact.value) === email,
      );
      if (!emailMatches) {
        throw new CustomerIdentityError(
          "El correo de tu cuenta no coincide con la reserva.",
        );
      }
      if (booking.customer.userId === user.id) {
        return {
          status: "verified" as const,
          customerId: booking.customer.id,
          verificationId: "",
          alreadyLinked: true,
        };
      }
      await lockCustomers(tx, [
        booking.customer.id,
        ...(user.customer && !user.customer.mergedIntoId
          ? [user.customer.id]
          : []),
      ]);
      const target = await tx.customer.findUnique({
        where: { id: booking.customerId },
        select: { id: true, userId: true, mergedIntoId: true, email: true, phone: true },
      });
      if (!target || target.mergedIntoId) {
        throw new CustomerIdentityError(
          "La ficha de la reserva ya no está disponible.",
          "conflict",
        );
      }
      if (target.userId === user.id) {
        return {
          status: "verified" as const,
          customerId: target.id,
          verificationId: "",
          alreadyLinked: true,
        };
      }
      if (target.userId) {
        throw new CustomerIdentityError(
          "La reserva pertenece a otra cuenta.",
          "conflict",
        );
      }
      const targetContacts = await customerClaimContacts(tx, target);
      const otherMatches = await findOtherMatchingCustomers(tx, {
        customerId: target.id,
        contacts: targetContacts.contacts,
        excludeCustomerId:
          user.customer && !user.customer.mergedIntoId
            ? user.customer.id
            : null,
      });
      const requiresReview = claimNeedsReview(otherMatches);
      await cancelPendingIdentityVerifications(tx, {
        customerId: target.id,
        userId: user.id,
        purpose: ["claim_customer", "claim_booking"],
        now,
      });
      const verificationId = randomUUID();
      const expiresAt = new Date(now.getTime() + CUSTOMER_CLAIM_OTP_TTL_MS);
      await tx.customerIdentityVerification.create({
        data: {
          id: verificationId,
          customerId: target.id,
          userId: user.id,
          bookingId: booking.id,
          purpose: "claim_booking",
          channel: "verified_booking",
          status: requiresReview ? "awaiting_review" : "verified",
          expiresAt,
          attempts: 0,
          maxAttempts: CUSTOMER_CLAIM_MAX_ATTEMPTS,
          consumedAt: requiresReview ? null : now,
          requiresReview,
          evidence: `verified_booking:${booking.id}`,
        },
      });
      if (requiresReview) {
        await writeAuditEvent(tx, {
          eventType: AUDIT_EVENT_TYPES.customerClaimRequested,
          entityType: "Customer",
          entityId: target.id,
          actor: customerAuditActor(user.id, "web"),
          reason: "Reclamación de historial pendiente de revisión",
          newValues: {
            verificationId,
            status: "awaiting_review",
          },
          customerVisible: false,
          createdAt: now,
        });
        return {
          status: "awaiting_review" as const,
          customerId: target.id,
          verificationId,
        };
      }
      const customerId = await applyVerifiedClaimTx(tx, {
        verificationId,
        customerId: target.id,
        userId: user.id,
        method: "claim_booking",
        evidence: `verified_booking:${booking.id}`,
        now,
      });
      await markCustomerEmailContactVerified(
        tx,
        customerId,
        user.email,
        "verified_booking",
        now,
      );
      return {
        status: "verified" as const,
        customerId,
        verificationId,
      };
    });
  } catch (error) {
    if (isUniqueViolation(error)) {
      throw new CustomerIdentityError(
        "La ficha cambió durante la reclamación. Inténtalo de nuevo.",
        "conflict",
      );
    }
    throw error;
  }
}

export async function mergeCustomers(input: {
  sourceCustomerId: string;
  targetCustomerId: string;
  actorUserId: string;
  reason: string;
  idempotencyKey?: string | null;
  now?: Date;
}): Promise<MergeSummary> {
  const now = input.now ?? new Date();
  const reason = input.reason.trim();
  if (!reason) {
    throw new CustomerIdentityError(
      "Indica el motivo de la fusión.",
    );
  }
  if (reason.length > 500) {
    throw new CustomerIdentityError(
      "El motivo no puede superar los 500 caracteres.",
    );
  }
  try {
    return await prisma.$transaction(async (tx) => {
      await requireIdentityPermission(tx, input.actorUserId, "customer.merge");
      if (input.idempotencyKey) {
        const existing = await tx.customerMerge.findUnique({
          where: { idempotencyKey: input.idempotencyKey },
          select: {
            id: true,
            sourceCustomerId: true,
            targetCustomerId: true,
            summary: true,
          },
        });
        if (existing) {
          if (
            existing.sourceCustomerId !== input.sourceCustomerId ||
            existing.targetCustomerId !== input.targetCustomerId
          ) {
            throw new CustomerIdentityError(
              "La clave de idempotencia ya se usó para otra fusión.",
              "conflict",
            );
          }
          const stored = existing.summary as unknown as Partial<MergeSummary>;
          return {
            mergeId: existing.id,
            sourceCustomerId: input.sourceCustomerId,
            targetCustomerId: input.targetCustomerId,
            movedBookings: stored.movedBookings ?? 0,
            movedContacts: stored.movedContacts ?? 0,
            movedSeries: stored.movedSeries ?? 0,
            movedEnrollments: stored.movedEnrollments ?? 0,
            movedWaitlistEntries: stored.movedWaitlistEntries ?? 0,
            movedHolds: stored.movedHolds ?? 0,
            mergedNotes: stored.mergedNotes ?? false,
            transferredUserId: stored.transferredUserId ?? null,
            absorbedUserId: stored.absorbedUserId ?? null,
          };
        }
      }
      const summary = await mergeCustomerRowsTx(tx, {
        sourceId: input.sourceCustomerId,
        targetId: input.targetCustomerId,
        actorUserId: input.actorUserId,
        reason,
        now,
        idempotencyKey: input.idempotencyKey ?? null,
      });
      return summary;
    });
  } catch (error) {
    if (isUniqueViolation(error) && input.idempotencyKey) {
      const existing = await prisma.customerMerge.findUnique({
        where: { idempotencyKey: input.idempotencyKey },
        select: {
          id: true,
          sourceCustomerId: true,
          targetCustomerId: true,
          summary: true,
        },
      });
      if (existing) {
        if (
          existing.sourceCustomerId !== input.sourceCustomerId ||
          existing.targetCustomerId !== input.targetCustomerId
        ) {
          throw new CustomerIdentityError(
            "La clave de idempotencia ya se usó para otra fusión.",
            "conflict",
          );
        }
        const stored = existing.summary as unknown as Partial<MergeSummary>;
        return {
          mergeId: existing.id,
          sourceCustomerId: input.sourceCustomerId,
          targetCustomerId: input.targetCustomerId,
          movedBookings: stored.movedBookings ?? 0,
          movedContacts: stored.movedContacts ?? 0,
          movedSeries: stored.movedSeries ?? 0,
          movedEnrollments: stored.movedEnrollments ?? 0,
          movedWaitlistEntries: stored.movedWaitlistEntries ?? 0,
          movedHolds: stored.movedHolds ?? 0,
          mergedNotes: stored.mergedNotes ?? false,
          transferredUserId: stored.transferredUserId ?? null,
          absorbedUserId: stored.absorbedUserId ?? null,
        };
      }
    }
    throw error;
  }
}

export interface RequestedMergeConfirmation {
  userId: string;
  customerId: string;
  email: string;
  verificationId: string;
  code: string;
  expiresAt: Date;
}

/**
 * Genera OTPs para que ambos titulares confirmen la fusión de dos cuentas.
 * La acción que envía los correos nunca devuelve los códigos al actor.
 */
export async function requestAccountMergeConfirmations(input: {
  sourceCustomerId: string;
  targetCustomerId: string;
  actorUserId: string;
  now?: Date;
}): Promise<RequestedMergeConfirmation[]> {
  const now = input.now ?? new Date();
  return prisma.$transaction(async (tx) => {
    await requireIdentityPermission(tx, input.actorUserId, "customer.merge");
    if (input.sourceCustomerId === input.targetCustomerId) {
      throw new CustomerIdentityError(
        "No se puede fusionar un cliente consigo mismo.",
      );
    }
    const [source, target] = await Promise.all([
      tx.customer.findUnique({
        where: { id: input.sourceCustomerId },
        select: {
          id: true,
          userId: true,
          mergedIntoId: true,
          identityStatus: true,
        },
      }),
      tx.customer.findUnique({
        where: { id: input.targetCustomerId },
        select: {
          id: true,
          userId: true,
          mergedIntoId: true,
          identityStatus: true,
        },
      }),
    ]);
    if (!source || !target) {
      throw new CustomerIdentityError("Cliente no encontrado.");
    }
    if (source.mergedIntoId || target.mergedIntoId) {
      throw new CustomerIdentityError(
        "Alguna de las fichas ya está fusionada.",
        "conflict",
      );
    }
    if (!mergeRequiresDualConfirmation(source, target)) {
      throw new CustomerIdentityError(
        "Solo se solicita confirmación cuando ambas fichas tienen cuentas distintas.",
      );
    }
    const users = await tx.user.findMany({
      where: { id: { in: [source.userId!, target.userId!] } },
      select: { id: true, email: true, emailVerified: true },
    });
    if (
      users.length !== 2 ||
      users.some((user) => !user.emailVerified) ||
      source.identityStatus !== "verified" ||
      target.identityStatus !== "verified"
    ) {
      throw new CustomerIdentityError(
        "Ambas cuentas deben tener identidad verificada para fusionarse.",
        "identity_unverified",
      );
    }
    const evidence = identitiesMergeEvidence(source.id, target.id);
    await cancelPendingIdentityVerifications(tx, {
      purpose: "merge_accounts",
      userId: source.userId!,
      now,
    });
    await cancelPendingIdentityVerifications(tx, {
      purpose: "merge_accounts",
      userId: target.userId!,
      now,
    });
    const results: RequestedMergeConfirmation[] = [];
    for (const [customerId, userId] of [
      [source.id, source.userId!],
      [target.id, target.userId!],
    ] as const) {
      const user = users.find((entry) => entry.id === userId)!;
      const verificationId = randomUUID();
      const code = randomInt(0, 1_000_000).toString().padStart(6, "0");
      const expiresAt = new Date(
        now.getTime() + ACCOUNT_MERGE_CONFIRMATION_TTL_MS,
      );
      await tx.customerIdentityVerification.create({
        data: {
          id: verificationId,
          customerId,
          userId,
          purpose: "merge_accounts",
          channel: "email_otp",
          status: "pending",
          codeHash: hashIdentityVerificationCode(verificationId, code),
          expiresAt,
          maxAttempts: ACCOUNT_MERGE_CONFIRMATION_MAX_ATTEMPTS,
          evidence,
        },
      });
      results.push({
        userId,
        customerId,
        email: user.email,
        verificationId,
        code,
        expiresAt,
      });
    }
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.customerMergeRequested,
      entityType: "Customer",
      entityId: source.id,
      actor: await resolveAuditActor(tx, {
        actorUserId: input.actorUserId,
        channel: "panel",
      }),
      reason: "Códigos de confirmación de fusión enviados a ambos titulares",
      newValues: {
        sourceCustomerId: source.id,
        targetCustomerId: target.id,
      },
      customerVisible: false,
      createdAt: now,
    });
    return results;
  });
}

export async function confirmAccountMerge(input: {
  userId: string;
  verificationId: string;
  code: string;
  now?: Date;
}): Promise<{ verificationId: string }> {
  const now = input.now ?? new Date();
  const code = input.code.trim();
  if (!/^\d{6}$/.test(code)) {
    throw new CustomerIdentityError("Código no válido o caducado.");
  }
  const outcome = await prisma.$transaction(
    async (
      tx,
    ): Promise<
      | { ok: true }
      | { ok: false; kind: "invalid" | "too_many" }
    > => {
      const verification = await lockVerification(tx, input.verificationId);
      if (
        !verification ||
        verification.userId !== input.userId ||
        verification.purpose !== "merge_accounts" ||
        verification.channel !== "email_otp" ||
        verification.status !== "pending" ||
        verification.consumedAt
      ) {
        return { ok: false, kind: "invalid" };
      }
      if (verification.expiresAt.getTime() <= now.getTime()) {
        await tx.customerIdentityVerification.update({
          where: { id: verification.id },
          data: { status: "expired" },
        });
        return { ok: false, kind: "invalid" };
      }
      if (verification.attempts >= verification.maxAttempts) {
        return { ok: false, kind: "too_many" };
      }
      const suppliedHash = hashIdentityVerificationCode(
        verification.id,
        code,
      );
      if (
        !verification.codeHash ||
        !safeEqualHex(suppliedHash, verification.codeHash)
      ) {
        const nextAttempts = verification.attempts + 1;
        await tx.customerIdentityVerification.update({
          where: { id: verification.id },
          data: {
            attempts: nextAttempts,
            ...(nextAttempts >= verification.maxAttempts
              ? { status: "expired" }
              : {}),
          },
        });
        return {
          ok: false,
          kind: nextAttempts >= verification.maxAttempts ? "too_many" : "invalid",
        };
      }
      await tx.customerIdentityVerification.update({
        where: { id: verification.id },
        data: {
          status: "verified",
          codeHash: null,
        },
      });
      await writeAuditEvent(tx, {
        eventType: AUDIT_EVENT_TYPES.customerMergeConfirmed,
        entityType: "Customer",
        entityId: verification.customerId,
        actor: customerAuditActor(input.userId, "web"),
        reason: "Confirmación de fusión validada",
        oldValues: { verificationId: verification.id, status: "pending" },
        newValues: { verificationId: verification.id, status: "verified" },
        customerVisible: false,
        createdAt: now,
      });
      return { ok: true };
    },
  );
  if (!outcome.ok) {
    if (outcome.kind === "too_many") {
      throw new CustomerIdentityError(
        "Demasiados intentos. Solicita nuevos códigos de confirmación.",
        "too_many",
      );
    }
    throw new CustomerIdentityError("Código no válido o caducado.");
  }
  return { verificationId: input.verificationId };
}
