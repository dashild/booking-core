import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, test } from "node:test";

import type { Prisma } from "@prisma/client";
import { config } from "dotenv";
// @ts-expect-error pg no incluye declaraciones de tipos en este proyecto.
import { Client } from "pg";

config({ path: ".env.development.local", quiet: true });

const sourceUrl = process.env.DATABASE_URL;
if (!sourceUrl) throw new Error("Falta DATABASE_URL para el test de privacidad.");
const targetUrl = new URL(sourceUrl);
targetUrl.pathname = "/booking_core_testing_privacy";
const target = targetUrl.toString();

process.env.DATABASE_URL = target;
process.env.DIRECT_URL = target;

async function ensureDatabase() {
  const maintenanceUrl = new URL(sourceUrl!);
  maintenanceUrl.pathname = "/postgres";
  let admin: InstanceType<typeof Client>;
  try {
    admin = new Client({ connectionString: maintenanceUrl.toString() });
    await admin.connect();
  } catch {
    admin = new Client({ connectionString: sourceUrl! });
    await admin.connect();
  }
  try {
    await admin.query(`CREATE DATABASE "booking_core_testing_privacy"`);
  } catch (error) {
    if (
      !(
        typeof error === "object" &&
        error !== null &&
        "code" in error &&
        (error as { code?: string }).code === "42P04"
      )
    ) {
      throw error;
    }
  } finally {
    await admin.end();
  }
}

function migrate() {
  const result = spawnSync(
    "pnpm",
    ["prisma", "migrate", "deploy"],
    {
      cwd: process.cwd(),
      env: { ...process.env, DATABASE_URL: target, DIRECT_URL: target },
      encoding: "utf8",
    },
  );
  if (result.status !== 0) {
    throw new Error(`prisma migrate deploy falló: ${result.stderr || result.stdout}`);
  }
}

let prisma: typeof import("../../src/lib/prisma").prisma;
let privacy: typeof import("../../src/domain/privacy");
let privacyExport: typeof import("../../src/lib/privacy-export");
let route: typeof import("../../src/app/api/privacy-export/[token]/route");
let customerCsv: typeof import("../../src/domain/customer-csv");

const ALL_DATA_TABLES = [
  '"CsvExportToken"',
  '"CsvImportRow"',
  '"CsvImportJob"',
  '"InternalNotification"',
  '"NotificationPreference"',
  '"NotificationReminderRule"',
  '"NotificationTemplateVersion"',
  '"NotificationTemplate"',
  '"RetentionRun"',
  '"RetentionPolicy"',
  '"AnonymizationRecord"',
  '"PrivacyRequestEvent"',
  '"PrivacyRequest"',
  '"CustomerContactVerification"',
  '"BookingBeneficiary"',
  '"CustomerPreference"',
  '"CustomerConsent"',
  '"ConsentDefinition"',
  '"CustomerCustomFieldValue"',
  '"CustomFieldDefinition"',
  '"twoFactor"',
  '"AuditRedaction"',
  '"AuditEvent"',
  '"CustomerIdentityVerification"',
  '"CustomerAccountLink"',
  '"CustomerMerge"',
  '"CustomerBlockEvent"',
  '"CustomerContact"',
  '"GuestVerification"',
  '"BookingAccessToken"',
  '"BookingEvent"',
  '"NotificationMessage"',
  '"BookingItem"',
  '"StaffAllocation"',
  '"BookingEnvelope"',
  '"BookingGap"',
  '"Hold"',
  '"WaitlistOffer"',
  '"WaitlistEntry"',
  '"GroupSessionSeat"',
  '"GroupSessionEnrollment"',
  '"GroupSession"',
  '"Series"',
  '"Booking"',
  '"StaffAbsence"',
  '"StaffHour"',
  '"ManualBlock"',
  '"BusinessClosure"',
  '"BusinessHour"',
  '"RateLimitEvent"',
  '"MediaAsset"',
  '"IdempotencyRecord"',
  '"Session"',
  '"Account"',
  '"Verification"',
  '"Customer"',
  '"Staff"',
  '"Service"',
  '"User"',
  '"BusinessSettings"',
].join(", ");

async function resetData() {
  await prisma.$executeRawUnsafe(
    `TRUNCATE TABLE ${ALL_DATA_TABLES} RESTART IDENTITY CASCADE`,
  );
  // La migración H4 añade permisos privacy.* en rbac.ts pero el seed SQL de
  // la migración no los incluye para owner; en esta base aislada los damos de
  // alta para poder probar los casos de uso con el rol integrado owner.
  for (const permission of [
    "privacy.view",
    "privacy.review",
    "privacy.execute",
    "privacy.retention",
  ]) {
    await prisma.rolePermission.upsert({
      where: { roleKey_permission: { roleKey: "owner", permission } },
      create: { roleKey: "owner", permission },
      update: {},
    });
  }
  for (const permission of ["audit.view", "audit.redact"]) {
    await prisma.rolePermission.upsert({
      where: { roleKey_permission: { roleKey: "owner", permission } },
      create: { roleKey: "owner", permission },
      update: {},
    });
  }
}

before(async () => {
  await ensureDatabase();
  migrate();
  ({ prisma } = await import("../../src/lib/prisma"));
  privacy = await import("../../src/domain/privacy");
  privacyExport = await import("../../src/lib/privacy-export");
  route = await import("../../src/app/api/privacy-export/[token]/route");
  customerCsv = await import("../../src/domain/customer-csv");
});

after(async () => {
  if (prisma) await prisma.$disconnect();
});

beforeEach(async () => {
  await resetData();
});

function suffix(): string {
  return randomUUID().slice(0, 8);
}

function uniquePhone(prefix = "600"): string {
  return `+34${prefix}${Math.floor(1000000 + Math.random() * 8999999)}`;
}

const POLICY_SNAPSHOT = {
  allowCancellation: false,
  allowRescheduling: false,
  cancellationMinutes: 1440,
  reschedulingMinutes: 1440,
};

async function attachPrimaryContacts(
  customerId: string,
  input: { phone?: string | null; email?: string | null },
): Promise<void> {
  const data: Array<{
    customerId: string;
    type: "phone" | "email";
    value: string;
    isPrimary: boolean;
  }> = [];
  if (input.phone) {
    data.push({
      customerId,
      type: "phone",
      value: input.phone,
      isPrimary: true,
    });
  }
  if (input.email) {
    data.push({
      customerId,
      type: "email",
      value: input.email.trim().toLowerCase(),
      isPrimary: true,
    });
  }
  if (data.length > 0) {
    await prisma.customerContact.createMany({ data });
  }
}

async function createActor(role: "owner" | "receptionist" | "staff" | "customer", label: string) {
  const tag = suffix();
  return prisma.user.create({
    data: {
      id: randomUUID(),
      name: `${label} ${tag}`,
      email: `${label}-${tag}@example.test`,
      emailVerified: true,
      role,
    },
    select: { id: true, email: true, role: true },
  });
}

async function createServiceAndStaff(tag: string) {
  const service = await prisma.service.create({
    data: {
      name: `Servicio privacidad ${tag}`,
      slug: `privacidad-${tag}-${suffix()}`,
      priceCents: 2500,
      durationMinutes: 30,
      bufferAfterMinutes: 0,
    },
    select: { id: true, name: true },
  });
  const staff = await prisma.staff.create({
    data: {
      firstName: "Profesional",
      lastName: tag,
    },
    select: { id: true, firstName: true, lastName: true },
  });
  await prisma.staffService.create({
    data: { staffId: staff.id, serviceId: service.id },
  });
  return {
    serviceId: service.id,
    serviceName: service.name,
    staffId: staff.id,
    staffFirstName: staff.firstName,
    staffLastName: staff.lastName,
  };
}

