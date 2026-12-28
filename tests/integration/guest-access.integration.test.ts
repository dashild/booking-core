import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { Temporal } from "@js-temporal/polyfill";
import type { Prisma } from "@prisma/client";

import { dateInTimeZone, localTimeToInstant } from "../../src/domain/availability";
import { expirePendingBooking } from "../../src/domain/booking-lifecycle";
import { BookingError, createBooking } from "../../src/domain/bookings";
import {
  GUEST_VERIFICATION_TTL_MS,
  cancelGuestBooking,
  createGuestBookingArtifacts,
  getBookingForGuestToken,
  hashBookingAccessToken,
  verifyGuestEmailByCode,
  verifyGuestEmailByToken,
} from "../../src/domain/guest-access";
import { prisma } from "../../src/lib/prisma";

async function prepareFixture(autoConfirm: boolean) {
  const previousSettings = await prisma.businessSettings.findUnique({ where: { id: 1 } });
  const previousHours = await prisma.businessHour.findMany();
  const previousOutbox = process.env.EMAIL_OUTBOX;
  const outbox = mkdtempSync(join(tmpdir(), "booking-guest-outbox-"));
  process.env.EMAIL_OUTBOX = outbox;
  const suffix = randomUUID().slice(0, 8);
  await prisma.businessHour.deleteMany();
  await prisma.businessSettings.upsert({
    where: { id: 1 },
    update: {
      timezone: "Europe/Madrid",
      slotMinutes: 15,
      minLeadMinutes: 0,
      maxLeadDays: 365,
      gapMinutes: 0,
      autoConfirm,
      allowCancellation: true,
      cancellationMinutes: 0,
      requireGuestVerification: false,
      guestVerificationMethod: "link",
    },
    create: {
      id: 1,
      name: "Prueba de integración",
      timezone: "Europe/Madrid",
      slotMinutes: 15,
      minLeadMinutes: 0,
      maxLeadDays: 365,
      gapMinutes: 0,
      autoConfirm,
      allowCancellation: true,
      cancellationMinutes: 0,
      requireGuestVerification: false,
      guestVerificationMethod: "link",
    },
  });
  const date = dateInTimeZone(new Date(Date.now() + 4 * 86_400_000), "Europe/Madrid");
  const dayOfWeek = Temporal.PlainDate.from(date).dayOfWeek % 7;
  await prisma.businessHour.create({
    data: { dayOfWeek, opensMinute: 3 * 60, closesMinute: 5 * 60 },
  });
  const service = await prisma.service.create({
    data: {
      name: `Servicio invitado ${suffix}`,
      slug: `guest-${suffix}`,
      priceCents: 1500,
      durationMinutes: 30,
      bufferAfterMinutes: 0,
    },
  });
  const staff = await prisma.staff.create({
    data: {
      firstName: "Profesional",
      lastName: suffix,
    },
  });
  await prisma.staffService.create({
    data: { staffId: staff.id, serviceId: service.id },
  });
  const customer = await prisma.customer.create({
    data: {
      firstName: "Invitado",
      lastName: suffix,
      contacts: {
        create: [
          {
            type: "phone",
            value: `+3465${Math.floor(1000000 + Math.random() * 8999999)}`,
            isPrimary: true,
          },
          {
            type: "email",
            value: `guest-${suffix}@example.test`,
            isPrimary: true,
          },
        ],
      },
    },
  });
  const startsAt = localTimeToInstant(date, 3 * 60, "Europe/Madrid");
  return {
    previousSettings,
    previousHours,
    previousOutbox,
    outbox,
    suffix,
    date,
    service,
    staff,
    customer,
    startsAt,
    async cleanup() {
      await prisma.booking.deleteMany({
        where: { items: { some: { staffId: staff.id } } },
      });
      await prisma.staff.deleteMany({ where: { id: staff.id } });
      await prisma.service.deleteMany({ where: { id: service.id } });
      await prisma.customer.deleteMany({ where: { id: customer.id } });
      await prisma.businessHour.deleteMany();
      if (previousHours.length > 0) {
        await prisma.businessHour.createMany({ data: previousHours });
      }
      if (previousSettings) {
        const { id, createdAt, updatedAt, ...restore } = previousSettings;
        void id;
        void createdAt;
        void updatedAt;
        await prisma.businessSettings.update({
          where: { id: 1 },
          data: restore as Prisma.BusinessSettingsUncheckedUpdateInput,
        });
      } else {
        await prisma.businessSettings.deleteMany({ where: { id: 1 } });
      }
      if (previousOutbox === undefined) delete process.env.EMAIL_OUTBOX;
      else process.env.EMAIL_OUTBOX = previousOutbox;
      rmSync(outbox, { recursive: true, force: true });
    },
  };
}

