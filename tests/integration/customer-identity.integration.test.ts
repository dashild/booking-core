import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

import { prisma } from "../../src/lib/prisma";
import { createBookingFoundation } from "../../src/domain/booking-foundation";
import { linkCustomerForVerifiedUser } from "../../src/domain/customer-accounts";
import {
  CustomerIdentityError,
  claimCustomerFromVerifiedBooking,
  confirmAccountMerge,
  linkCustomerManually,
  listPendingCustomerClaims,
  mergeCustomers,
  requestAccountMergeConfirmations,
  reviewCustomerClaim,
  startCustomerClaim,
  startCustomerClaimByIdentifier,
  verifyCustomerClaimCode,
} from "../../src/domain/customer-identity";
import {
  unlinkCustomerAccount,
} from "../../src/domain/customer-invitations";

const POLICY_SNAPSHOT = {
  allowCancellation: false,
  allowRescheduling: false,
  cancellationMinutes: 1440,
  reschedulingMinutes: 1440,
};

type Ids = {
  customers: string[];
  users: string[];
  staff: string[];
  services: string[];
  groupSessions: string[];
};

function ids(): Ids {
  return { customers: [], users: [], staff: [], services: [], groupSessions: [] };
}

async function cleanup(created: Ids): Promise<void> {
  const customers = created.customers;
  const users = created.users;
  const bookings = customers.length
    ? await prisma.booking.findMany({
        where: { customerId: { in: customers } },
        select: { id: true },
      })
    : [];
  if (bookings.length > 0) {
    await prisma.booking.deleteMany({
      where: { id: { in: bookings.map((row) => row.id) } },
    });
  }
  if (customers.length > 0) {
    await prisma.hold.deleteMany({ where: { customerId: { in: customers } } });
    await prisma.waitlistEntry.deleteMany({
      where: { customerId: { in: customers } },
    });
    await prisma.groupSessionEnrollment.deleteMany({
      where: { customerId: { in: customers } },
    });
    await prisma.series.deleteMany({ where: { customerId: { in: customers } } });
  }
  if (created.groupSessions.length > 0) {
    await prisma.groupSession.deleteMany({
      where: { id: { in: created.groupSessions } },
    });
  }
  if (customers.length > 0 || users.length > 0) {
    await prisma.customerMerge.deleteMany({
      where: {
        OR: [
          ...(customers.length > 0
            ? [
                { sourceCustomerId: { in: customers } },
                { targetCustomerId: { in: customers } },
              ]
            : []),
          ...(users.length > 0
            ? [{ absorbedUserId: { in: users } }]
            : []),
        ],
      },
    });
    await prisma.customerAccountLink.deleteMany({
      where: {
        OR: [
          ...(customers.length > 0
            ? [{ customerId: { in: customers } }]
            : []),
          ...(users.length > 0 ? [{ userId: { in: users } }] : []),
        ],
      },
    });
    await prisma.customerIdentityVerification.deleteMany({
      where: {
        OR: [
          ...(customers.length > 0
            ? [{ customerId: { in: customers } }]
            : []),
          ...(users.length > 0 ? [{ userId: { in: users } }] : []),
        ],
      },
    });
    await prisma.customerBlockEvent.deleteMany({
      where: {
        OR: [
          ...(customers.length > 0
            ? [{ customerId: { in: customers } }]
            : []),
          ...(users.length > 0
            ? [
                {
                  customer: {
                    is: {
                      userId: { in: users },
                    },
                  },
                },
              ]
            : []),
        ],
      },
    });
  }
  if (customers.length > 0) {
    await prisma.customer.updateMany({
      where: { id: { in: customers }, mergedIntoId: { not: null } },
      data: { mergedIntoId: null },
    });
    await prisma.customer.deleteMany({ where: { id: { in: customers } } });
  }
  if (users.length > 0) {
    await prisma.verification.deleteMany({ where: { value: { in: users } } });
    await prisma.session.deleteMany({ where: { userId: { in: users } } });
    await prisma.user.deleteMany({ where: { id: { in: users } } });
  }
  if (created.staff.length > 0) {
    await prisma.staff.deleteMany({ where: { id: { in: created.staff } } });
  }
  if (created.services.length > 0) {
    await prisma.service.deleteMany({ where: { id: { in: created.services } } });
  }
}

function uniquePhone(prefix = "6"): string {
  return `+34${prefix}${Math.floor(10000000 + Math.random() * 89999999)}`;
}

async function createUser(
  created: Ids,
  input: {
    role?: "owner" | "receptionist" | "staff" | "customer";
    emailVerified?: boolean;
    email?: string;
    name?: string;
  } = {},
): Promise<{ id: string; email: string }> {
  const suffix = randomUUID().slice(0, 8);
  const email = input.email ?? `${input.role ?? "customer"}-${suffix}@example.test`;
  const user = await prisma.user.create({
    data: {
      id: randomUUID(),
      name: input.name ?? "Usuario Prueba",
      email,
      emailVerified: input.emailVerified ?? true,
      role: input.role ?? "customer",
    },
    select: { id: true, email: true },
  });
  created.users.push(user.id);
  return user;
}

