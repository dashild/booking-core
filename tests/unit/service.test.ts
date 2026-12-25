import assert from "node:assert/strict";
import test from "node:test";
import { canPerform, resolvePolicy } from "@dashild/core/server";
import { BUILT_IN_ROLE_PERMISSIONS, type BuiltInRole } from "../../src/domain/rbac";
import { policies } from "../../src/dashild/policies";
import { serviceResource } from "../../src/dashild/resources/service";

test("solo el propietario puede escribir servicios y ningún rol puede borrarlos", async () => {
  for (const role of ["owner", "receptionist", "staff"]) {
    const result = await resolvePolicy(serviceResource, policies, {
      id: role,
      roles: [role],
      permissions: [...BUILT_IN_ROLE_PERMISSIONS[role as BuiltInRole]],
    });
    assert.ok(result.ok);
    assert.equal(await canPerform(result.policy, "create"), role === "owner");
    assert.equal(await canPerform(result.policy, "update"), role === "owner");
    assert.equal(await canPerform(result.policy, "delete"), false);
  }

  const guest = await resolvePolicy(serviceResource, policies, {
    id: "customer",
    roles: ["customer"],
    permissions: [...BUILT_IN_ROLE_PERMISSIONS.customer],
  });
  assert.equal(guest.ok, false);
});
