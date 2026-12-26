import {
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import type {
  CustomerContact,
  CustomerContactType,
  CustomerContactVerificationChannel,
  CustomerContactVerificationPurpose,
  Prisma,
  PrismaClient,
} from "@prisma/client";

import { prisma } from "../lib/prisma";
import {
  AUDIT_EVENT_TYPES,
  customerAuditActor,
  writeAuditEvent,
  type AuditActorInput,
} from "./audit";
import {
  CustomerExtensionError,
  resolveCustomerExtensionActor,
  type CustomerExtensionActor,
} from "./customer-extensions";
import { normalizePhone } from "./phone";

type DbClient = Prisma.TransactionClient | PrismaClient;

export const CONTACT_VERIFICATION_TTL_MS = 30 * 60_000;
export const CONTACT_VERIFICATION_MAX_ATTEMPTS = 5;
export const CONTACT_VERIFICATION_RATE_WINDOW_MS = 15 * 60_000;
export const CONTACT_VERIFICATION_MAX_REQUESTS = 3;

/**
 * Valores válidos de `CustomerContact.verificationSource`. Reutiliza
 * `email_verification` (mismo valor que customer-identity) para correo y añade
 * `sms_verification` para teléfono.
 */
export const CONTACT_VERIFICATION_SOURCES = {
  email: "email_verification",
  sms: "sms_verification",
} as const;

export function verificationSourceForChannel(
  channel: CustomerContactVerificationChannel,
): string {
  return channel === "email"
    ? CONTACT_VERIFICATION_SOURCES.email
    : CONTACT_VERIFICATION_SOURCES.sms;
}

function authSecret(): string {
  return process.env.BETTER_AUTH_SECRET ?? "development-only";
}

export function hashContactVerificationCode(
  verificationId: string,
  code: string,
): string {
  return createHmac("sha256", authSecret())
    .update(`customer-contact:${verificationId}:${code}`)
    .digest("hex");
}

export function hashContactVerificationToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function safeEqualHex(left: string, right: string): boolean {
  const a = Buffer.from(left, "hex");
  const b = Buffer.from(right, "hex");
  return a.length > 0 && a.length === b.length && timingSafeEqual(a, b);
}

function normalizeContactValue(type: CustomerContactType, raw: string): string {
  const trimmed = raw.trim();
  if (type === "phone") {
    const phone = normalizePhone(trimmed);
    if (!phone) {
      throw new CustomerExtensionError("El teléfono no es válido.", "invalid_value");
    }
    return phone;
  }
  const email = trimmed.toLowerCase();
  if (
    !email ||
    email.length > 254 ||
    !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  ) {
    throw new CustomerExtensionError(
      "El correo electrónico no es válido.",
      "invalid_value",
    );
  }
  return email;
}

type ContactWithCustomer = CustomerContact & {
  customer: {
    id: string;
    userId: string | null;
    mergedIntoId: string | null;
  };
};

async function loadContact(
  db: DbClient,
  contactId: string,
): Promise<ContactWithCustomer> {
  const contact = await db.customerContact.findUnique({
    where: { id: contactId },
    include: {
      customer: {
        select: { id: true, userId: true, mergedIntoId: true },
      },
    },
  });
  if (!contact) {
    throw new CustomerExtensionError("Contacto no encontrado.", "not_found");
  }
  return contact;
}

function assertNotMerged(customer: { mergedIntoId: string | null }): void {
  if (customer.mergedIntoId) {
    throw new CustomerExtensionError(
      "La ficha está fusionada en otro cliente; opera sobre la ficha destino.",
      "conflict",
    );
  }
}

async function authorizeContact(
  tx: Prisma.TransactionClient,
  contact: ContactWithCustomer,
  actor: CustomerExtensionActor | AuditActorInput | null | undefined,
): Promise<AuditActorInput> {
  const { auditActor } = await resolveCustomerExtensionActor(tx, {
    actor,
    customerId: contact.customerId,
    permission: "customer.edit_contact",
    allowOwner: true,
    defaultChannel: "panel",
  });
  return auditActor;
}

/**
 * Añade un contacto secundario normalizado. Mantiene un único primario por
 * tipo y sincroniza `Customer.phone/email` (el trigger de BD espeja el
 * primario en `CustomerContact`). Si el nuevo contacto será primario y ya hay
 * uno verificado, exige evidencia explícita para no degradar la verificación.
 */
export async function addCustomerContact(input: {
  actor?: CustomerExtensionActor | AuditActorInput | null;
  customerId: string;
  type: CustomerContactType;
  value: string;
  isPrimary?: boolean;
  evidence?: string | null;
  now?: Date;
}): Promise<CustomerContact> {
  if (input.type !== "email" && input.type !== "phone") {
    throw new CustomerExtensionError("El tipo de contacto no es válido.", "invalid");
  }
  const value = normalizeContactValue(input.type, input.value);
  const now = input.now ?? new Date();
  const hasEvidence = Boolean(input.evidence?.trim());
  return prisma.$transaction(async (tx) => {
    const customer = await tx.customer.findUnique({
      where: { id: input.customerId },
      select: { id: true, userId: true, mergedIntoId: true },
    });
    if (!customer) {
      throw new CustomerExtensionError("Cliente no encontrado.", "not_found");
    }
    assertNotMerged(customer);
    const { auditActor } = await resolveCustomerExtensionActor(tx, {
      actor: input.actor,
      customerId: customer.id,
      permission: "customer.edit_contact",
      allowOwner: true,
      defaultChannel: "panel",
    });
    const duplicate = await tx.customerContact.findUnique({
      where: {
        customerId_type_value: {
          customerId: customer.id,
          type: input.type,
          value,
        },
      },
      select: { id: true },
    });
    if (duplicate) {
      throw new CustomerExtensionError(
        "El cliente ya tiene ese contacto.",
        "conflict",
      );
    }
    const currentPrimary = await tx.customerContact.findFirst({
      where: { customerId: customer.id, type: input.type, isPrimary: true },
    });
    const makePrimary = input.isPrimary ?? !currentPrimary;
    if (
      makePrimary &&
      currentPrimary?.verifiedAt &&
      !hasEvidence
    ) {
      throw new CustomerExtensionError(
        "No se puede sustituir un contacto primario verificado por otro sin verificar sin evidencia.",
        "verified_primary_required",
      );
    }
    if (makePrimary && currentPrimary) {
      await tx.customerContact.update({
        where: { id: currentPrimary.id },
        data: { isPrimary: false },
      });
    }
    const created = await tx.customerContact.create({
      data: {
        customerId: customer.id,
        type: input.type,
        value,
        isPrimary: makePrimary,
      },
    });
    if (makePrimary) {
      await tx.customer.update({
        where: { id: customer.id },
        data:
          input.type === "phone" ? { phone: value } : { email: value },
      });
    }
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.customerContactAdded,
      entityType: "Customer",
      entityId: customer.id,
      actor: auditActor,
      reason: "Contacto de cliente añadido",
      newValues: {
        customerId: customer.id,
        contactId: created.id,
        contactType: created.type,
        contactVerified: Boolean(created.verifiedAt),
        ...(makePrimary ? { changedFields: ["isPrimary"] } : {}),
      },
      customerVisible: false,
      createdAt: now,
    });
    return created;
  });
}

