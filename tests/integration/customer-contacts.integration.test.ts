import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { Temporal } from "@js-temporal/polyfill";
import type { Prisma } from "@prisma/client";

import { dateInTimeZone, localTimeToInstant } from "../../src/domain/availability";
import { createBookingFoundation } from "../../src/domain/booking-foundation";
import { deriveBookingDisplayStatus } from "../../src/domain/booking-status-view";
import { BookingError, createBooking } from "../../src/domain/bookings";
import {
  CustomerBlockError,
  blockCustomerOnline,
  createCustomerWithContacts,
  detectCustomerDuplicates,
  findOnlineBlockedCustomerByEmail,
  syncPrimaryContacts,
  unblockCustomerOnline,
} from "../../src/domain/customer-contacts";
import { createGuestBookingArtifacts } from "../../src/domain/guest-access";
import { resourceActions } from "../../src/dashild/actions";
import { customerResource } from "../../src/dashild/resources/customer";
import { prisma } from "../../src/lib/prisma";

const POLICY_SNAPSHOT = {
  allowCancellation: false,
  allowRescheduling: false,
  cancellationMinutes: 1440,
  reschedulingMinutes: 1440,
};

test("contactos compartidos: dos clientes pueden compartir teléfono y el primario se mantiene normalizado", async () => {
  const suffix = randomUUID().slice(0, 8);
  const sharedPhone = `+3460${Math.floor(1000000 + Math.random() * 8999999)}`;
  const customerIds: string[] = [];
  try {
    const first = await createCustomerWithContacts(prisma, {
      firstName: "Ana",
      lastName: suffix,
      phone: sharedPhone,
      email: `Ana-${suffix}@Example.TEST`,
    });
    customerIds.push(first.id);
    const second = await createCustomerWithContacts(prisma, {
      firstName: "Luis",
      lastName: suffix,
      phone: sharedPhone,
      email: null,
    });
    customerIds.push(second.id);
    assert.notEqual(first.id, second.id);

    const contacts = await prisma.customerContact.findMany({
      where: { customerId: { in: customerIds } },
      orderBy: [{ type: "asc" }, { value: "asc" }],
    });
    assert.equal(contacts.length, 3);
    const shared = contacts.filter((contact) => contact.type === "phone");
    assert.equal(shared.length, 2);
    assert.ok(shared.every((contact) => contact.value === sharedPhone && contact.isPrimary));
    const email = contacts.find((contact) => contact.type === "email");
    assert.equal(email?.value, `ana-${suffix}@example.test`);
    assert.equal(email?.isPrimary, true);

    const duplicates = await detectCustomerDuplicates({
      phone: sharedPhone,
      excludeCustomerId: first.id,
    });
    assert.deepEqual(duplicates, [{ customerId: second.id, reasons: ["phone"] }]);

    // CustomerContact es la única autoridad: syncPrimaryContacts cambia el
    // primario sin columnas legacy en Customer y conserva el contacto anterior
    // como no primario.
    const newPhone = `+3461${Math.floor(1000000 + Math.random() * 8999999)}`;
    const newEmail = `nuevo-${suffix}@example.test`;
    await syncPrimaryContacts(prisma, first.id, {
      phone: newPhone,
      email: newEmail,
    });
    const updated = await prisma.customerContact.findMany({
      where: { customerId: first.id, type: "phone" },
    });
    assert.equal(updated.length, 2);
    assert.equal(updated.find((contact) => contact.isPrimary)?.value, newPhone);
    assert.equal(updated.find((contact) => !contact.isPrimary)?.value, sharedPhone);
    const updatedEmails = await prisma.customerContact.findMany({
      where: { customerId: first.id, type: "email" },
    });
    assert.equal(updatedEmails.length, 2);
    assert.equal(
      updatedEmails.find((contact) => contact.isPrimary)?.value,
      newEmail,
    );
    assert.equal(
      updatedEmails.find((contact) => !contact.isPrimary)?.value,
      `ana-${suffix}@example.test`,
    );

    // La base de datos garantiza un único primario por tipo y cliente.
    await assert.rejects(
      prisma.customerContact.create({
        data: {
          customerId: first.id,
          type: "phone",
          value: `+3463${Math.floor(1000000 + Math.random() * 8999999)}`,
          isPrimary: true,
        },
      }),
    );

    await syncPrimaryContacts(prisma, first.id, { phone: sharedPhone });
    const restored = await prisma.customerContact.findFirstOrThrow({
      where: { customerId: first.id, type: "phone", isPrimary: true },
    });
    assert.equal(restored.value, sharedPhone);
    const previousPrimary = await prisma.customerContact.findUniqueOrThrow({
      where: {
        customerId_type_value: {
          customerId: first.id,
          type: "phone",
          value: newPhone,
        },
      },
    });
    assert.equal(previousPrimary.isPrimary, false);
  } finally {
    await prisma.customer.deleteMany({ where: { id: { in: customerIds } } });
  }
});