test("invitado: token de acceso gestionable, verificación link y autoConfirm tras verificar", async () => {
  const f = await prepareFixture(true);
  try {
    const now = new Date();
    const booking = await createBooking({
      customerId: f.customer.id,
      staffId: f.staff.id,
      serviceId: f.service.id,
      startsAt: f.startsAt,
      source: "online",
      guestVerificationRequired: true,
      actor: { type: "customer" },
    }, now);
    assert.equal(booking.commercialStatus, "pending");
    assert.equal(booking.fulfillmentStatus, "scheduled");
    assert.equal(booking.guestVerificationRequired, true);

    const artifacts = await createGuestBookingArtifacts(booking.id, {
      requireVerification: true,
      method: "link",
      now,
    });
    assert.equal(artifacts.verification?.method, "link");
    const rawLink = artifacts.verification?.method === "link" ? artifacts.verification.token : "";

    // Tokens/enlaces solo se persisten hasheados y acotados a su reserva.
    const storedAccess = await prisma.bookingAccessToken.findFirstOrThrow({
      where: { bookingId: booking.id },
    });
    assert.equal(storedAccess.bookingId, booking.id);
    assert.notEqual(storedAccess.tokenHash, artifacts.accessToken);
    assert.equal(
      storedAccess.tokenHash,
      hashBookingAccessToken(artifacts.accessToken),
    );
    const storedLink = await prisma.guestVerification.findFirstOrThrow({
      where: { bookingId: booking.id, method: "link" },
    });
    assert.ok(storedLink.tokenHash);
    assert.notEqual(storedLink.tokenHash, rawLink);
    assert.equal(storedLink.tokenHash, hashBookingAccessToken(rawLink));

    assert.equal(await getBookingForGuestToken("invalid-token-value"), null);
    const viewed = await getBookingForGuestToken(artifacts.accessToken, now);
    assert.equal(viewed?.id, booking.id);

    const verified = await verifyGuestEmailByToken(rawLink, now);
    assert.equal(verified.confirmed, true);
    const saved = await prisma.booking.findUniqueOrThrow({
      where: { id: booking.id },
      include: { events: true },
    });
    assert.equal(saved.commercialStatus, "confirmed");
    assert.equal(saved.fulfillmentStatus, "scheduled");
    assert.ok(saved.guestEmailVerifiedAt);
    assert.ok(saved.events.some((event) => event.type === "confirmed" && event.actor === "system"));

    await assert.rejects(
      verifyGuestEmailByToken(rawLink, now),
      (error: unknown) => error instanceof BookingError,
    );
  } finally {
    await f.cleanup();
  }
});

test("invitado: verificar OTP no aprueba una reserva que requiere confirmación manual", async () => {
  const f = await prepareFixture(false);
  try {
    const now = new Date();
    const booking = await createBooking({
      customerId: f.customer.id,
      staffId: f.staff.id,
      serviceId: f.service.id,
      startsAt: f.startsAt,
      source: "online",
      guestVerificationRequired: true,
      actor: { type: "customer" },
    }, now);
    const artifacts = await createGuestBookingArtifacts(booking.id, {
      requireVerification: true,
      method: "otp",
      now,
    });
    assert.equal(artifacts.verification?.method, "otp");
    const code = artifacts.verification?.method === "otp" ? artifacts.verification.code : "";
    assert.match(code, /^\d{6}$/);

    const result = await verifyGuestEmailByCode(booking.reference, code, now);
    assert.equal(result.confirmed, false);
    const saved = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
    assert.equal(saved.commercialStatus, "pending");
    assert.equal(saved.fulfillmentStatus, "scheduled");
    assert.ok(saved.guestEmailVerifiedAt);
  } finally {
    await f.cleanup();
  }
});

test("invitado: verificación caducada (enlace y OTP) no acredita el correo ni confirma", async () => {
  const f = await prepareFixture(true);
  try {
    const now = new Date();
    const booking = await createBooking({
      customerId: f.customer.id,
      staffId: f.staff.id,
      serviceId: f.service.id,
      startsAt: f.startsAt,
      source: "online",
      guestVerificationRequired: true,
      actor: { type: "customer" },
    }, now);

    const linkArtifacts = await createGuestBookingArtifacts(booking.id, {
      requireVerification: true,
      method: "link",
      now,
    });
    const rawLink =
      linkArtifacts.verification?.method === "link"
        ? linkArtifacts.verification.token
        : "";
    const expiredAt = new Date(now.getTime() + GUEST_VERIFICATION_TTL_MS + 1_000);
    await assert.rejects(
      verifyGuestEmailByToken(rawLink, expiredAt),
      (error: unknown) => error instanceof BookingError,
    );

    const otpArtifacts = await createGuestBookingArtifacts(booking.id, {
      requireVerification: true,
      method: "otp",
      now,
    });
    const code =
      otpArtifacts.verification?.method === "otp"
        ? otpArtifacts.verification.code
        : "";
    await assert.rejects(
      verifyGuestEmailByCode(booking.reference, code, expiredAt),
      (error: unknown) => error instanceof BookingError,
    );

    const saved = await prisma.booking.findUniqueOrThrow({
      where: { id: booking.id },
    });
    assert.equal(saved.commercialStatus, "pending");
    assert.equal(saved.guestEmailVerifiedAt, null);
    const unconsumed = await prisma.guestVerification.count({
      where: { bookingId: booking.id, consumedAt: null },
    });
    assert.equal(unconsumed, 2);
  } finally {
    await f.cleanup();
  }
});

