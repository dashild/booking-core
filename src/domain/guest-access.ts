import {
  createHash,
  createHmac,
  randomBytes,
  randomInt,
  timingSafeEqual,
} from "node:crypto";
import type {
  GuestVerificationMethod,
  Prisma,
  PrismaClient,
} from "@prisma/client";

import { prisma } from "../lib/prisma";
import { enqueueBookingNotification } from "../lib/booking-notifications";
import {
  AUDIT_EVENT_TYPES,
  customerAuditActor,
  systemAuditActor,
  writeAuditEvent,
  writeBookingStatusAudit,
} from "./audit";
import { cancelBookingInTransaction } from "./booking-lifecycle";
import { deriveBookingDisplayStatus } from "./booking-status-view";
import { BookingError } from "./bookings";
import { assertEmailNotBlockedForOnlineBooking } from "./customer-contacts";

export const BOOKING_ACCESS_TOKEN_TTL_MS = 30 * 24 * 60 * 60_000;
export const GUEST_VERIFICATION_TTL_MS = 30 * 60_000;
export const GUEST_OTP_MAX_ATTEMPTS = 5;
const GUEST_VERIFICATION_MAX_ATTEMPTS = GUEST_OTP_MAX_ATTEMPTS;

type DbClient = Prisma.TransactionClient | PrismaClient;

export function hashBookingAccessToken(rawToken: string): string {
  return createHash("sha256").update(rawToken).digest("hex");
}

export function hashGuestOtpCode(bookingId: string, code: string): string {
  const secret = process.env.BETTER_AUTH_SECRET ?? "development-only";
  return createHmac("sha256", secret).update(`${bookingId}:${code}`).digest("hex");
}

function safeEqualHex(left: string, right: string): boolean {
  const a = Buffer.from(left, "hex");
  const b = Buffer.from(right, "hex");
  return a.length === b.length && timingSafeEqual(a, b);
}

function validRawToken(raw: string | null | undefined): raw is string {
  return typeof raw === "string" && raw.length >= 20 && raw.length <= 256;
}

export interface GuestBookingArtifacts {
  accessToken: string;
  accessExpiresAt: Date;
  verification:
    | { method: "link"; token: string; expiresAt: Date }
    | { method: "otp"; code: string; expiresAt: Date }
    | null;
}

async function createAccessToken(
  db: DbClient,
  bookingId: string,
  now: Date,
): Promise<{ token: string; expiresAt: Date }> {
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(now.getTime() + BOOKING_ACCESS_TOKEN_TTL_MS);
  await db.bookingAccessToken.create({
    data: { bookingId, tokenHash: hashBookingAccessToken(token), expiresAt },
  });
  return { token, expiresAt };
}

async function createVerification(
  db: DbClient,
  bookingId: string,
  method: GuestVerificationMethod,
  now: Date,
): Promise<GuestBookingArtifacts["verification"]> {
  const expiresAt = new Date(now.getTime() + GUEST_VERIFICATION_TTL_MS);
  if (method === "link") {
    const token = randomBytes(32).toString("base64url");
    await db.guestVerification.create({
      data: {
        bookingId,
        method: "link",
        tokenHash: hashBookingAccessToken(token),
        expiresAt,
        maxAttempts: GUEST_VERIFICATION_MAX_ATTEMPTS,
      },
    });
    return { method: "link", token, expiresAt };
  }
  const code = randomInt(0, 1_000_000).toString().padStart(6, "0");
  await db.guestVerification.create({
    data: {
      bookingId,
      method: "otp",
      codeHash: hashGuestOtpCode(bookingId, code),
      expiresAt,
      maxAttempts: GUEST_VERIFICATION_MAX_ATTEMPTS,
    },
  });
  return { method: "otp", code, expiresAt };
}

/**
 * Crea el token de acceso gestionable y, si se exige, la verificación de
 * contacto del invitado. La verificación es independiente de la aprobación
 * comercial de la reserva.
 */