test("bloqueo online: impide nuevas reservas online, conserva historial y permite manual y admin", async () => {
  const previousSettings = await prisma.businessSettings.findUnique({ where: { id: 1 } });
  const previousHours = await prisma.businessHour.findMany();
  const suffix = randomUUID().slice(0, 8);
  let customerId = "";
  let serviceId = "";
  let staffId = "";
  const userIds: string[] = [];

  try {
    await prisma.businessHour.deleteMany();
    await prisma.businessSettings.upsert({
      where: { id: 1 },
      update: {
        timezone: "Europe/Madrid",
        slotMinutes: 15,
        minLeadMinutes: 0,
        maxLeadDays: 365,
        gapMinutes: 0,
        autoConfirm: true,
        onlineBooking: true,
        allowGuests: true,
      },
      create: {
        id: 1,
        name: "Prueba de integración",
        timezone: "Europe/Madrid",
        slotMinutes: 15,
        minLeadMinutes: 0,
        maxLeadDays: 365,
        gapMinutes: 0,
        autoConfirm: true,
        onlineBooking: true,
        allowGuests: true,
      },
    });
    const date = dateInTimeZone(new Date(Date.now() + 5 * 86_400_000), "Europe/Madrid");
    const dayOfWeek = Temporal.PlainDate.from(date).dayOfWeek % 7;
    await prisma.businessHour.create({
      data: { dayOfWeek, opensMinute: 3 * 60, closesMinute: 6 * 60 },
    });
    const service = await prisma.service.create({
      data: {
        name: `Servicio bloqueo ${suffix}`,
        slug: `block-${suffix}`,
        priceCents: 1500,
        durationMinutes: 30,
        bufferAfterMinutes: 0,
      },
    });
    serviceId = service.id;
    const staff = await prisma.staff.create({
      data: {
        firstName: "Profesional",
        lastName: suffix,
      },
    });
    staffId = staff.id;
    await prisma.staffService.create({
      data: { staffId: staff.id, serviceId: service.id },
    });
    const phone = `+3462${Math.floor(1000000 + Math.random() * 8999999)}`;
    const customer = await createCustomerWithContacts(prisma, {
      firstName: "Cliente",
      lastName: suffix,
      phone,
      email: `bloqueo-${suffix}@example.test`,
    });
    customerId = customer.id;

    const makeActor = async (role: string, label: string) => {
      const user = await prisma.user.create({
        data: {
          id: randomUUID(),
          name: label,
          email: `${label}-${suffix}@example.test`,
          emailVerified: true,
          role,
        },
        select: { id: true },
      });
      userIds.push(user.id);
      return user;
    };
    const ownerOne = await makeActor("owner", "owner-uno");
    const ownerTwo = await makeActor("owner", "owner-dos");
    const staffActor = await makeActor("staff", "staff-sin-permiso");

    const first = await createBooking(
      {
        customerId,
        staffId,
        serviceId,
        startsAt: localTimeToInstant(date, 3 * 60, "Europe/Madrid"),
        source: "online",
      },
      new Date(),
    );
    assert.equal(deriveBookingDisplayStatus(first), "confirmed");

    const until = new Date(Date.now() + 2 * 86_400_000);
    await assert.rejects(
      blockCustomerOnline({
        customerId,
        reason: "Intento sin permiso",
        until,
        actorUserId: staffActor.id,
      }),
      /No tienes permiso/,
    );
    await blockCustomerOnline({
      customerId,
      reason: "Impago repetido",
      until,
      actorUserId: ownerOne.id,
    });
    await assert.rejects(
      blockCustomerOnline({ customerId: "missing", reason: "Prueba" }),
      (error: unknown) => error instanceof CustomerBlockError,
    );
    await assert.rejects(
      blockCustomerOnline({ customerId, reason: "   " }),
      (error: unknown) => error instanceof CustomerBlockError,
    );

    await assert.rejects(
      createBooking(
        {
          customerId,
          staffId,
          serviceId,
          startsAt: localTimeToInstant(date, 5 * 60, "Europe/Madrid"),
          source: "online",
        },
        new Date(),
      ),
      (error: unknown) => error instanceof BookingError,
    );

    // El panel/administración puede seguir creando reservas manuales.
    const manual = await createBooking(
      {
        customerId,
        staffId,
        serviceId,
        startsAt: localTimeToInstant(date, 4 * 60, "Europe/Madrid"),
        source: "manual",
      },
      new Date(),
    );
    assert.equal(manual.source, "manual");

    const blocked = await prisma.customer.findUniqueOrThrow({
      where: { id: customerId },
      include: { blockEvents: { orderBy: { createdAt: "asc" } } },
    });
    assert.equal(blocked.active, true);
    assert.equal(blocked.onlineBookingBlocked, true);
    assert.equal(blocked.onlineBookingBlockReason, "Impago repetido");
    assert.equal(blocked.onlineBookingBlockedById, ownerOne.id);
    assert.equal(blocked.blockEvents.length, 1);
    assert.equal(blocked.blockEvents[0]?.action, "blocked");
    const savedBookings = await prisma.booking.findMany({
      where: { items: { some: { staffId } } },
    });
    assert.equal(savedBookings.length, 2);

    await assert.rejects(
      unblockCustomerOnline({
        customerId,
        reason: "Intento sin permiso",
        actorUserId: staffActor.id,
      }),
      /No tienes permiso/,
    );
    await unblockCustomerOnline({
      customerId,
      reason: "Revisado",
      actorUserId: ownerTwo.id,
    });
    const unblocked = await prisma.customer.findUniqueOrThrow({
      where: { id: customerId },
      include: { blockEvents: { orderBy: { createdAt: "asc" } } },
    });
    assert.equal(unblocked.onlineBookingBlocked, false);
    assert.equal(unblocked.onlineBookingBlockedUntil, null);
    assert.deepEqual(
      unblocked.blockEvents.map((event) => [event.action, event.actorUserId, event.reason]),
      [
        ["blocked", ownerOne.id, "Impago repetido"],
        ["unblocked", ownerTwo.id, "Revisado"],
      ],
    );

    const again = await createBooking(
      {
        customerId,
        staffId,
        serviceId,
        startsAt: localTimeToInstant(date, 5 * 60, "Europe/Madrid"),
        source: "online",
      },
      new Date(),
    );
    assert.equal(deriveBookingDisplayStatus(again), "confirmed");
  } finally {
    if (staffId) {
      const bookings = await prisma.booking.findMany({
        where: { items: { some: { staffId } } },
        select: { id: true },
      });
      if (bookings.length > 0) {
        await prisma.booking.deleteMany({ where: { id: { in: bookings.map((b) => b.id) } } });
      }
      await prisma.staffService.deleteMany({ where: { staffId } });
      await prisma.staff.deleteMany({ where: { id: staffId } });
    }
    if (serviceId) await prisma.service.deleteMany({ where: { id: serviceId } });
    if (customerId) {
      await prisma.customerBlockEvent.deleteMany({ where: { customerId } });
      await prisma.customer.deleteMany({ where: { id: customerId } });
    }
    if (userIds.length > 0) {
      await prisma.user.deleteMany({ where: { id: { in: userIds } } });
    }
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
  }
});

