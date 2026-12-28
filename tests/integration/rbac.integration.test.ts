import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { canPerform, canRunAction, resolvePolicy } from "@dashild/core/server";

import { prisma } from "../../src/lib/prisma";
import {
  BUILT_IN_ROLE_PERMISSIONS,
  assignUserRole,
  createCustomRole,
  deleteCustomRole,
  loadAuthorization,
  removeUserPermissionException,
  setUserPermissionException,
  updateCustomRolePermissions,
} from "../../src/domain/rbac";
import {
  CustomerIdentityError,
  linkCustomerManually,
  mergeCustomers,
} from "../../src/domain/customer-identity";
import { bookingResource } from "../../src/dashild/resources/booking";
import { customerResource } from "../../src/dashild/resources/customer";
import { staffResource } from "../../src/dashild/resources/staff";
import { policies } from "../../src/dashild/policies";
import { freshAuthHeaders } from "./helpers/auth-headers";

const created = {
  users: [] as string[],
  roles: [] as string[],
  customers: [] as string[],
  staff: [] as string[],
};

async function createUser(role: string, label: string) {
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
  created.users.push(user.id);
  return user;
}

async function cleanup() {
  if (created.customers.length > 0) {
    await prisma.booking.deleteMany({
      where: { customerId: { in: created.customers } },
    });
    await prisma.customerMerge.deleteMany({
      where: {
        OR: [
          { sourceCustomerId: { in: created.customers } },
          { targetCustomerId: { in: created.customers } },
        ],
      },
    });
    await prisma.customerAccountLink.deleteMany({
      where: { customerId: { in: created.customers } },
    });
    await prisma.customerIdentityVerification.deleteMany({
      where: { customerId: { in: created.customers } },
    });
    await prisma.customerBlockEvent.deleteMany({
      where: { customerId: { in: created.customers } },
    });
    await prisma.customer.deleteMany({ where: { id: { in: created.customers } } });
  }
  if (created.staff.length > 0) {
    await prisma.staff.deleteMany({ where: { id: { in: created.staff } } });
  }
  if (created.users.length > 0) {
    await prisma.user.deleteMany({ where: { id: { in: created.users } } });
  }
  if (created.roles.length > 0) {
    await prisma.role.deleteMany({ where: { key: { in: created.roles } } });
  }
  created.customers = [];
  created.staff = [];
  created.users = [];
  created.roles = [];
}

