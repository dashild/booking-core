import assert from "node:assert/strict";
import test from "node:test";
import { canPerform, canRunAction, resolvePolicy } from "@dashild/core/server";
import type { ActionDefinition } from "@dashild/core";

import { BUILT_IN_ROLE_PERMISSIONS, type BuiltInRole } from "../../src/domain/rbac";
import { policies } from "../../src/dashild/policies";
import { bookingResource } from "../../src/dashild/resources/booking";
import { customerResource } from "../../src/dashild/resources/customer";
import { notificationResource } from "../../src/dashild/resources/notification";
import { serviceResource } from "../../src/dashild/resources/service";
import { staffResource } from "../../src/dashild/resources/staff";

const resources = {
  Service: serviceResource,
  Customer: customerResource,
  Staff: staffResource,
  Booking: bookingResource,
  NotificationMessage: notificationResource,
};

function actionFor(resource: typeof bookingResource, name: string): ActionDefinition {
  const action = resource.table.actions?.find((entry) => entry.name === name);
  assert.ok(action, `La acción ${name} debe estar declarada`);
  return action;
}

async function check(role: "owner" | "receptionist" | "staff" | "customer", resourceName: keyof typeof resources) {
  const builtIn = role as BuiltInRole;
  return resolvePolicy(resources[resourceName], policies, {
    id: `${role}-user`,
    roles: [role],
    permissions: [...BUILT_IN_ROLE_PERMISSIONS[builtIn]],
  });
}

test("matriz de alcance y permisos CRUD por rol", async () => {
  // Servicios: lectura para el equipo, escritura solo del propietario.
  for (const role of ["owner", "receptionist", "staff"] as const) {
    const resolved = await check(role, "Service");
    assert.equal(resolved.ok, true);
    assert.equal(await canPerform(resolved.policy, "create"), role === "owner");
    assert.equal(await canPerform(resolved.policy, "update"), role === "owner");
    assert.equal(await canPerform(resolved.policy, "delete"), false);
  }
  assert.equal((await check("customer", "Service")).ok, false);

  // Clientes: solo propietario y recepción.
  for (const role of ["owner", "receptionist"] as const) {
    const resolved = await check(role, "Customer");
    assert.equal(resolved.ok, true);
    assert.equal(await canPerform(resolved.policy, "create"), true);
    assert.equal(await canPerform(resolved.policy, "update"), true);
    assert.equal(await canPerform(resolved.policy, "delete"), false);
  }
  assert.equal((await check("staff", "Customer")).ok, false);
  assert.equal((await check("customer", "Customer")).ok, false);

  // Personal: el propietario y recepción ven a todo el equipo; el personal solo su fila.
  const ownerStaff = await check("owner", "Staff");
  assert.ok(ownerStaff.ok);
  assert.deepEqual(ownerStaff.policy.where, {});
  assert.equal(await canPerform(ownerStaff.policy, "create"), true);
  assert.equal(await canPerform(ownerStaff.policy, "update"), true);
  const staffOwn = await check("staff", "Staff");
  assert.ok(staffOwn.ok);
  assert.deepEqual(staffOwn.policy.where, { userId: "staff-user" });
  assert.equal(await canPerform(staffOwn.policy, "create"), false);
  assert.equal(await canPerform(staffOwn.policy, "update"), false);
  assert.equal((await check("customer", "Staff")).ok, false);

  // Reservas: el personal solo ve las suyas; cliente no tiene acceso al panel.
  const ownerBooking = await check("owner", "Booking");
  assert.ok(ownerBooking.ok);
  assert.deepEqual(ownerBooking.policy.where, {});
  assert.equal(await canPerform(ownerBooking.policy, "create"), false);
  const staffBooking = await check("staff", "Booking");
  assert.ok(staffBooking.ok);
  assert.deepEqual(staffBooking.policy.where, {
    OR: [
      { items: { some: { staff: { userId: "staff-user" } } } },
      {
        allocations: {
          some: { staff: { userId: "staff-user" }, releasedAt: null },
        },
      },
      { envelope: { is: { staff: { userId: "staff-user" } } } },
    ],
  });
  assert.equal((await check("customer", "Booking")).ok, false);

  // Notificaciones: solo propietario y recepción.
  assert.equal((await check("owner", "NotificationMessage")).ok, true);
  assert.equal((await check("receptionist", "NotificationMessage")).ok, true);
  assert.equal((await check("staff", "NotificationMessage")).ok, false);
  assert.equal((await check("customer", "NotificationMessage")).ok, false);
});

test("matriz de acciones personalizadas por rol y permiso requerido", async () => {
  const invite = actionFor(customerResource, "inviteCustomer");
  const link = actionFor(customerResource, "linkCustomerAccount");
  const merge = actionFor(customerResource, "mergeCustomers");
  const reviewClaim = actionFor(customerResource, "reviewCustomerClaim");
  const listClaims = actionFor(customerResource, "listCustomerClaims");
  const findDuplicates = actionFor(customerResource, "findCustomerDuplicates");
  const reschedule = actionFor(bookingResource, "rescheduleBooking");
  const cancel = actionFor(bookingResource, "cancelBooking");
  const newBooking = actionFor(bookingResource, "newBooking");
  const resend = actionFor(notificationResource, "resendNotification");

  for (const role of ["owner", "receptionist"] as const) {
    const customer = await check(role, "Customer");
    assert.ok(customer.ok);
    assert.equal(await canRunAction(customer.policy, invite), true);
    assert.equal(await canRunAction(customer.policy, link), true);
    assert.equal(await canRunAction(customer.policy, merge), true);
    assert.equal(await canRunAction(customer.policy, reviewClaim), true);
    assert.equal(await canRunAction(customer.policy, listClaims), true);
    assert.equal(await canRunAction(customer.policy, findDuplicates), true);
    const booking = await check(role, "Booking");
    assert.ok(booking.ok);
    assert.equal(await canRunAction(booking.policy, reschedule), true);
    assert.equal(await canRunAction(booking.policy, cancel), true);
    assert.equal(await canRunAction(booking.policy, newBooking), true);
    const notification = await check(role, "NotificationMessage");
    assert.ok(notification.ok);
    assert.equal(await canRunAction(notification.policy, resend), true);
  }

  const staffBooking = await check("staff", "Booking");
  assert.ok(staffBooking.ok);
  assert.equal(await canRunAction(staffBooking.policy, reschedule), true);
  assert.equal(await canRunAction(staffBooking.policy, cancel), true);
  assert.equal(await canRunAction(staffBooking.policy, newBooking), false);
  assert.equal((await check("staff", "Customer")).ok, false);
  assert.equal((await check("staff", "NotificationMessage")).ok, false);
  assert.equal((await check("customer", "Customer")).ok, false);
  assert.equal((await check("customer", "Booking")).ok, false);
});

test("las acciones custom fallan cerradas si falta el predicado en la política", async () => {
  const ownerBooking = await check("owner", "Booking");
  assert.ok(ownerBooking.ok);
  const unknownRequirement: ActionDefinition = {
    name: "unknown",
    requires: "noDeclarado",
  };
  assert.equal(await canRunAction(ownerBooking.policy, unknownRequirement), false);
});