test("bloqueo online por correo: impide ficha nueva de invitado y creación de artefactos online", async () => {
  const previousSettings = await prisma.businessSettings.findUnique({ where: { id: 1 } });
  const previousHours = await prisma.businessHour.findMany();
  const suffix = randomUUID().slice(0, 8);
  const customerIds: string[] = [];
  let staffId = "";
  let serviceId = "";

  try {
    await prisma.businessHour.deleteMany();
    await prisma.businessSettings.upsert({
      where: { id: 1 },
      update: {
        timezone: "Europe/Madrid",
        slotMinutes: 15,
        minLeadMinutes: 0,
        maxLeadDays: 365,
        gapMinutes: 0,
        autoConfirm: true,
        onlineBooking: true,
        allowGuests: true,
      },
      create: {
        id: 1,
        name: "Prueba bloqueo correo",
        timezone: "Europe/Madrid",
        slotMinutes: 15,
        minLeadMinutes: 0,
        maxLeadDays: 365,
        gapMinutes: 0,
        autoConfirm: true,
        onlineBooking: true,
        allowGuests: true,
      },
    });
    const date = dateInTimeZone(new Date(Date.now() + 7 * 86_400_000), "Europe/Madrid");
    const dayOfWeek = Temporal.PlainDate.from(date).dayOfWeek % 7;
    await prisma.businessHour.create({
      data: { dayOfWeek, opensMinute: 3 * 60, closesMinute: 8 * 60 },
    });
    const service = await prisma.service.create({
      data: {
        name: `Servicio bloqueo correo ${suffix}`,
        slug: `block-email-${suffix}`,
        priceCents: 1500,
        durationMinutes: 30,
        bufferAfterMinutes: 0,
      },
    });
    serviceId = service.id;
    const staff = await prisma.staff.create({
      data: {
        firstName: "Profesional",
        lastName: suffix,
      },
    });
    staffId = staff.id;
    await prisma.staffService.create({
      data: { staffId: staff.id, serviceId: service.id },
    });
    const sharedPhone = `+3465${Math.floor(1000000 + Math.random() * 8999999)}`;
    const blockedEmail = `bloqueado-${suffix}@example.test`;
    const blocked = await createCustomerWithContacts(prisma, {
      firstName: "Bloqueado",
      lastName: suffix,
      phone: sharedPhone,
      email: blockedEmail,
    });
    customerIds.push(blocked.id);
    const blockedOwner = await prisma.user.create({
      data: {
        id: randomUUID(),
        name: "Owner bloqueo",
        email: `owner-block-${suffix}@example.test`,
        emailVerified: true,
        role: "owner",
      },
      select: { id: true },
    });
    await blockCustomerOnline({
      customerId: blocked.id,
      reason: "Impago",
      actorUserId: blockedOwner.id,
    });

    assert.deepEqual(
      await findOnlineBlockedCustomerByEmail(prisma, blockedEmail.toUpperCase()),
      { id: blocked.id },
    );
    // Compartir teléfono no bloquea: solo identifica el correo.
    assert.equal(
      await findOnlineBlockedCustomerByEmail(
        prisma,
        `otro-${suffix}@example.test`,
      ),
      null,
    );

    const guestSameEmail = await createCustomerWithContacts(prisma, {
      firstName: "Invitada",
      lastName: suffix,
      phone: `+3466${Math.floor(1000000 + Math.random() * 8999999)}`,
      email: blockedEmail,
    });
    customerIds.push(guestSameEmail.id);

    await assert.rejects(
      createBooking(
        {
          customerId: guestSameEmail.id,
          staffId,
          serviceId,
          startsAt: localTimeToInstant(date, 3 * 60, "Europe/Madrid"),
          source: "online",
        },
        new Date(),
      ),
      (error: unknown) =>
        error instanceof BookingError && /No se pueden realizar nuevas reservas online/.test(error.message),
    );

    // La reserva manual del panel no se bloquea por correo.
    const manual = await createBooking(
      {
        customerId: guestSameEmail.id,
        staffId,
        serviceId,
        startsAt: localTimeToInstant(date, 5 * 60, "Europe/Madrid"),
        source: "manual",
      },
      new Date(),
    );
    assert.equal(manual.source, "manual");

    // Mismo teléfono pero otro correo: puede reservar online.
    const guestSharedPhone = await createCustomerWithContacts(prisma, {
      firstName: "Comparte teléfono",
      lastName: suffix,
      phone: sharedPhone,
      email: `distinto-${suffix}@example.test`,
    });
    customerIds.push(guestSharedPhone.id);
    const online = await createBooking(
      {
        customerId: guestSharedPhone.id,
        staffId,
        serviceId,
        startsAt: localTimeToInstant(date, 4 * 60, "Europe/Madrid"),
        source: "online",
      },
      new Date(),
    );
    assert.equal(deriveBookingDisplayStatus(online), "confirmed");

    // Defensa en profundidad: una reserva online ya creada para el correo
    // bloqueado no puede emitir token/verificación de invitado.
    const now = new Date();
    const directStartsAt = localTimeToInstant(date, 6 * 60, "Europe/Madrid");
    const directEndsAt = new Date(directStartsAt.getTime() + 30 * 60_000);
    const directBooking = await prisma.$transaction(async (tx) => {
      const created = await tx.booking.create({
        data: {
          reference: `BLK-${suffix.toUpperCase()}`,
          customerId: guestSameEmail.id,
          priceCents: 1500,
          currency: "EUR",
          policySnapshot: POLICY_SNAPSHOT,
          commercialStatus: "pending",
          fulfillmentStatus: "scheduled",
          source: "online",
          guestVerificationRequired: true,
        },
        select: { id: true },
      });
      await createBookingFoundation(tx, {
        bookingId: created.id,
        service: {
          id: service.id,
          name: service.name,
          durationMinutes: 30,
          priceCents: 1500,
        },
        staff: {
          id: staff.id,
          firstName: staff.firstName,
          lastName: staff.lastName,
        },
        startsAt: directStartsAt,
        endsAt: directEndsAt,
        occupiedFrom: directStartsAt,
        allocationUntil: directEndsAt,
        occupiedUntil: directEndsAt,
        bufferBeforeMinutes: 0,
        bufferAfterMinutes: 0,
        gapMinutes: 0,
        currency: "EUR",
        policySnapshot: POLICY_SNAPSHOT,
        status: "pending",
        now,
      });
      return created;
    });
    await assert.rejects(
      createGuestBookingArtifacts(directBooking.id, {
        requireVerification: true,
        method: "link",
        now,
      }),
      (error: unknown) =>
        error instanceof BookingError && /No se pueden realizar nuevas reservas online/.test(error.message),
    );
    assert.equal(
      await prisma.bookingAccessToken.count({ where: { bookingId: directBooking.id } }),
      0,
    );
    await prisma.user.deleteMany({ where: { id: blockedOwner.id } });
  } finally {
    if (staffId) {
      await prisma.booking.deleteMany({
        where: { items: { some: { staffId } } },
      });
      await prisma.staffService.deleteMany({ where: { staffId } });
      await prisma.staff.deleteMany({ where: { id: staffId } });
    }
    if (serviceId) await prisma.service.deleteMany({ where: { id: serviceId } });
    if (customerIds.length > 0) {
      await prisma.customerBlockEvent.deleteMany({
        where: { customerId: { in: customerIds } },
      });
      await prisma.customerContact.deleteMany({
        where: { customerId: { in: customerIds } },
      });
      await prisma.customer.deleteMany({ where: { id: { in: customerIds } } });
    }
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
  }
});