test("RBAC: matriz integrada y adaptador Dashild delegando en el mismo evaluador", async () => {
  try {
    const owner = await createUser("owner", "rbac-owner");
    const receptionist = await createUser("receptionist", "rbac-reception");
    const staff = await createUser("staff", "rbac-staff");
    const customer = await createUser("customer", "rbac-customer");

    const ownerAuth = await loadAuthorization(prisma, owner.id);
    const receptionAuth = await loadAuthorization(prisma, receptionist.id);
    const staffAuth = await loadAuthorization(prisma, staff.id);
    const customerAuth = await loadAuthorization(prisma, customer.id);
    assert.ok(ownerAuth.permissions.includes("rbac.manage"));
    assert.ok(ownerAuth.permissions.includes("settings.manage"));
    assert.ok(ownerAuth.permissions.includes("customer.merge"));
    assert.equal(receptionAuth.permissions.includes("rbac.manage"), false);
    assert.equal(receptionAuth.permissions.includes("settings.manage"), false);
    assert.ok(receptionAuth.permissions.includes("customer.merge"));
    assert.ok(staffAuth.permissions.includes("booking.view"));
    assert.equal(staffAuth.permissions.includes("booking.view_all"), false);
    assert.equal(staffAuth.permissions.includes("customer.view"), false);
    assert.deepEqual(customerAuth.permissions, []);

    const asUser = (user: { id: string; role: string }, permissions: string[]) => ({
      id: user.id,
      roles: [user.role],
      permissions,
    });

    const receptionCustomer = await resolvePolicy(
      customerResource,
      policies,
      asUser(receptionist, receptionAuth.permissions),
    );
    assert.equal(receptionCustomer.ok, true);
    if (receptionCustomer.ok) {
      assert.deepEqual(receptionCustomer.policy.where, {});
      assert.equal(
        await canRunAction(receptionCustomer.policy, {
          name: "manageCustomerAccounts",
          requires: "manageCustomerAccounts",
        }),
        true,
      );
      assert.equal(
        await canRunAction(receptionCustomer.policy, {
          name: "reviewCustomerClaim",
          requires: "reviewCustomerClaims",
        }),
        true,
      );
    }
    const staffCustomer = await resolvePolicy(
      customerResource,
      policies,
      asUser(staff, staffAuth.permissions),
    );
    assert.equal(staffCustomer.ok, false);

    const staffBooking = await resolvePolicy(
      bookingResource,
      policies,
      asUser(staff, staffAuth.permissions),
    );
    assert.equal(staffBooking.ok, true);
    if (staffBooking.ok) {
      assert.deepEqual(staffBooking.policy.where, {
        OR: [
          { items: { some: { staff: { userId: staff.id } } } },
          {
            allocations: {
              some: { staff: { userId: staff.id }, releasedAt: null },
            },
          },
          { envelope: { is: { staff: { userId: staff.id } } } },
        ],
      });
      assert.equal(
        await canPerform(staffBooking.policy, "updateBookingStatus"),
        true,
      );
      assert.equal(await canPerform(staffBooking.policy, "manageBookings"), false);
    }
    const staffStaff = await resolvePolicy(
      staffResource,
      policies,
      asUser(staff, staffAuth.permissions),
    );
    assert.equal(staffStaff.ok, true);
    if (staffStaff.ok) {
      assert.deepEqual(staffStaff.policy.where, { userId: staff.id });
      assert.equal(await canPerform(staffStaff.policy, "update"), false);
    }
    const receptionStaff = await resolvePolicy(
      staffResource,
      policies,
      asUser(receptionist, receptionAuth.permissions),
    );
    assert.equal(receptionStaff.ok, true);
    if (receptionStaff.ok) {
      assert.deepEqual(receptionStaff.policy.where, {});
      assert.equal(await canPerform(receptionStaff.policy, "create"), false);
    }
    const ownerStaff = await resolvePolicy(
      staffResource,
      policies,
      asUser(owner, ownerAuth.permissions),
    );
    assert.equal(ownerStaff.ok, true);
    if (ownerStaff.ok) {
      assert.equal(await canPerform(ownerStaff.policy, "update"), true);
    }
  } finally {
    await cleanup();
  }
});