/**
 * Edita un contacto: normaliza el valor, invalida verificaciones pendientes,
 * limpia `verifiedAt` si cambia el valor y conserva la sincronización con el
 * primario. No permite quitar el primario sin designar otro.
 */
export async function updateCustomerContact(input: {
  actor?: CustomerExtensionActor | AuditActorInput | null;
  contactId: string;
  value?: string;
  isPrimary?: boolean;
  evidence?: string | null;
  now?: Date;
}): Promise<CustomerContact> {
  const now = input.now ?? new Date();
  const hasEvidence = Boolean(input.evidence?.trim());
  return prisma.$transaction(async (tx) => {
    const contact = await loadContact(tx, input.contactId);
    assertNotMerged(contact.customer);
    const auditActor = await authorizeContact(tx, contact, input.actor);
    let nextValue = contact.value;
    let valueChanged = false;
    if (input.value !== undefined) {
      nextValue = normalizeContactValue(contact.type, input.value);
      valueChanged = nextValue !== contact.value;
    }
    const changedFields: string[] = [];
    if (valueChanged) {
      const clash = await tx.customerContact.findUnique({
        where: {
          customerId_type_value: {
            customerId: contact.customerId,
            type: contact.type,
            value: nextValue,
          },
        },
        select: { id: true },
      });
      if (clash && clash.id !== contact.id) {
        throw new CustomerExtensionError(
          "El cliente ya tiene ese contacto.",
          "conflict",
        );
      }
      if (contact.isPrimary && contact.verifiedAt && !hasEvidence) {
        throw new CustomerExtensionError(
          "No se puede cambiar el valor del contacto primario verificado sin evidencia; inicia una verificación.",
          "verified_primary_required",
        );
      }
      await tx.customerContact.update({
        where: { id: contact.id },
        data: {
          value: nextValue,
          verifiedAt: null,
          verificationSource: null,
        },
      });
      await tx.customerContactVerification.updateMany({
        where: { contactId: contact.id, consumedAt: null },
        data: { consumedAt: now },
      });
      changedFields.push("value");
    }
    if (input.isPrimary === true && !contact.isPrimary) {
      const currentPrimary = await tx.customerContact.findFirst({
        where: {
          customerId: contact.customerId,
          type: contact.type,
          isPrimary: true,
          id: { not: contact.id },
        },
      });
      const targetVerified = valueChanged ? false : Boolean(contact.verifiedAt);
      if (currentPrimary?.verifiedAt && !targetVerified && !hasEvidence) {
        throw new CustomerExtensionError(
          "No se puede cambiar el primario a un contacto no verificado mientras exista uno verificado sin evidencia.",
          "verified_primary_required",
        );
      }
      if (currentPrimary) {
        await tx.customerContact.update({
          where: { id: currentPrimary.id },
          data: { isPrimary: false },
        });
      }
      await tx.customerContact.update({
        where: { id: contact.id },
        data: { isPrimary: true },
      });
      await tx.customer.update({
        where: { id: contact.customerId },
        data:
          contact.type === "phone"
            ? { phone: nextValue }
            : { email: nextValue },
      });
      changedFields.push("isPrimary");
    } else if (input.isPrimary === false && contact.isPrimary) {
      throw new CustomerExtensionError(
        "No se puede quitar el contacto primario sin designar otro contacto primario.",
        "primary_required",
      );
    } else if (contact.isPrimary && valueChanged) {
      await tx.customer.update({
        where: { id: contact.customerId },
        data:
          contact.type === "phone"
            ? { phone: nextValue }
            : { email: nextValue },
      });
    }
    const updated = await tx.customerContact.findUniqueOrThrow({
      where: { id: contact.id },
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.customerContactUpdated,
      entityType: "Customer",
      entityId: contact.customerId,
      actor: auditActor,
      reason: "Contacto de cliente actualizado",
      oldValues: {
        contactId: contact.id,
        contactType: contact.type,
        contactVerified: Boolean(contact.verifiedAt),
      },
      newValues: {
        customerId: contact.customerId,
        contactId: updated.id,
        contactType: updated.type,
        contactVerified: Boolean(updated.verifiedAt),
        changedFields,
      },
      customerVisible: false,
      createdAt: now,
    });
    return updated;
  });
}