async function seedFullCustomer(tag = suffix()) {
  const email = `cliente-${tag}@example.test`;
  const phone = uniquePhone();
  const firstName = `Lucía${tag}`;
  const lastName = `Pii${tag}`;
  const internalNotes = `Nota interna secreta ${tag}`;
  const customerEmail = `contacto-${tag}@example.test`;
  const user = await prisma.user.create({
    data: {
      id: randomUUID(),
      name: `${firstName} ${lastName}`,
      email,
      emailVerified: true,
      role: "customer",
      locale: "es-ES",
    },
    select: { id: true, email: true },
  });
  await prisma.passkey.create({
    data: {
      userId: user.id,
      name: `Llave ${tag}`,
      publicKey: `pk-${tag}`,
      credentialID: `cred-${tag}`,
      deviceType: "singleDevice",
    },
  });
  await prisma.recoveryCode.create({
    data: { userId: user.id, codeHash: `recovery-${tag}` },
  });
  const customer = await prisma.customer.create({
    data: {
      firstName,
      lastName,
      internalNotes,
      locale: "es-ES",
      userId: user.id,
      onlineBookingBlocked: true,
      onlineBookingBlockReason: `Motivo bloqueo ${tag}`,
      onlineBookingBlockedAt: new Date("2026-12-01T10:00:00.000Z"),
      onlineBookingBlockedById: "staff-blocker",
    },
    select: { id: true },
  });
  await attachPrimaryContacts(customer.id, { phone, email: customerEmail });
  const contacts = await prisma.customerContact.findMany({
    where: { customerId: customer.id },
    select: { id: true, type: true, value: true },
  });
  const emailContact = contacts.find((contact) => contact.type === "email");
  assert.ok(emailContact);
  await prisma.customerContactVerification.create({
    data: {
      contactId: emailContact.id,
      channel: "email",
      purpose: "verify_email",
      codeHash: `codehash-${tag}`,
      expiresAt: new Date("2027-01-01T00:00:00.000Z"),
    },
  });
  await prisma.customerContact.update({
    where: { id: emailContact.id },
    data: { verifiedAt: new Date("2026-12-01T00:00:00.000Z"), verificationSource: "otp" },
  });

  const customDefinition = await prisma.customFieldDefinition.create({
    data: { key: `campo-${tag}`, type: "text", visibleToCustomer: true },
    select: { id: true },
  });
  await prisma.customerCustomFieldValue.create({
    data: {
      customerId: customer.id,
      definitionId: customDefinition.id,
      value: `Dato personal ${tag}`,
    },
  });
  const consentDefinition = await prisma.consentDefinition.create({
    data: { slug: `consent-${tag}`, purpose: "service", version: "1.0" },
    select: { id: true },
  });
  await prisma.customerConsent.create({
    data: {
      customerId: customer.id,
      definitionId: consentDefinition.id,
      version: "1.0",
      granted: true,
      source: "web",
      evidence: { ip: "203.0.113.9", email },
      acceptedAt: new Date("2026-12-01T00:00:00.000Z"),
    },
  });
  await prisma.customerPreference.create({
    data: { customerId: customer.id, locale: "es-ES" },
  });
  await prisma.customerBlockEvent.create({
    data: {
      customerId: customer.id,
      action: "blocked",
      reason: `Bloqueo sensible ${tag}`,
    },
  });
  await prisma.customerIdentityVerification.create({
    data: {
      customerId: customer.id,
      userId: user.id,
      purpose: "claim_customer",
      channel: "email_otp",
      status: "pending",
      codeHash: `identity-code-${tag}`,
      tokenHash: `identity-token-${tag}`,
      expiresAt: new Date("2027-01-01T00:00:00.000Z"),
      evidence: `evidencia ${email}`,
      reviewNote: `revisión ${phone}`,
    },
  });
  await prisma.customerAccountLink.create({
    data: {
      customerId: customer.id,
      userId: user.id,
      method: "registration",
      status: "verified",
      evidence: `evidence-${tag}`,
      verifiedAt: new Date("2026-12-01T00:00:00.000Z"),
    },
  });

  const extraCustomer = await prisma.customer.create({
    data: {
      firstName: `Otro${tag}`,
      lastName: `Cliente${tag}`,
    },
    select: { id: true },
  });
  await attachPrimaryContacts(extraCustomer.id, {
    phone: uniquePhone(),
    email: `otro-${tag}@example.test`,
  });
  await prisma.customerMerge.create({
    data: {
      sourceCustomerId: extraCustomer.id,
      targetCustomerId: customer.id,
      reason: `Motivo fusión ${email}`,
      summary: { movedBookings: 1, mergedNotes: true, absorbedUserId: user.id },
      absorbedUserId: user.id,
    },
  });

  const {
    serviceId,
    serviceName,
    staffId,
    staffFirstName,
    staffLastName,
  } = await createServiceAndStaff(tag);
  const startsAt = new Date("2027-02-01T10:00:00.000Z");
  const endsAt = new Date("2027-02-01T10:30:00.000Z");
  const booking = await prisma.booking.create({
    data: {
      reference: `REF-${tag}`,
      customerId: customer.id,
      priceCents: 2500,
      currency: "EUR",
      policySnapshot: POLICY_SNAPSHOT,
      commercialStatus: "confirmed",
      fulfillmentStatus: "scheduled",
      source: "manual",
      customerNotes: `Nota cliente ${tag}`,
      internalNotes: `Nota interna reserva ${tag}`,
      cancellationReason: `Cancelación ${tag}`,
      guestVerificationRequired: true,
      guestEmailVerifiedAt: new Date("2026-12-01T00:00:00.000Z"),
      guestVerificationExpiresAt: new Date("2027-01-01T00:00:00.000Z"),
      idempotencyKey: `booking-key-${tag}`,
    },
    select: { id: true, reference: true, priceCents: true },
  });
  const bookingItem = await prisma.bookingItem.create({
    data: {
      bookingId: booking.id,
      serviceId,
      staffId,
      order: 1,
      startsAt,
      endsAt,
      originalStartsAt: startsAt,
      originalEndsAt: endsAt,
      durationMinutes: 30,
      priceCents: 2500,
      currency: "EUR",
      serviceNameSnapshot: serviceName,
      staffNameSnapshot: `${staffFirstName} ${staffLastName}`.trim(),
      policySnapshot: POLICY_SNAPSHOT,
      fulfillment: "scheduled",
      cancellationReason: `Item cancelado ${tag}`,
      interruptionReason: `Interrupción ${tag}`,
    },
    select: { id: true },
  });
  await prisma.staffAllocation.create({
    data: {
      bookingId: booking.id,
      bookingItemId: bookingItem.id,
      staffId,
      occupiedFrom: startsAt,
      occupiedUntil: endsAt,
      releaseReason: `Liberación ${tag}`,
    },
  });
  await prisma.bookingEnvelope.create({
    data: {
      bookingId: booking.id,
      staffId,
      envelopeFrom: startsAt,
      envelopeUntil: endsAt,
      gapMinutes: 0,
    },
  });
  await prisma.bookingGap.create({
    data: {
      bookingId: booking.id,
      staffId,
      startsAt,
      endsAt,
      reason: `Gap motivo ${tag}`,
    },
  });
  await prisma.bookingEvent.create({
    data: {
      bookingId: booking.id,
      type: "created",
      actor: "customer",
      reason: `Evento con PII ${email}`,
    },
  });
  await prisma.bookingBeneficiary.create({
    data: {
      bookingId: booking.id,
      firstName: `Beneficiario${tag}`,
      lastName: `Tercero${tag}`,
      email: `beneficiario-${tag}@example.test`,
      phone: uniquePhone(),
      verifiedAt: new Date("2026-12-01T00:00:00.000Z"),
      accessTokenHash: `benef-token-${tag}`,
      accessExpiresAt: new Date("2027-01-01T00:00:00.000Z"),
    },
  });
  await prisma.bookingAccessToken.create({
    data: {
      bookingId: booking.id,
      tokenHash: `access-token-${tag}`,
      expiresAt: new Date("2027-01-01T00:00:00.000Z"),
    },
  });
  await prisma.guestVerification.create({
    data: {
      bookingId: booking.id,
      method: "link",
      tokenHash: `guest-token-${tag}`,
      expiresAt: new Date("2027-01-01T00:00:00.000Z"),
    },
  });
  await prisma.notificationMessage.create({
    data: {
      bookingId: booking.id,
      kind: "booking_confirmed",
      dedupeKey: `notif-${tag}`,
      recipient: email,
      subject: `Asunto ${tag}`,
      text: `Texto con PII ${tag}`,
      html: `<p>${email}</p>`,
      status: "sent",
      lastError: `error ${email}`,
    },
  });
  await prisma.series.create({
    data: {
      name: `Serie ${tag}`,
      customerId: customer.id,
      serviceId,
      staffId,
      frequency: "weekly",
      startDate: new Date("2027-03-01T00:00:00.000Z"),
      count: 2,
      timeOfDayMinute: 600,
      customerNotes: `Nota cliente serie ${tag}`,
      internalNotes: `Nota interna serie ${tag}`,
    },
  });
  const groupSession = await prisma.groupSession.create({
    data: {
      name: `Sesión ${tag}`,
      serviceId,
      startsAt,
      endsAt,
      capacityMax: 5,
      priceCents: 1500,
    },
    select: { id: true },
  });
  const enrollment = await prisma.groupSessionEnrollment.create({
    data: {
      sessionId: groupSession.id,
      customerId: customer.id,
      status: "confirmed",
      seatsCount: 1,
      totalPriceCents: 1500,
      notes: `Nota inscripción ${tag}`,
    },
    select: { id: true },
  });
  await prisma.groupSessionSeat.create({
    data: {
      sessionId: groupSession.id,
      enrollmentId: enrollment.id,
      seatNumber: 1,
      participantName: `Participante ${tag}`,
      status: "booked",
    },
  });
  await prisma.waitlistEntry.create({
    data: {
      customerId: customer.id,
      guestName: `Invitado ${tag}`,
      guestPhone: uniquePhone(),
      guestEmail: `waitlist-${tag}@example.test`,
      targetType: "service",
      serviceId,
      notes: `Nota espera ${tag}`,
    },
  });
  await prisma.hold.create({
    data: {
      customerId: customer.id,
      staffId,
      startsAt: new Date("2027-04-01T10:00:00.000Z"),
      endsAt: new Date("2027-04-01T10:30:00.000Z"),
      expiresAt: new Date("2027-04-01T09:00:00.000Z"),
      reason: `Motivo hold ${tag}`,
    },
  });
  await prisma.internalNotification.create({
    data: {
      userId: user.id,
      customerId: customer.id,
      bookingId: booking.id,
      kind: "booking_reminder",
      title: `Título ${tag}`,
      body: `Cuerpo ${email}`,
      metadata: { email },
    },
  });
  await prisma.idempotencyRecord.create({
    data: {
      scope: "booking.create",
      key: `idem-${tag}`,
      actorKey: user.id,
      requestHash: `hash-${tag}`,
      resultJson: { bookingId: booking.id, customerId: customer.id },
      expiresAt: new Date("2027-01-01T00:00:00.000Z"),
    },
  });
  await prisma.session.create({
    data: {
      id: randomUUID(),
      token: `session-token-${tag}`,
      userId: user.id,
      expiresAt: new Date("2027-01-01T00:00:00.000Z"),
    },
  });
  await prisma.account.create({
    data: {
      id: randomUUID(),
      accountId: user.id,
      providerId: "credential",
      userId: user.id,
      password: "hash-password",
    },
  });
  await prisma.twoFactor.create({
    data: {
      id: randomUUID(),
      userId: user.id,
      secret: `secret-${tag}`,
      backupCodes: `codes-${tag}`,
    },
  });
  await prisma.verification.create({
    data: {
      id: randomUUID(),
      identifier: email,
      value: user.id,
      expiresAt: new Date("2027-01-01T00:00:00.000Z"),
    },
  });

  return {
    tag,
    user,
    customerId: customer.id,
    customerFirstName: firstName,
    customerLastName: lastName,
    customerEmail: customerEmail,
    customerPhone: phone,
    customerNotes: internalNotes,
    userEmail: email,
    extraCustomerId: extraCustomer.id,
    serviceId,
    staffId,
    bookingId: booking.id,
    bookingReference: booking.reference,
    groupSessionId: groupSession.id,
    enrollmentId: enrollment.id,
    consentDefinitionId: consentDefinition.id,
    customDefinitionId: customDefinition.id,
    contactIds: contacts.map((contact) => contact.id),
    piiNeedles: [
      firstName,
      lastName,
      customerEmail,
      phone,
      internalNotes,
      email,
      `Nota cliente ${tag}`,
      `Nota interna reserva ${tag}`,
      `Nota interna serie ${tag}`,
      `Beneficiario${tag}`,
      `Participante ${tag}`,
      `Invitado ${tag}`,
      `Asunto ${tag}`,
      `Texto con PII ${tag}`,
      `Liberación ${tag}`,
      `Gap motivo ${tag}`,
      `Código?`,
    ],
  };
}

function assertNoPiiInAudit(event: {
  reason: string | null;
  oldValues: unknown;
  newValues: unknown;
}, needles: readonly string[]) {
  const serialized = JSON.stringify({
    reason: event.reason,
    oldValues: event.oldValues,
    newValues: event.newValues,
  });
  for (const needle of needles) {
    if (!needle) continue;
    assert.equal(
      serialized.includes(needle),
      false,
      `AuditEvent contiene PII residual: ${needle}`,
    );
  }
}

