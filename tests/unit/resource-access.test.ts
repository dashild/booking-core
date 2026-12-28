import assert from "node:assert/strict";
import test from "node:test";

import { bookingResource } from "../../src/dashild/resources/booking";
import { customerResource } from "../../src/dashild/resources/customer";
import { staffResource } from "../../src/dashild/resources/staff";
import { resourceForUser } from "../../src/dashild/resource-access";
import { BUILT_IN_ROLE_PERMISSIONS } from "../../src/domain/rbac";

test("resource-access: searchable oculta contacto/notas sin permiso de campo", () => {
  const customerLimited = resourceForUser(customerResource, {
    permissions: ["customer.view"],
  });
  assert.deepEqual(customerLimited.table.searchable, ["firstName", "lastName"]);

  // El contacto ya no es columna de Customer (autoridad única: CustomerContact),
  // por lo que el permiso de contacto no añade phone/email a la búsqueda.
  const customerContact = resourceForUser(customerResource, {
    permissions: ["customer.view", "customer.view_contact"],
  });
  assert.deepEqual(customerContact.table.searchable, ["firstName", "lastName"]);

  const bookingLimited = resourceForUser(bookingResource, {
    permissions: ["booking.view"],
  });
  assert.deepEqual(bookingLimited.table.searchable, ["reference"]);

  const bookingNotes = resourceForUser(bookingResource, {
    permissions: ["booking.view", "booking.view_notes"],
  });
  assert.deepEqual(bookingNotes.table.searchable, ["reference", "customerNotes"]);

  const staffLimited = resourceForUser(staffResource, {
    permissions: ["staff.view"],
  });
  assert.equal(staffLimited.table.searchable?.includes("email"), false);
  assert.deepEqual(staffLimited.table.searchable, [
    "firstName",
    "lastName",
    "specialty",
  ]);

  const staffContact = resourceForUser(staffResource, {
    permissions: ["staff.view", "staff.view_contact"],
  });
  assert.equal(staffContact.table.searchable?.includes("email"), true);

  const owner = resourceForUser(customerResource, {
    permissions: [...BUILT_IN_ROLE_PERMISSIONS.owner],
  });
  assert.equal(owner.table.searchable?.includes("phone"), false);
  assert.equal(owner.table.searchable?.includes("email"), false);
  assert.equal(owner.table.searchable?.includes("internalNotes"), false);
});