export async function removeCustomerContact(input: {
  actor?: CustomerExtensionActor | AuditActorInput | null;
  contactId: string;
  now?: Date;
}): Promise<{ id: string }> {
  const now = input.now ?? new Date();
  return prisma.$transaction(async (tx) => {
    const contact = await loadContact(tx, input.contactId);
    assertNotMerged(contact.customer);
    const { auditActor } = await resolveCustomerExtensionActor(tx, {
      actor: input.actor,
      customerId: contact.customerId,
      permission: "customer.edit_contact",
      allowOwner: true,
      defaultChannel: "panel",
    });
    if (contact.isPrimary) {
      throw new CustomerExtensionError(
        "No se puede eliminar el contacto primario; designa primero otro contacto primario.",
        "primary_required",
      );
    }
    await tx.customerContact.delete({ where: { id: contact.id } });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.customerContactRemoved,
      entityType: "Customer",
      entityId: contact.customerId,
      actor: auditActor,
      reason: "Contacto de cliente eliminado",
      oldValues: {
        contactId: contact.id,
        contactType: contact.type,
        contactVerified: Boolean(contact.verifiedAt),
      },
      newValues: { customerId: contact.customerId },
      customerVisible: false,
      createdAt: now,
    });
    return { id: contact.id };
  });
}