export async function createGuestBookingArtifacts(
  bookingId: string,
  options: { requireVerification: boolean; method: GuestVerificationMethod; now?: Date },
): Promise<GuestBookingArtifacts> {
  const now = options.now ?? new Date();
  return prisma.$transaction(async (tx) => {
    const booking = await tx.booking.findUnique({
      where: { id: bookingId },
      select: {
        id: true,
        source: true,
        customer: {
          select: {
            contacts: {
              where: { type: "email" },
              select: { value: true },
            },
          },
        },
      },
    });
    if (!booking) {
      throw new BookingError("La reserva no existe.", "invalid");
    }
    if (booking.source === "online") {
      const emails = [
        ...new Set(booking.customer.contacts.map((contact) => contact.value)),
      ];
      for (const email of emails) {
        await assertEmailNotBlockedForOnlineBooking(tx, email, now);
      }
    }
    const access = await createAccessToken(tx, bookingId, now);
    const verification = options.requireVerification
      ? await createVerification(tx, bookingId, options.method, now)
      : null;
    if (verification) {
      await tx.booking.update({
        where: { id: bookingId },
        data: {
          guestVerificationRequired: true,
          guestVerificationExpiresAt: verification.expiresAt,
          guestEmailVerifiedAt: null,
        },
      });
      await writeAuditEvent(tx, {
        eventType: AUDIT_EVENT_TYPES.bookingGuestVerificationRequested,
        entityType: "Booking",
        entityId: bookingId,
        bookingId,
        actor: customerAuditActor(null, "public"),
        reason: `Verificación de invitado solicitada (${verification.method})`,
        newValues: {
          guestVerificationRequired: true,
          guestVerificationExpiresAt: verification.expiresAt,
        },
        customerVisible: false,
        createdAt: now,
      });
    }
    return {
      accessToken: access.token,
      accessExpiresAt: access.expiresAt,
      verification,
    };
  });
}

export type GuestBookingView = Prisma.BookingGetPayload<{
  include: {
    customer: { select: { firstName: true; lastName: true } };
    envelope: true;
    items: {
      include: {
        service: { select: { name: true } };
        staff: { select: { firstName: true; lastName: true } };
      };
    };
  };
}>;

export async function getBookingForGuestToken(
  rawToken: string,
  now = new Date(),
): Promise<GuestBookingView | null> {
  if (!validRawToken(rawToken)) return null;
  const token = await prisma.bookingAccessToken.findUnique({
    where: { tokenHash: hashBookingAccessToken(rawToken) },
    select: {
      revokedAt: true,
      expiresAt: true,
      booking: {
        include: {
          customer: { select: { firstName: true, lastName: true } },
          envelope: true,
          items: {
            orderBy: [{ order: "asc" }, { id: "asc" }],
            include: {
              service: { select: { name: true } },
              staff: { select: { firstName: true, lastName: true } },
            },
          },
        },
      },
    },
  });
  if (!token || token.revokedAt || token.expiresAt.getTime() <= now.getTime()) {
    return null;
  }
  return token.booking;
}

export async function revokeBookingAccessTokens(
  db: DbClient,
  bookingId: string,
  now = new Date(),
): Promise<void> {
  await db.bookingAccessToken.updateMany({
    where: { bookingId, revokedAt: null },
    data: { revokedAt: now },
  });
}

type LockedVerification = {
  id: string;
  bookingId: string;
  method: string;
  codeHash: string | null;
  expiresAt: Date;
  attempts: number;
  maxAttempts: number;
  consumedAt: Date | null;
};

