import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Prisma, PrismaClient } from "@prisma/client";

import { prisma } from "../lib/prisma";
import {
  AUDIT_EVENT_TYPES,
  customerAuditActor,
  resolveAuditActor,
  writeAuditEvent,
} from "./audit";
import { getPrimaryCustomerEmail } from "./customer-contacts";
import { PermissionDeniedError, requireUserPermission } from "./rbac";
import {
  createOrUpdatePendingAccountLink,
  linkCustomerManually,
  revokeCustomerAccountLinks,
  verifyCustomerIdentityInTransaction,
  cancelPendingIdentityVerifications,
} from "./customer-identity";

const INVITATION_PREFIX = "customer-invite:";
const INVITATION_TTL_MS = 48 * 60 * 60_000;

export class CustomerAccountError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CustomerAccountError";
  }
}

export class InvitationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "InvitationError";
  }
}

export function hashInvitationToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function invitationIdentifier(token: string): string {
  return `${INVITATION_PREFIX}${hashInvitationToken(token)}`;
}

/** Removes any pending invitation tokens for a user. */
export async function deleteUserInvitations(
  tx: Prisma.TransactionClient,
  userId: string,
): Promise<void> {
  await tx.verification.deleteMany({
    where: { value: userId, identifier: { startsWith: INVITATION_PREFIX } },
  });
}

export async function createInvitationRecord(
  tx: Prisma.TransactionClient,
  userId: string,
): Promise<string> {
  const token = randomBytes(32).toString("base64url");
  await tx.verification.deleteMany({
    where: { value: userId, identifier: { startsWith: INVITATION_PREFIX } },
  });
  await tx.verification.create({
    data: {
      id: randomUUID(),
      identifier: invitationIdentifier(token),
      value: userId,
      expiresAt: new Date(Date.now() + INVITATION_TTL_MS),
    },
  });
  return token;
}

function customerEmail(value: string | null): string {
  const email = value?.trim().toLowerCase() ?? "";
  if (!email) {
    throw new CustomerAccountError(
      "Añade un correo electrónico al cliente antes de crear su acceso.",
    );
  }
  return email;
}

async function requireAccountManager(
  tx: Prisma.TransactionClient,
  actorUserId: string | null | undefined,
): Promise<void> {
  if (!actorUserId) {
    throw new CustomerAccountError("No tienes permiso para gestionar cuentas de cliente.");
  }
  try {
    await requireUserPermission(tx, actorUserId, "customer.manage_accounts");
  } catch (error) {
    if (error instanceof PermissionDeniedError) {
      throw new CustomerAccountError("No tienes permiso para gestionar cuentas de cliente.");
    }
    throw error;
  }
}

export async function inviteCustomerAccount(
  client: PrismaClient,
  customerId: string,
  actorUserId: string,
): Promise<{ userId: string; email: string; name: string; token: string }> {
  return client.$transaction(async (tx) => {
    await requireAccountManager(tx, actorUserId);
    const customer = await tx.customer.findUnique({
      where: { id: customerId },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        userId: true,
        contacts: { select: { type: true, value: true, isPrimary: true } },
      },
    });
    if (!customer) throw new CustomerAccountError("Cliente no encontrado.");
    if (customer.userId) {
      throw new CustomerAccountError("Este cliente ya tiene una cuenta web vinculada.");
    }
    const email = customerEmail(getPrimaryCustomerEmail(customer.contacts));
    const existing = await tx.user.findUnique({
      where: { email },
      select: { id: true, role: true },
    });
    if (existing) {
      throw new CustomerAccountError(
        "Ya existe una cuenta con ese correo. Usa «Vincular cuenta» para asociarla.",
      );
    }
    const userId = randomUUID();
    const name = `${customer.firstName} ${customer.lastName}`.trim();
    await tx.user.create({
      data: {
        id: userId,
        name,
        email,
        emailVerified: false,
        role: "customer",
      },
    });
    const linked = await tx.customer.updateMany({
      where: { id: customer.id, userId: null },
      data: { userId },
    });
    if (linked.count !== 1) {
      throw new CustomerAccountError("El cliente ya tiene una cuenta web vinculada.");
    }
    await createOrUpdatePendingAccountLink(tx, {
      customerId: customer.id,
      userId,
      method: "invitation",
      evidence: "invitation_sent",
    });
    const token = await createInvitationRecord(tx, userId);
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.customerInvitationSent,
      entityType: "Customer",
      entityId: customer.id,
      actor: await resolveAuditActor(tx, {
        actorUserId,
        channel: "panel",
      }),
      reason: "Invitación de cuenta de cliente creada",
      oldValues: { userId: null },
      newValues: { userId, method: "invitation", status: "pending" },
      customerVisible: false,
    });
    return { userId, email, name, token };
  });
}

