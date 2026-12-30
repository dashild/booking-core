import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

import { prisma } from "../../src/lib/prisma";
import { loadAuthorization, assignUserRole, createCustomRole } from "../../src/domain/rbac";
import { createRuntime } from "../../src/dashild/runtime";
import { freshAuthHeaders } from "./helpers/auth-headers";

type Fixture = {
  userIds: string[];
  roleKeys: string[];
  customerIds: string[];
  staffIds: string[];
  serviceIds: string[];
  bookingIds: string[];
};

const created: Fixture = {
  userIds: [],
  roleKeys: [],
  customerIds: [],
  staffIds: [],
  serviceIds: [],
  bookingIds: [],
};

async function makeUser(role: string, label: string) {
  const user = await prisma.user.create({
    data: {
      id: randomUUID(),
      name: label,
      email: `${label}-${randomUUID().slice(0, 8)}@example.test`,
      emailVerified: true,
      role,
    },
    select: { id: true, role: true, email: true },
  });
  created.userIds.push(user.id);
  const authorization = await loadAuthorization(prisma, user.id);
  return {
    id: user.id,
    email: user.email,
    roles: [user.role],
    permissions: authorization.permissions,
  };
}

async function cleanup() {
  if (created.bookingIds.length > 0) {
    await prisma.booking.deleteMany({ where: { id: { in: created.bookingIds } } });
  }
  if (created.staffIds.length > 0) {
    await prisma.staff.deleteMany({ where: { id: { in: created.staffIds } } });
  }
  if (created.serviceIds.length > 0) {
    await prisma.service.deleteMany({ where: { id: { in: created.serviceIds } } });
  }
  if (created.customerIds.length > 0) {
    await prisma.customer.deleteMany({ where: { id: { in: created.customerIds } } });
  }
  if (created.userIds.length > 0) {
    await prisma.user.deleteMany({ where: { id: { in: created.userIds } } });
  }
  if (created.roleKeys.length > 0) {
    await prisma.role.deleteMany({ where: { key: { in: created.roleKeys } } });
  }
  created.userIds = [];
  created.roleKeys = [];
  created.customerIds = [];
  created.staffIds = [];
  created.serviceIds = [];
  created.bookingIds = [];
}

