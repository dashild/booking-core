import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { canPerform, canRunAction, resolvePolicy } from "@dashild/core/server";

import { prisma } from "../../src/lib/prisma";
import {
  BUILT_IN_ROLE_PERMISSIONS,
  assignUserRole,
  assertRbacManagersRemain,
  createCustomRole,
  deleteCustomRole,
  loadAuthorization,
  lockRbacMutation,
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
import { startMfaTotpSetup, verifyMfaTotpSetup } from "../../src/lib/auth-security";
import { currentTotpForUser } from "../../src/lib/recovery-codes";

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
      headers: ownerHeaders,
    });
    created.roles.push(roleKey);
    await assert.rejects(
      createCustomRole({
        key: roleKey,
        name: "Duplicado",
        permissions: ["panel.access"],
        actorUserId: owner.id,
        headers: ownerHeaders,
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
      headers: ownerHeaders,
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
      headers: ownerHeaders,
    });
    const withDeny = await loadAuthorization(prisma, target.id);
    assert.equal(withDeny.permissions.includes("customer.view_contact"), false);
    assert.ok(withDeny.permissions.includes("customer.view_notes"));

    // Actualizar el rol añade/quita permisos sin tocar excepciones.
    await updateCustomRolePermissions({
      roleKey,
      permissions: ["panel.access", "customer.view", "booking.view"],
      actorUserId: owner.id,
      headers: ownerHeaders,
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
        headers: ownerHeaders,
      }),
      /roles integrados/,
    );
    await assert.rejects(
      deleteCustomRole({ roleKey: "owner", actorUserId: owner.id, headers: ownerHeaders }),
      /roles integrados/,
    );
    // Rol en uso no se elimina.
    await assert.rejects(
      deleteCustomRole({ roleKey, actorUserId: owner.id, headers: ownerHeaders }),
      /usuarios asignados/,
    );
    await removeUserPermissionException({
      userId: target.id,
      permission: "customer.view_notes",
      actorUserId: owner.id,
      headers: ownerHeaders,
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
    await deleteCustomRole({ roleKey, actorUserId: owner.id, headers: ownerHeaders });
    created.roles = created.roles.filter((key) => key !== roleKey);
  } finally {
    await cleanup();
  }
});

test("RBAC: el step-up pertenece al actor y no autoriza autoelevación", async () => {
  try {
    const owner = await createUser("owner", "rbac-owner-session");
    const otherOwner = await createUser("owner", "rbac-other-session");
    const ownerHeaders = await freshAuthHeaders(owner);
    const otherHeaders = await freshAuthHeaders(otherOwner);
    const crossedRoleKey = `session_${randomUUID().slice(0, 6)}`;
    await assert.rejects(createCustomRole({
      key: crossedRoleKey,
      name: "Sesión ajena", permissions: [], actorUserId: owner.id, headers: otherHeaders,
    }), /sesión no corresponde al actor/i);
    assert.equal(await prisma.role.findUnique({ where: { key: crossedRoleKey } }), null);
    await assert.rejects(setUserPermissionException({
      userId: owner.id, permission: "rbac.manage", effect: "deny",
      actorUserId: owner.id, headers: ownerHeaders,
    }).then(async () => {
      // La sesión se revoca al aplicar una excepción: se obtiene otra legítima.
      const newHeaders = await freshAuthHeaders(owner);
      await removeUserPermissionException({
        userId: owner.id, permission: "rbac.manage", actorUserId: owner.id, headers: newHeaders,
      });
    }), /permiso/i);
  } finally {
    await cleanup();
  }
});

test("RBAC: cambios concurrentes de owner se serializan y el perdedor no modifica ni audita", async () => {
  try {
    const first = await createUser("owner", "rbac-race-first");
    const second = await createUser("owner", "rbac-race-second");
    const firstHeaders = await freshAuthHeaders(first);
    const secondHeaders = await freshAuthHeaders(second);
    let start!: () => void;
    const barrier = new Promise<void>((resolve) => { start = resolve; });
    const attempt = async (actor: typeof first, target: typeof first, headers: Headers) => {
      await barrier;
      return assignUserRole({ userId: target.id, roleKey: "staff", actorUserId: actor.id, headers });
    };
    const operations = [
      attempt(first, second, firstHeaders),
      attempt(second, first, secondHeaders),
    ];
    start();
    const results = await Promise.allSettled(operations);
    assert.equal(results.filter((entry) => entry.status === "fulfilled").length, 1);
    const rejected = results.find((entry) => entry.status === "rejected");
    assert.ok(rejected && rejected.status === "rejected");
    assert.match(String(rejected.reason), /permiso|sesión/i);
    const users = await prisma.user.findMany({
      where: { id: { in: [first.id, second.id] } },
      select: { role: true },
    });
    assert.deepEqual(users.map((entry) => entry.role).sort(), ["owner", "staff"]);
    assert.equal(await prisma.auditEvent.count({
      where: { eventType: "rbac.user_role_changed", entityId: { in: [first.id, second.id] } },
    }), 1);
  } finally {
    await cleanup();
  }
});

