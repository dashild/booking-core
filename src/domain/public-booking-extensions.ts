import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import type { Prisma } from "@prisma/client";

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

// ---------------------------------------------------------------------------
// Modalidad pública de reservas (invitados / registrados / ambas)
// ---------------------------------------------------------------------------

export type PublicBookingModeValue = "guests" | "registered" | "both";

export interface PublicBookingSettingsLike {
  onlineBooking?: boolean | null;
  allowGuests?: boolean | null;
  publicRegistration?: boolean | null;
  publicBookingMode?: PublicBookingModeValue | string | null;
}

export interface PublicBookingCapabilities {
  allowGuests: boolean;
  allowRegistered: boolean;
  allowNewRegistration: boolean;
}

function normalizePublicBookingMode(
  value: unknown,
): PublicBookingModeValue | null {
  if (value === "guests" || value === "registered" || value === "both") {
    return value;
  }
  return null;
}

/**
 * Deriva capacidades efectivas de reserva pública de forma retrocompatible.
 *
 * - Sin `publicBookingMode` (filas legacy o formularios antiguos) se conserva
 *   el comportamiento previo: si `allowGuests` está activo se permiten
 *   invitados y clientes registrados (`both`); si no, solo registrados.
 * - `guests`: solo invitados (si `allowGuests`) y sin clientes registrados.
 * - `registered`: clientes registrados existentes aunque
 *   `publicRegistration=false`; el alta pública solo con `publicRegistration`.
 * - `both`: invitados (si `allowGuests`) y registrados.
 * - `onlineBooking=false` desactiva todas las capacidades.
 */
export function resolvePublicBookingCapabilities(
  settings: PublicBookingSettingsLike | null | undefined,
): PublicBookingCapabilities {
  if (settings?.onlineBooking !== true) {
    return {
      allowGuests: false,
      allowRegistered: false,
      allowNewRegistration: false,
    };
  }
  const mode =
    normalizePublicBookingMode(settings.publicBookingMode) ??
    (settings.allowGuests === false ? "registered" : "both");
  const allowRegistered = mode !== "guests";
  const allowGuests = mode !== "registered" && settings.allowGuests !== false;
  const allowNewRegistration =
    allowRegistered && settings.publicRegistration === true;
  return { allowGuests, allowRegistered, allowNewRegistration };
}

/**
 * Valida la modalidad pública para settings-admin sin romper guardados
 * actuales: un payload sin `publicBookingMode` (formularios previos) es válido.
 * Devuelve el mensaje de error o `null` si es coherente.
 */
export function validatePublicBookingModeSettings(
  input: PublicBookingSettingsLike,
): string | null {
  const rawMode = input.publicBookingMode;
  if (rawMode === undefined || rawMode === null || rawMode === "") {
    return null;
  }
  const mode = normalizePublicBookingMode(rawMode);
  if (!mode) {
    return "La modalidad de reserva pública no es válida.";
  }
  if (
    mode === "guests" &&
    input.onlineBooking === true &&
    input.allowGuests !== true
  ) {
    return "La modalidad solo invitados requiere permitir reservas de invitados para aceptar reservas online.";
  }
  return null;
}

// ---------------------------------------------------------------------------
// Reservas para terceros (desactivadas por defecto)
// ---------------------------------------------------------------------------

export const BOOKING_BENEFICIARY_TOKEN_TTL_MS = 7 * 24 * 60 * 60_000;

export interface ThirdPartyBeneficiaryInput {
  firstName?: unknown;
  lastName?: unknown;
  email?: unknown;
  phone?: unknown;
}

export interface NormalizedThirdPartyBeneficiary {
  firstName: string;
  lastName: string;
  email: string | null;
  phone: string | null;
}

export function isThirdPartyBookingEnabled(
  settings: { allowThirdPartyBookings?: boolean | null } | null | undefined,
): boolean {
  return settings?.allowThirdPartyBookings === true;
}

function requireBeneficiaryName(raw: unknown, label: string): string {
  if (typeof raw !== "string") {
    throw new CustomerExtensionError(`Indica el ${label} del beneficiario.`, "invalid");
  }
  const value = raw.trim();
  if (!value) {
    throw new CustomerExtensionError(`Indica el ${label} del beneficiario.`, "invalid");
  }
  if (value.length > 120) {
    throw new CustomerExtensionError(
      `El ${label} del beneficiario no puede superar 120 caracteres.`,
      "invalid",
    );
  }
  return value;
}

