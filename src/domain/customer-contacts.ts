import type { Prisma, PrismaClient } from "@prisma/client";

import { prisma } from "../lib/prisma";
import {
  AUDIT_EVENT_TYPES,
  resolveAuditActor,
  writeAuditEvent,
  type AuditActorInput,
} from "./audit";
import { BookingError } from "./booking-error";
import { normalizePhone } from "./phone";
import { requireUserPermission } from "./rbac";

type DbClient = Prisma.TransactionClient | PrismaClient;

export class CustomerBlockError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CustomerBlockError";
  }
}

export type CustomerContactLike = {
  type: string;
  value: string;
  isPrimary: boolean;
};

/**
 * Devuelve el contacto primario del tipo indicado. `CustomerContact` es la
 * única autoridad de contacto: los consumidores no deben leer columnas
 * inexistentes en `Customer` ni asumir que el primer contacto es el primario.
 */
export function getPrimaryCustomerContact(
  contacts: readonly CustomerContactLike[] | null | undefined,
  type: "phone" | "email",
): CustomerContactLike | null {
  if (!contacts || contacts.length === 0) return null;
  return contacts.find((contact) => contact.type === type && contact.isPrimary) ?? null;
}

export function getPrimaryCustomerPhone(
  contacts: readonly CustomerContactLike[] | null | undefined,
): string | null {
  return getPrimaryCustomerContact(contacts, "phone")?.value ?? null;
}

export function getPrimaryCustomerEmail(
  contacts: readonly CustomerContactLike[] | null | undefined,
): string | null {
  return getPrimaryCustomerContact(contacts, "email")?.value ?? null;
}

export async function createCustomerWithContacts(
  db: DbClient,
  input: {
    firstName: string;
    lastName: string;
    phone: string;
    email?: string | null;
    userId?: string | null;
    internalNotes?: string | null;
    actor?: AuditActorInput;
  },
): Promise<{ id: string }> {
  const phone = normalizePhone(input.phone);
  if (!phone) throw new Error("Teléfono no válido.");
  const email = input.email?.trim().toLowerCase() || null;
  const customer = await db.customer.create({
    data: {
      firstName: input.firstName,
      lastName: input.lastName,
      ...(input.userId ? { userId: input.userId } : {}),
      ...(input.internalNotes !== undefined ? { internalNotes: input.internalNotes } : {}),
    },
    select: { id: true },
  });
  await syncPrimaryContacts(db, customer.id, { phone, email });
  await writeAuditEvent(db, {
    eventType: AUDIT_EVENT_TYPES.customerCreated,
    entityType: "Customer",
    entityId: customer.id,
    actor:
      input.actor ??
      ({ type: "system", channel: "system" } satisfies AuditActorInput),
    newValues: {
      active: true,
      onlineBookingBlocked: false,
      hasPhone: Boolean(phone),
      hasEmail: Boolean(email),
      hasInternalNotes: Boolean(input.internalNotes),
    },
    customerVisible: false,
  });
  return customer;
}

/**
 * Mantiene la tabla normalizada CustomerContact como única autoridad de
 * contacto del cliente. `Customer` no conserva columnas phone/email. Los
 * contactos permiten compartir teléfonos entre clientes y distinguen valor
 * explícito de ausencia. En creación y actualización canónica el teléfono
 * primario sigue siendo obligatorio para clientes activos.
 */
export async function syncPrimaryContacts(
  db: DbClient,
  customerId: string,
  contacts: { phone?: string | null; email?: string | null },
): Promise<void> {
  if (contacts.phone !== undefined) {
    const phone = contacts.phone ? normalizePhone(contacts.phone) : null;
    if (phone) {
      await db.customerContact.updateMany({
        where: { customerId, type: "phone", isPrimary: true },
        data: { isPrimary: false },
      });
      await db.customerContact.upsert({
        where: {
          customerId_type_value: { customerId, type: "phone", value: phone },
        },
        update: { isPrimary: true },
        create: { customerId, type: "phone", value: phone, isPrimary: true },
      });
    } else {
      await db.customerContact.updateMany({
        where: { customerId, type: "phone", isPrimary: true },
        data: { isPrimary: false },
      });
    }
  }

  if (contacts.email !== undefined) {
    const email = contacts.email?.trim().toLowerCase() || "";
    if (email) {
      await db.customerContact.updateMany({
        where: { customerId, type: "email", isPrimary: true },
        data: { isPrimary: false },
      });
      await db.customerContact.upsert({
        where: {
          customerId_type_value: { customerId, type: "email", value: email },
        },
        update: { isPrimary: true },
        create: { customerId, type: "email", value: email, isPrimary: true },
      });
    } else {
      await db.customerContact.updateMany({
        where: { customerId, type: "email", isPrimary: true },
        data: { isPrimary: false },
      });
    }
  }
}