async function createCustomer(
  created: Ids,
  input: {
    email?: string | null;
    phone?: string;
    firstName?: string;
    lastName?: string;
    userId?: string | null;
    identityStatus?: "unverified" | "verified";
    internalNotes?: string;
  } = {},
): Promise<{ id: string; email: string | null }> {
  const suffix = randomUUID().slice(0, 8);
  const rawEmail =
    input.email === undefined
      ? `cliente-${suffix}@example.test`
      : input.email;
  const email = rawEmail ? rawEmail.trim().toLowerCase() : null;
  const customer = await prisma.customer.create({
    data: {
      firstName: input.firstName ?? "Cliente",
      lastName: input.lastName ?? suffix,
      ...(input.userId ? { userId: input.userId } : {}),
      ...(input.identityStatus ? { identityStatus: input.identityStatus } : {}),
      ...(input.internalNotes ? { internalNotes: input.internalNotes } : {}),
    },
    select: { id: true },
  });
  created.customers.push(customer.id);
  const contacts = [
    {
      customerId: customer.id,
      type: "phone" as const,
      value: input.phone ?? uniquePhone(),
      isPrimary: true,
    },
    ...(email
      ? [
          {
            customerId: customer.id,
            type: "email" as const,
            value: email,
            isPrimary: true,
          },
        ]
      : []),
  ];
  await prisma.customerContact.createMany({ data: contacts });
  return { id: customer.id, email };
}

async function createOwnedCustomer(
  created: Ids,
  input: { role?: "customer"; email?: string } = {},
): Promise<{ customerId: string; userId: string; email: string }> {
  const user = await createUser(created, {
    role: input.role ?? "customer",
    emailVerified: true,
    email: input.email,
  });
  const customer = await createCustomer(created, {
    email: user.email,
    userId: user.id,
    identityStatus: "verified",
  });
  await linkCustomerForVerifiedUser(user.id);
  return { customerId: customer.id, userId: user.id, email: user.email };
}

async function createBookingFixture(
  created: Ids,
  input: { customerId: string; guestEmailVerifiedAt?: Date | null; reference?: string },
): Promise<{ bookingId: string; reference: string }> {
  const suffix = randomUUID().slice(0, 8);
  const service = await prisma.service.create({
    data: {
      name: `Servicio identidad ${suffix}`,
      slug: `identidad-${suffix}`,
      priceCents: 2000,
      durationMinutes: 30,
      bufferAfterMinutes: 0,
    },
    select: { id: true, name: true },
  });
  created.services.push(service.id);
  const staff = await prisma.staff.create({
    data: {
      firstName: "Profesional",
      lastName: suffix,
    },
    select: { id: true, firstName: true, lastName: true },
  });
  created.staff.push(staff.id);
  await prisma.staffService.create({
    data: { staffId: staff.id, serviceId: service.id },
  });
  const startsAt = new Date(
    Date.now() + (40 + Math.floor(Math.random() * 300)) * 86_400_000,
  );
  const endsAt = new Date(startsAt.getTime() + 30 * 60_000);
  const reference = input.reference ?? `ID-${suffix.toUpperCase()}`;
  const now = new Date();
  const booking = await prisma.$transaction(async (tx) => {
    const root = await tx.booking.create({
      data: {
        reference,
        customerId: input.customerId,
        priceCents: 2000,
        currency: "EUR",
        policySnapshot: POLICY_SNAPSHOT,
        commercialStatus: "pending",
        fulfillmentStatus: "scheduled",
        source: "online",
        guestVerificationRequired: true,
        guestEmailVerifiedAt: input.guestEmailVerifiedAt ?? null,
      },
      select: { id: true, reference: true },
    });
    await createBookingFoundation(tx, {
      bookingId: root.id,
      service: {
        id: service.id,
        name: service.name,
        durationMinutes: 30,
        priceCents: 2000,
      },
      staff: {
        id: staff.id,
        firstName: staff.firstName,
        lastName: staff.lastName,
      },
      startsAt,
      endsAt,
      occupiedFrom: startsAt,
      allocationUntil: endsAt,
      occupiedUntil: endsAt,
      bufferBeforeMinutes: 0,
      bufferAfterMinutes: 0,
      gapMinutes: 0,
      currency: "EUR",
      policySnapshot: POLICY_SNAPSHOT,
      status: "pending",
      now,
    });
    return root;
  });
  return { bookingId: booking.id, reference: booking.reference };
}