/**
 * Función pura: exige el flag del negocio y valida/normaliza datos mínimos
 * del beneficiario. Nunca crea ni vincula un `Customer`.
 */
export function validateThirdPartyRequest(
  settings: { allowThirdPartyBookings?: boolean | null } | null | undefined,
  beneficiary: ThirdPartyBeneficiaryInput,
): NormalizedThirdPartyBeneficiary {
  if (!isThirdPartyBookingEnabled(settings)) {
    throw new CustomerExtensionError(
      "Las reservas para terceros están desactivadas en este negocio.",
      "third_party_disabled",
    );
  }
  const firstName = requireBeneficiaryName(beneficiary.firstName, "nombre");
  const lastName = requireBeneficiaryName(beneficiary.lastName, "apellido");
  let email: string | null = null;
  if (typeof beneficiary.email === "string" && beneficiary.email.trim()) {
    const candidate = beneficiary.email.trim().toLowerCase();
    if (
      candidate.length > 254 ||
      !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(candidate)
    ) {
      throw new CustomerExtensionError(
        "El correo del beneficiario no es válido.",
        "invalid",
      );
    }
    email = candidate;
  } else if (
    beneficiary.email !== undefined &&
    beneficiary.email !== null &&
    typeof beneficiary.email !== "string"
  ) {
    throw new CustomerExtensionError(
      "El correo del beneficiario no es válido.",
      "invalid",
    );
  }
  let phone: string | null = null;
  if (typeof beneficiary.phone === "string" && beneficiary.phone.trim()) {
    const candidate = normalizePhone(beneficiary.phone);
    if (!candidate) {
      throw new CustomerExtensionError(
        "El teléfono del beneficiario no es válido.",
        "invalid",
      );
    }
    phone = candidate;
  } else if (
    beneficiary.phone !== undefined &&
    beneficiary.phone !== null &&
    typeof beneficiary.phone !== "string"
  ) {
    throw new CustomerExtensionError(
      "El teléfono del beneficiario no es válido.",
      "invalid",
    );
  }
  if (!email && !phone) {
    throw new CustomerExtensionError(
      "Indica al menos un correo o teléfono del beneficiario.",
      "invalid",
    );
  }
  return { firstName, lastName, email, phone };
}

export function hashBookingBeneficiaryToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

function safeEqualHex(left: string, right: string): boolean {
  const a = Buffer.from(left, "hex");
  const b = Buffer.from(right, "hex");
  return a.length > 0 && a.length === b.length && timingSafeEqual(a, b);
}

/**
 * Adjunta un beneficiario a una reserva existente con token de acceso
 * aleatorio (solo hash persistido) y TTL. No modifica la ficha del titular ni
 * crea un `Customer` para el beneficiario. Audita sin PII.
 */
export async function attachBookingBeneficiary(input: {
  actor?: CustomerExtensionActor | AuditActorInput | null;
  bookingId: string;
  beneficiary: ThirdPartyBeneficiaryInput;
  now?: Date;
}): Promise<{
  bookingId: string;
  beneficiaryId: string;
  token: string;
  expiresAt: Date;
}> {
  const now = input.now ?? new Date();
  return prisma.$transaction(async (tx) => {
    const settings = await tx.businessSettings.findUnique({
      where: { id: 1 },
      select: { allowThirdPartyBookings: true },
    });
    const normalized = validateThirdPartyRequest(settings, input.beneficiary);
    const booking = await tx.booking.findUnique({
      where: { id: input.bookingId },
      select: { id: true, customerId: true, reference: true },
    });
    if (!booking) {
      throw new CustomerExtensionError("Reserva no encontrada.", "not_found");
    }
    const { auditActor } = await resolveCustomerExtensionActor(tx, {
      actor: input.actor,
      customerId: booking.customerId,
      permission: "booking.manage",
      allowOwner: true,
      defaultChannel: "panel",
    });
    const existing = await tx.bookingBeneficiary.findUnique({
      where: { bookingId: booking.id },
      select: { id: true },
    });
    if (existing) {
      throw new CustomerExtensionError(
        "La reserva ya tiene un beneficiario asignado.",
        "conflict",
      );
    }
    const token = randomBytes(32).toString("base64url");
    const expiresAt = new Date(now.getTime() + BOOKING_BENEFICIARY_TOKEN_TTL_MS);
    const created = await tx.bookingBeneficiary.create({
      data: {
        bookingId: booking.id,
        firstName: normalized.firstName,
        lastName: normalized.lastName,
        email: normalized.email,
        phone: normalized.phone,
        accessTokenHash: hashBookingBeneficiaryToken(token),
        accessExpiresAt: expiresAt,
        verifiedAt: null,
      },
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.bookingThirdPartyRequested,
      entityType: "Booking",
      entityId: booking.id,
      bookingId: booking.id,
      actor: auditActor,
      reason: "Reserva para tercero solicitada",
      newValues: {
        bookingId: booking.id,
        beneficiaryId: created.id,
        thirdParty: true,
        expiresAt,
      },
      customerVisible: false,
      createdAt: now,
    });
    return {
      bookingId: booking.id,
      beneficiaryId: created.id,
      token,
      expiresAt,
    };
  });
}

