import assert from "node:assert/strict";
import test from "node:test";

import { bookingResource } from "../../src/dashild/resources/booking";
import { customerResource } from "../../src/dashild/resources/customer";
import { resourceForUser } from "../../src/dashild/resource-access";
import {
  ALL_PERMISSIONS,
  BUILT_IN_ROLE_PERMISSIONS,
  BUILT_IN_ROLES,
  canPermission,
  currentUserCan,
  isBuiltInRole,
  isPermissionKey,
  resolvePermissions,
  validateNewRoleKey,
  validatePermissionList,
} from "../../src/domain/rbac";

test("catálogo de permisos único y roles integrados válidos", () => {
  assert.equal(new Set(ALL_PERMISSIONS).size, ALL_PERMISSIONS.length);
  assert.ok(ALL_PERMISSIONS.every((permission) => isPermissionKey(permission)));
  assert.equal(isPermissionKey("customer.hack"), false);
  assert.equal(isBuiltInRole("owner"), true);
  assert.equal(isBuiltInRole("recepcion_citas"), false);
  for (const role of BUILT_IN_ROLES) {
    for (const permission of BUILT_IN_ROLE_PERMISSIONS[role]) {
      assert.equal(isPermissionKey(permission), true);
    }
  }
  // Owner tiene todo; recepción no puede gestionar RBAC ni configuración;
  // staff no ve clientes ni reservas de otros; customer no entra al panel.
  assert.equal(BUILT_IN_ROLE_PERMISSIONS.owner.length, ALL_PERMISSIONS.length);
  assert.ok(BUILT_IN_ROLE_PERMISSIONS.owner.includes("rbac.manage"));
  assert.equal(
    BUILT_IN_ROLE_PERMISSIONS.receptionist.includes("rbac.manage"),
    false,
  );
  assert.equal(
    BUILT_IN_ROLE_PERMISSIONS.receptionist.includes("settings.manage"),
    false,
  );
  assert.ok(BUILT_IN_ROLE_PERMISSIONS.receptionist.includes("customer.merge"));
  assert.equal(BUILT_IN_ROLE_PERMISSIONS.staff.includes("customer.view"), false);
  assert.equal(
    BUILT_IN_ROLE_PERMISSIONS.staff.includes("booking.view_all"),
    false,
  );
  assert.equal(BUILT_IN_ROLE_PERMISSIONS.customer.includes("panel.access"), false);
});

test("evaluador puro: precedencia deny > allow > rol y flag de negocio", () => {
  const base = {
    role: "staff",
    rolePermissions: ["panel.access", "booking.view", "calendar.view"],
  };
  assert.equal(canPermission(base, "booking.view"), true);
  assert.equal(canPermission(base, "customer.view"), false);

  const withAllow = {
    ...base,
    exceptions: [{ permission: "customer.view", effect: "allow" as const }],
  };
  assert.equal(canPermission(withAllow, "customer.view"), true);

  const withDeny = {
    ...base,
    exceptions: [
      { permission: "booking.view", effect: "deny" as const },
      { permission: "customer.view", effect: "allow" as const },
    ],
  };
  assert.equal(canPermission(withDeny, "booking.view"), false);
  assert.equal(canPermission(withDeny, "customer.view"), true);

  // Deny gana incluso si existe un allow para el mismo permiso o un flag.
  const both = resolvePermissions({
    ...base,
    exceptions: [
      { permission: "booking.view_others", effect: "allow" as const },
      { permission: "booking.view_others", effect: "deny" as const },
    ],
    allowStaffOtherAgendas: true,
  });
  assert.equal(both.has("booking.view_others"), false);
  assert.equal(both.has("calendar.view_others"), true);

  const otherAgendas = resolvePermissions({
    ...base,
    allowStaffOtherAgendas: true,
  });
  assert.equal(otherAgendas.has("booking.view_others"), true);
  assert.equal(otherAgendas.has("calendar.view_others"), true);

  // El flag no aplica a otros roles ni cambia permisos ajenos.
  const receptionist = resolvePermissions({
    role: "receptionist",
    rolePermissions: BUILT_IN_ROLE_PERMISSIONS.receptionist,
    allowStaffOtherAgendas: true,
  });
  assert.equal(receptionist.has("rbac.manage"), false);
  assert.equal(receptionist.has("customer.merge"), true);

  // Los permisos desconocidos se ignoran.
  const unknown = resolvePermissions({
    role: "custom",
    rolePermissions: ["customer.view", "hack.all"],
    exceptions: [{ permission: "hack.all", effect: "allow" }],
  });
  assert.deepEqual([...unknown], ["customer.view"]);
});

test("currentUserCan usa los permisos evaluados y falla cerrado sin lista", () => {
  assert.equal(currentUserCan({ permissions: ["booking.view"] }, "booking.view"), true);
  assert.equal(currentUserCan({ permissions: ["booking.view"] }, "booking.create"), false);
  assert.equal(currentUserCan({}, "booking.view"), false);
  assert.equal(currentUserCan(null, "booking.view"), false);
  assert.equal(currentUserCan({ permissions: null }, "booking.view"), false);
});

test("validación de roles personalizados y catálogo de permisos", () => {
  assert.equal(validateNewRoleKey("Recepcion_Citas"), "recepcion_citas");
  assert.throws(() => validateNewRoleKey("owner"), /rol integrado/);
  assert.throws(() => validateNewRoleKey("1mal"), /clave del rol/);
  assert.throws(() => validateNewRoleKey("a"), /clave del rol/);
  assert.deepEqual(validatePermissionList(["service.view", "service.view", "customer.view"]), [
    "customer.view",
    "service.view",
  ]);
  assert.throws(() => validatePermissionList(["customer.unknown"]), /Permiso desconocido/);
});


test("permisos de campo en el adaptador Dashild: contacto y notas se ocultan", () => {
  const limited = { permissions: ["customer.view"] };
  const filtered = resourceForUser(customerResource, limited);
  const columnFields = filtered.table.columns.map((column) => column.field);
  const formFields = filtered.form.fields.map((field) => field.field);
  // Customer ya no tiene columnas de contacto directas (autoridad: CustomerContact).
  assert.equal(columnFields.includes("email"), false);
  assert.equal(columnFields.includes("phone"), false);
  assert.equal(columnFields.includes("internalNotes"), false);
  assert.equal(formFields.includes("email"), false);
  assert.equal(formFields.includes("phone"), false);
  assert.equal(formFields.includes("internalNotes"), false);

  const owner = { permissions: [...BUILT_IN_ROLE_PERMISSIONS.owner] };
  const full = resourceForUser(customerResource, owner);
  assert.equal(
    full.table.columns.some((column) => column.field === "email"),
    false,
  );
  assert.equal(
    full.table.columns.some((column) => column.field === "phone"),
    false,
  );
  assert.ok(full.form.fields.some((field) => field.field === "internalNotes"));

  const bookingLimited = resourceForUser(bookingResource, {
    permissions: ["booking.view"],
  });
  assert.equal(
    bookingLimited.table.columns.some((column) => column.field === "internalNotes"),
    false,
  );
  assert.equal(
    bookingLimited.form.fields.some(
      (field) => field.field === "internalNotes" || field.field === "customerNotes",
    ),
    false,
  );
  const bookingFull = resourceForUser(bookingResource, owner);
  assert.ok(
    bookingFull.form.fields.some((field) => field.field === "internalNotes"),
  );
});