test("claim OTP sobre ficha legacy: intentos atómicos, un solo uso y vínculo solo tras OTP", async () => {
  const created = ids();
  try {
    const user = await createUser(created, { emailVerified: true });
    const legacy = await createCustomer(created, {
      email: user.email,
      identityStatus: "unverified",
    });
    const otherUser = await createUser(created, { emailVerified: true });

    const started = await startCustomerClaim({
      userId: user.id,
      customerId: legacy.id,
    });
    assert.equal(started.requiresReview, false);
    assert.equal(started.email, user.email);
    const stored = await prisma.customerIdentityVerification.findUniqueOrThrow({
      where: { id: started.verificationId },
    });
    assert.equal(stored.status, "pending");
    assert.ok(stored.codeHash && stored.codeHash !== started.code);
    assert.equal(stored.tokenHash, null);

    // Otro usuario no puede consumir ni usar la verificación (IDOR).
    await assert.rejects(
      verifyCustomerClaimCode({
        userId: otherUser.id,
        verificationId: started.verificationId,
        code: started.code,
      }),
      (error: unknown) => error instanceof CustomerIdentityError,
    );
    assert.equal(
      (await prisma.customer.findUniqueOrThrow({ where: { id: legacy.id } })).userId,
      null,
    );

    await assert.rejects(
      verifyCustomerClaimCode({
        userId: user.id,
        verificationId: started.verificationId,
        code: "000000" === started.code ? "111111" : "000000",
      }),
      /Código no válido/,
    );
    assert.equal(
      (
        await prisma.customerIdentityVerification.findUniqueOrThrow({
          where: { id: started.verificationId },
        })
      ).attempts,
      1,
    );

    const verified = await verifyCustomerClaimCode({
      userId: user.id,
      verificationId: started.verificationId,
      code: started.code,
    });
    assert.equal(verified.status, "verified");
    const linked = await prisma.customer.findUniqueOrThrow({
      where: { id: legacy.id },
    });
    assert.equal(linked.userId, user.id);
    assert.equal(linked.identityStatus, "verified");
    const link = await prisma.customerAccountLink.findFirstOrThrow({
      where: { customerId: legacy.id, userId: user.id },
    });
    assert.equal(link.status, "verified");
    assert.equal(link.method, "claim_contact");
    const consumed = await prisma.customerIdentityVerification.findUniqueOrThrow({
      where: { id: started.verificationId },
    });
    assert.equal(consumed.status, "verified");
    assert.ok(consumed.consumedAt);
    assert.equal(consumed.codeHash, null);
    const contact = await prisma.customerContact.findFirstOrThrow({
      where: { customerId: legacy.id, type: "email" },
    });
    assert.ok(contact.verifiedAt);

    // Un código ya consumido no se puede reutilizar.
    await assert.rejects(
      verifyCustomerClaimCode({
        userId: user.id,
        verificationId: started.verificationId,
        code: started.code,
      }),
      /Código no válido/,
    );
    // Una ficha ya vinculada no se reclama por otro usuario.
    await assert.rejects(
      startCustomerClaim({ userId: otherUser.id, customerId: legacy.id }),
      /otra cuenta/,
    );
  } finally {
    await cleanup(created);
  }
});

test("claim OTP concurrente: el límite de intentos es atómico y caduca el código", async () => {
  const created = ids();
  try {
    const user = await createUser(created, { emailVerified: true });
    const legacy = await createCustomer(created, { email: user.email });
    const started = await startCustomerClaim({
      userId: user.id,
      customerId: legacy.id,
    });
    await prisma.customerIdentityVerification.update({
      where: { id: started.verificationId },
      data: { maxAttempts: 2 },
    });
    const wrong = started.code === "999999" ? "888888" : "999999";
    const results = await Promise.allSettled(
      Array.from({ length: 5 }, () =>
        verifyCustomerClaimCode({
          userId: user.id,
          verificationId: started.verificationId,
          code: wrong,
        }),
      ),
    );
    assert.ok(results.every((result) => result.status === "rejected"));
    const stored = await prisma.customerIdentityVerification.findUniqueOrThrow({
      where: { id: started.verificationId },
    });
    assert.equal(stored.status, "expired");
    assert.equal(stored.attempts, 2);
    await assert.rejects(
      verifyCustomerClaimCode({
        userId: user.id,
        verificationId: started.verificationId,
        code: started.code,
      }),
      /Código no válido/,
    );
    assert.equal(
      (await prisma.customer.findUniqueOrThrow({ where: { id: legacy.id } })).userId,
      null,
    );
  } finally {
    await cleanup(created);
  }
});