export async function setPrimaryCustomerContact(input: {
  actor?: CustomerExtensionActor | AuditActorInput | null;
  contactId: string;
  evidence?: string | null;
  now?: Date;
}): Promise<CustomerContact> {
  const now = input.now ?? new Date();
  const hasEvidence = Boolean(input.evidence?.trim());
  return prisma.$transaction(async (tx) => {
    const contact = await loadContact(tx, input.contactId);
    assertNotMerged(contact.customer);
    const { auditActor } = await resolveCustomerExtensionActor(tx, {
      actor: input.actor,
      customerId: contact.customerId,
      permission: "customer.edit_contact",
      allowOwner: true,
      defaultChannel: "panel",
    });
    if (contact.isPrimary) return contact;
    const currentPrimary = await tx.customerContact.findFirst({
      where: {
        customerId: contact.customerId,
        type: contact.type,
        isPrimary: true,
        id: { not: contact.id },
      },
    });
    if (currentPrimary?.verifiedAt && !contact.verifiedAt && !hasEvidence) {
      throw new CustomerExtensionError(
        "No se puede cambiar el primario a un contacto no verificado mientras exista uno verificado sin evidencia.",
        "verified_primary_required",
      );
    }
    if (currentPrimary) {
      await tx.customerContact.update({
        where: { id: currentPrimary.id },
        data: { isPrimary: false },
      });
    }
    await tx.customerContact.update({
      where: { id: contact.id },
      data: { isPrimary: true },
    });
    await tx.customer.update({
      where: { id: contact.customerId },
      data:
        contact.type === "phone"
          ? { phone: contact.value }
          : { email: contact.value },
    });
    const updated = await tx.customerContact.findUniqueOrThrow({
      where: { id: contact.id },
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.customerContactUpdated,
      entityType: "Customer",
      entityId: contact.customerId,
      actor: auditActor,
      reason: "Contacto primario de cliente cambiado",
      oldValues: {
        contactId: currentPrimary?.id ?? contact.id,
        contactType: contact.type,
        contactVerified: Boolean(currentPrimary?.verifiedAt),
      },
      newValues: {
        customerId: contact.customerId,
        contactId: updated.id,
        contactType: updated.type,
        contactVerified: Boolean(updated.verifiedAt),
        changedFields: ["isPrimary"],
      },
      customerVisible: false,
      createdAt: now,
    });
    return updated;
  });
}

export interface StartedCustomerContactVerification {
  verificationId: string;
  contactId: string;
  channel: CustomerContactVerificationChannel;
  purpose: CustomerContactVerificationPurpose;
  expiresAt: Date;
  maxAttempts: number;
  code: string;
  token: string;
}

/**
 * Crea una verificación con código OTP (6 dígitos) y token de enlace, ambos
 * almacenados solo como hash. TTL 30 min, máximo 5 intentos y límite de 3
 * solicitudes por contacto+propósito cada 15 min. Revoca las pendientes
 * anteriores del mismo contacto+propósito.
 */
