"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import {
  assignUserRole,
  createCustomRole,
  currentUserCan,
  deleteCustomRole,
  isPermissionKey,
  removeUserPermissionException,
  setUserPermissionException,
  updateCustomRolePermissions,
} from "../../domain/rbac";
import { assertSecurityPolicyChangeAllowed } from "../../lib/auth-security";
import { prisma } from "../../lib/prisma";
import { getCurrentUser } from "../../lib/session";

const path = "/dashboard/rbac";

function value(form: FormData, key: string): string {
  const entry = form.get(key);
  if (typeof entry !== "string" || entry.length > 500) throw new Error("invalid");
  return entry.trim();
}

function permissions(form: FormData): string[] {
  const entries = form.getAll("permissions");
  if (entries.length > 200 || entries.some((entry) => typeof entry !== "string" || !isPermissionKey(entry))) {
    throw new Error("invalid");
  }
  return entries as string[];
}

async function perform(form: FormData, operation: string): Promise<void> {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  let result = "error";
  try {
    if (!currentUserCan(user, "rbac.manage")) throw new Error("forbidden");
    const requestHeaders = new Headers(await headers());
    await assertSecurityPolicyChangeAllowed(user, requestHeaders);
    if (value(form, "confirm") !== "yes") throw new Error("invalid");
    const actor = { actorUserId: user.id, headers: requestHeaders };
    if (operation === "create") {
      const name = value(form, "name");
      if (!name || name.length > 80) throw new Error("invalid");
      await createCustomRole({ ...actor, key: `r_${randomUUID().replaceAll("-", "")}`, name, permissions: permissions(form) });
    } else if (operation === "update") {
      await updateCustomRolePermissions({ ...actor, roleKey: value(form, "roleKey"), permissions: permissions(form) });
    } else if (operation === "delete") {
      await deleteCustomRole({ ...actor, roleKey: value(form, "roleKey") });
    } else if (operation === "assign" || operation === "exception") {
      const userId = value(form, "userId");
      // Only staff-linked accounts are offered or accepted by this screen.
      const target = await prisma.user.findFirst({ where: { id: userId, staff: { isNot: null } }, select: { id: true } });
      if (!target) throw new Error("invalid");
      if (operation === "assign") {
        const roleKey = value(form, "roleKey");
        if (roleKey === "customer") throw new Error("invalid");
        await assignUserRole({ ...actor, userId, roleKey });
      } else {
        const permission = value(form, "permission");
        const effect = value(form, "effect");
        if (!isPermissionKey(permission)) throw new Error("invalid");
        if (effect === "inherit") await removeUserPermissionException({ ...actor, userId, permission });
        else if (effect === "allow" || effect === "deny") {
          await setUserPermissionException({ ...actor, userId, permission, effect });
        } else throw new Error("invalid");
      }
    } else throw new Error("invalid");
    result = "saved";
    revalidatePath(path);
  } catch (error) {
    if (error instanceof Error && (error.name === "StepUpRequiredError" || error.name === "MfaEnrollmentRequiredError")) result = "security";
  }
  redirect(`${path}?result=${result}`);
}

export async function createRoleAction(form: FormData) { await perform(form, "create"); }
export async function updateRoleAction(form: FormData) { await perform(form, "update"); }
export async function deleteRoleAction(form: FormData) { await perform(form, "delete"); }
export async function assignRoleAction(form: FormData) { await perform(form, "assign"); }
export async function exceptionAction(form: FormData) { await perform(form, "exception"); }