export async function resendCustomerInvitation(
  client: PrismaClient,
  customerId: string,
  actorUserId: string,
): Promise<
  | { mode: "invitation"; token: string; user: { id: string; email: string; name: string } }
  | { mode: "verification"; user: { id: string; email: string; name: string } }
> {
  const actor = await client.user.findUnique({
    where: { id: actorUserId },
    select: { id: true },
  });
  if (!actor) throw new CustomerAccountError("No tienes permiso para gestionar cuentas de cliente.");
  try {
    await requireUserPermission(client, actorUserId, "customer.manage_accounts");
  } catch (error) {
    if (error instanceof PermissionDeniedError) {
      throw new CustomerAccountError("No tienes permiso para gestionar cuentas de cliente.");
    }
    throw error;
  }
  const customer = await client.customer.findUnique({
    where: { id: customerId },
    select: {
      id: true,
      user: {
        select: {
          id: true,
          email: true,
          name: true,
          emailVerified: true,
          role: true,
          accounts: { select: { id: true }, take: 1 },
        },
      },
    },
  });
  if (!customer) throw new CustomerAccountError("Cliente no encontrado.");
  if (!customer.user) {
    throw new CustomerAccountError(
      "Este cliente no tiene cuenta web. Usa «Crear acceso / Invitar» primero.",
    );
  }
  if (customer.user.role !== "customer") {
    throw new CustomerAccountError("La cuenta vinculada no es de cliente.");
  }
  if (customer.user.emailVerified) {
    throw new CustomerAccountError("La cuenta ya está verificada.");
  }
  const user = {
    id: customer.user.id,
    email: customer.user.email,
    name: customer.user.name,
  };
  if (customer.user.accounts.length > 0) {
    return { mode: "verification", user };
  }
  const token = await client.$transaction((tx) => createInvitationRecord(tx, user.id));
  return { mode: "invitation", token, user };
}

export async function linkCustomerAccount(
  _client: PrismaClient,
  customerId: string,
  rawEmail: string,
  actorUserId?: string | null,
): Promise<{ userId: string; email: string; verified: boolean }> {
  const result = await linkCustomerManually({
    customerId,
    rawEmail,
    actorUserId,
  });
  return { userId: result.userId, email: result.email, verified: true };
}

export async function unlinkCustomerAccount(
  client: PrismaClient,
  customerId: string,
  actorUserId: string,
): Promise<{ removedPendingUser: boolean; email: string | null }> {
  return client.$transaction(async (tx) => {
    await requireAccountManager(tx, actorUserId);
    const customer = await tx.customer.findUnique({
      where: { id: customerId },
      select: { id: true, userId: true },
    });
    if (!customer) throw new CustomerAccountError("Cliente no encontrado.");
    if (!customer.userId) {
      throw new CustomerAccountError("Este cliente no tiene cuenta web vinculada.");
    }
    const user = await tx.user.findUnique({
      where: { id: customer.userId },
      select: {
        id: true,
        email: true,
        emailVerified: true,
        role: true,
        accounts: { select: { id: true }, take: 1 },
      },
    });
    await tx.customer.update({
      where: { id: customer.id },
      data: { userId: null },
    });
    await revokeCustomerAccountLinks(tx, {
      customerId: customer.id,
      actorUserId: actorUserId ?? null,
    });
    await cancelPendingIdentityVerifications(tx, { customerId: customer.id });
    await tx.verification.deleteMany({
      where: {
        value: customer.userId,
        identifier: { startsWith: INVITATION_PREFIX },
      },
    });
    const sessionsRevoked = await tx.session.deleteMany({
      where: { userId: customer.userId },
    });
    const actor = await resolveAuditActor(tx, {
      actorUserId,
      channel: "panel",
    });
    const removePending =
      Boolean(user) &&
      user!.role === "customer" &&
      !user!.emailVerified &&
      user!.accounts.length === 0;
    if (removePending) {
      await tx.user.deleteMany({ where: { id: customer.userId, role: "customer" } });
    }
    if (sessionsRevoked.count > 0) {
      await writeAuditEvent(tx, {
        eventType: AUDIT_EVENT_TYPES.securitySessionsRevokedAll,
        entityType: "User",
        entityId: customer.userId,
        actor,
        reason: "Cuenta web desvinculada: sesiones revocadas",
        newValues: {
          sessionCount: sessionsRevoked.count,
          scope: "customer_unlink",
        },
        customerVisible: false,
      });
      await writeAuditEvent(tx, {
        eventType: AUDIT_EVENT_TYPES.securityAlert,
        entityType: "User",
        entityId: customer.userId,
        actor,
        reason: "Sesiones revocadas al desvincular cuenta web",
        newValues: {
          sessionCount: sessionsRevoked.count,
          scope: "customer_unlink",
        },
        customerVisible: false,
      });
    }
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.customerIdentityUnlinked,
      entityType: "Customer",
      entityId: customer.id,
      actor,
      reason: removePending
        ? "Invitación pendiente eliminada y cuenta desvinculada"
        : "Cuenta web desvinculada",
      oldValues: { userId: customer.userId },
      newValues: { userId: null },
      customerVisible: false,
    });
    return {
      removedPendingUser: removePending,
      email: user?.email ?? null,
    };
  });
}