export async function startCustomerContactVerification(input: {
  contactId: string;
  channel: CustomerContactVerificationChannel;
  purpose: CustomerContactVerificationPurpose;
  actor?: CustomerExtensionActor | AuditActorInput | null;
  now?: Date;
}): Promise<StartedCustomerContactVerification> {
  if (input.channel !== "email" && input.channel !== "sms") {
    throw new CustomerExtensionError("El canal de verificación no es válido.", "invalid");
  }
  const purposes: readonly CustomerContactVerificationPurpose[] = [
    "verify_email",
    "verify_phone",
    "change_email",
    "change_phone",
  ];
  if (!purposes.includes(input.purpose)) {
    throw new CustomerExtensionError("El propósito de verificación no es válido.", "invalid");
  }
  const now = input.now ?? new Date();
  return prisma.$transaction(async (tx) => {
    const contact = await loadContact(tx, input.contactId);
    assertNotMerged(contact.customer);
    await authorizeContact(tx, contact, input.actor);
    if (contact.type === "email") {
      if (
        input.channel !== "email" ||
        (input.purpose !== "verify_email" && input.purpose !== "change_email")
      ) {
        throw new CustomerExtensionError(
          "El canal o propósito no corresponde a un contacto de correo.",
          "invalid",
        );
      }
    } else if (
      input.channel !== "sms" ||
      (input.purpose !== "verify_phone" && input.purpose !== "change_phone")
    ) {
      throw new CustomerExtensionError(
        "El canal o propósito no corresponde a un contacto de teléfono.",
        "invalid",
      );
    }
    const windowStart = new Date(now.getTime() - CONTACT_VERIFICATION_RATE_WINDOW_MS);
    const recent = await tx.customerContactVerification.count({
      where: {
        contactId: contact.id,
        purpose: input.purpose,
        createdAt: { gte: windowStart },
      },
    });
    if (recent >= CONTACT_VERIFICATION_MAX_REQUESTS) {
      throw new CustomerExtensionError(
        "Demasiadas solicitudes de verificación. Espera unos minutos antes de reintentar.",
        "too_many_requests",
      );
    }
    await tx.customerContactVerification.updateMany({
      where: { contactId: contact.id, purpose: input.purpose, consumedAt: null },
      data: { consumedAt: now },
    });
    const verificationId = randomUUID();
    const code = randomInt(0, 1_000_000).toString().padStart(6, "0");
    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(now.getTime() + CONTACT_VERIFICATION_TTL_MS);
    await tx.customerContactVerification.create({
      data: {
        id: verificationId,
        contactId: contact.id,
        channel: input.channel,
        purpose: input.purpose,
        codeHash: hashContactVerificationCode(verificationId, code),
        tokenHash: hashContactVerificationToken(token),
        expiresAt,
        maxAttempts: CONTACT_VERIFICATION_MAX_ATTEMPTS,
      },
    });
    return {
      verificationId,
      contactId: contact.id,
      channel: input.channel,
      purpose: input.purpose,
      expiresAt,
      maxAttempts: CONTACT_VERIFICATION_MAX_ATTEMPTS,
      code,
      token,
    };
  });
}

type LockedContactVerification = {
  id: string;
  contactId: string;
  channel: string;
  purpose: string;
  codeHash: string | null;
  tokenHash: string | null;
  expiresAt: Date;
  attempts: number;
  maxAttempts: number;
  consumedAt: Date | null;
};

/**
 * Verifica de forma atómica un código o token de contacto. En éxito consume la
 * verificación, revoca las demás pendientes del contacto, marca
 * `CustomerContact.verifiedAt/verificationSource` y audita sin PII.
 */