test("RBAC: rol personalizado, excepciones allow/deny, sincronía Staff.panelRole y no usar panelRole como autorización", async () => {
  try {
    const owner = await createUser("owner", "rbac-owner-custom");
    const ownerHeaders = await freshAuthHeaders(owner);
    const target = await createUser("customer", "rbac-target");
    const staff = await prisma.staff.create({
      data: {
        firstName: "Target",
        lastName: "Rbac",
        userId: target.id,
        panelRole: "owner", // espejo manipulado: no debe conceder permisos
      },
      select: { id: true },
    });
    created.staff.push(staff.id);
    const before = await loadAuthorization(prisma, target.id);
    assert.equal(before.permissions.length, 0);

    const roleKey = `recepcion_${randomUUID().slice(0, 6)}`;
    await createCustomRole({
      key: roleKey,
      name: "Recepción limitada",
      permissions: ["panel.access", "customer.view", "customer.view_contact"],
      actorUserId: owner.id,
    });
    created.roles.push(roleKey);
    await assert.rejects(
      createCustomRole({
        key: roleKey,
        name: "Duplicado",
        permissions: ["panel.access"],
        actorUserId: owner.id,
      }),
      /Ya existe/,
    );
    await assert.rejects(
      createCustomRole({
        key: "owner",
        name: "Ilegal",
        permissions: ["panel.access"],
        actorUserId: owner.id,
      }),
      /rol integrado/,
    );

    await assignUserRole({
      userId: target.id,
      roleKey,
      actorUserId: owner.id,
      headers: ownerHeaders,
    });
    const assigned = await loadAuthorization(prisma, target.id);
    assert.equal(assigned.role, roleKey);
    assert.deepEqual(assigned.permissions, [
      "customer.view",
      "customer.view_contact",
      "panel.access",
    ]);
    const mirrored = await prisma.staff.findUniqueOrThrow({
      where: { id: staff.id },
      select: { panelRole: true },
    });
    assert.equal(mirrored.panelRole, roleKey);

    // Excepción allow añade un permiso que el rol no tiene.
    await setUserPermissionException({
      userId: target.id,
      permission: "customer.view_notes",
      effect: "allow",
      reason: "Apoyo puntual",
      actorUserId: owner.id,
    });
    assert.ok(
      (await loadAuthorization(prisma, target.id)).permissions.includes(
        "customer.view_notes",
      ),
    );
    // Excepción deny quita un permiso del rol.
    await setUserPermissionException({
      userId: target.id,
      permission: "customer.view_contact",
      effect: "deny",
      reason: "Privacidad",
      actorUserId: owner.id,
    });
    const withDeny = await loadAuthorization(prisma, target.id);
    assert.equal(withDeny.permissions.includes("customer.view_contact"), false);
    assert.ok(withDeny.permissions.includes("customer.view_notes"));

    // Actualizar el rol añade/quita permisos sin tocar excepciones.
    await updateCustomRolePermissions({
      roleKey,
      permissions: ["panel.access", "customer.view", "booking.view"],
      actorUserId: owner.id,
    });
    const updated = await loadAuthorization(prisma, target.id);
    assert.ok(updated.permissions.includes("booking.view"));
    assert.ok(updated.permissions.includes("customer.view_notes"));
    // Un rol integrado no se modifica ni se elimina.
    await assert.rejects(
      updateCustomRolePermissions({
        roleKey: "owner",
        permissions: ["panel.access"],
        actorUserId: owner.id,
      }),
      /roles integrados/,
    );
    await assert.rejects(
      deleteCustomRole({ roleKey: "owner", actorUserId: owner.id }),
      /roles integrados/,
    );
    // Rol en uso no se elimina.
    await assert.rejects(
      deleteCustomRole({ roleKey, actorUserId: owner.id }),
      /usuarios asignados/,
    );
    await removeUserPermissionException({
      userId: target.id,
      permission: "customer.view_notes",
      actorUserId: owner.id,
    });
    assert.equal(
      (await loadAuthorization(prisma, target.id)).permissions.includes(
        "customer.view_notes",
      ),
      false,
    );
    await assignUserRole({
      userId: target.id,
      roleKey: "customer",
      actorUserId: owner.id,
      headers: ownerHeaders,
    });
    const back = await prisma.staff.findUniqueOrThrow({
      where: { id: staff.id },
      select: { panelRole: true },
    });
    assert.equal(back.panelRole, null);
    await deleteCustomRole({ roleKey, actorUserId: owner.id });
    created.roles = created.roles.filter((key) => key !== roleKey);
  } finally {
    await cleanup();
  }
});

test("RBAC: staff otras agendas solo con autorización del negocio y excepción deny prevalece", async () => {
  const previous = await prisma.businessSettings.findUnique({
    where: { id: 1 },
    select: { allowStaffOtherAgendas: true },
  });
  try {
    const owner = await createUser("owner", "rbac-owner-others");
    const staff = await createUser("staff", "rbac-staff-others");
    await prisma.businessSettings.upsert({
      where: { id: 1 },
      update: { allowStaffOtherAgendas: false },
      create: {
        id: 1,
        name: "RBAC test",
        allowStaffOtherAgendas: false,
      },
    });
    const withoutFlag = await loadAuthorization(prisma, staff.id);
    assert.equal(withoutFlag.permissions.includes("booking.view_others"), false);
    const policyOff = await resolvePolicy(bookingResource, policies, {
      id: staff.id,
      roles: ["staff"],
      permissions: withoutFlag.permissions,
    });
    assert.equal(policyOff.ok, true);
    if (policyOff.ok) {
      assert.deepEqual(policyOff.policy.where, {
        OR: [
          { items: { some: { staff: { userId: staff.id } } } },
          {
            allocations: {
              some: { staff: { userId: staff.id }, releasedAt: null },
            },
          },
          { envelope: { is: { staff: { userId: staff.id } } } },
        ],
      });
    }

    await prisma.businessSettings.update({
      where: { id: 1 },
      data: { allowStaffOtherAgendas: true },
    });
    const withFlag = await loadAuthorization(prisma, staff.id);
    assert.ok(withFlag.permissions.includes("booking.view_others"));
    assert.ok(withFlag.permissions.includes("calendar.view_others"));
    const policyOn = await resolvePolicy(bookingResource, policies, {
      id: staff.id,
      roles: ["staff"],
      permissions: withFlag.permissions,
    });
    assert.equal(policyOn.ok, true);
    if (policyOn.ok) {
      assert.deepEqual(policyOn.policy.where, {});
    }

    await setUserPermissionException({
      userId: staff.id,
      permission: "booking.view_others",
      effect: "deny",
      actorUserId: owner.id,
    });
    const denied = await loadAuthorization(prisma, staff.id);
    assert.equal(denied.permissions.includes("booking.view_others"), false);
    assert.ok(denied.permissions.includes("calendar.view_others"));
    const policyDenied = await resolvePolicy(bookingResource, policies, {
      id: staff.id,
      roles: ["staff"],
      permissions: denied.permissions,
    });
    assert.equal(policyDenied.ok, true);
    if (policyDenied.ok) {
      assert.deepEqual(policyDenied.policy.where, {
        OR: [
          { items: { some: { staff: { userId: staff.id } } } },
          {
            allocations: {
              some: { staff: { userId: staff.id }, releasedAt: null },
            },
          },
          { envelope: { is: { staff: { userId: staff.id } } } },
        ],
      });
    }
  } finally {
    if (previous) {
      await prisma.businessSettings.update({
        where: { id: 1 },
        data: { allowStaffOtherAgendas: previous.allowStaffOtherAgendas },
      });
    }
    await cleanup();
  }
  // owner sin uso explícito en este test
  assert.ok(BUILT_IN_ROLE_PERMISSIONS.owner.includes("rbac.manage"));
});