test("PrivacyRequest: alta self-service/administrativa, permisos, idempotencia, legal hold y auditoría sin PII", async () => {
  const owner = await createActor("owner", "owner")
  const reception = await createActor("receptionist", "reception");
  const user = await createActor("customer", "cliente");
  const customer = await prisma.customer.create({
    data: {
      firstName: "Cliente",
      lastName: suffix(),
      userId: user.id,
    },
    select: { id: true },
  });
  await attachPrimaryContacts(customer.id, {
    phone: uniquePhone(),
    email: user.email,
  });
  const unverified = await prisma.user.create({
    data: {
      id: randomUUID(),
      name: "Sin verificar",
      email: `sinverificar-${suffix()}@example.test`,
      emailVerified: false,
      role: "customer",
    },
    select: { id: true },
  });

  await assert.rejects(
    privacy.createPrivacyRequest({
      type: "export",
      userId: unverified.id,
      reason: "Quiero mis datos",
    }),
    (error: unknown) =>
      error instanceof privacy.PrivacyError && error.code === "forbidden",
  );

  const piiReason = "Quiero borrar mi correo cliente-pii@example.test y +34600111222";
  const created = await privacy.createPrivacyRequest({
    type: "erasure",
    userId: user.id,
    reason: piiReason,
    idempotencyKey: "solicitud-cliente-1",
  });
  assert.equal(created.status, "pending");
  assert.equal(created.customerId, customer.id);
  assert.equal(created.requesterUserId, user.id);

  const repeated = await privacy.createPrivacyRequest({
    type: "erasure",
    userId: user.id,
    reason: piiReason,
    idempotencyKey: "solicitud-cliente-1",
  });
  assert.equal(repeated.id, created.id);
  assert.equal(await prisma.privacyRequest.count(), 1);
  assert.equal(
    await prisma.privacyRequestEvent.count({ where: { requestId: created.id } }),
    1,
  );
  await assert.rejects(
    privacy.createPrivacyRequest({
      type: "export",
      userId: user.id,
      reason: "Otro tipo",
      idempotencyKey: "solicitud-cliente-1",
    }),
    (error: unknown) =>
      error instanceof privacy.PrivacyError && error.code === "conflict",
  );

  const cancelled = await privacy.cancelPrivacyRequest({
    requestId: created.id,
    requesterUserId: user.id,
    reason: "Ya no lo necesito",
  });
  assert.equal(cancelled.status, "cancelled");
  await assert.rejects(
    privacy.cancelPrivacyRequest({
      requestId: created.id,
      requesterUserId: user.id,
    }),
    (error: unknown) =>
      error instanceof privacy.PrivacyError && error.code === "invalid_transition",
  );

  // Cliente no puede cancelar solicitud de otro cliente.
  const otherUser = await createActor("customer", "otro-cliente");
  await assert.rejects(
    privacy.cancelPrivacyRequest({
      requestId: created.id,
      requesterUserId: otherUser.id,
    }),
    (error: unknown) =>
      error instanceof privacy.PrivacyError && error.code === "forbidden",
    "otra solicitud",
  );
  // No existe solicitud de otro cliente en este caso; el estado ya es terminal.

  await assert.rejects(
    privacy.createPrivacyRequest({
      type: "export",
      actorUserId: reception.id,
      customerId: customer.id,
      reason: "Alta administrativa",
    }),
    /permiso/i,
  );

  await assert.rejects(
    privacy.createPrivacyRequest({
      type: "anonymization",
      actorUserId: owner.id,
      customerId: customer.id,
      reason: "Borrado",
      legalHold: true,
    }),
    privacy.PrivacyError,
  );

  const holdRequest = await privacy.createPrivacyRequest({
    type: "anonymization",
    actorUserId: owner.id,
    customerId: customer.id,
    reason: piiReason,
    legalHold: true,
    legalHoldReason: "Litigio activo",
  });
  await assert.rejects(
    privacy.startPrivacyRequestReview({
      requestId: holdRequest.id,
      actorUserId: reception.id,
    }),
    /permiso/i,
  );
  await privacy.startPrivacyRequestReview({
    requestId: holdRequest.id,
    actorUserId: owner.id,
    note: "Revisión con nota cliente-pii@example.test",
  });
  await assert.rejects(
    privacy.approvePrivacyRequest({
      requestId: holdRequest.id,
      actorUserId: reception.id,
    }),
    /permiso/i,
  );
  const approvedHold = await privacy.approvePrivacyRequest({
    requestId: holdRequest.id,
    actorUserId: owner.id,
    legalBasis: "GDPR art. 17",
  });
  assert.equal(approvedHold.status, "approved");
  assert.equal(approvedHold.legalHold, true);
  await assert.rejects(
    privacy.executePrivacyRequest({
      requestId: holdRequest.id,
      actorUserId: owner.id,
    }),
    (error: unknown) =>
      error instanceof privacy.PrivacyError && error.code === "legal_hold",
  );
  const stillApproved = await prisma.privacyRequest.findUniqueOrThrow({
    where: { id: holdRequest.id },
  });
  assert.equal(stillApproved.status, "approved");

  // Flujo normal completo export con token de un solo uso.
  const exportRequest = await privacy.createPrivacyRequest({
    type: "export",
    actorUserId: owner.id,
    customerId: customer.id,
    reason: "Solicitud de acceso",
  });
  await privacy.startPrivacyRequestReview({
    requestId: exportRequest.id,
    actorUserId: owner.id,
  });
  await privacy.approvePrivacyRequest({
    requestId: exportRequest.id,
    actorUserId: owner.id,
  });
  await assert.rejects(
    privacy.executePrivacyRequest({
      requestId: exportRequest.id,
      actorUserId: reception.id,
    }),
    /permiso/i,
  );
  const executed = await privacy.executePrivacyRequest({
    requestId: exportRequest.id,
    actorUserId: owner.id,
  });
  assert.equal(executed.request.status, "completed");
  assert.ok(executed.export?.token);
  assert.equal(executed.export?.customerId, customer.id);

  const events = await prisma.privacyRequestEvent.findMany({
    where: { requestId: exportRequest.id },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { type: true },
  });
  assert.deepEqual(
    events.map((event) => event.type),
    ["created", "review_started", "approved", "executing", "completed"],
  );
  const auditEvents = await prisma.auditEvent.findMany({
    where: { entityType: "PrivacyRequest", entityId: exportRequest.id },
  });
  assert.deepEqual(
    auditEvents.map((event) => event.eventType).sort(),
    [
      "privacy.request_approved",
      "privacy.request_created",
      "privacy.request_executed",
      "privacy.request_executed",
      "privacy.request_reviewed",
    ],
  );
  for (const event of auditEvents) {
    assertNoPiiInAudit(event, [
      "cliente-pii@example.test",
      "+34600111222",
      user.email,
      "Litigio activo",
    ]);
  }

  const requests = await privacy.listPrivacyRequests({
    actorUserId: owner.id,
    customerId: customer.id,
  });
  assert.ok(requests.some((request) => request.id === exportRequest.id));
  await assert.rejects(
    privacy.listPrivacyRequests({ actorUserId: reception.id }),
    /permiso/i,
  );
});

test("exportación: JSON completo sin notas internas ni PII ajena, token hash/TTL/un solo uso, cabeceras y auditoría", async () => {
  const owner = await createActor("owner", "owner");
  const reception = await createActor("receptionist", "reception");
  const fixture = await seedFullCustomer();
  const otherEmail = `ajeno-${suffix()}@example.test`;
  const otherCustomer = await prisma.customer.create({
    data: {
      firstName: "Ajeno",
      lastName: "Secreto",
    },
    select: { id: true },
  });
  await attachPrimaryContacts(otherCustomer.id, {
    phone: uniquePhone(),
    email: otherEmail,
  });

  await assert.rejects(
    privacy.exportCustomerData({
      customerId: fixture.customerId,
      actorUserId: reception.id,
    }),
    /permiso/i,
  );
  await assert.rejects(
    privacy.exportOwnCustomerData({
      userId: fixture.user.id,
      customerId: otherCustomer.id,
    }),
    (error: unknown) =>
      error instanceof privacy.PrivacyError && error.code === "forbidden",
  );

  const now = new Date();
  const grant = await privacy.exportOwnCustomerData({
    userId: fixture.user.id,
    now,
    ttlMinutes: 15,
  });
  assert.ok(grant.token.length >= 20);
  assert.equal(
    new Date(grant.expiresAt).getTime(),
    now.getTime() + 15 * 60_000,
  );
  const tokenRow = await prisma.csvExportToken.findUniqueOrThrow({
    where: { id: grant.tokenId },
  });
  assert.equal(tokenRow.kind, "privacy_export");
  assert.equal(tokenRow.tokenHash, privacyExport.hashPrivacyExportToken(grant.token));
  assert.notEqual(tokenRow.tokenHash, grant.token);
  assert.equal(tokenRow.actorUserId, fixture.user.id);
  assert.equal(tokenRow.consumedAt, null);
  assert.equal(tokenRow.revokedAt, null);

  const exportAudit = await prisma.auditEvent.findFirstOrThrow({
    where: {
      eventType: "privacy.exported",
      entityId: fixture.customerId,
    },
    orderBy: { createdAt: "desc" },
  });
  assertNoPiiInAudit(exportAudit, fixture.piiNeedles);
  assertNoPiiInAudit(exportAudit, [grant.token]);
  assert.equal("exportTokenId" in (exportAudit.newValues as object), true);

  const response = await route.GET(
    new Request(`http://localhost/api/privacy-export/${grant.token}`) as never,
    { params: Promise.resolve({ token: grant.token }) },
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("cache-control")?.includes("no-store"), true);
  assert.equal(response.headers.get("x-content-type-options"), "nosniff");
  assert.match(
    response.headers.get("content-disposition") ?? "",
    /^attachment; filename="privacy-export-.*\.json"$/,
  );
  const payload = JSON.parse(await response.text()) as {
    version: number;
    customer: { firstName: string; email: string | null } & Record<string, unknown>;
    bookings: Array<{
      reference: string;
      items: Array<Record<string, unknown>>;
      envelope: Record<string, unknown> | null;
      allocations: Array<Record<string, unknown>>;
      gaps: Array<Record<string, unknown>>;
    } & Record<string, unknown>>;
    series: Array<Record<string, unknown>>;
    groupSessionEnrollments: Array<Record<string, unknown>>;
    waitlistEntries: Array<Record<string, unknown>>;
    consents: Array<Record<string, unknown>>;
    customFields: Array<Record<string, unknown>>;
    notifications: {
      booking: Array<Record<string, unknown>>;
      internal: Array<Record<string, unknown>>;
    };
  };
  const serialized = JSON.stringify(payload);
  assert.equal(payload.version, 2);
  assert.equal(payload.customer.firstName, fixture.customerFirstName);
  assert.equal(payload.customer.email, fixture.customerEmail);
  assert.equal(payload.bookings.length, 1);
  assert.equal(payload.bookings[0].reference, fixture.bookingReference);
  assert.equal(payload.bookings[0].items.length, 1);
  assert.equal(
    payload.bookings[0].items[0].serviceNameSnapshot,
    `Servicio privacidad ${fixture.tag}`,
  );
  assert.ok(payload.bookings[0].envelope);
  assert.equal(payload.bookings[0].allocations.length, 1);
  assert.equal(payload.bookings[0].gaps.length, 1);
  assert.equal(payload.series.length, 1);
  assert.equal(payload.groupSessionEnrollments.length, 1);
  assert.equal(payload.waitlistEntries.length, 1);
  assert.equal(payload.consents.length, 1);
  assert.equal(payload.customFields.length, 1);
  assert.equal(payload.notifications.booking.length, 1);
  assert.equal(payload.notifications.internal.length, 1);

  // Sin notas internas ni PII de otras fichas/terceros.
  assert.equal("internalNotes" in payload.customer, false);
  assert.equal("internalNotes" in payload.bookings[0], false);
  assert.equal("internalNotes" in payload.series[0], false);
  assert.equal(serialized.includes(fixture.customerNotes), false);
  assert.equal(serialized.includes(`Nota interna reserva ${fixture.tag}`), false);
  assert.equal(serialized.includes(`Nota interna serie ${fixture.tag}`), false);
  assert.equal(serialized.includes(otherEmail), false);
  assert.equal(serialized.includes("Beneficiario"), false);
  assert.equal(serialized.includes("Participante "), false);
  assert.equal(serialized.includes("password"), false);
  assert.equal(serialized.includes(grant.token), false);

  // Segundo uso -> 404; token revocado -> 404; caducado -> 404.
  const second = await route.GET(
    new Request(`http://localhost/api/privacy-export/${grant.token}`) as never,
    { params: Promise.resolve({ token: grant.token }) },
  );
  assert.equal(second.status, 404);
  assert.equal(second.headers.get("cache-control")?.includes("no-store"), true);
  assert.equal(second.headers.get("x-content-type-options"), "nosniff");
  const consumedRow = await prisma.csvExportToken.findUniqueOrThrow({
    where: { id: grant.tokenId },
  });
  assert.ok(consumedRow.consumedAt);
  assert.ok(consumedRow.consumedAt.getTime() >= now.getTime());

  await assert.rejects(
    privacyExport.consumePrivacyExportToken(grant.token, {
      now: new Date(now.getTime() + 1_000),
    }),
    privacyExport.PrivacyExportError,
  );

  const expiredGrant = await privacy.exportCustomerData({
    customerId: fixture.customerId,
    actorUserId: owner.id,
    now,
    ttlMinutes: 1,
  });
  await assert.rejects(
    privacyExport.consumePrivacyExportToken(expiredGrant.token, {
      now: new Date(now.getTime() + 2 * 60_000),
    }),
    (error: unknown) =>
      error instanceof privacyExport.PrivacyExportError &&
      error.code === "expired",
  );
  const revokedGrant = await privacy.exportCustomerData({
    customerId: fixture.customerId,
    actorUserId: owner.id,
    now,
  });
  await prisma.csvExportToken.update({
    where: { id: revokedGrant.tokenId },
    data: { revokedAt: now },
  });
  await assert.rejects(
    privacyExport.consumePrivacyExportToken(revokedGrant.token, { now }),
    (error: unknown) =>
      error instanceof privacyExport.PrivacyExportError &&
      error.code === "revoked",
  );
  const missing = await route.GET(
    new Request("http://localhost/api/privacy-export/token-inexistente-1234567890") as never,
    { params: Promise.resolve({ token: "token-inexistente-1234567890" }) },
  );
  assert.equal(missing.status, 404);
});