export async function verifyCustomerContactCode(input: {
  verificationId: string;
  code?: string;
  token?: string;
  now?: Date;
}): Promise<{
  contactId: string;
  customerId: string;
  type: CustomerContactType;
  verifiedAt: Date;
  verificationSource: string;
}> {
  const now = input.now ?? new Date();
  const rawCode = input.code?.trim();
  const rawToken = input.token?.trim();
  if (!rawCode && !rawToken) {
    throw new CustomerExtensionError(
      "El código de verificación no es válido o ha caducado.",
      "invalid",
    );
  }
  if (rawCode && !/^\d{6}$/.test(rawCode)) {
    throw new CustomerExtensionError(
      "El código de verificación no es válido o ha caducado.",
      "invalid",
    );
  }
  if (rawToken && (rawToken.length < 20 || rawToken.length > 256)) {
    throw new CustomerExtensionError(
      "El código de verificación no es válido o ha caducado.",
      "invalid",
    );
  }
  const outcome = await prisma.$transaction(
    async (
      tx,
    ): Promise<
      | { ok: true; result: Awaited<ReturnType<typeof finalizeVerification>> }
      | { ok: false; kind: "invalid" | "too_many" }
    > => {
      const rows = await tx.$queryRaw<LockedContactVerification[]>`
        SELECT "id", "contactId", "channel"::text AS "channel",
               "purpose"::text AS "purpose", "codeHash", "tokenHash",
               "expiresAt", "attempts", "maxAttempts", "consumedAt"
        FROM "CustomerContactVerification"
        WHERE "id" = ${input.verificationId}
        FOR UPDATE
      `;
      const verification = rows[0];
      if (!verification) {
        return { ok: false, kind: "invalid" };
      }
      if (verification.expiresAt.getTime() <= now.getTime()) {
        if (!verification.consumedAt) {
          await tx.customerContactVerification.update({
            where: { id: verification.id },
            data: { consumedAt: now },
          });
        }
        return { ok: false, kind: "invalid" };
      }
      if (verification.attempts >= verification.maxAttempts) {
        if (!verification.consumedAt) {
          await tx.customerContactVerification.update({
            where: { id: verification.id },
            data: { consumedAt: now },
          });
        }
        return { ok: false, kind: "too_many" };
      }
      if (verification.consumedAt) {
        return { ok: false, kind: "invalid" };
      }
      let matches = false;
      if (rawCode) {
        const suppliedHash = hashContactVerificationCode(verification.id, rawCode);
        matches = Boolean(
          verification.codeHash &&
            safeEqualHex(suppliedHash, verification.codeHash),
        );
      } else if (rawToken) {
        const suppliedHash = hashContactVerificationToken(rawToken);
        matches = Boolean(
          verification.tokenHash &&
            safeEqualHex(suppliedHash, verification.tokenHash),
        );
      }
      if (!matches) {
        const nextAttempts = verification.attempts + 1;
        const exhausted = nextAttempts >= verification.maxAttempts;
        await tx.customerContactVerification.update({
          where: { id: verification.id },
          data: {
            attempts: nextAttempts,
            ...(exhausted ? { consumedAt: now } : {}),
          },
        });
        return { ok: false, kind: exhausted ? "too_many" : "invalid" };
      }
      return { ok: true, result: await finalizeVerification(tx, verification, now) };
    },
  );
  if (!outcome.ok) {
    if (outcome.kind === "too_many") {
      throw new CustomerExtensionError(
        "Demasiados intentos. Solicita una nueva verificación del contacto.",
        "too_many",
      );
    }
    throw new CustomerExtensionError(
      "El código de verificación no es válido o ha caducado.",
      "invalid",
    );
  }
  return outcome.result;
}

async function finalizeVerification(
  tx: Prisma.TransactionClient,
  verification: LockedContactVerification,
  now: Date,
): Promise<{
  contactId: string;
  customerId: string;
  type: CustomerContactType;
  verifiedAt: Date;
  verificationSource: string;
}> {
  const contact = await tx.customerContact.findUnique({
    where: { id: verification.contactId },
    include: {
      customer: { select: { id: true, userId: true, mergedIntoId: true } },
    },
  });
  if (!contact) {
    throw new CustomerExtensionError("Contacto no encontrado.", "not_found");
  }
  assertNotMerged(contact.customer);
  const source = verificationSourceForChannel(
    verification.channel as CustomerContactVerificationChannel,
  );
  await tx.customerContactVerification.update({
    where: { id: verification.id },
    data: { consumedAt: now },
  });
  await tx.customerContactVerification.updateMany({
    where: {
      contactId: verification.contactId,
      consumedAt: null,
      id: { not: verification.id },
    },
    data: { consumedAt: now },
  });
  await tx.customerContact.update({
    where: { id: contact.id },
    data: { verifiedAt: now, verificationSource: source },
  });
  await writeAuditEvent(tx, {
    eventType: AUDIT_EVENT_TYPES.customerContactVerified,
    entityType: "Customer",
    entityId: contact.customerId,
    actor: customerAuditActor(null, "public"),
    reason: "Contacto de cliente verificado",
    oldValues: {
      contactId: contact.id,
      contactType: contact.type,
      contactVerified: Boolean(contact.verifiedAt),
    },
    newValues: {
      customerId: contact.customerId,
      contactId: contact.id,
      contactType: contact.type,
      contactVerified: true,
      channel: verification.channel,
    },
    customerVisible: false,
    createdAt: now,
  });
  return {
    contactId: contact.id,
    customerId: contact.customerId,
    type: contact.type,
    verifiedAt: now,
    verificationSource: source,
  };
}