test("claim ambiguo: verificar OTP deja la solicitud en revisión y solo un manager autorizado la aprueba", async () => {
  const created = ids();
  try {
    const user = await createUser(created, { emailVerified: true });
    const sharedPhone = uniquePhone();
    const legacy = await createCustomer(created, {
      email: user.email,
      phone: sharedPhone,
    });
    // Otra ficha comparte contacto: exige revisión manual.
    const twin = await createCustomer(created, {
      email: user.email,
      phone: sharedPhone,
    });
    const staffUser = await createUser(created, { role: "staff" });
    const owner = await createUser(created, { role: "owner" });

    const started = await startCustomerClaim({
      userId: user.id,
      customerId: legacy.id,
    });
    assert.equal(started.requiresReview, true);
    const verified = await verifyCustomerClaimCode({
      userId: user.id,
      verificationId: started.verificationId,
      code: started.code,
    });
    assert.equal(verified.status, "awaiting_review");
    assert.equal(
      (await prisma.customer.findUniqueOrThrow({ where: { id: legacy.id } })).userId,
      null,
    );

    await assert.rejects(
      reviewCustomerClaim({
        verificationId: started.verificationId,
        reviewerUserId: staffUser.id,
        approve: true,
      }),
      /No tienes permiso/,
    );
    await assert.rejects(
      reviewCustomerClaim({
        verificationId: started.verificationId,
        reviewerUserId: user.id,
        approve: true,
      }),
      /No tienes permiso/,
    );

    const approved = await reviewCustomerClaim({
      verificationId: started.verificationId,
      reviewerUserId: owner.id,
      approve: true,
      note: "Titular confirmado por teléfono",
    });
    assert.equal(approved.status, "verified");
    assert.equal(approved.customerId, legacy.id);
    const linked = await prisma.customer.findUniqueOrThrow({
      where: { id: legacy.id },
    });
    assert.equal(linked.userId, user.id);
    const stored = await prisma.customerIdentityVerification.findUniqueOrThrow({
      where: { id: started.verificationId },
    });
    assert.equal(stored.status, "verified");
    assert.equal(stored.reviewedByUserId, owner.id);
    assert.equal(stored.reviewNote, "Titular confirmado por teléfono");
    assert.equal(
      (await prisma.customer.findUniqueOrThrow({ where: { id: twin.id } })).userId,
      null,
    );

    // Rechazo separado: no vincula y conserva auditoría.
    const otherUser = await createUser(created, { emailVerified: true });
    const legacyReject = await createCustomer(created, {
      email: otherUser.email,
      phone: sharedPhone,
    });
    const startedReject = await startCustomerClaim({
      userId: otherUser.id,
      customerId: legacyReject.id,
    });
    assert.equal(startedReject.requiresReview, true);
    await verifyCustomerClaimCode({
      userId: otherUser.id,
      verificationId: startedReject.verificationId,
      code: startedReject.code,
    });
    const rejected = await reviewCustomerClaim({
      verificationId: startedReject.verificationId,
      reviewerUserId: owner.id,
      approve: false,
      note: "Evidencia insuficiente",
    });
    assert.equal(rejected.status, "rejected");
    assert.equal(
      (await prisma.customer.findUniqueOrThrow({ where: { id: legacyReject.id } }))
        .userId,
      null,
    );
  } finally {
    await cleanup(created);
  }
});

test("claim desde reserva: rechaza reservas sin verificar y correos distintos; fusiona en ficha propia", async () => {
  const created = ids();
  try {
    const owner = await createUser(created, { role: "owner" });
    void owner;
    const user = await createUser(created, { emailVerified: true });
    const legacy = await createCustomer(created, { email: user.email });
    const fixture = await createBookingFixture(created, {
      customerId: legacy.id,
    });
    await assert.rejects(
      claimCustomerFromVerifiedBooking({
        userId: user.id,
        reference: fixture.reference,
      }),
      (error: unknown) =>
        error instanceof CustomerIdentityError &&
        /correo verificado/.test(error.message),
    );

    await prisma.booking.update({
      where: { id: fixture.bookingId },
      data: { guestEmailVerifiedAt: new Date() },
    });
    const differentUser = await createUser(created, { emailVerified: true });
    await assert.rejects(
      claimCustomerFromVerifiedBooking({
        userId: differentUser.id,
        reference: fixture.reference,
      }),
      /no coincide/,
    );

    // El usuario ya tiene su propia ficha (registro nuevo): la reclamación
    // fusiona la ficha legacy en la suya conservando la reserva y auditando.
    const ownCustomer = await createCustomer(created, {
      email: user.email,
      userId: user.id,
      identityStatus: "verified",
    });
    await linkCustomerForVerifiedUser(user.id);
    const own = { customerId: ownCustomer.id };
    const claimed = await claimCustomerFromVerifiedBooking({
      userId: user.id,
      reference: fixture.reference,
    });
    assert.equal(claimed.status, "verified");
    assert.equal(claimed.customerId, own.customerId);
    const moved = await prisma.booking.findUniqueOrThrow({
      where: { id: fixture.bookingId },
      select: { customerId: true },
    });
    assert.equal(moved.customerId, own.customerId);
    const source = await prisma.customer.findUniqueOrThrow({
      where: { id: legacy.id },
    });
    assert.equal(source.mergedIntoId, own.customerId);
    assert.equal(source.userId, null);
    assert.equal(source.active, false);
    const merge = await prisma.customerMerge.findUnique({
      where: { sourceCustomerId: legacy.id },
    });
    assert.ok(merge);
    assert.equal(merge.targetCustomerId, own.customerId);
    const bookingClaim = await prisma.customerIdentityVerification.findFirst({
      where: {
        purpose: "claim_booking",
        userId: user.id,
        bookingId: fixture.bookingId,
      },
    });
    assert.equal(bookingClaim?.status, "verified");
    assert.equal(bookingClaim?.channel, "verified_booking");
  } finally {
    await cleanup(created);
  }
});