export async function getPendingInvitation(rawToken: string) {
  if (!rawToken || rawToken.length < 20 || rawToken.length > 200) return null;
  const verification = await prisma.verification.findFirst({
    where: { identifier: invitationIdentifier(rawToken) },
    orderBy: { createdAt: "desc" },
  });
  if (!verification || verification.expiresAt.getTime() <= Date.now()) return null;
  const user = await prisma.user.findUnique({
    where: { id: verification.value },
    select: { id: true, name: true, email: true, role: true, emailVerified: true },
  });
  if (!user) return null;
  return { verificationId: verification.id, user };
}

export async function acceptCustomerInvitation(input: {
  rawToken: string;
  passwordHash: string;
}): Promise<{ userId: string; role: string }> {
  return prisma.$transaction(async (tx) => {
    const verification = await tx.verification.findFirst({
      where: { identifier: invitationIdentifier(input.rawToken) },
      orderBy: { createdAt: "desc" },
    });
    if (!verification || verification.expiresAt.getTime() <= Date.now()) {
      throw new InvitationError("El enlace no es válido o ha caducado. Pide uno nuevo al negocio.");
    }
    const user = await tx.user.findUnique({
      where: { id: verification.value },
      select: { id: true, role: true, emailVerified: true },
    });
    if (!user) {
      throw new InvitationError("El enlace no es válido o ha caducado. Pide uno nuevo al negocio.");
    }
    if (user.emailVerified) {
      throw new InvitationError("Esta cuenta ya está activada. Puedes iniciar sesión.");
    }
    const account = await tx.account.findFirst({
      where: { userId: user.id, providerId: "credential" },
      select: { id: true },
    });
    if (account) {
      await tx.account.update({
        where: { id: account.id },
        data: { password: input.passwordHash },
      });
    } else {
      await tx.account.create({
        data: {
          id: randomUUID(),
          providerId: "credential",
          accountId: user.id,
          userId: user.id,
          password: input.passwordHash,
        },
      });
    }
    await tx.user.update({
      where: { id: user.id },
      data: { emailVerified: true },
    });
    await verifyCustomerIdentityInTransaction(tx, {
      userId: user.id,
      method: "invitation",
      evidence: "invitation_accepted",
    });
    await tx.verification.deleteMany({
      where: {
        value: user.id,
        identifier: { startsWith: INVITATION_PREFIX },
      },
    });
    const linkedCustomer = await tx.customer.findUnique({
      where: { userId: user.id },
      select: { id: true },
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.customerInvitationAccepted,
      entityType: linkedCustomer ? "Customer" : "User",
      entityId: linkedCustomer?.id ?? user.id,
      actor: customerAuditActor(user.id, "web"),
      reason: "Invitación aceptada y cuenta verificada",
      newValues: { method: "invitation", status: "verified" },
      customerVisible: false,
    });
    return { userId: user.id, role: user.role };
  });
}