test("rectificación verificada: normaliza contactos primarios, exige permiso/motivo y audita sin PII", async () => {
  const owner = await createActor("owner", "owner");
  const reception = await createActor("receptionist", "reception");
  const oldPhone = uniquePhone("611");
  const oldEmail = `viejo-${suffix()}@example.test`;
  const customer = await prisma.customer.create({
    data: {
      firstName: "Nombre viejo",
      lastName: "Apellido viejo",
      locale: "en-GB",
    },
    select: { id: true },
  });
  await attachPrimaryContacts(customer.id, {
    phone: oldPhone,
    email: oldEmail,
  });

  await assert.rejects(
    privacy.rectifyCustomerData({
      customerId: customer.id,
      actorUserId: reception.id,
      reason: "Corrección",
      changes: { firstName: "Nuevo" },
    }),
    /permiso/i,
  );
  await assert.rejects(
    privacy.rectifyCustomerData({
      customerId: customer.id,
      actorUserId: owner.id,
      reason: "   ",
      changes: { firstName: "Nuevo" },
    }),
    privacy.PrivacyError,
  );
  await assert.rejects(
    privacy.rectifyCustomerData({
      customerId: customer.id,
      actorUserId: owner.id,
      reason: "Corrección",
      changes: { phone: "no válido" },
    }),
    privacy.PrivacyError,
  );

  const newPhoneRaw = "00 34 622 333 444";
  const newEmailRaw = "  Nueva.Correo@Example.TEST ";
  const result = await privacy.rectifyCustomerData({
    customerId: customer.id,
    actorUserId: owner.id,
    reason: "Titular aporta datos correctos",
    changes: {
      firstName: "  Ana  ",
      lastName: " Pérez ",
      phone: newPhoneRaw,
      email: newEmailRaw,
      locale: "es-ES",
    },
  });
  assert.deepEqual(result.changedFields.sort(), [
    "email",
    "firstName",
    "lastName",
    "locale",
    "phone",
  ]);
  const updated = await prisma.customer.findUniqueOrThrow({
    where: { id: customer.id },
  });
  assert.equal(updated.firstName, "Ana");
  assert.equal(updated.lastName, "Pérez");
  assert.equal(updated.locale, "es-ES");
  const contacts = await prisma.customerContact.findMany({
    where: { customerId: customer.id },
    orderBy: [{ type: "asc" }],
  });
  assert.equal(
    contacts.find((contact) => contact.type === "phone" && contact.isPrimary)?.value,
    "+34622333444",
  );
  assert.equal(
    contacts.find((contact) => contact.type === "email" && contact.isPrimary)?.value,
    "nueva.correo@example.test",
  );
  assert.equal(
    contacts.some((contact) => contact.value === oldPhone),
    false,
  );
  assert.equal(
    contacts.some((contact) => contact.value === oldEmail),
    false,
  );

  const auditEvent = await prisma.auditEvent.findFirstOrThrow({
    where: {
      eventType: "privacy.rectified",
      entityId: customer.id,
    },
    orderBy: { createdAt: "desc" },
  });
  assertNoPiiInAudit(auditEvent, [
    "Ana",
    "Pérez",
    "+34622333444",
    "nueva.correo@example.test",
    oldPhone,
    oldEmail,
  ]);
  assert.equal(
    (auditEvent.newValues as { changedFields?: string[] }).changedFields?.includes(
      "firstName",
    ),
    true,
  );

  await assert.rejects(
    privacy.rectifyCustomerData({
      customerId: customer.id,
      actorUserId: owner.id,
      reason: "Sin cambios",
      changes: { firstName: "Ana" },
    }),
    privacy.PrivacyError,
  );

  // Tras anonimizar no se puede rectificar (evita reintroducir PII).
  await privacy.anonymizeCustomer({
    customerId: customer.id,
    actorUserId: owner.id,
    reason: "Borrado previo",
  });
  await assert.rejects(
    privacy.rectifyCustomerData({
      customerId: customer.id,
      actorUserId: owner.id,
      reason: "Reintento",
      changes: { firstName: "Otra" },
    }),
    (error: unknown) =>
      error instanceof privacy.PrivacyError && error.code === "anonymized",
  );
});