test("BC-SEC-06: guardas del runtime bloquean CRUD/CSV/relaciones genéricas sobre Booking", async () => {
  try {
    const owner = await makeUser("owner", "guards-owner");
    const runtime = createRuntime();
    const suffix = randomUUID().slice(0, 8);
    const service = await prisma.service.create({
      data: {
        name: `Guards servicio ${suffix}`,
        slug: `guards-${suffix}`,
        priceCents: 1500,
        durationMinutes: 30,
      },
      select: { id: true },
    });
    created.serviceIds.push(service.id);
    const staff = await prisma.staff.create({
      data: {
        firstName: "Guards",
        lastName: suffix,
      },
      select: { id: true },
    });
    created.staffIds.push(staff.id);
    await prisma.staffService.create({
      data: { staffId: staff.id, serviceId: service.id, enabled: true },
    });
    const customer = await prisma.customer.create({
      data: {
        firstName: "Cliente",
        lastName: suffix,
        identityStatus: "unverified",
      },
      select: { id: true },
    });
    created.customerIds.push(customer.id);
    await prisma.customerContact.createMany({
      data: [
        {
          customerId: customer.id,
          type: "phone",
          value: `+3461${Math.floor(1000000 + Math.random() * 8999999)}`,
          isPrimary: true,
        },
        {
          customerId: customer.id,
          type: "email",
          value: `guards-${suffix}@example.test`,
          isPrimary: true,
        },
      ],
    });
    const startsAt = new Date(Date.now() + 50 * 86_400_000);
    const endsAt = new Date(startsAt.getTime() + 30 * 60_000);
    const booking = await prisma.booking.create({
      data: {
        reference: `GU-${suffix.toUpperCase()}`,
        customerId: customer.id,
        currency: "EUR",
        policySnapshot: {},
        priceCents: 1500,
        source: "manual",
        commercialStatus: "confirmed",
        fulfillmentStatus: "scheduled",
        items: {
          create: {
            serviceId: service.id,
            staffId: staff.id,
            order: 1,
            startsAt,
            endsAt,
            durationMinutes: 30,
            priceCents: 1500,
            currency: "EUR",
            policySnapshot: {},
            fulfillment: "scheduled",
            serviceNameSnapshot: "Servicio guards",
            staffNameSnapshot: `Guards ${suffix}`,
          },
        },
      },
      select: { id: true, priceCents: true, commercialStatus: true, fulfillmentStatus: true },
    });
    created.bookingIds.push(booking.id);

    // Intento de crear/actualizar Booking por CRUD genérico, incluso owner.
    const createAttempt = await runtime.save(
      {
        slug: "bookings",
        values: {
          customer: customer.id,
          staff: staff.id,
          service: service.id,
          startsAt,
          priceCents: 1,
        },
      },
      owner,
    );
    assert.equal(createAttempt.ok, false);
    const updateAttempt = await runtime.save(
      {
        slug: "bookings",
        id: booking.id,
        values: { status: "cancelled", priceCents: 1 },
      },
      owner,
    );
    assert.equal(updateAttempt.ok, false);
    const savedBooking = await prisma.booking.findUniqueOrThrow({
      where: { id: booking.id },
      select: { commercialStatus: true, fulfillmentStatus: true, priceCents: true },
    });
    assert.equal(savedBooking.commercialStatus, "confirmed");
    assert.equal(savedBooking.fulfillmentStatus, "scheduled");
    assert.equal(savedBooking.priceCents, 1500);
    assert.equal(
      await prisma.booking.count({ where: { items: { some: { staffId: staff.id } } } }),
      1,
    );

    // Borrado genérico bloqueado.
    const deleteAttempt = await runtime.remove({ slug: "bookings", id: booking.id }, owner);
    assert.equal(deleteAttempt.ok, false);
    assert.ok(await prisma.booking.findUnique({ where: { id: booking.id } }));

    // CSV genérico bloqueado (import/export) en críticos y clientes.
    const importBooking = await runtime.importCsv(
      { model: "Booking", navigation: { slug: "bookings" } } as never,
      "reference,customer,staff,service,startsAt\nx,y,z,w,2026-01-01",
      owner,
    );
    assert.equal(importBooking.ok, false);
    const customerResource = {
      model: "Customer",
      navigation: { slug: "customers" },
    } as never;
    const importResult = await runtime.importCsv(
      customerResource,
      "firstName,lastName,phone,email\nCsv,Test,+34600000001,csv@example.test",
      owner,
    );
    assert.equal(importResult.ok, false);
    assert.equal(importResult.imported ?? 0, 0);
    assert.equal(
      await prisma.customerContact.count({
        where: { type: "email", value: "csv@example.test" },
      }),
      0,
    );
    const exportResult = await runtime.exportCsv(customerResource, {}, owner);
    assert.equal(exportResult.ok, false);

    // Relaciones genéricas: sin relaciones editables; Staff.services se sustituyó
    // por la autoridad única StaffService y todo falla cerrado.
    const bookingRelation = await runtime.relationAction(
      {
        parentSlug: "bookings",
        parentId: booking.id,
        relation: "staff",
        operation: "attach",
        childId: staff.id,
      },
      owner,
    );
    assert.equal(bookingRelation.ok, false);
    const userRelation = await runtime.relationAction(
      {
        parentSlug: "staff",
        parentId: staff.id,
        relation: "user",
        operation: "attach",
        childId: owner.id,
      },
      owner,
    );
    assert.equal(userRelation.ok, false);
    const servicesRelation = await runtime.relationAction(
      {
        parentSlug: "staff",
        parentId: staff.id,
        relation: "services",
        operation: "attach",
        childId: service.id,
      },
      owner,
    );
    assert.equal(servicesRelation.ok, false);
    const mutation = await runtime.relationMutation(
      { parentSlug: "bookings", parentId: booking.id, relation: "staff", plan: [] } as never,
      owner,
    );
    assert.equal(mutation.ok, false);

    // Campos protegidos de Customer rechazados sin modificar la ficha.
    const protectedAttempt = await runtime.save(
      {
        slug: "customers",
        id: customer.id,
        values: {
          identityStatus: "verified",
          userId: owner.id,
          onlineBookingBlocked: true,
        },
      },
      owner,
    );
    assert.equal(protectedAttempt.ok, false);
    const untouched = await prisma.customer.findUniqueOrThrow({
      where: { id: customer.id },
      select: { identityStatus: true, userId: true, onlineBookingBlocked: true },
    });
    assert.equal(untouched.identityStatus, "unverified");
    assert.equal(untouched.userId, null);
    assert.equal(untouched.onlineBookingBlocked, false);

    // La edición genérica permitida sigue funcionando para owner.
    const okAttempt = await runtime.save(
      { slug: "customers", id: customer.id, values: { firstName: "Editado" } },
      owner,
    );
    assert.equal(okAttempt.ok, true);
    assert.equal(
      (await prisma.customer.findUniqueOrThrow({ where: { id: customer.id } }))
        .firstName,
      "Editado",
    );
  } finally {
    await cleanup();
  }
});