test("vínculo manual de panel: exige actor autorizado y contacto verificado; unlink revoca y cierra sesiones", async () => {
  const created = ids();
  try {
    const owner = await createUser(created, { role: "owner" });
    const staff = await createUser(created, { role: "staff" });
    const user = await createUser(created, { emailVerified: true });
    const legacy = await createCustomer(created, { email: user.email });

    await assert.rejects(
      linkCustomerManually({
        customerId: legacy.id,
        rawEmail: user.email,
        actorUserId: staff.id,
      }),
      /No tienes permiso/,
    );
    await assert.rejects(
      linkCustomerManually({
        customerId: legacy.id,
        rawEmail: user.email,
        actorUserId: owner.id,
      }),
      /no está verificado/,
    );
    await prisma.customerContact.updateMany({
      where: { customerId: legacy.id, type: "email", value: user.email },
      data: { verifiedAt: new Date(), verificationSource: "test_verification" },
    });
    const linked = await linkCustomerManually({
      customerId: legacy.id,
      rawEmail: user.email,
      actorUserId: owner.id,
    });
    assert.equal(linked.userId, user.id);
    const link = await prisma.customerAccountLink.findFirstOrThrow({
      where: { customerId: legacy.id, userId: user.id },
    });
    assert.equal(link.method, "manual_verified");
    assert.equal(link.status, "verified");
    assert.equal(link.evidence, "verified_email_contact");
    assert.equal(
      (await prisma.customer.findUniqueOrThrow({ where: { id: legacy.id } }))
        .identityStatus,
      "verified",
    );

    await prisma.session.create({
      data: {
        id: randomUUID(),
        token: `session-${randomUUID()}`,
        expiresAt: new Date(Date.now() + 86_400_000),
        userId: user.id,
      },
    });
    const unlinked = await unlinkCustomerAccount(prisma, legacy.id, owner.id);
    assert.equal(unlinked.email, user.email);
    const revoked = await prisma.customerAccountLink.findUniqueOrThrow({
      where: { id: link.id },
    });
    assert.equal(revoked.status, "revoked");
    assert.equal(revoked.revokedByUserId, owner.id);
    assert.equal(
      await prisma.session.count({ where: { userId: user.id } }),
      0,
    );
  } finally {
    await cleanup(created);
  }
});

test("merge manual: mueve reservas/contactos/notas, transfiere la cuenta, revoca tokens y audita", async () => {
  const created = ids();
  try {
    const owner = await createUser(created, { role: "owner" });
    const user = await createUser(created, { emailVerified: true });
    const source = await createCustomer(created, {
      email: user.email,
      userId: user.id,
      identityStatus: "verified",
      internalNotes: "Nota origen",
    });
    await linkCustomerForVerifiedUser(user.id);
    const target = await createCustomer(created, {
      phone: uniquePhone(),
      email: user.email,
      internalNotes: "Nota destino",
    });
    // Contacto duplicado (se conserva verificado en destino) y contacto nuevo.
    await prisma.customerContact.updateMany({
      where: { customerId: source.id, type: "email" },
      data: { verifiedAt: new Date(), verificationSource: "test" },
    });
    await prisma.customerContact.updateMany({
      where: { customerId: target.id, type: "email" },
      data: { verifiedAt: new Date(), verificationSource: "test" },
    });
    const fixture = await createBookingFixture(created, {
      customerId: source.id,
      guestEmailVerifiedAt: new Date(),
    });
    const accessToken = await prisma.bookingAccessToken.create({
      data: {
        bookingId: fixture.bookingId,
        tokenHash: `token-${randomUUID()}`,
        expiresAt: new Date(Date.now() + 86_400_000),
      },
      select: { id: true },
    });
    await prisma.customerBlockEvent.create({
      data: {
        customerId: source.id,
        action: "blocked",
        reason: "Prueba",
        actorUserId: owner.id,
      },
    });
    const sourceContactCount = await prisma.customerContact.count({
      where: { customerId: source.id },
    });

    await assert.rejects(
      mergeCustomers({
        sourceCustomerId: source.id,
        targetCustomerId: target.id,
        actorUserId: user.id,
        reason: "Intento no autorizado",
      }),
      /No tienes permiso/,
    );

    const summary = await mergeCustomers({
      sourceCustomerId: source.id,
      targetCustomerId: target.id,
      actorUserId: owner.id,
      reason: "Ficha duplicada",
      idempotencyKey: `merge-${randomUUID()}`,
    });
    assert.equal(summary.sourceCustomerId, source.id);
    assert.equal(summary.targetCustomerId, target.id);
    assert.equal(summary.transferredUserId, user.id);
    assert.equal(summary.absorbedUserId, null);
    assert.ok(summary.movedBookings >= 1);
    assert.equal(summary.movedContacts, sourceContactCount - 1); // email duplicado

    const tombstone = await prisma.customer.findUniqueOrThrow({
      where: { id: source.id },
    });
    assert.equal(tombstone.mergedIntoId, target.id);
    assert.equal(tombstone.userId, null);
    assert.equal(tombstone.active, false);
    const destination = await prisma.customer.findUniqueOrThrow({
      where: { id: target.id },
    });
    assert.equal(destination.userId, user.id);
    assert.equal(destination.identityStatus, "verified");
    assert.match(destination.internalNotes ?? "", /Nota destino/);
    assert.match(destination.internalNotes ?? "", /Nota origen/);

    const movedBooking = await prisma.booking.findUniqueOrThrow({
      where: { id: fixture.bookingId },
      select: { customerId: true },
    });
    assert.equal(movedBooking.customerId, target.id);
    const revokedToken = await prisma.bookingAccessToken.findUniqueOrThrow({
      where: { id: accessToken.id },
    });
    assert.ok(revokedToken.revokedAt);

    const targetLink = await prisma.customerAccountLink.findFirstOrThrow({
      where: { customerId: target.id, userId: user.id },
    });
    assert.equal(targetLink.status, "verified");
    assert.equal(targetLink.method, "merge");
    const sourceLink = await prisma.customerAccountLink.findFirstOrThrow({
      where: { customerId: source.id, userId: user.id },
    });
    assert.equal(sourceLink.status, "revoked");
    assert.equal(
      await prisma.customerBlockEvent.count({
        where: { customerId: target.id, reason: "Prueba" },
      }),
      1,
    );
    const mergeRow = await prisma.customerMerge.findUniqueOrThrow({
      where: { sourceCustomerId: source.id },
    });
    assert.equal(mergeRow.actorUserId, owner.id);
    assert.equal(mergeRow.reason, "Ficha duplicada");

    // Idempotencia: repetir no mueve nada más ni duplica la auditoría.
    const repeated = await mergeCustomers({
      sourceCustomerId: source.id,
      targetCustomerId: target.id,
      actorUserId: owner.id,
      reason: "Reintento",
    });
    assert.equal(repeated.mergeId, summary.mergeId);
    assert.equal(
      await prisma.customerMerge.count({
        where: { sourceCustomerId: source.id },
      }),
      1,
    );
    // El tombstone ya no aparece en la detección heurística de duplicados.
    const duplicates = await prisma.customer.findMany({
      where: { id: source.id, mergedIntoId: null },
    });
    assert.equal(duplicates.length, 0);
  } finally {
    await cleanup(created);
  }
});