test("anonimización controlada: scrub exhaustivo, conserva reservas/importes/estadísticas, idempotencia, sistema y legal hold", async () => {
  const owner = await createActor("owner", "owner");
  const reception = await createActor("receptionist", "reception");
  const fixture = await seedFullCustomer();
  const exportGrant = await privacy.exportCustomerData({
    customerId: fixture.customerId,
    actorUserId: owner.id,
    now: new Date("2026-12-26T12:00:00.000Z"),
  });
  const bookingsBefore = await prisma.booking.findMany({
    where: { customerId: fixture.customerId },
    select: {
      id: true,
      priceCents: true,
      commercialStatus: true,
      fulfillmentStatus: true,
    },
  });
  const globalBookingCountBefore = await prisma.booking.count();

  await assert.rejects(
    privacy.anonymizeCustomer({
      customerId: fixture.customerId,
      actorUserId: reception.id,
      reason: "No autorizado",
    }),
    /permiso/i,
  );

  const now = new Date("2026-12-26T13:00:00.000Z");
  const result = await privacy.anonymizeCustomer({
    customerId: fixture.customerId,
    actorUserId: owner.id,
    reason: "Derecho de supresión",
    now,
  });
  assert.equal(result.customerId, fixture.customerId);
  assert.equal(result.alreadyAnonymized, false);
  assert.equal(result.reapplied, false);
  assert.ok(result.recordId);
  assert.ok(result.fields.length > 40);

  const customer = await prisma.customer.findUniqueOrThrow({
    where: { id: fixture.customerId },
  });
  assert.equal(customer.firstName, "Cliente");
  assert.equal(customer.lastName, "Anonimizado");
  assert.equal(customer.internalNotes, null);
  assert.equal(customer.active, false);
  assert.equal(customer.onlineBookingBlocked, false);
  assert.equal(customer.onlineBookingBlockReason, null);
  assert.equal(customer.onlineBookingBlockedAt, null);
  assert.equal(customer.onlineBookingBlockedById, null);
  assert.equal(customer.onlineBookingBlockedUntil, null);
  assert.equal(customer.locale, null);
  assert.equal(customer.userId, null);

  const contacts = await prisma.customerContact.findMany({
    where: { customerId: fixture.customerId },
  });
  assert.ok(contacts.length >= 1);
  for (const contact of contacts) {
    assert.equal(contact.value, `redacted:${contact.id}`);
    assert.equal(contact.verifiedAt, null);
    assert.equal(contact.verificationSource, null);
  }
  assert.equal(
    await prisma.customerContactVerification.count({
      where: { contactId: { in: contacts.map((contact) => contact.id) } },
    }),
    0,
  );
  const customValues = await prisma.customerCustomFieldValue.findMany({
    where: { customerId: fixture.customerId },
  });
  assert.ok(customValues.every((row) => row.value === "[redactado]"));
  const consents = await prisma.customerConsent.findMany({
    where: { customerId: fixture.customerId },
    select: { evidence: true },
  });
  assert.ok(consents.every((row) => JSON.stringify(row.evidence) === "{}"));
  const preference = await prisma.customerPreference.findUnique({
    where: { customerId: fixture.customerId },
  });
  assert.equal(preference?.locale, null);
  const blockEvents = await prisma.customerBlockEvent.findMany({
    where: { customerId: fixture.customerId },
  });
  assert.ok(blockEvents.every((row) => row.reason === null));
  const identityVerifications =
    await prisma.customerIdentityVerification.findMany({
      where: { customerId: fixture.customerId },
    });
  assert.ok(identityVerifications.length > 0);
  assert.ok(
    identityVerifications.every(
      (row) =>
        row.evidence === null &&
        row.codeHash === null &&
        row.tokenHash === null &&
        row.reviewNote === null &&
        row.status === "cancelled",
    ),
  );
  assert.equal(
    await prisma.customerAccountLink.count({
      where: { customerId: fixture.customerId },
    }),
    0,
  );
  const merge = await prisma.customerMerge.findFirst({
    where: { targetCustomerId: fixture.customerId },
  });
  assert.ok(merge);
  assert.equal(merge.reason, "[redactado]");
  assert.equal(JSON.stringify(merge.summary), "{}");
  assert.equal(merge.absorbedUserId, null);

  const booking = await prisma.booking.findUniqueOrThrow({
    where: { id: fixture.bookingId },
  });
  assert.equal(booking.customerNotes, null);
  assert.equal(booking.internalNotes, null);
  assert.equal(booking.cancellationReason, null);
  assert.equal(booking.guestVerificationRequired, false);
  assert.equal(booking.guestEmailVerifiedAt, null);
  assert.equal(booking.guestVerificationExpiresAt, null);
  assert.equal(booking.idempotencyKey, null);
  assert.equal(booking.priceCents, bookingsBefore[0].priceCents);
  assert.equal(booking.commercialStatus, bookingsBefore[0].commercialStatus);
  assert.equal(booking.fulfillmentStatus, bookingsBefore[0].fulfillmentStatus);
  assert.equal(await prisma.booking.count(), globalBookingCountBefore);
  const item = await prisma.bookingItem.findFirstOrThrow({
    where: { bookingId: fixture.bookingId },
  });
  assert.equal(item.cancellationReason, null);
  assert.equal(item.interruptionReason, null);
  const allocation = await prisma.staffAllocation.findFirstOrThrow({
    where: { bookingId: fixture.bookingId },
  });
  assert.equal(allocation.releaseReason, null);
  const gap = await prisma.bookingGap.findFirstOrThrow({
    where: { bookingId: fixture.bookingId },
  });
  assert.equal(gap.reason, null);
  const bookingEvents = await prisma.bookingEvent.findMany({
    where: { bookingId: fixture.bookingId },
  });
  assert.ok(bookingEvents.every((row) => row.reason === null));
  const beneficiary = await prisma.bookingBeneficiary.findUniqueOrThrow({
    where: { bookingId: fixture.bookingId },
  });
  assert.equal(beneficiary.firstName, "Beneficiario");
  assert.equal(beneficiary.lastName, "Anonimizado");
  assert.equal(beneficiary.email, null);
  assert.equal(beneficiary.phone, null);
  assert.equal(beneficiary.verifiedAt, null);
  assert.equal(beneficiary.accessTokenHash, null);
  assert.equal(beneficiary.accessExpiresAt, null);
  assert.equal(
    await prisma.guestVerification.count({
      where: { bookingId: fixture.bookingId },
    }),
    0,
  );
  const accessToken = await prisma.bookingAccessToken.findFirstOrThrow({
    where: { bookingId: fixture.bookingId },
  });
  assert.ok(accessToken.revokedAt);
  const notification = await prisma.notificationMessage.findFirstOrThrow({
    where: { bookingId: fixture.bookingId },
  });
  assert.equal(notification.recipient, "[redactado]");
  assert.equal(notification.subject, "[redactado]");
  assert.equal(notification.text, "[redactado]");
  assert.equal(notification.html, null);
  assert.equal(notification.lastError, null);

  const series = await prisma.series.findFirstOrThrow({
    where: { customerId: fixture.customerId },
  });
  assert.equal(series.name, null);
  assert.equal(series.customerNotes, null);
  assert.equal(series.internalNotes, null);
  const enrollment = await prisma.groupSessionEnrollment.findUniqueOrThrow({
    where: { id: fixture.enrollmentId },
  });
  assert.equal(enrollment.notes, null);
  const seats = await prisma.groupSessionSeat.findMany({
    where: { enrollmentId: fixture.enrollmentId },
  });
  assert.ok(seats.every((seat) => seat.participantName === null));
  const waitlist = await prisma.waitlistEntry.findFirstOrThrow({
    where: { customerId: fixture.customerId },
  });
  assert.equal(waitlist.guestName, null);
  assert.equal(waitlist.guestPhone, null);
  assert.equal(waitlist.guestEmail, null);
  assert.equal(waitlist.notes, null);
  const holds = await prisma.hold.findMany({
    where: { customerId: fixture.customerId },
  });
  assert.ok(holds.every((hold) => hold.reason === null));
  const internalNotification =
    await prisma.internalNotification.findFirstOrThrow({
      where: { customerId: fixture.customerId },
    });
  assert.equal(internalNotification.title, "[redactado]");
  assert.equal(internalNotification.body, "[redactado]");
  assert.equal(JSON.stringify(internalNotification.metadata), "{}");
  const idempotency = await prisma.idempotencyRecord.findFirstOrThrow({
    where: { key: `idem-${fixture.tag}` },
  });
  assert.equal(idempotency.requestHash, "[redactado]");
  assert.equal(JSON.stringify(idempotency.resultJson), '{"redacted":true}');
  const revokedExport = await prisma.csvExportToken.findUniqueOrThrow({
    where: { id: exportGrant.tokenId },
  });
  assert.ok(revokedExport.revokedAt);

  const user = await prisma.user.findUniqueOrThrow({
    where: { id: fixture.user.id },
  });
  assert.equal(user.name, "Cuenta anonimizada");
  assert.equal(user.email, `anon-${fixture.user.id}@anonimizado.invalid`);
  assert.equal(user.emailVerified, false);
  assert.equal(await prisma.session.count({ where: { userId: user.id } }), 0);
  assert.equal(await prisma.account.count({ where: { userId: user.id } }), 0);
  assert.equal(await prisma.twoFactor.count({ where: { userId: user.id } }), 0);
  assert.equal(await prisma.passkey.count({ where: { userId: user.id } }), 0);
  assert.equal(
    await prisma.recoveryCode.count({ where: { userId: user.id } }),
    0,
  );
  assert.equal(
    await prisma.verification.count({ where: { value: user.id } }),
    0,
  );

  const record = await prisma.anonymizationRecord.findUniqueOrThrow({
    where: { id: result.recordId },
  });
  assert.equal(record.customerId, fixture.customerId);
  assert.equal(record.actorUserId, owner.id);
  assert.equal(record.reappliedAt, null);
  const recordSerialized = JSON.stringify({
    scope: record.scope,
    fields: record.fields,
  });
  for (const needle of fixture.piiNeedles) {
    if (!needle) continue;
    assert.equal(
      recordSerialized.includes(needle),
      false,
      `AnonymizationRecord contiene PII: ${needle}`,
    );
  }
  assert.equal(
    (record.scope as { tables?: string[] }).tables?.length,
    privacy.ANONYMIZATION_TABLES_LIST.length,
  );

  const auditEvent = await prisma.auditEvent.findFirstOrThrow({
    where: {
      eventType: "privacy.anonymized",
      entityId: fixture.customerId,
    },
    orderBy: { createdAt: "desc" },
  });
  assertNoPiiInAudit(auditEvent, fixture.piiNeedles);
  assertNoPiiInAudit(auditEvent, [fixture.userEmail]);
  assert.equal(
    (auditEvent.newValues as { scope?: string }).scope,
    "customer",
  );

  // Idempotente: segunda llamada no duplica registro ni contactos y no falla.
  const contactsBeforeSecond = await prisma.customerContact.count({
    where: { customerId: fixture.customerId },
  });
  const second = await privacy.anonymizeCustomer({
    customerId: fixture.customerId,
    actorUserId: owner.id,
    reason: "Repetición",
    now: new Date(now.getTime() + 60_000),
  });
  assert.equal(second.recordId, result.recordId);
  assert.equal(second.alreadyAnonymized, true);
  assert.equal(second.reapplied, false);
  assert.equal(await prisma.anonymizationRecord.count(), 1);
  assert.equal(
    await prisma.customerContact.count({ where: { customerId: fixture.customerId } }),
    contactsBeforeSecond,
  );
  assert.equal(
    await prisma.auditEvent.count({
      where: { eventType: "privacy.anonymized", entityId: fixture.customerId },
    }),
    1,
  );

  // Sistema (sin actorUserId) permitido en otro cliente.
  const systemFixture = await seedFullCustomer();
  const systemResult = await privacy.anonymizeCustomer({
    customerId: systemFixture.customerId,
    reason: "Purga programada",
  });
  assert.equal(systemResult.alreadyAnonymized, false);
  const systemRecord = await prisma.anonymizationRecord.findUniqueOrThrow({
    where: { id: systemResult.recordId },
  });
  assert.equal(systemRecord.actorUserId, null);

  // Legal hold activo bloquea la anonimización.
  const heldFixture = await seedFullCustomer();
  await prisma.privacyRequest.create({
    data: {
      customerId: heldFixture.customerId,
      type: "anonymization",
      status: "approved",
      reason: "Borrado solicitado",
      legalHold: true,
      legalHoldReason: "Reclamación judicial",
    },
  });
  await assert.rejects(
    privacy.anonymizeCustomer({
      customerId: heldFixture.customerId,
      actorUserId: owner.id,
      reason: "Intento con hold",
    }),
    (error: unknown) =>
      error instanceof privacy.PrivacyError && error.code === "legal_hold",
  );
  const heldCustomer = await prisma.customer.findUniqueOrThrow({
    where: { id: heldFixture.customerId },
  });
  assert.equal(heldCustomer.firstName, heldFixture.customerFirstName);
});