test("RBAC: casos de uso de dominio exigen permisos específicos y no solo el rol", async () => {
  try {
    const owner = await createUser("owner", "rbac-owner-domain");
    const ownerHeaders = await freshAuthHeaders(owner);
    const mergeActor = await createUser("customer", "rbac-merge-actor");
    const noPermActor = await createUser("customer", "rbac-no-perm");

    const mergeRole = `merge_${randomUUID().slice(0, 6)}`;
    await createCustomRole({
      key: mergeRole,
      name: "Solo fusión",
      permissions: ["customer.merge"],
      actorUserId: owner.id,
    });
    created.roles.push(mergeRole);
    await assignUserRole({
      userId: mergeActor.id,
      roleKey: mergeRole,
      actorUserId: owner.id,
      headers: ownerHeaders,
    });

    const source = await prisma.customer.create({
      data: {
        firstName: "Origen",
        lastName: "Rbac",
      },
      select: { id: true },
    });
    const target = await prisma.customer.create({
      data: {
        firstName: "Destino",
        lastName: "Rbac",
      },
      select: { id: true },
    });
    await prisma.customerContact.createMany({
      data: [
        {
          customerId: source.id,
          type: "phone",
          value: `+3461${Math.floor(1000000 + Math.random() * 8999999)}`,
          isPrimary: true,
        },
        {
          customerId: source.id,
          type: "email",
          value: `origen-rbac-${randomUUID().slice(0, 6)}@example.test`,
          isPrimary: true,
        },
        {
          customerId: target.id,
          type: "phone",
          value: `+3462${Math.floor(1000000 + Math.random() * 8999999)}`,
          isPrimary: true,
        },
        {
          customerId: target.id,
          type: "email",
          value: `destino-rbac-${randomUUID().slice(0, 6)}@example.test`,
          isPrimary: true,
        },
      ],
    });
    created.customers.push(source.id, target.id);

    await assert.rejects(
      mergeCustomers({
        sourceCustomerId: source.id,
        targetCustomerId: target.id,
        actorUserId: noPermActor.id,
        reason: "Sin permiso",
      }),
      (error: unknown) =>
        error instanceof CustomerIdentityError && error.code === "forbidden",
    );
    await assert.rejects(
      linkCustomerManually({
        customerId: source.id,
        rawEmail: "nadie@example.test",
        actorUserId: mergeActor.id,
      }),
      (error: unknown) =>
        error instanceof CustomerIdentityError && error.code === "forbidden",
    );
    const merged = await mergeCustomers({
      sourceCustomerId: source.id,
      targetCustomerId: target.id,
      actorUserId: mergeActor.id,
      reason: "Permiso específico customer.merge",
    });
    assert.equal(merged.targetCustomerId, target.id);
  } finally {
    await cleanup();
  }
});