export function isCustomerOnlineBlocked(
  customer: {
    onlineBookingBlocked: boolean;
    onlineBookingBlockedUntil: Date | null;
  },
  now = new Date(),
): boolean {
  if (!customer.onlineBookingBlocked) return false;
  if (!customer.onlineBookingBlockedUntil) return true;
  return customer.onlineBookingBlockedUntil.getTime() > now.getTime();
}

/**
 * Busca un cliente activo con bloqueo online vigente cuyo contacto de correo
 * normalizado coincide con el indicado. El teléfono no se usa como identidad
 * porque puede compartirse entre varias personas.
 */
export async function findOnlineBlockedCustomerByEmail(
  db: DbClient,
  rawEmail: string | null | undefined,
  now = new Date(),
): Promise<{ id: string } | null> {
  const email = rawEmail?.trim().toLowerCase() || "";
  if (!email) return null;
  const blockedWhere: Prisma.CustomerWhereInput = {
    active: true,
    mergedIntoId: null,
    onlineBookingBlocked: true,
    AND: [
      {
        OR: [
          { onlineBookingBlockedUntil: null },
          { onlineBookingBlockedUntil: { gt: now } },
        ],
      },
    ],
  };
  const contact = await db.customerContact.findFirst({
    where: {
      type: "email",
      value: { equals: email, mode: "insensitive" },
      customer: { is: blockedWhere },
    },
    select: { customerId: true },
  });
  return contact ? { id: contact.customerId } : null;
}

/**
 * Rechaza una reserva online si el correo pertenece a un cliente con bloqueo
 * online vigente, aunque la reserva se cree como invitado con ficha nueva.
 */
export async function assertEmailNotBlockedForOnlineBooking(
  db: DbClient,
  rawEmail: string | null | undefined,
  now = new Date(),
): Promise<void> {
  const blocked = await findOnlineBlockedCustomerByEmail(db, rawEmail, now);
  if (blocked) {
    throw new BookingError(
      "No se pueden realizar nuevas reservas online con este perfil. Contacta con el negocio.",
      "unavailable",
    );
  }
}

export async function blockCustomerOnline(input: {
  customerId: string;
  reason: string;
  until?: Date | null;
  actorUserId?: string | null;
  now?: Date;
}): Promise<void> {
  const now = input.now ?? new Date();
  const reason = input.reason.trim().slice(0, 500);
  if (!reason) {
    throw new CustomerBlockError("Indica un motivo para bloquear reservas online.");
  }
  if (input.until && input.until.getTime() <= now.getTime()) {
    throw new CustomerBlockError("La fecha de fin del bloqueo debe ser futura.");
  }
  await prisma.$transaction(async (tx) => {
    if (input.actorUserId) {
      await requireUserPermission(tx, input.actorUserId, "customer.block_online");
    }
    const rows = await tx.$queryRaw<
      Array<{
        id: string;
        onlineBookingBlocked: boolean;
        onlineBookingBlockedUntil: Date | null;
      }>
    >`
      SELECT "id", "onlineBookingBlocked", "onlineBookingBlockedUntil"
      FROM "Customer" WHERE "id" = ${input.customerId} FOR UPDATE
    `;
    const existing = rows[0];
    if (!existing) throw new CustomerBlockError("Cliente no encontrado.");
    await tx.customer.update({
      where: { id: input.customerId },
      data: {
        onlineBookingBlocked: true,
        onlineBookingBlockedUntil: input.until ?? null,
        onlineBookingBlockReason: reason,
        onlineBookingBlockedAt: now,
        onlineBookingBlockedById: input.actorUserId ?? null,
      },
    });
    await tx.customerBlockEvent.create({
      data: {
        customerId: input.customerId,
        action: "blocked",
        reason,
        until: input.until ?? null,
        actorUserId: input.actorUserId ?? null,
        createdAt: now,
      },
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.customerBlockedOnline,
      entityType: "Customer",
      entityId: input.customerId,
      actor: await resolveAuditActor(tx, {
        actorUserId: input.actorUserId ?? null,
        channel: "panel",
      }),
      reason,
      oldValues: {
        onlineBookingBlocked: existing.onlineBookingBlocked,
        onlineBookingBlockedUntil: existing.onlineBookingBlockedUntil,
      },
      newValues: {
        onlineBookingBlocked: true,
        onlineBookingBlockedUntil: input.until ?? null,
      },
      customerVisible: false,
      createdAt: now,
    });
  });
}