test("anonimización CSV: borra previews con staged, sanea importaciones/errores, revoca tokens customer y reaplica tras restore", async () => {
  const owner = await createActor("owner", "owner");
  const reception = await createActor("receptionist", "reception");
  const fixture = await seedFullCustomer();
  const now = new Date("2026-12-26T15:00:00.000Z");
  const piiEmail = fixture.customerEmail;
  const piiPhone = fixture.customerPhone;
  const stagedPayload = `v1:encrypted-staged:${Buffer.from(
    `PII ${piiEmail} ${piiPhone} ${fixture.customerFirstName}`,
  ).toString("base64")}`;

  const previewByActor = await prisma.csvImportJob.create({
    data: {
      actorUserId: fixture.user.id,
      kind: "customer",
      filename: `clientes-${fixture.tag}-${piiEmail}.csv`,
      fileHash: "hash-preview-actor",
      fileSize: 120,
      rowCount: 1,
      mode: "partial",
      status: "preview",
      mapping: { firstName: "Nombre", lastName: "Apellidos", phone: "Teléfono", email: "Email" },
      summary: {
        total: 1,
        valid: 1,
        error: 0,
        duplicate: 0,
        duplicateInFile: 0,
        duplicateExisting: 0,
        statusCounts: { valid: 1, error: 0, duplicate: 0 },
        columns: ["firstName", "lastName", "phone", "email"],
        fileHash: "hash-preview-actor",
        staged: { payload: stagedPayload, hash: "staged-hash-actor" },
      },
      expiresAt: new Date(now.getTime() + 30 * 60_000),
    },
    select: { id: true },
  });
  await prisma.csvImportRow.create({
    data: {
      jobId: previewByActor.id,
      rowNumber: 1,
      rowHash: "rowhash-preview-actor",
      status: "valid",
      errorCodes: [],
      errorMessage: null,
      customerId: null,
    },
  });

  const previewByRow = await prisma.csvImportJob.create({
    data: {
      actorUserId: owner.id,
      kind: "customer",
      filename: `preview-${fixture.tag}-${piiEmail}.csv`,
      fileHash: "hash-preview-row",
      fileSize: 120,
      rowCount: 1,
      status: "preview",
      summary: {
        total: 1,
        valid: 1,
        error: 0,
        duplicate: 0,
        duplicateInFile: 0,
        duplicateExisting: 0,
        statusCounts: { valid: 1, error: 0, duplicate: 0 },
        staged: { payload: stagedPayload, hash: "staged-hash-row" },
      },
      expiresAt: new Date(now.getTime() + 30 * 60_000),
    },
    select: { id: true },
  });
  await prisma.csvImportRow.create({
    data: {
      jobId: previewByRow.id,
      rowNumber: 1,
      rowHash: "rowhash-preview-row",
      status: "valid",
      errorCodes: [],
      errorMessage: `Error preview ${piiEmail}`,
      customerId: fixture.customerId,
    },
  });

  const completedJob = await prisma.csvImportJob.create({
    data: {
      actorUserId: owner.id,
      kind: "customer",
      filename: `importacion-${fixture.tag}-${piiEmail}.csv`,
      fileHash: "hash-import-file",
      fileSize: 500,
      rowCount: 2,
      mode: "partial",
      status: "completed",
      mapping: { firstName: "Nombre", lastName: "Apellidos", phone: "Teléfono", email: "Email" },
      summary: {
        total: 2,
        imported: 1,
        valid: 1,
        error: 1,
        duplicate: 0,
        duplicateInFile: 0,
        duplicateExisting: 0,
        skipped: 1,
        statusCounts: { imported: 1, error: 1, duplicate: 0 },
        columns: ["firstName", "lastName", "phone", "email"],
        fileHash: "hash-import-file",
        staged: { payload: stagedPayload, hash: "staged-hash-import" },
      },
      completedAt: now,
    },
    select: { id: true },
  });
  await prisma.csvImportRow.create({
    data: {
      jobId: completedJob.id,
      rowNumber: 1,
      rowHash: "rowhash-import-1",
      status: "imported",
      errorCodes: [],
      errorMessage: `Error con PII ${piiEmail} ${piiPhone}`,
      customerId: fixture.customerId,
    },
  });
  await prisma.csvImportRow.create({
    data: {
      jobId: completedJob.id,
      rowNumber: 2,
      rowHash: "rowhash-import-2",
      status: "error",
      errorCodes: ["invalid_email"],
      errorMessage: `Duplicado ${fixture.customerFirstName} ${piiPhone}`,
      duplicateOfCustomerId: fixture.customerId,
      customerId: null,
    },
  });

  const makeCustomerCsvToken = async (
    actorUserId: string,
    filters: Prisma.InputJsonObject,
  ) => {
    const raw = `csv-export-${suffix()}-${randomUUID()}`;
    const created = await prisma.csvExportToken.create({
      data: {
        tokenHash: privacyExport.hashPrivacyExportToken(raw),
        actorUserId,
        kind: "customer",
        columns: ["firstName", "lastName", "phone", "email"],
        filters,
        expiresAt: new Date(now.getTime() + 60 * 60_000),
      },
      select: { id: true },
    });
    return { ...created, raw };
  };
  const tokenByClientUser = await makeCustomerCsvToken(fixture.user.id, {});
  const tokenReferencingClient = await makeCustomerCsvToken(owner.id, {
    customerId: fixture.customerId,
  });
  const tokenAll = await makeCustomerCsvToken(reception.id, { all: true });
  const tokenOtherSameActor = await makeCustomerCsvToken(reception.id, {
    email: "otro-cliente@example.test",
  });

  const result = await privacy.anonymizeCustomer({
    customerId: fixture.customerId,
    actorUserId: owner.id,
    reason: "Supresión con artefactos CSV",
    now,
  });
  assert.equal(result.counts.csvImportJobsDeleted, 2);
  assert.equal(result.counts.csvImportJobsSanitized, 1);
  assert.equal(result.counts.csvImportRowsSanitized, 2);
  assert.equal(result.counts.customerCsvExportTokensRevoked, 4);
  assert.equal(result.counts.tokensRevoked, 4);

  assert.equal(
    await prisma.csvImportJob.count({
      where: { id: { in: [previewByActor.id, previewByRow.id] } },
    }),
    0,
  );
  assert.equal(
    await prisma.csvImportRow.count({
      where: { jobId: { in: [previewByActor.id, previewByRow.id] } },
    }),
    0,
  );

  const sanitizedJob = await prisma.csvImportJob.findUniqueOrThrow({
    where: { id: completedJob.id },
  });
  assert.equal(sanitizedJob.filename, "import.csv");
  assert.deepEqual(sanitizedJob.summary, {
    total: 2,
    imported: 1,
    valid: 1,
    error: 1,
    duplicate: 0,
    duplicateInFile: 0,
    duplicateExisting: 0,
    skipped: 1,
    statusCounts: { imported: 1, error: 1, duplicate: 0 },
  });
  const sanitizedJobSerialized = JSON.stringify({
    filename: sanitizedJob.filename,
    summary: sanitizedJob.summary,
  });
  for (const needle of [
    piiEmail,
    piiPhone,
    fixture.customerFirstName,
    stagedPayload,
    "staged-hash",
    "hash-import-file",
    "v1:",
  ]) {
    assert.equal(
      sanitizedJobSerialized.includes(needle),
      false,
      `Job CSV conserva PII residual: ${needle}`,
    );
  }
  const sanitizedRows = await prisma.csvImportRow.findMany({
    where: { jobId: completedJob.id },
    orderBy: [{ rowNumber: "asc" }],
  });
  assert.equal(sanitizedRows.length, 2);
  assert.ok(sanitizedRows.every((row) => row.errorMessage === null));
  assert.equal(sanitizedRows[0].customerId, fixture.customerId);
  assert.equal(sanitizedRows[1].duplicateOfCustomerId, fixture.customerId);
  assert.deepEqual(sanitizedRows[1].errorCodes, ["invalid_email"]);

  for (const token of [
    tokenByClientUser,
    tokenReferencingClient,
    tokenAll,
    tokenOtherSameActor,
  ]) {
    const stored = await prisma.csvExportToken.findUniqueOrThrow({
      where: { id: token.id },
    });
    assert.ok(stored.revokedAt, "El token customer debe estar revocado");
    assert.equal(
      await customerCsv.buildCustomerCsvExport(token.raw, now),
      null,
      "Un token customer revocado no debe poder consumirse",
    );
  }

  const auditEvent = await prisma.auditEvent.findFirstOrThrow({
    where: {
      eventType: "privacy.anonymized",
      entityId: fixture.customerId,
      createdAt: now,
    },
  });
  const auditNewValues = auditEvent.newValues as {
    counts?: string[];
    tokensRevoked?: number;
    rowsProcessed?: number;
    anonymizedFields?: string[];
  };
  assert.ok(auditNewValues.counts?.includes("csv_import_jobs_deleted:2"));
  assert.ok(auditNewValues.counts?.includes("csv_import_jobs_sanitized:1"));
  assert.ok(auditNewValues.counts?.includes("csv_import_rows_sanitized:2"));
  assert.ok(
    auditNewValues.counts?.includes("customer_csv_export_tokens_revoked:4"),
  );
  assert.equal(auditNewValues.tokensRevoked, 4);
  assert.equal(auditNewValues.rowsProcessed, 2);
  assert.ok(auditNewValues.anonymizedFields?.includes("CsvImportJob"));
  assert.ok(auditNewValues.anonymizedFields?.includes("CsvImportRow"));
  assert.equal(
    auditNewValues.anonymizedFields?.includes("CsvExportToken"),
    true,
  );
  assertNoPiiInAudit(auditEvent, [
    ...fixture.piiNeedles,
    stagedPayload,
    piiEmail,
    piiPhone,
  ]);

  // Simula restore con PII reintroducida en cliente/contactos, importación y token.
  await prisma.customer.update({
    where: { id: fixture.customerId },
    data: {
      firstName: fixture.customerFirstName,
      lastName: fixture.customerLastName,
      internalNotes: fixture.customerNotes,
      userId: fixture.user.id,
      active: true,
    },
  });
  const restoredContacts = await prisma.customerContact.findMany({
    where: { customerId: fixture.customerId },
  });
  const restoredPhoneContact = restoredContacts.find(
    (contact) => contact.type === "phone",
  );
  const restoredEmailContact = restoredContacts.find(
    (contact) => contact.type === "email",
  );
  assert.ok(restoredPhoneContact && restoredEmailContact);
  await prisma.customerContact.update({
    where: { id: restoredPhoneContact.id },
    data: { value: fixture.customerPhone },
  });
  await prisma.customerContact.update({
    where: { id: restoredEmailContact.id },
    data: { value: fixture.customerEmail },
  });
  await prisma.csvImportJob.update({
    where: { id: completedJob.id },
    data: {
      filename: `restaurado-${fixture.tag}-${piiEmail}.csv`,
      summary: {
        total: 2,
        imported: 1,
        valid: 1,
        error: 1,
        duplicate: 0,
        duplicateInFile: 0,
        duplicateExisting: 0,
        skipped: 1,
        statusCounts: { imported: 1, error: 1, duplicate: 0 },
        staged: { payload: stagedPayload, hash: "staged-hash-restored" },
      },
    },
  });
  await prisma.csvImportRow.updateMany({
    where: { jobId: completedJob.id },
    data: { errorMessage: `Restaurado ${piiEmail} ${piiPhone}` },
  });
  const reintroducedPreview = await prisma.csvImportJob.create({
    data: {
      actorUserId: fixture.user.id,
      kind: "customer",
      filename: `preview-restaurado-${fixture.tag}-${piiEmail}.csv`,
      fileHash: "hash-restored-preview",
      fileSize: 80,
      rowCount: 1,
      status: "preview",
      summary: {
        total: 1,
        valid: 1,
        error: 0,
        duplicate: 0,
        duplicateInFile: 0,
        duplicateExisting: 0,
        statusCounts: { valid: 1, error: 0, duplicate: 0 },
        staged: { payload: stagedPayload, hash: "staged-hash-restored" },
      },
      expiresAt: new Date(now.getTime() + 30 * 60_000),
    },
    select: { id: true },
  });
  await prisma.csvImportRow.create({
    data: {
      jobId: reintroducedPreview.id,
      rowNumber: 1,
      rowHash: "rowhash-restored-preview",
      status: "valid",
      errorCodes: [],
      errorMessage: `Preview restaurado ${piiEmail}`,
      customerId: fixture.customerId,
    },
  });
  const reintroducedToken = await makeCustomerCsvToken(owner.id, {
    customerId: fixture.customerId,
  });

  const later = new Date(now.getTime() + 60_000);
  const reapplied = await privacy.reapplyPrivacyAnonymizations({ now: later });
  assert.equal(reapplied.checked, 1);
  assert.equal(reapplied.reapplied, 1);
  assert.equal(reapplied.counts.csvImportJobsDeleted, 1);
  assert.equal(reapplied.counts.csvImportJobsSanitized, 1);
  assert.equal(reapplied.counts.csvImportRowsSanitized, 2);
  assert.equal(reapplied.counts.customerCsvExportTokensRevoked, 1);

  assert.equal(
    await prisma.csvImportJob.count({ where: { id: reintroducedPreview.id } }),
    0,
  );
  const reappliedJob = await prisma.csvImportJob.findUniqueOrThrow({
    where: { id: completedJob.id },
  });
  assert.equal(reappliedJob.filename, "import.csv");
  assert.equal(
    JSON.stringify(reappliedJob.summary).includes("staged"),
    false,
  );
  const reappliedRows = await prisma.csvImportRow.findMany({
    where: { jobId: completedJob.id },
  });
  assert.ok(reappliedRows.every((row) => row.errorMessage === null));
  const reappliedToken = await prisma.csvExportToken.findUniqueOrThrow({
    where: { id: reintroducedToken.id },
  });
  assert.ok(reappliedToken.revokedAt);
  assert.equal(
    await customerCsv.buildCustomerCsvExport(reintroducedToken.raw, later),
    null,
  );
  const record = await prisma.anonymizationRecord.findUniqueOrThrow({
    where: { id: result.recordId },
  });
  assert.equal(record.reappliedAt?.toISOString(), later.toISOString());

  const reapplyAudit = await prisma.auditEvent.findFirstOrThrow({
    where: {
      eventType: "privacy.anonymized",
      entityId: fixture.customerId,
      createdAt: later,
    },
  });
  const reapplyNewValues = reapplyAudit.newValues as {
    counts?: string[];
    method?: string;
  };
  assert.equal(reapplyNewValues.method, "reapply");
  assert.ok(reapplyNewValues.counts?.includes("csv_import_jobs_deleted:1"));
  assert.ok(
    reapplyNewValues.counts?.includes("csv_import_jobs_sanitized:1"),
  );
  assertNoPiiInAudit(reapplyAudit, [
    ...fixture.piiNeedles,
    stagedPayload,
    piiEmail,
    piiPhone,
  ]);

  const noop = await privacy.reapplyPrivacyAnonymizations({
    now: new Date(later.getTime() + 60_000),
  });
  assert.equal(noop.reapplied, 0);
  assert.equal(noop.counts.tokensRevoked, 0);
});