type LockedBeneficiary = {
  id: string;
  bookingId: string;
  firstName: string;
  lastName: string;
  accessTokenHash: string | null;
  accessExpiresAt: Date | null;
  verifiedAt: Date | null;
};

/**
 * Verifica el token del beneficiario en transacción y con bloqueo. Un token
 * usado, incorrecto o caducado no puede reutilizarse: al éxito o al detectar
 * expiración se revoca (`accessTokenHash/accessExpiresAt = null`). Devuelve
 * solo datos mínimos del beneficiario.
 */
export async function verifyBookingBeneficiaryToken(input: {
  bookingId: string;
  token: string;
  now?: Date;
}): Promise<{
  bookingId: string;
  beneficiaryId: string;
  firstName: string;
  lastName: string;
  verifiedAt: Date;
}> {
  const token = input.token.trim();
  if (token.length < 20 || token.length > 256) {
    throw new CustomerExtensionError(
      "El enlace no es válido o ha caducado.",
      "invalid",
    );
  }
  const now = input.now ?? new Date();
  const suppliedHash = hashBookingBeneficiaryToken(token);
  const outcome = await prisma.$transaction(
    async (
      tx,
    ): Promise<
      | { ok: true; result: {
          bookingId: string;
          beneficiaryId: string;
          firstName: string;
          lastName: string;
          verifiedAt: Date;
        } }
      | { ok: false; kind: "invalid" | "expired" }
    > => {
      const rows = await tx.$queryRaw<LockedBeneficiary[]>`
        SELECT "id", "bookingId", "firstName", "lastName", "accessTokenHash",
               "accessExpiresAt", "verifiedAt"
        FROM "BookingBeneficiary"
        WHERE "bookingId" = ${input.bookingId}
        FOR UPDATE
      `;
      const beneficiary = rows[0];
      if (!beneficiary || !beneficiary.accessTokenHash) {
        return { ok: false, kind: "invalid" };
      }
      if (
        !beneficiary.accessExpiresAt ||
        beneficiary.accessExpiresAt.getTime() <= now.getTime()
      ) {
        await tx.bookingBeneficiary.update({
          where: { id: beneficiary.id },
          data: { accessTokenHash: null, accessExpiresAt: null },
        });
        return { ok: false, kind: "expired" };
      }
      if (!safeEqualHex(suppliedHash, beneficiary.accessTokenHash)) {
        return { ok: false, kind: "invalid" };
      }
      await tx.bookingBeneficiary.update({
        where: { id: beneficiary.id },
        data: {
          verifiedAt: now,
          accessTokenHash: null,
          accessExpiresAt: null,
        },
      });
      await writeAuditEvent(tx, {
        eventType: AUDIT_EVENT_TYPES.bookingBeneficiaryVerified,
        entityType: "Booking",
        entityId: beneficiary.bookingId,
        bookingId: beneficiary.bookingId,
        actor: customerAuditActor(null, "public"),
        reason: "Beneficiario verificado",
        oldValues: {
          bookingId: beneficiary.bookingId,
          beneficiaryId: beneficiary.id,
          thirdParty: true,
        },
        newValues: {
          bookingId: beneficiary.bookingId,
          beneficiaryId: beneficiary.id,
          thirdParty: true,
        },
        customerVisible: false,
        createdAt: now,
      });
      return {
        ok: true,
        result: {
          bookingId: beneficiary.bookingId,
          beneficiaryId: beneficiary.id,
          firstName: beneficiary.firstName,
          lastName: beneficiary.lastName,
          verifiedAt: now,
        },
      };
    },
  );
  if (!outcome.ok) {
    throw new CustomerExtensionError(
      outcome.kind === "expired"
        ? "El enlace ha caducado."
        : "El enlace no es válido o ha caducado.",
      outcome.kind,
    );
  }
  return outcome.result;
}