test("acción de panel: findCustomerDuplicates avisa duplicados sin fusionar y exige customer.view", async () => {
  const suffix = randomUUID().slice(0, 8);
  const phone = `+3468${Math.floor(1000000 + Math.random() * 8999999)}`;
  const customerIds: string[] = [];
  try {
    const first = await createCustomerWithContacts(prisma, {
      firstName: "Duplicada",
      lastName: suffix,
      phone,
      email: `dup-uno-${suffix}@example.test`,
    });
    const second = await createCustomerWithContacts(prisma, {
      firstName: "Duplicada",
      lastName: suffix,
      phone,
      email: `dup-dos-${suffix}@example.test`,
    });
    customerIds.push(first.id, second.id);

    const allowedUser = {
      id: "view-user",
      roles: ["receptionist"],
      permissions: ["customer.view"],
    };
    const allowed = await resourceActions.Customer.findCustomerDuplicates!({
      resource: customerResource,
      user: allowedUser,
      id: first.id,
      values: {},
    });
    assert.equal(allowed.ok, true);
    assert.match(allowed.message ?? "", new RegExp(second.id));
    assert.match(allowed.message ?? "", /sin fusionar/i);

    const deniedUser = { id: "no-perm", roles: ["staff"], permissions: [] };
    const denied = await resourceActions.Customer.findCustomerDuplicates!({
      resource: customerResource,
      user: deniedUser,
      id: first.id,
      values: {},
    });
    assert.equal(denied.ok, false);
    assert.match(denied.message ?? "", /No tienes permiso/);

    // Sigue habiendo dos fichas: nunca fusiona automáticamente.
    assert.equal(
      await prisma.customer.count({ where: { id: { in: customerIds } } }),
      2,
    );
  } finally {
    if (customerIds.length > 0) {
      await prisma.customerBlockEvent.deleteMany({
        where: { customerId: { in: customerIds } },
      });
      await prisma.customerContact.deleteMany({
        where: { customerId: { in: customerIds } },
      });
      await prisma.customer.deleteMany({ where: { id: { in: customerIds } } });
    }
  }
});