test("merge de dos cuentas: sin doble confirmación denegado; con ambos OTP ejecuta y elimina la cuenta absorbida", async () => {
  const created = ids();
  try {
    const owner = await createUser(created, { role: "owner" });
    const sourceAccount = await createOwnedCustomer(created);
    const targetAccount = await createOwnedCustomer(created);
    const source = await prisma.customer.findUniqueOrThrow({
      where: { id: sourceAccount.customerId },
    });
    const target = await prisma.customer.findUniqueOrThrow({
      where: { id: targetAccount.customerId },
    });
    assert.ok(source.userId && target.userId && source.userId !== target.userId);

    await assert.rejects(
      mergeCustomers({
        sourceCustomerId: source.id,
        targetCustomerId: target.id,
        actorUserId: owner.id,
        reason: "Fusión sin confirmar",
      }),
      (error: unknown) =>
        error instanceof CustomerIdentityError &&
        error.code === "dual_confirmation_required",
    );

    const confirmations = await requestAccountMergeConfirmations({
      sourceCustomerId: source.id,
      targetCustomerId: target.id,
      actorUserId: owner.id,
    });
    assert.equal(confirmations.length, 2);
    const sourceConfirmation = confirmations.find(
      (entry) => entry.userId === sourceAccount.userId,
    )!;
    const targetConfirmation = confirmations.find(
      (entry) => entry.userId === targetAccount.userId,
    )!;
    for (const confirmation of confirmations) {
      const stored = await prisma.customerIdentityVerification.findUniqueOrThrow({
        where: { id: confirmation.verificationId },
      });
      assert.equal(stored.status, "pending");
      assert.ok(stored.codeHash && stored.codeHash !== confirmation.code);
      assert.match(stored.evidence ?? "", /^merge:/);
    }

    // Un titular no puede confirmar el código del otro (IDOR).
    await assert.rejects(
      confirmAccountMerge({
        userId: sourceAccount.userId,
        verificationId: targetConfirmation.verificationId,
        code: targetConfirmation.code,
      }),
      /Código no válido/,
    );
    await confirmAccountMerge({
      userId: sourceAccount.userId,
      verificationId: sourceConfirmation.verificationId,
      code: sourceConfirmation.code,
    });
    await assert.rejects(
      mergeCustomers({
        sourceCustomerId: source.id,
        targetCustomerId: target.id,
        actorUserId: owner.id,
        reason: "Falta el otro titular",
      }),
      (error: unknown) =>
        error instanceof CustomerIdentityError &&
        error.code === "dual_confirmation_required",
    );
    await confirmAccountMerge({
      userId: targetAccount.userId,
      verificationId: targetConfirmation.verificationId,
      code: targetConfirmation.code,
    });

    await prisma.session.create({
      data: {
        id: randomUUID(),
        token: `session-${randomUUID()}`,
        expiresAt: new Date(Date.now() + 86_400_000),
        userId: sourceAccount.userId,
      },
    });
    const fixture = await createBookingFixture(created, {
      customerId: source.id,
      guestEmailVerifiedAt: new Date(),
    });
    const summary = await mergeCustomers({
      sourceCustomerId: source.id,
      targetCustomerId: target.id,
      actorUserId: owner.id,
      reason: "Misma persona, dos cuentas",
    });
    assert.equal(summary.absorbedUserId, sourceAccount.userId);
    assert.equal(summary.transferredUserId, null);

    // Cuenta absorbida eliminada, sesiones y tokens revocados.
    assert.equal(
      await prisma.user.findUnique({ where: { id: sourceAccount.userId } }),
      null,
    );
    assert.equal(
      await prisma.session.count({ where: { userId: sourceAccount.userId } }),
      0,
    );
    const movedBooking = await prisma.booking.findUniqueOrThrow({
      where: { id: fixture.bookingId },
      select: { customerId: true },
    });
    assert.equal(movedBooking.customerId, target.id);
    const remainingTargetUser = await prisma.user.findUniqueOrThrow({
      where: { id: targetAccount.userId },
    });
    assert.equal(remainingTargetUser.role, "customer");
    const mergeRow = await prisma.customerMerge.findUniqueOrThrow({
      where: { sourceCustomerId: source.id },
    });
    assert.equal(mergeRow.absorbedUserId, sourceAccount.userId);
    const targetLink = await prisma.customerAccountLink.findFirstOrThrow({
      where: { customerId: target.id, userId: targetAccount.userId },
    });
    assert.equal(targetLink.status, "verified");
  } finally {
    await cleanup(created);
  }
});

