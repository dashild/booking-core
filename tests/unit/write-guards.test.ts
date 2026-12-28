import assert from "node:assert/strict";
import test from "node:test";

import {
  DOMAIN_ONLY_MODELS,
  GENERIC_WRITE_FIELDS,
  genericDeleteDenied,
  genericExportDenied,
  genericImportDenied,
  guardGenericSave,
  guardRelationWrite,
  validateGenericWrite,
} from "../../src/dashild/write-guards";

test("BC-SEC-06: modelos críticos/fundacionales bloqueados en CRUD genérico", () => {
  for (const model of [
    "Booking",
    "BookingItem",
    "Allocation",
    "Hold",
    "GroupSession",
    "Enrollment",
    "Series",
    "ScheduleRule",
    "StaffService",
    "Pack",
    "Resource",
    "Waitlist",
    "NotificationMessage",
    "User",
  ]) {
    assert.equal(DOMAIN_ONLY_MODELS.has(model), true, model);
    const result = validateGenericWrite({ model, values: { name: "x" } });
    assert.equal(result.ok, false);
  }
  assert.ok(GENERIC_WRITE_FIELDS.Customer);
});

test("BC-SEC-06: allowlist de campos y rechazo de campos protegidos/nested writes", () => {
  assert.equal(
    validateGenericWrite({
      model: "Customer",
      values: { firstName: "Ana", lastName: "Pérez", active: true },
    }).ok,
    true,
  );
  // El contacto vive en CustomerContact; phone/email no son campos editables
  // del CRUD genérico de Customer.
  for (const field of ["phone", "email"]) {
    assert.equal(
      validateGenericWrite({
        model: "Customer",
        values: { [field]: "+34600000000" },
      }).ok,
      false,
      field,
    );
  }
  for (const field of ["identityStatus", "userId", "mergedIntoId", "onlineBookingBlocked"]) {
    const result = validateGenericWrite({
      model: "Customer",
      values: { [field]: "x" },
    });
    assert.equal(result.ok, false, field);
    if (!result.ok) assert.ok(result.fieldErrors?.[field]);
  }
  const nested = validateGenericWrite({
    model: "Customer",
    values: { firstName: { set: "Ana" } },
  });
  assert.equal(nested.ok, false);
  const bookingPrice = validateGenericWrite({
    model: "Booking",
    values: { priceCents: 1 },
  });
  assert.equal(bookingPrice.ok, false);
  // Staff.services se eliminó del esquema (autoridad única: StaffService).
  const staffServices = validateGenericWrite({
    model: "Staff",
    values: { services: ["service-1"] },
  });
  assert.equal(staffServices.ok, false);
  const staffNested = validateGenericWrite({
    model: "Staff",
    values: { services: [{ connect: { id: "service-1" } }] },
  });
  assert.equal(staffNested.ok, false);
  assert.equal(
    validateGenericWrite({
      model: "Staff",
      values: { user: null, firstName: "Ana" },
    }).ok,
    true,
  );
  const staffUser = validateGenericWrite({
    model: "Staff",
    values: { user: "user-1" },
  });
  assert.equal(staffUser.ok, false);
});

test("BC-SEC-06: guardas de permiso en save y relación allowlist", () => {
  const noPerms = { permissions: [] };
  assert.equal(
    guardGenericSave({
      model: "Customer",
      values: { firstName: "Ana" },
      user: noPerms,
    }).ok,
    false,
  );
  assert.equal(
    guardGenericSave({
      model: "Customer",
      values: { firstName: "Ana" },
      user: { permissions: ["customer.edit"] },
    }).ok,
    true,
  );
  assert.equal(
    guardGenericSave({
      model: "Service",
      values: { name: "Corte" },
      user: { permissions: ["service.view"] },
    }).ok,
    false,
  );

  // Sin relaciones editables por el adaptador genérico: Staff.services ahora
  // se gestiona mediante StaffService (casos de uso de dominio).
  assert.equal(
    guardRelationWrite({
      model: "Staff",
      relation: "services",
      user: { permissions: ["staff.manage"] },
    }).ok,
    false,
  );
  assert.equal(
    guardRelationWrite({
      model: "Staff",
      relation: "services",
      user: { permissions: ["staff.view"] },
    }).ok,
    false,
  );
  assert.equal(
    guardRelationWrite({
      model: "Staff",
      relation: "user",
      user: { permissions: ["staff.manage"] },
    }).ok,
    false,
  );
  assert.equal(
    guardRelationWrite({
      model: "Booking",
      relation: "staff",
      user: { permissions: ["booking.manage"] },
    }).ok,
    false,
  );
  assert.equal(
    guardRelationWrite({
      model: "Customer",
      relation: "anything",
      user: { permissions: ["customer.edit"] },
    }).ok,
    false,
  );
});

test("BC-SEC-06: CSV genérico y borrado genérico deshabilitados", () => {
  assert.equal(genericImportDenied().ok, false);
  assert.equal(genericExportDenied().ok, false);
  assert.equal(genericDeleteDenied().ok, false);
});