test("RBAC: último gestor y último owner provocan rollback en PostgreSQL aislado", async () => {
  const [{ database }] = await prisma.$queryRaw<Array<{ database: string }>>`SELECT current_database() AS database`;
  // El harness crea clones efímeros por worker. Nunca alterar usuarios de la base fija.
  assert.match(database, /^booking_core_testing_it_[a-zA-Z0-9_]+$/);
  try {
    const owner = await createUser("owner", "rbac-last-owner");
    await freshAuthHeaders(owner);
    const manager = await createUser("customer", "rbac-last-manager");
    const rollback = new Error("rollback deliberado");
    await assert.rejects(prisma.$transaction(async (tx) => {
      await lockRbacMutation(tx);
      // Estos cambios solo son visibles en la transacción y se revierten incluso al fallar.
      await tx.user.updateMany({ where: { id: { not: owner.id } }, data: { role: "customer" } });
      await tx.userPermission.deleteMany({ where: { permission: "rbac.manage" } });
      await tx.userPermission.create({
        data: { userId: owner.id, permission: "rbac.manage", effect: "deny" },
      });
      await assert.rejects(assertRbacManagersRemain(tx), /al menos un usuario/);
      await tx.userPermission.deleteMany({ where: { userId: owner.id, permission: "rbac.manage" } });
      await tx.userPermission.create({
        data: { userId: manager.id, permission: "rbac.manage", effect: "allow" },
      });
      await tx.user.update({ where: { id: owner.id }, data: { role: "customer" } });
      await assert.rejects(assertRbacManagersRemain(tx), /al menos un administrador/);
      throw rollback;
    }), (error: unknown) => error === rollback);
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: owner.id } })).role, "owner");
    assert.equal(await prisma.userPermission.count({
      where: { userId: { in: [owner.id, manager.id] }, permission: "rbac.manage" },
    }), 0);
  } finally {
    await cleanup();
  }
});

test("RBAC: el mismo owner debe estar verificado, con credencial, permisos efectivos y MFA cuando se exige", async () => {
  const [{ database }] = await prisma.$queryRaw<Array<{ database: string }>>`SELECT current_database() AS database`;
  assert.match(database, /^booking_core_testing_it_[a-zA-Z0-9_]+$/);
  try {
    const owner = await createUser("owner", "rbac-operational-owner");
    const other = await createUser("owner", "rbac-operational-other");
    const ownerHeaders = await freshAuthHeaders(owner);
    await freshAuthHeaders(other);
    const enrollment = await startMfaTotpSetup({ headers: ownerHeaders, password: "Clave-Segura-2026!" });
    assert.equal(enrollment.ok, true);
    const code = await currentTotpForUser(owner.id);
    assert.equal((await verifyMfaTotpSetup({ headers: ownerHeaders, code: code.totp })).ok, true);
    const rollback = new Error("rollback deliberado");
    await assert.rejects(prisma.$transaction(async (tx) => {
      await lockRbacMutation(tx);
      await tx.user.updateMany({
        where: { id: { notIn: [owner.id, other.id] } },
        data: { role: "customer" },
      });
      await tx.userPermission.deleteMany({ where: { userId: { in: [owner.id, other.id] } } });
      await tx.businessSettings.upsert({
        where: { id: 1 },
        create: { id: 1, name: "RBAC test", requireMfa: false },
        update: { requireMfa: false },
      });
      // Repartir permisos entre usuarios no puede satisfacer el requisito.
      await tx.userPermission.createMany({ data: [
        { userId: owner.id, permission: "rbac.manage", effect: "deny" },
        { userId: other.id, permission: "panel.access", effect: "deny" },
      ] });
      await assert.rejects(assertRbacManagersRemain(tx), /propietario verificado/);
      await tx.userPermission.delete({ where: { userId_permission: { userId: owner.id, permission: "rbac.manage" } } });
      await assertRbacManagersRemain(tx);
      await tx.user.update({ where: { id: owner.id }, data: { emailVerified: false } });
      await assert.rejects(assertRbacManagersRemain(tx), /propietario verificado/);
      await tx.user.update({ where: { id: owner.id }, data: { emailVerified: true } });
      const credential = await tx.account.findFirstOrThrow({
        where: { userId: owner.id, providerId: "credential" },
        select: { id: true, password: true },
      });
      assert.ok(credential.password);
      await tx.account.update({ where: { id: credential.id }, data: { password: "" } });
      await assert.rejects(assertRbacManagersRemain(tx), /propietario verificado/);
      await tx.account.update({ where: { id: credential.id }, data: { password: credential.password } });
      await tx.businessSettings.update({ where: { id: 1 }, data: { requireMfa: true } });
      await assertRbacManagersRemain(tx);
      await tx.twoFactor.updateMany({ where: { userId: owner.id }, data: { verified: false } });
      await assert.rejects(assertRbacManagersRemain(tx), /propietario verificado/);
      throw rollback;
    }), (error: unknown) => error === rollback);
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { id: owner.id } })).emailVerified, true);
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
    const ownerHeaders = await freshAuthHeaders(owner);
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
      headers: ownerHeaders,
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
      headers: ownerHeaders,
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