test("invitado: OTP bloquea tras 5 intentos fallidos aunque el código sea correcto", async () => {
  const f = await prepareFixture(true);
  try {
    const now = new Date();
    const booking = await createBooking({
      customerId: f.customer.id,
      staffId: f.staff.id,
      serviceId: f.service.id,
      startsAt: f.startsAt,
      source: "online",
      guestVerificationRequired: true,
      actor: { type: "customer" },
    }, now);
    const artifacts = await createGuestBookingArtifacts(booking.id, {
      requireVerification: true,
      method: "otp",
      now,
    });
    const code = artifacts.verification?.method === "otp" ? artifacts.verification.code : "";
    const wrong = code === "000000" ? "111111" : "000000";
    for (let attempt = 0; attempt < 5; attempt += 1) {
      await assert.rejects(
        verifyGuestEmailByCode(booking.reference, wrong, now),
        (error: unknown) => error instanceof BookingError,
      );
    }
    const verification = await prisma.guestVerification.findFirstOrThrow({
      where: { bookingId: booking.id, method: "otp" },
    });
    assert.equal(verification.attempts, 5);
    assert.equal(verification.consumedAt, null);
    await assert.rejects(
      verifyGuestEmailByCode(booking.reference, code, now),
      (error: unknown) => error instanceof BookingError && /Demasiados intentos/.test(error.message),
    );
    const saved = await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } });
    assert.equal(saved.commercialStatus, "pending");
  } finally {
    await f.cleanup();
  }
});

test("invitado: enlace caducado/inválido no da acceso y cancelación respeta reglas", async () => {
  const f = await prepareFixture(true);
  try {
    const now = new Date();
    const booking = await createBooking({
      customerId: f.customer.id,
      staffId: f.staff.id,
      serviceId: f.service.id,
      startsAt: f.startsAt,
      source: "online",
      actor: { type: "customer" },
    }, now);
    const artifacts = await createGuestBookingArtifacts(booking.id, {
      requireVerification: false,
      method: "link",
      now,
    });
    const later = new Date(now.getTime() + 31 * 24 * 60 * 60_000);
    assert.equal(await getBookingForGuestToken(artifacts.accessToken, later), null);
    await assert.rejects(
      cancelGuestBooking({ rawToken: artifacts.accessToken, now: later }),
      (error: unknown) => error instanceof BookingError,
    );

    await cancelGuestBooking({ rawToken: artifacts.accessToken, reason: "Imprevisto", now });
    const cancelled = await prisma.booking.findUniqueOrThrow({
      where: { id: booking.id },
      include: { events: true },
    });
    assert.equal(cancelled.commercialStatus, "cancelled");
    assert.equal(cancelled.fulfillmentStatus, "cancelled");
    assert.equal(cancelled.cancellationReason, "Imprevisto");
    assert.ok(cancelled.events.some((event) => event.type === "cancelled"));
    assert.equal(await getBookingForGuestToken(artifacts.accessToken, now), null);
    const revoked = await prisma.bookingAccessToken.findFirstOrThrow({
      where: { bookingId: booking.id },
    });
    assert.ok(revoked.revokedAt);
  } finally {
    await f.cleanup();
  }
});

test("invitado: caducar una reserva revoca los tokens de acceso activos", async () => {
  const f = await prepareFixture(false);
  try {
    const now = new Date();
    const booking = await createBooking({
      customerId: f.customer.id,
      staffId: f.staff.id,
      serviceId: f.service.id,
      startsAt: f.startsAt,
      source: "online",
      guestVerificationRequired: true,
      actor: { type: "customer" },
    }, now);
    const artifacts = await createGuestBookingArtifacts(booking.id, {
      requireVerification: false,
      method: "link",
      now,
    });
    assert.ok(await getBookingForGuestToken(artifacts.accessToken, now));

    await expirePendingBooking({
      bookingId: booking.id,
      force: true,
      reason: "Caducada en prueba",
      now,
    });
    assert.equal(await getBookingForGuestToken(artifacts.accessToken, now), null);
    const tokens = await prisma.bookingAccessToken.findMany({
      where: { bookingId: booking.id },
    });
    assert.ok(tokens.length > 0);
    assert.ok(tokens.every((token) => token.revokedAt !== null));
  } finally {
    await f.cleanup();
  }
});