/** Validación pública de terceros: el correo del beneficiario es obligatorio. */
export function validatePublicThirdPartyRequest(
  settings: { allowThirdPartyBookings?: boolean | null } | null | undefined,
  beneficiary: ThirdPartyBeneficiaryInput,
): NormalizedThirdPartyBeneficiary {
  const normalized = validateThirdPartyRequest(settings, beneficiary);
  if (!normalized.email) {
    throw new CustomerExtensionError(
      "Indica el correo electrónico del beneficiario.",
      "invalid",
    );
  }
  return normalized;
}

/**
 * Crea el beneficiario dentro de la MISMA transacción que la reserva, sin
 * permiso de panel (flujo público) y sin crear ni vincular un `Customer`.
 * Devuelve el token bruto (solo hash persistido) para enviarlo por correo.
 */
export async function createBookingBeneficiaryInTx(
  tx: Prisma.TransactionClient,
  input: {
    bookingId: string;
    beneficiary: ThirdPartyBeneficiaryInput;
    auditActor?: AuditActorInput | null;
    now?: Date;
  },
): Promise<{
  bookingId: string;
  beneficiaryId: string;
  token: string;
  expiresAt: Date;
}> {
  const now = input.now ?? new Date();
  const settings = await tx.businessSettings.findUnique({
    where: { id: 1 },
    select: { allowThirdPartyBookings: true },
  });
  const normalized = validatePublicThirdPartyRequest(settings, input.beneficiary);
  const booking = await tx.booking.findUnique({
    where: { id: input.bookingId },
    select: { id: true, reference: true },
  });
  if (!booking) {
    throw new CustomerExtensionError("Reserva no encontrada.", "not_found");
  }
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(now.getTime() + BOOKING_BENEFICIARY_TOKEN_TTL_MS);
  const created = await tx.bookingBeneficiary.create({
    data: {
      bookingId: booking.id,
      firstName: normalized.firstName,
      lastName: normalized.lastName,
      email: normalized.email,
      phone: normalized.phone,
      accessTokenHash: hashBookingBeneficiaryToken(token),
      accessExpiresAt: expiresAt,
      verifiedAt: null,
    },
  });
  await writeAuditEvent(tx, {
    eventType: AUDIT_EVENT_TYPES.bookingThirdPartyRequested,
    entityType: "Booking",
    entityId: booking.id,
    bookingId: booking.id,
    actor: input.auditActor ?? customerAuditActor(null, "public"),
    reason: "Reserva para tercero solicitada",
    newValues: {
      bookingId: booking.id,
      beneficiaryId: created.id,
      thirdParty: true,
      expiresAt,
    },
    customerVisible: false,
    createdAt: now,
  });
  return {
    bookingId: booking.id,
    beneficiaryId: created.id,
    token,
    expiresAt,
  };
}

/**
 * Verifica un token de beneficiario sin conocer el bookingId de antemano.
 * La búsqueda usa el hash único; la verificación real se serializa por
 * booking en `verifyBookingBeneficiaryToken`.
 */
export async function verifyBookingBeneficiaryTokenByRaw(input: {
  token: string;
  now?: Date;
}): Promise<{
  bookingId: string;
  beneficiaryId: string;
  firstName: string;
  lastName: string;
  verifiedAt: Date;
}> {
  const token = input.token.trim();
  if (token.length < 20 || token.length > 256) {
    throw new CustomerExtensionError(
      "El enlace no es válido o ha caducado.",
      "invalid",
    );
  }
  const beneficiary = await prisma.bookingBeneficiary.findUnique({
    where: { accessTokenHash: hashBookingBeneficiaryToken(token) },
    select: { bookingId: true },
  });
  if (!beneficiary) {
    throw new CustomerExtensionError(
      "El enlace no es válido o ha caducado.",
      "invalid",
    );
  }
  return verifyBookingBeneficiaryToken({
    bookingId: beneficiary.bookingId,
    token,
    now: input.now,
  });
}