async function finalizeGuestVerification(
  tx: Prisma.TransactionClient,
  verification: LockedVerification,
  now: Date,
): Promise<{ bookingId: string; confirmed: boolean }> {
  const lockedRows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "Booking" WHERE "id" = ${verification.bookingId} FOR UPDATE
  `;
  if (lockedRows.length === 0) {
    throw new BookingError("La reserva no existe.", "invalid");
  }
  const booking = await tx.booking.findUnique({
    where: { id: verification.bookingId },
    select: {
      id: true,
      commercialStatus: true,
      fulfillmentStatus: true,
      guestVerificationRequired: true,
      guestEmailVerifiedAt: true,
      items: {
        where: { fulfillment: { not: "cancelled" } },
        orderBy: [{ order: "asc" }, { id: "asc" }],
        take: 1,
        select: { startsAt: true },
      },
    },
  });
  if (!booking) {
    throw new BookingError("La reserva no existe.", "invalid");
  }
  const status = deriveBookingDisplayStatus({
    commercialStatus: booking.commercialStatus,
    fulfillmentStatus: booking.fulfillmentStatus,
  });
  if (status !== "pending" && status !== "confirmed") {
    throw new BookingError("La reserva ya no admite verificación.", "invalid");
  }

  await tx.guestVerification.update({
    where: { id: verification.id },
    data: { consumedAt: now },
  });

  let confirmed = false;
  const verifiedActor = customerAuditActor(null, "public");
  const startsAt = booking.items[0]?.startsAt ?? null;
  if (booking.guestVerificationRequired && status === "pending") {
    const settings = await tx.businessSettings.findUnique({
      where: { id: 1 },
      select: { autoConfirm: true },
    });
    if (settings?.autoConfirm) {
      await tx.booking.update({
        where: { id: booking.id },
        data: {
          commercialStatus: "confirmed",
          fulfillmentStatus: "scheduled",
          guestEmailVerifiedAt: now,
          pendingExpiresAt: null,
          version: { increment: 1 },
        },
      });
      await tx.bookingEvent.create({
        data: {
          bookingId: booking.id,
          type: "confirmed",
          actor: "system",
          toStartsAt: startsAt,
          reason: "Correo de invitado verificado (confirmación automática)",
        },
      });
      await writeAuditEvent(tx, {
        eventType: AUDIT_EVENT_TYPES.bookingGuestVerified,
        entityType: "Booking",
        entityId: booking.id,
        bookingId: booking.id,
        actor: verifiedActor,
        reason: "Correo de invitado verificado",
        oldValues: {
          status,
          guestEmailVerifiedAt: booking.guestEmailVerifiedAt,
        },
        newValues: { status: "confirmed", guestEmailVerifiedAt: now },
        customerVisible: true,
        createdAt: now,
      });
      await writeBookingStatusAudit(tx, {
        bookingId: booking.id,
        fromStatus: status,
        toStatus: "confirmed",
        actor: systemAuditActor("system"),
        reason: "Confirmación automática al verificar el correo del invitado",
        oldValues: { guestEmailVerifiedAt: booking.guestEmailVerifiedAt },
        newValues: { guestEmailVerifiedAt: now },
        customerVisible: true,
        createdAt: now,
      });
      await enqueueBookingNotification(tx, booking.id, "booking_confirmed", {
        now,
      });
      confirmed = true;
    } else {
      await tx.booking.update({
        where: { id: booking.id },
        data: { guestEmailVerifiedAt: now },
      });
      await writeAuditEvent(tx, {
        eventType: AUDIT_EVENT_TYPES.bookingGuestVerified,
        entityType: "Booking",
        entityId: booking.id,
        bookingId: booking.id,
        actor: verifiedActor,
        reason: "Correo de invitado verificado",
        oldValues: {
          status,
          guestEmailVerifiedAt: booking.guestEmailVerifiedAt,
        },
        newValues: { status, guestEmailVerifiedAt: now },
        customerVisible: true,
        createdAt: now,
      });
    }
  } else {
    await tx.booking.update({
      where: { id: booking.id },
      data: { guestEmailVerifiedAt: now },
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.bookingGuestVerified,
      entityType: "Booking",
      entityId: booking.id,
      bookingId: booking.id,
      actor: verifiedActor,
      reason: "Correo de invitado verificado",
      oldValues: {
        status,
        guestEmailVerifiedAt: booking.guestEmailVerifiedAt,
      },
      newValues: { status, guestEmailVerifiedAt: now },
      customerVisible: true,
      createdAt: now,
    });
  }
  return { bookingId: booking.id, confirmed };
}

export async function verifyGuestEmailByToken(
  rawToken: string,
  now = new Date(),
): Promise<{ bookingId: string; confirmed: boolean }> {
  if (!validRawToken(rawToken)) {
    throw new BookingError("El enlace no es válido o ha caducado.", "invalid");
  }
  const existing = await prisma.guestVerification.findUnique({
    where: { tokenHash: hashBookingAccessToken(rawToken) },
    select: { id: true, method: true },
  });
  if (!existing || existing.method !== "link") {
    throw new BookingError("El enlace no es válido o ha caducado.", "invalid");
  }

  return prisma.$transaction(async (tx) => {
    const rows = await tx.$queryRaw<
      Array<{
        id: string;
        bookingId: string;
        method: string;
        tokenHash: string | null;
        codeHash: string | null;
        expiresAt: Date;
        attempts: number;
        maxAttempts: number;
        consumedAt: Date | null;
      }>
    >`
      SELECT "id", "bookingId", "method"::text AS "method", "tokenHash", "codeHash",
             "expiresAt", "attempts", "maxAttempts", "consumedAt"
      FROM "GuestVerification"
      WHERE "id" = ${existing.id}
      FOR UPDATE
    `;
    const verification = rows[0];
    if (
      !verification ||
      verification.consumedAt ||
      verification.expiresAt.getTime() <= now.getTime()
    ) {
      throw new BookingError("El enlace no es válido o ha caducado.", "invalid");
    }
    return finalizeGuestVerification(tx, verification, now);
  });
}

export async function verifyGuestEmailByCode(
  reference: string,
  rawCode: string,
  now = new Date(),
): Promise<{ bookingId: string; confirmed: boolean }> {
  if (!/^\d{6}$/.test(rawCode)) {
    throw new BookingError("Código no válido o caducado.", "invalid");
  }
  const booking = await prisma.booking.findUnique({
    where: { reference },
    select: { id: true },
  });
  if (!booking) {
    throw new BookingError("Código no válido o caducado.", "invalid");
  }
  const existing = await prisma.guestVerification.findFirst({
    where: {
      bookingId: booking.id,
      method: "otp",
      consumedAt: null,
    },
    orderBy: { createdAt: "desc" },
    select: { id: true },
  });
  if (!existing) {
    throw new BookingError("Código no válido o caducado.", "invalid");
  }

  const outcome = await prisma.$transaction(async (tx): Promise<
    | { ok: true; result: { bookingId: string; confirmed: boolean } }
    | { ok: false; kind: "invalid" | "too_many" }
  > => {
    const rows = await tx.$queryRaw<
      Array<{
        id: string;
        bookingId: string;
        method: string;
        tokenHash: string | null;
        codeHash: string | null;
        expiresAt: Date;
        attempts: number;
        maxAttempts: number;
        consumedAt: Date | null;
      }>
    >`
      SELECT "id", "bookingId", "method"::text AS "method", "tokenHash", "codeHash",
             "expiresAt", "attempts", "maxAttempts", "consumedAt"
      FROM "GuestVerification"
      WHERE "id" = ${existing.id}
      FOR UPDATE
    `;
    const verification = rows[0];
    if (
      !verification ||
      verification.consumedAt ||
      verification.expiresAt.getTime() <= now.getTime()
    ) {
      return { ok: false, kind: "invalid" };
    }
    if (verification.attempts >= verification.maxAttempts) {
      return { ok: false, kind: "too_many" };
    }
    const suppliedHash = hashGuestOtpCode(verification.bookingId, rawCode);
    if (!verification.codeHash || !safeEqualHex(suppliedHash, verification.codeHash)) {
      await tx.guestVerification.update({
        where: { id: verification.id },
        data: { attempts: { increment: 1 } },
      });
      return { ok: false, kind: "invalid" };
    }
    return { ok: true, result: await finalizeGuestVerification(tx, verification, now) };
  });

  if (!outcome.ok) {
    if (outcome.kind === "too_many") {
      throw new BookingError(
        "Demasiados intentos. Solicita un nuevo código de verificación.",
        "unavailable",
      );
    }
    throw new BookingError("Código no válido o caducado.", "invalid");
  }
  return outcome.result;
}

export async function cancelGuestBooking(input: {
  rawToken: string;
  reason?: string | null;
  now?: Date;
}): Promise<{ id: string }> {
  const now = input.now ?? new Date();
  if (!validRawToken(input.rawToken)) {
    throw new BookingError("El enlace no es válido o ha caducado.", "invalid");
  }
  const reason = input.reason?.trim().slice(0, 1000) || "Cancelada por el cliente";

  const token = await prisma.bookingAccessToken.findUnique({
    where: { tokenHash: hashBookingAccessToken(input.rawToken) },
    select: { bookingId: true, expiresAt: true, revokedAt: true },
  });
  if (!token || token.revokedAt || token.expiresAt.getTime() <= now.getTime()) {
    throw new BookingError("El enlace no es válido o ha caducado.", "invalid");
  }

  const cancelled = await prisma.$transaction(async (tx) => {
    const result = await cancelBookingInTransaction(tx, {
      bookingId: token.bookingId,
      actor: customerAuditActor(null, "public"),
      reason,
      now,
      validate: async (tx, state) => {
        const settings = await tx.businessSettings.findUnique({
          where: { id: 1 },
          select: { allowCancellation: true, cancellationMinutes: true },
        });
        if (!settings?.allowCancellation) {
          throw new BookingError(
            "El negocio no permite cancelar citas online.",
            "unavailable",
          );
        }
        const msUntil = state.item.startsAt.getTime() - now.getTime();
        if (msUntil < settings.cancellationMinutes * 60_000) {
          throw new BookingError(
            "Ya no se puede cancelar online: el plazo mínimo de cancelación ha vencido.",
            "unavailable",
          );
        }
      },
    });
    return { id: result.id };
  });

  return cancelled;
}