test("merge mueve todas las relaciones del origen al destino y audita contadores", async () => {
  const created = ids();
  try {
    const owner = await createUser(created, { role: "owner" });
    const user = await createUser(created, { emailVerified: true });
    const source = await createCustomer(created, {
      email: user.email,
      userId: user.id,
      identityStatus: "verified",
    });
    await linkCustomerForVerifiedUser(user.id);
    const target = await createCustomer(created, {
      phone: uniquePhone(),
      email: `destino-${randomUUID().slice(0, 8)}@example.test`,
    });
    const fixture = await createBookingFixture(created, {
      customerId: source.id,
      guestEmailVerifiedAt: new Date(),
    });
    const booking = await prisma.booking.findUniqueOrThrow({
      where: { id: fixture.bookingId },
      select: {
        id: true,
        items: {
          orderBy: { order: "asc" },
          take: 1,
          select: { staffId: true, serviceId: true, startsAt: true },
        },
      },
    });
    const firstItem = booking.items[0];
    assert.ok(firstItem);
    const firstItemStaffId = firstItem.staffId;
    const firstItemServiceId = firstItem.serviceId;
    const future = new Date(Date.now() + 120 * 86_400_000);
    const session = await prisma.groupSession.create({
      data: {
        name: `Sesión ${randomUUID().slice(0, 6)}`,
        serviceId: firstItemServiceId,
        staffId: firstItemStaffId,
        startsAt: future,
        endsAt: new Date(future.getTime() + 60 * 60_000),
        capacityMax: 5,
        priceCents: 2000,
      },
      select: { id: true },
    });
    created.groupSessions.push(session.id);

    const enrollment = await prisma.groupSessionEnrollment.create({
      data: {
        sessionId: session.id,
        customerId: source.id,
        status: "confirmed",
        totalPriceCents: 2000,
      },
      select: { id: true },
    });
    const series = await prisma.series.create({
      data: {
        customerId: source.id,
        serviceId: firstItemServiceId,
        staffId: firstItemStaffId,
        frequency: "weekly",
        startDate: new Date(),
        timeOfDayMinute: 600,
        maxOccurrences: 4,
        count: 4,
      },
      select: { id: true },
    });
    const waitlist = await prisma.waitlistEntry.create({
      data: {
        customerId: source.id,
        targetType: "service",
        serviceId: firstItemServiceId,
        staffId: firstItemStaffId,
        status: "waiting",
      },
      select: { id: true },
    });
    const holdStart = new Date(future.getTime() + 2 * 86_400_000);
    const hold = await prisma.hold.create({
      data: {
        bookingId: booking.id,
        customerId: source.id,
        staffId: firstItemStaffId,
        kind: "general",
        startsAt: holdStart,
        endsAt: new Date(holdStart.getTime() + 30 * 60_000),
        expiresAt: new Date(holdStart.getTime() + 60 * 60_000),
        status: "active",
      },
      select: { id: true },
    });

    const summary = await mergeCustomers({
      sourceCustomerId: source.id,
      targetCustomerId: target.id,
      actorUserId: owner.id,
      reason: "Ficha duplicada con historial",
      idempotencyKey: `merge-rel-${randomUUID()}`,
    });
    assert.equal(summary.movedBookings, 1);
    assert.equal(summary.movedSeries, 1);
    assert.equal(summary.movedEnrollments, 1);
    assert.equal(summary.movedWaitlistEntries, 1);
    assert.equal(summary.movedHolds, 1);

    const [bookingAfter, enrollmentAfter, seriesAfter, waitlistAfter, holdAfter] =
      await Promise.all([
        prisma.booking.findUniqueOrThrow({
          where: { id: booking.id },
          select: { customerId: true },
        }),
        prisma.groupSessionEnrollment.findUniqueOrThrow({
          where: { id: enrollment.id },
          select: { customerId: true },
        }),
        prisma.series.findUniqueOrThrow({
          where: { id: series.id },
          select: { customerId: true },
        }),
        prisma.waitlistEntry.findUniqueOrThrow({
          where: { id: waitlist.id },
          select: { customerId: true },
        }),
        prisma.hold.findUniqueOrThrow({
          where: { id: hold.id },
          select: { customerId: true },
        }),
      ]);
    assert.equal(bookingAfter.customerId, target.id);
    assert.equal(enrollmentAfter.customerId, target.id);
    assert.equal(seriesAfter.customerId, target.id);
    assert.equal(waitlistAfter.customerId, target.id);
    assert.equal(holdAfter.customerId, target.id);

    const remaining = await Promise.all([
      prisma.booking.count({ where: { customerId: source.id } }),
      prisma.groupSessionEnrollment.count({ where: { customerId: source.id } }),
      prisma.series.count({ where: { customerId: source.id } }),
      prisma.waitlistEntry.count({ where: { customerId: source.id } }),
      prisma.hold.count({ where: { customerId: source.id } }),
      prisma.customerContact.count({ where: { customerId: source.id } }),
      prisma.customerBlockEvent.count({ where: { customerId: source.id } }),
    ]);
    assert.deepEqual(remaining, [0, 0, 0, 0, 0, 0, 0]);

    const mergeRow = await prisma.customerMerge.findUniqueOrThrow({
      where: { sourceCustomerId: source.id },
    });
    const storedSummary = mergeRow.summary as Record<string, unknown>;
    assert.equal(storedSummary.movedSeries, 1);
    assert.equal(storedSummary.movedEnrollments, 1);
    assert.equal(storedSummary.movedWaitlistEntries, 1);
    assert.equal(storedSummary.movedHolds, 1);
    const audit = await prisma.auditEvent.findFirstOrThrow({
      where: {
        eventType: "customer.merged",
        entityId: source.id,
      },
      orderBy: { createdAt: "desc" },
    });
    const auditNew = audit.newValues as Record<string, unknown>;
    assert.equal(auditNew.movedSeries, 1);
    assert.equal(auditNew.movedEnrollments, 1);
    assert.equal(auditNew.movedWaitlistEntries, 1);
    assert.equal(auditNew.movedHolds, 1);
  } finally {
    await cleanup(created);
  }
});