test("BC-SEC-06: Customer genérico no permite editar contacto/notas sin permiso de campo", async () => {
  try {
    const owner = await makeUser("owner", "guards-field-owner");
    const limited = await makeUser("customer", "guards-field-limited");
    const roleKey = `edit_${randomUUID().slice(0, 6)}`;
    await createCustomRole({
      key: roleKey,
      name: "Edición sin contacto",
      permissions: ["panel.access", "customer.view", "customer.edit"],
      actorUserId: owner.id,
      headers: await freshAuthHeaders(owner),
    });
    created.roleKeys.push(roleKey);
    await assignUserRole({
      userId: limited.id,
      roleKey,
      actorUserId: owner.id,
      headers: await freshAuthHeaders(owner),
    });
    const limitedAuth = await loadAuthorization(prisma, limited.id);
    const limitedUser = {
      id: limited.id,
      roles: [limitedAuth.role],
      permissions: limitedAuth.permissions,
    };
    const runtime = createRuntime();
    const originalEmail = `campo-${randomUUID().slice(0, 6)}@example.test`;
    const customer = await prisma.customer.create({
      data: {
        firstName: "Campo",
        lastName: "Limitado",
        internalNotes: "Nota original",
      },
      select: { id: true, internalNotes: true },
    });
    created.customerIds.push(customer.id);
    await prisma.customerContact.createMany({
      data: [
        {
          customerId: customer.id,
          type: "phone",
          value: `+3462${Math.floor(1000000 + Math.random() * 8999999)}`,
          isPrimary: true,
        },
        {
          customerId: customer.id,
          type: "email",
          value: originalEmail,
          isPrimary: true,
        },
      ],
    });

    const contactAttempt = await runtime.save(
      {
        slug: "customers",
        id: customer.id,
        values: { email: "otro@example.test" },
      },
      limitedUser,
    );
    assert.equal(contactAttempt.ok, false);
    assert.ok(contactAttempt.fieldErrors?.email);
    const notesAttempt = await runtime.save(
      {
        slug: "customers",
        id: customer.id,
        values: { internalNotes: "Cambiada" },
      },
      limitedUser,
    );
    assert.equal(notesAttempt.ok, false);
    assert.ok(notesAttempt.fieldErrors?.internalNotes);
    const saved = await prisma.customer.findUniqueOrThrow({
      where: { id: customer.id },
      select: { internalNotes: true },
    });
    assert.equal(saved.internalNotes, "Nota original");
    const savedEmail = await prisma.customerContact.findFirstOrThrow({
      where: { customerId: customer.id, type: "email" },
      select: { value: true },
    });
    assert.equal(savedEmail.value, originalEmail);
    // El campo permitido (nombre) sí se puede editar con customer.edit.
    const nameAttempt = await runtime.save(
      { slug: "customers", id: customer.id, values: { firstName: "Permitido" } },
      limitedUser,
    );
    assert.equal(nameAttempt.ok, true);
  } finally {
    await cleanup();
  }
});