test("reaplicación tras restore: detecta PII restaurada, reaplica, actualiza reappliedAt y audita", async () => {
  const owner = await createActor("owner", "owner");
  const fixture = await seedFullCustomer();
  const now = new Date("2026-12-26T13:00:00.000Z");
  const anonymized = await privacy.anonymizeCustomer({
    customerId: fixture.customerId,
    actorUserId: owner.id,
    reason: "Anonimización inicial",
    now,
  });

  // Simula un backup/restore anterior a la anonimización.
  await prisma.customer.update({
    where: { id: fixture.customerId },
    data: {
      firstName: fixture.customerFirstName,
      lastName: fixture.customerLastName,
      internalNotes: fixture.customerNotes,
      active: true,
      locale: "es-ES",
      userId: fixture.user.id,
    },
  });
  await prisma.booking.update({
    where: { id: fixture.bookingId },
    data: { internalNotes: `Nota interna reserva ${fixture.tag}`, customerNotes: `Nota cliente ${fixture.tag}` },
  });
  await prisma.customerConsent.updateMany({
    where: { customerId: fixture.customerId },
    data: { evidence: { ip: "203.0.113.9" } },
  });
  await prisma.user.update({
    where: { id: fixture.user.id },
    data: {
      name: `${fixture.customerFirstName} ${fixture.customerLastName}`,
      email: fixture.userEmail,
      emailVerified: true,
    },
  });
  await prisma.session.create({
    data: {
      id: randomUUID(),
      token: `restored-session-${fixture.tag}`,
      userId: fixture.user.id,
      expiresAt: new Date("2027-01-01T00:00:00.000Z"),
    },
  });
  // Un backup anterior a la anonimización también restaura passkeys y códigos
  // de recuperación; la reaplicación debe detectarlos y eliminarlos.
  await prisma.passkey.create({
    data: {
      userId: fixture.user.id,
      name: `Llave restaurada ${fixture.tag}`,
      publicKey: `pk-restored-${fixture.tag}`,
      credentialID: `cred-restored-${fixture.tag}`,
      deviceType: "singleDevice",
    },
  });
  await prisma.recoveryCode.create({
    data: {
      userId: fixture.user.id,
      codeHash: `recovery-restored-${fixture.tag}`,
    },
  });

  const reappliedAt = new Date(now.getTime() + 60_000);
  const summary = await privacy.reapplyPrivacyAnonymizations({
    now: reappliedAt,
  });
  assert.equal(summary.checked, 1);
  assert.equal(summary.reapplied, 1);
  assert.deepEqual(summary.recordIds, [anonymized.recordId]);

  const record = await prisma.anonymizationRecord.findUniqueOrThrow({
    where: { id: anonymized.recordId },
  });
  assert.equal(record.reappliedAt?.toISOString(), reappliedAt.toISOString());

  const customer = await prisma.customer.findUniqueOrThrow({
    where: { id: fixture.customerId },
  });
  assert.equal(customer.firstName, "Cliente");
  assert.equal(customer.lastName, "Anonimizado");
  assert.equal(customer.internalNotes, null);
  assert.equal(customer.userId, null);
  const booking = await prisma.booking.findUniqueOrThrow({
    where: { id: fixture.bookingId },
  });
  assert.equal(booking.internalNotes, null);
  assert.equal(booking.customerNotes, null);
  const consents = await prisma.customerConsent.findMany({
    where: { customerId: fixture.customerId },
  });
  assert.ok(consents.every((row) => JSON.stringify(row.evidence) === "{}"));
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: fixture.user.id },
  });
  assert.equal(user.name, "Cuenta anonimizada");
  assert.equal(user.email, `anon-${fixture.user.id}@anonimizado.invalid`);
  assert.equal(await prisma.session.count({ where: { userId: user.id } }), 0);
  assert.equal(await prisma.passkey.count({ where: { userId: user.id } }), 0);
  assert.equal(
    await prisma.recoveryCode.count({ where: { userId: user.id } }),
    0,
  );

  const auditEvent = await prisma.auditEvent.findFirstOrThrow({
    where: {
      eventType: "privacy.anonymized",
      entityId: fixture.customerId,
      createdAt: reappliedAt,
    },
  });
  assertNoPiiInAudit(auditEvent, fixture.piiNeedles);
  assert.equal((auditEvent.newValues as { method?: string }).method, "reapply");

  // Aunque el Customer ya no tenga userId, el ledger guarda el userId
  // anonimizado: una passkey o un código de recuperación residual sigue
  // detectándose y eliminándose en la reaplicación.
  await prisma.passkey.create({
    data: {
      userId: fixture.user.id,
      name: `Llave residual ${fixture.tag}`,
      publicKey: `pk-residual-${fixture.tag}`,
      credentialID: `cred-residual-${fixture.tag}`,
      deviceType: "singleDevice",
    },
  });
  await prisma.recoveryCode.create({
    data: {
      userId: fixture.user.id,
      codeHash: `recovery-residual-${fixture.tag}`,
    },
  });
  const residualAt = new Date(reappliedAt.getTime() + 30_000);
  const residualSummary = await privacy.reapplyPrivacyAnonymizations({
    now: residualAt,
  });
  assert.equal(residualSummary.reapplied, 1);
  assert.equal(await prisma.passkey.count({ where: { userId: fixture.user.id } }), 0);
  assert.equal(
    await prisma.recoveryCode.count({ where: { userId: fixture.user.id } }),
    0,
  );

  // Si ya no hay PII residual no se reaplica ni se mueve reappliedAt.
  const noop = await privacy.reapplyPrivacyAnonymizations({
    now: new Date(residualAt.getTime() + 60_000),
  });
  assert.equal(noop.checked, 1);
  assert.equal(noop.reapplied, 0);
  const unchanged = await prisma.anonymizationRecord.findUniqueOrThrow({
    where: { id: anonymized.recordId },
  });
  assert.equal(unchanged.reappliedAt?.toISOString(), residualAt.toISOString());
});

test("privacy-restore: detecta residual restaurado con passkey/recovery y --apply los elimina", async () => {
  const owner = await createActor("owner", "owner");
  const fixture = await seedFullCustomer();
  const now = new Date("2026-12-26T13:30:00.000Z");
  await privacy.anonymizeCustomer({
    customerId: fixture.customerId,
    actorUserId: owner.id,
    reason: "Anonimización inicial",
    now,
  });

  // Simula un restore que recupera el vínculo con la cuenta y credenciales
  // de acceso (passkey / códigos de recuperación) inexistentes tras anonimizar.
  await prisma.customer.update({
    where: { id: fixture.customerId },
    data: { userId: fixture.user.id },
  });
  await prisma.passkey.create({
    data: {
      userId: fixture.user.id,
      name: `Llave restaurada ${fixture.tag}`,
      publicKey: `pk-restore-script-${fixture.tag}`,
      credentialID: `cred-restore-script-${fixture.tag}`,
      deviceType: "singleDevice",
    },
  });
  await prisma.recoveryCode.create({
    data: {
      userId: fixture.user.id,
      codeHash: `recovery-restore-script-${fixture.tag}`,
    },
  });

  const runScript = (args: string[]) => {
    const result = spawnSync(
      "pnpm",
      ["exec", "tsx", "scripts/privacy-restore.ts", ...args],
      {
        cwd: process.cwd(),
        env: { ...process.env, DATABASE_URL: target, DIRECT_URL: target },
        encoding: "utf8",
      },
    );
    assert.equal(
      result.status === 0 || result.status === 1,
      true,
      `privacy-restore falló inesperadamente: ${result.stderr || result.stdout}`,
    );
    return {
      status: result.status,
      report: JSON.parse(result.stdout) as {
        ok: boolean;
        mode: string;
        reapplied?: number;
        residualChecks?: Record<string, number>;
      },
    };
  };

  const dryRun = runScript(["--dry-run"]);
  assert.equal(dryRun.status, 1);
  assert.equal(dryRun.report.mode, "verify");
  assert.equal(dryRun.report.ok, false);
  assert.ok((dryRun.report.residualChecks?.Customer ?? 0) >= 1);
  // El dry-run no debe modificar la base restaurada.
  assert.equal(
    await prisma.passkey.count({ where: { userId: fixture.user.id } }),
    1,
  );
  assert.equal(
    await prisma.recoveryCode.count({ where: { userId: fixture.user.id } }),
    1,
  );

  const applied = runScript(["--apply"]);
  assert.equal(applied.status, 0);
  assert.equal(applied.report.mode, "apply");
  assert.equal(applied.report.ok, true);
  assert.equal(applied.report.reapplied, 1);
  assert.equal(await prisma.passkey.count({ where: { userId: fixture.user.id } }), 0);
  assert.equal(
    await prisma.recoveryCode.count({ where: { userId: fixture.user.id } }),
    0,
  );
  const customer = await prisma.customer.findUniqueOrThrow({
    where: { id: fixture.customerId },
    select: { userId: true },
  });
  assert.equal(customer.userId, null);

  const clean = runScript(["--dry-run"]);
  assert.equal(clean.status, 0);
  assert.equal(clean.report.ok, true);
});