test("claim por identificador: correo, ID de ficha, ambiguo y listado de revisión sanitizado", async () => {
  const created = ids();
  try {
    const userByEmail = await createUser(created, { emailVerified: true });
    const legacyEmail = await createCustomer(created, {
      email: userByEmail.email.toUpperCase(),
      identityStatus: "unverified",
    });
    const startedByEmail = await startCustomerClaimByIdentifier({
      userId: userByEmail.id,
      identifier: ` ${userByEmail.email.toUpperCase()} `,
    });
    const verifiedByEmail = await verifyCustomerClaimCode({
      userId: userByEmail.id,
      verificationId: startedByEmail.verificationId,
      code: startedByEmail.code,
    });
    assert.equal(verifiedByEmail.status, "verified");
    assert.equal(
      (await prisma.customer.findUniqueOrThrow({ where: { id: legacyEmail.id } })).userId,
      userByEmail.id,
    );

    const userById = await createUser(created, { emailVerified: true });
    const legacyId = await createCustomer(created, {
      email: userById.email,
      identityStatus: "unverified",
    });
    const startedById = await startCustomerClaimByIdentifier({
      userId: userById.id,
      identifier: legacyId.id,
    });
    const verifiedById = await verifyCustomerClaimCode({
      userId: userById.id,
      verificationId: startedById.verificationId,
      code: startedById.code,
    });
    assert.equal(verifiedById.status, "verified");
    assert.equal(verifiedById.customerId, legacyId.id);

    const ambiguousUser = await createUser(created, { emailVerified: true });
    await createCustomer(created, { email: ambiguousUser.email });
    await createCustomer(created, { email: ambiguousUser.email });
    await assert.rejects(
      startCustomerClaimByIdentifier({
        userId: ambiguousUser.id,
        identifier: ambiguousUser.email,
      }),
      /varias fichas/,
    );

    const reviewUser = await createUser(created, { emailVerified: true });
    const sharedPhone = uniquePhone();
    const legacy = await createCustomer(created, {
      email: reviewUser.email,
      phone: sharedPhone,
    });
    await createCustomer(created, {
      email: reviewUser.email,
      phone: sharedPhone,
    });
    const started = await startCustomerClaim({ userId: reviewUser.id, customerId: legacy.id });
    assert.equal(started.requiresReview, true);
    const pending = await verifyCustomerClaimCode({
      userId: reviewUser.id,
      verificationId: started.verificationId,
      code: started.code,
    });
    assert.equal(pending.status, "awaiting_review");
    const listed = await listPendingCustomerClaims();
    const entry = listed.find((row) => row.verificationId === started.verificationId);
    assert.ok(entry);
    assert.equal(entry?.customerId, legacy.id);
    assert.equal(entry?.purpose, "claim_customer");
    const serialized = JSON.stringify(listed);
    assert.equal(serialized.includes(reviewUser.email), false);
    assert.equal(serialized.includes(started.code), false);
  } finally {
    await cleanup(created);
  }
});