export async function unblockCustomerOnline(input: {
  customerId: string;
  reason?: string | null;
  actorUserId?: string | null;
  now?: Date;
}): Promise<void> {
  const now = input.now ?? new Date();
  await prisma.$transaction(async (tx) => {
    if (input.actorUserId) {
      await requireUserPermission(tx, input.actorUserId, "customer.block_online");
    }
    const rows = await tx.$queryRaw<
      Array<{
        id: string;
        onlineBookingBlocked: boolean;
        onlineBookingBlockedUntil: Date | null;
      }>
    >`
      SELECT "id", "onlineBookingBlocked", "onlineBookingBlockedUntil" FROM "Customer"
      WHERE "id" = ${input.customerId} FOR UPDATE
    `;
    const customer = rows[0];
    if (!customer) throw new CustomerBlockError("Cliente no encontrado.");
    if (!customer.onlineBookingBlocked) return;
    await tx.customer.update({
      where: { id: input.customerId },
      data: {
        onlineBookingBlocked: false,
        onlineBookingBlockedUntil: null,
        onlineBookingBlockReason: null,
        onlineBookingBlockedAt: null,
        onlineBookingBlockedById: null,
      },
    });
    await tx.customerBlockEvent.create({
      data: {
        customerId: input.customerId,
        action: "unblocked",
        reason: input.reason?.trim().slice(0, 500) || null,
        actorUserId: input.actorUserId ?? null,
        createdAt: now,
      },
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.customerUnblockedOnline,
      entityType: "Customer",
      entityId: input.customerId,
      actor: await resolveAuditActor(tx, {
        actorUserId: input.actorUserId ?? null,
        channel: "panel",
      }),
      reason: input.reason?.trim().slice(0, 500) || null,
      oldValues: {
        onlineBookingBlocked: true,
        onlineBookingBlockedUntil: customer.onlineBookingBlockedUntil,
      },
      newValues: {
        onlineBookingBlocked: false,
        onlineBookingBlockedUntil: null,
      },
      customerVisible: false,
      createdAt: now,
    });
  });
}

/**
 * Detección heurística de posibles duplicados; nunca fusiona automáticamente.
 * Un teléfono puede compartirse, por lo que solo es una pista junto con nombre
 * o email.
 */
export async function detectCustomerDuplicates(input: {
  phone?: string | null;
  email?: string | null;
  excludeCustomerId?: string;
  limit?: number;
}): Promise<Array<{ customerId: string; reasons: string[] }>> {
  const phone = input.phone ? normalizePhone(input.phone) : null;
  const email = input.email?.trim().toLowerCase() || null;
  if (!phone && !email) return [];
  const matches = new Map<string, Set<string>>();
  const add = (customerId: string, reason: string) => {
    const existing = matches.get(customerId) ?? new Set<string>();
    existing.add(reason);
    matches.set(customerId, existing);
  };

  if (phone) {
    const contacts = await prisma.customerContact.findMany({
      where: {
        type: "phone",
        value: phone,
        customer: { mergedIntoId: null },
      },
      select: { customerId: true },
    });
    for (const row of contacts) add(row.customerId, "phone");
  }
  if (email) {
    const contacts = await prisma.customerContact.findMany({
      where: {
        type: "email",
        value: { equals: email, mode: "insensitive" },
        customer: { mergedIntoId: null },
      },
      select: { customerId: true },
    });
    for (const row of contacts) add(row.customerId, "email");
  }

  return Array.from(matches.entries())
    .filter(([customerId]) => customerId !== input.excludeCustomerId)
    .slice(0, input.limit ?? 10)
    .map(([customerId, reasons]) => ({ customerId, reasons: Array.from(reasons) }));
}