test("retención: CRUD mínimo, dry-run sin borrar, scopes seguros, legalHold excluido y auditoría sin PII", async () => {
  const owner = await createActor("owner", "owner");
  const reception = await createActor("receptionist", "reception");
  const fixture = await seedFullCustomer();
  const now = new Date("2026-12-26T12:00:00.000Z");
  const veryOld = new Date(now.getTime() - 400 * 24 * 60 * 60_000);

  // Datos antiguos y recientes por scope.
  const oldNotification = await prisma.notificationMessage.create({
    data: {
      bookingId: fixture.bookingId,
      kind: "booking_confirmed",
      dedupeKey: `ret-old-${suffix()}`,
      recipient: "old@example.test",
      subject: "Vieja",
      text: "Vieja",
      status: "sent",
      createdAt: veryOld,
    },
    select: { id: true },
  });
  const pendingOldNotification = await prisma.notificationMessage.create({
    data: {
      bookingId: fixture.bookingId,
      kind: "booking_reminder",
      dedupeKey: `ret-pending-${suffix()}`,
      recipient: "old@example.test",
      subject: "Pendiente",
      text: "Pendiente",
      status: "pending",
      createdAt: veryOld,
    },
    select: { id: true },
  });
  const freshNotification = await prisma.notificationMessage.create({
    data: {
      bookingId: fixture.bookingId,
      kind: "booking_reminder",
      dedupeKey: `ret-fresh-${suffix()}`,
      recipient: "new@example.test",
      subject: "Nueva",
      text: "Nueva",
      status: "sent",
      createdAt: now,
    },
    select: { id: true },
  });
  const oldReadInternal = await prisma.internalNotification.create({
    data: {
      userId: fixture.user.id,
      kind: "old",
      title: "Vieja leída",
      body: "Vieja",
      readAt: veryOld,
      createdAt: veryOld,
    },
    select: { id: true },
  });
  const oldUnreadInternal = await prisma.internalNotification.create({
    data: {
      userId: fixture.user.id,
      kind: "old",
      title: "Vieja no leída",
      body: "Vieja",
      createdAt: veryOld,
    },
    select: { id: true },
  });
  const oldPrivacyRequest = await prisma.privacyRequest.create({
    data: {
      customerId: fixture.customerId,
      type: "access",
      status: "completed",
      reason: "Antigua",
      createdAt: veryOld,
    },
    select: { id: true },
  });
  const oldLegalHoldRequest = await prisma.privacyRequest.create({
    data: {
      customerId: fixture.customerId,
      type: "access",
      status: "completed",
      reason: "Antigua con hold",
      legalHold: true,
      legalHoldReason: "Litigio",
      createdAt: veryOld,
    },
    select: { id: true },
  });
  const freshPrivacyRequest = await prisma.privacyRequest.create({
    data: {
      customerId: fixture.customerId,
      type: "access",
      status: "completed",
      reason: "Reciente",
      createdAt: now,
    },
    select: { id: true },
  });
  const expiredJob = await prisma.csvImportJob.create({
    data: {
      actorUserId: owner.id,
      filename: "viejo.csv",
      fileHash: "hash-viejo",
      fileSize: 10,
      rowCount: 1,
      expiresAt: veryOld,
    },
    select: { id: true },
  });
  const freshJob = await prisma.csvImportJob.create({
    data: {
      actorUserId: owner.id,
      filename: "nuevo.csv",
      fileHash: "hash-nuevo",
      fileSize: 10,
      rowCount: 1,
      expiresAt: new Date(now.getTime() + 10 * 24 * 60 * 60_000),
    },
    select: { id: true },
  });

  await assert.rejects(
    privacy.createRetentionPolicy({
      actorUserId: reception.id,
      name: "Sin permiso",
      scope: "notification_message",
      retentionDays: 30,
    }),
    /permiso/i,
  );
  await assert.rejects(
    privacy.createRetentionPolicy({
      actorUserId: owner.id,
      name: "Scope prohibido",
      scope: "customer",
      retentionDays: 30,
    }),
    privacy.PrivacyError,
  );
  await assert.rejects(
    privacy.createRetentionPolicy({
      actorUserId: owner.id,
      name: "Acción rara",
      scope: "notification_message",
      retentionDays: 30,
      action: "drop",
    }),
    privacy.PrivacyError,
  );

  const policies = [];
  for (const scope of privacy.RETENTION_SCOPES) {
    const policy = await privacy.createRetentionPolicy({
      actorUserId: owner.id,
      name: `Política ${scope}`,
      scope,
      retentionDays: 30,
      now,
    });
    policies.push(policy);
  }
  assert.equal(policies.length, 4);

  const updatedPolicy = await privacy.updateRetentionPolicy({
    policyId: policies[0].id,
    actorUserId: owner.id,
    name: "Política actualizada",
    retentionDays: 45,
  });
  assert.equal(updatedPolicy.name, "Política actualizada");
  assert.equal(updatedPolicy.retentionDays, 45);
  const listed = await privacy.listRetentionPolicies({ actorUserId: owner.id });
  assert.equal(listed.length, 4);
  await assert.rejects(
    privacy.listRetentionPolicies({ actorUserId: reception.id }),
    /permiso/i,
  );

  const dryRun = await privacy.runRetentionPolicy({
    dryRun: true,
    actorUserId: owner.id,
    now,
  });
  assert.equal(dryRun.mode, "dry_run");
  assert.equal(dryRun.cutoff, null);
  assert.deepEqual(dryRun.counts, {
    notification_message: 1,
    internal_notification: 1,
    privacy_request: 1,
    csv_import_job: 1,
  });
  assert.equal(
    await prisma.notificationMessage.count({ where: { id: oldNotification.id } }),
    1,
  );
  assert.equal(
    await prisma.csvImportJob.count({ where: { id: expiredJob.id } }),
    1,
  );
  const dryRunReport = dryRun.report as {
    policies: Array<{ scope: string; matched: number }>;
  };
  assert.equal(dryRunReport.policies.length, 4);
  assert.equal(
    dryRunReport.policies.reduce((sum, item) => sum + item.matched, 0),
    4,
  );

  const execution = await privacy.runRetentionPolicy({
    dryRun: false,
    actorUserId: owner.id,
    now,
  });
  assert.equal(execution.mode, "execute");
  assert.deepEqual(execution.counts, {
    notification_message: 1,
    internal_notification: 1,
    privacy_request: 1,
    csv_import_job: 1,
  });

  assert.equal(
    await prisma.notificationMessage.count({ where: { id: oldNotification.id } }),
    0,
  );
  assert.equal(
    await prisma.notificationMessage.count({
      where: { id: pendingOldNotification.id },
    }),
    1,
  );
  assert.equal(
    await prisma.notificationMessage.count({ where: { id: freshNotification.id } }),
    1,
  );
  assert.equal(
    await prisma.internalNotification.count({ where: { id: oldReadInternal.id } }),
    0,
  );
  assert.equal(
    await prisma.internalNotification.count({
      where: { id: oldUnreadInternal.id },
    }),
    1,
  );
  assert.equal(
    await prisma.privacyRequest.count({ where: { id: oldPrivacyRequest.id } }),
    0,
  );
  assert.equal(
    await prisma.privacyRequest.count({ where: { id: oldLegalHoldRequest.id } }),
    1,
  );
  assert.equal(
    await prisma.privacyRequest.count({ where: { id: freshPrivacyRequest.id } }),
    1,
  );
  assert.equal(
    await prisma.csvImportJob.count({ where: { id: expiredJob.id } }),
    0,
  );
  assert.equal(
    await prisma.csvImportJob.count({ where: { id: freshJob.id } }),
    1,
  );

  const retainedRun = await prisma.retentionRun.findFirstOrThrow({
    where: { id: execution.id },
  });
  assert.equal(retainedRun.mode, "execute");
  assert.deepEqual(retainedRun.counts, execution.counts);

  const retentionAudits = await prisma.auditEvent.findMany({
    where: {
      eventType: "privacy.retention_run",
      entityId: { in: [dryRun.id, execution.id] },
    },
  });
  assert.equal(retentionAudits.length, 2);
  for (const event of retentionAudits) {
    assertNoPiiInAudit(event, fixture.piiNeedles);
    assert.equal(
      (event.newValues as { runId?: string }).runId,
      event.entityId,
    );
  }

  // Ejecución de una sola política: cutoff explícito y policyId guardado.
  const single = await privacy.runRetentionPolicy({
    policyId: policies[1].id,
    dryRun: true,
    actorUserId: owner.id,
    now,
  });
  assert.equal(single.policyId, policies[1].id);
  assert.equal(
    single.cutoff?.toISOString(),
    new Date(now.getTime() - 30 * 24 * 60 * 60_000).toISOString(),
  );

  await privacy.deleteRetentionPolicy({
    policyId: policies[3].id,
    actorUserId: owner.id,
  });
  assert.equal(
    await prisma.retentionPolicy.count({ where: { id: policies[3].id } }),
    0,
  );
  const runs = await privacy.listRetentionRuns({ actorUserId: owner.id });
  assert.equal(runs.length, 3);
});

test("redacción de auditoría de un cliente: tombstones, sin PII residual, permisos e idempotencia", async () => {
  const owner = await createActor("owner", "owner");
  const reception = await createActor("receptionist", "reception");
  const tag = suffix();
  const email = `audit-pii-${tag}@example.test`;
  const phone = uniquePhone();
  const customer = await prisma.customer.create({
    data: {
      firstName: "Cliente",
      lastName: tag,
    },
    select: { id: true },
  });
  await attachPrimaryContacts(customer.id, { phone, email });
  const event = await prisma.auditEvent.create({
    data: {
      eventType: "customer.updated",
      entityType: "Customer",
      entityId: customer.id,
      actorType: "admin",
      actorUserId: owner.id,
      reason: `Cliente ${email} ${phone}`,
      oldValues: { email, phone },
      newValues: { email },
    },
    select: { id: true },
  });
  const unrelated = await prisma.auditEvent.create({
    data: {
      eventType: "customer.updated",
      entityType: "Customer",
      entityId: `otro-${tag}`,
      actorType: "admin",
      actorUserId: owner.id,
      reason: `Otro ${email}`,
      newValues: { email },
    },
    select: { id: true },
  });

  await assert.rejects(
    privacy.redactCustomerAuditEvents({
      customerId: customer.id,
      actorUserId: reception.id,
      reason: "Solicitud",
    }),
    /permiso/i,
  );

  const now = new Date("2026-12-26T14:00:00.000Z");
  const result = await privacy.redactCustomerAuditEvents({
    customerId: customer.id,
    actorUserId: owner.id,
    reason: "Solicitud de supresión",
    legalBasis: "GDPR art. 17",
    now,
  });
  assert.deepEqual(result.redactedEventIds, [event.id]);
  assert.equal(result.redactionIds.length, 1);
  assert.equal(result.skipped, 0);

  const redacted = await prisma.auditEvent.findUniqueOrThrow({
    where: { id: event.id },
  });
  assert.ok(redacted.redactedAt);
  assert.equal(redacted.redactionCount, 1);
  assert.match(redacted.reason ?? "", /^\[redactado:/);
  assert.equal((redacted.oldValues as { __redacted?: boolean }).__redacted, true);
  assert.equal((redacted.newValues as { __redacted?: boolean }).__redacted, true);
  const serialized = JSON.stringify(redacted);
  assert.equal(serialized.includes(email), false);
  assert.equal(serialized.includes(phone), false);

  const redaction = await prisma.auditRedaction.findUniqueOrThrow({
    where: { id: result.redactionIds[0] },
  });
  assert.equal(redaction.eventId, event.id);
  assert.equal(redaction.legalBasis, "GDPR art. 17");
  assert.equal(JSON.stringify(redaction).includes(email), false);

  const redactAuditEvents = await prisma.auditEvent.findMany({
    where: { eventType: "audit.redacted", entityId: event.id },
  });
  assert.equal(redactAuditEvents.length, 1);

  const untouched = await prisma.auditEvent.findUniqueOrThrow({
    where: { id: unrelated.id },
  });
  assert.equal(untouched.reason, `Otro ${email}`);
  assert.equal(untouched.redactedAt, null);

  const second = await privacy.redactCustomerAuditEvents({
    customerId: customer.id,
    actorUserId: owner.id,
    reason: "Repetición",
  });
  assert.deepEqual(second.redactedEventIds, []);
  assert.equal(second.skipped, 0);
});
