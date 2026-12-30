import { randomUUID } from "node:crypto";

import type { CurrentUser } from "@dashild/core";
import type {
  SaveHookContext,
  SaveHookResult,
  WriteHooks,
} from "@dashild/core/server";
import type { Prisma, PrismaClient } from "@prisma/client";

import {
  createInvitationRecord,
  deleteUserInvitations,
} from "../domain/customer-invitations";
import { normalizeOptionalEmail, normalizePhone } from "../domain/phone";
import {
  assertRoleChangeAllowed,
  assertRbacManagersRemain,
  assignUserRoleInTransaction,
  currentUserCan,
  lockRbacMutation,
} from "../domain/rbac";
import {
  AUDIT_EVENT_TYPES,
  auditActorFromUser,
  writeAuditEvent,
} from "../domain/audit";
import {
  sendTeamInvitationMessage,
  teamInvitationUrl,
} from "../lib/account-emails";
import { demoStaffChangeError, isDemoAdminEmail } from "../lib/demo";

const PHONE_ERROR =
  "Introduce un teléfono válido, con prefijo si procede.";

function normalizeContact(
  values: Record<string, unknown>,
  options: { requirePhone: boolean },
) {
  const next: Record<string, unknown> = { ...values };

  if ("email" in values) {
    next.email = normalizeOptionalEmail(values.email);
  }

  const rawPhone = values.phone;
  const hasPhone = typeof rawPhone === "string" && rawPhone.trim() !== "";
  if (hasPhone) {
    const phone = normalizePhone(rawPhone);
    if (!phone) {
      return { ok: false as const, fieldErrors: { phone: [PHONE_ERROR] } };
    }
    next.phone = phone;
  } else if (options.requirePhone) {
    return { ok: false as const, fieldErrors: { phone: [PHONE_ERROR] } };
  }

  return { values: next };
}

async function resolvePanelRole(
  client: PrismaClient,
  value: unknown,
): Promise<{ ok: true; role: string | null } | { ok: false }> {
  if (value === null || value === undefined || value === "" || value === "none") {
    return { ok: true, role: null };
  }
  if (typeof value !== "string") return { ok: false };
  const key = value.trim().toLowerCase();
  if (!key) return { ok: true, role: null };
  if (key === "none") return { ok: true, role: null };
  const role = await client.role.findUnique({
    where: { key },
    select: { key: true },
  });
  if (!role) return { ok: false };
  return { ok: true, role: role.key };
}

function fullName(firstName: unknown, lastName: unknown): string {
  return `${String(firstName ?? "").trim()} ${String(lastName ?? "").trim()}`.trim();
}

async function emailOwnerCount(client: PrismaClient): Promise<number> {
  return client.user.count({ where: { role: "owner" } });
}

async function auditStaffAuthChange(
  tx: Prisma.TransactionClient,
  input: {
    userId: string;
    actor: ReturnType<typeof auditActorFromUser>;
    roleChanged: boolean;
    previousRole: string | null;
    nextRole: string | null;
    emailChanged: boolean;
    sessionCount: number;
    reason: string;
  },
): Promise<void> {
  if (input.roleChanged) {
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.rbacUserRoleChanged,
      entityType: "User",
      entityId: input.userId,
      actor: input.actor,
      reason: input.reason,
      oldValues: { role: input.previousRole },
      newValues: { role: input.nextRole, sessionCount: input.sessionCount },
      customerVisible: false,
    });
  }
  if (input.roleChanged || input.emailChanged) {
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.securitySessionsRevokedAll,
      entityType: "User",
      entityId: input.userId,
      actor: input.actor,
      reason: input.reason,
      newValues: {
        sessionCount: input.sessionCount,
        scope: input.emailChanged ? "staff_email_change" : "staff_role_change",
      },
      customerVisible: false,
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.securityAlert,
      entityType: "User",
      entityId: input.userId,
      actor: input.actor,
      reason: input.reason,
      newValues: {
        ...(input.roleChanged
          ? { role: input.nextRole, previousRole: input.previousRole }
          : {}),
        sessionCount: input.sessionCount,
      },
      customerVisible: false,
    });
  }
}

export async function saveStaffBeforeSave(
  context: SaveHookContext<CurrentUser>,
  options: { headers?: Headers } = {},
): Promise<SaveHookResult> {
  const { db, values, mode, id, user } = context;
  if (
    !currentUserCan(
      user as unknown as { permissions?: readonly string[] },
      "staff.manage",
    )
  ) {
    return { ok: false, message: "No tienes permiso para gestionar el personal." };
  }
  const permissions = user as unknown as { permissions?: readonly string[] };
  const contact = normalizeContact(values, { requirePhone: false });
  if ("fieldErrors" in contact) return contact;
  const next = contact.values;
  const client = db as PrismaClient;
  const headers = options.headers;

  // Field permission: contact data of Staff is only visible/editable with
  // staff.view_contact (UI filtering alone is not a server boundary).
  if (
    ("phone" in values || "email" in values) &&
    !currentUserCan(permissions, "staff.view_contact")
  ) {
    const fieldErrors: Record<string, string[]> = {};
    if ("phone" in values) {
      fieldErrors.phone = ["No tienes permiso para editar el contacto del personal."];
    }
    if ("email" in values) {
      fieldErrors.email = ["No tienes permiso para editar el contacto del personal."];
    }
    return { fieldErrors };
  }

  const manageAccess =
    mode === "create" || Object.prototype.hasOwnProperty.call(values, "panelRole");

  const existing = id
    ? await client.staff.findUnique({
        where: { id },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          email: true,
          panelRole: true,
          user: {
            select: { id: true, email: true, name: true, role: true },
          },
        },
      })
    : null;

  let desiredRole: string | null;
  if (manageAccess) {
    const parsedRole = await resolvePanelRole(client, next.panelRole);
    if (!parsedRole.ok) {
      return { fieldErrors: { panelRole: ["Rol de acceso no válido."] } };
    }
    desiredRole = parsedRole.role;
    next.panelRole = desiredRole;
  } else {
    desiredRole = existing?.panelRole ?? existing?.user?.role ?? null;
  }

  const name = fullName(
    next.firstName ?? existing?.firstName,
    next.lastName ?? existing?.lastName,
  ) || "Equipo";
  const staffEmail =
    (typeof next.email === "string" ? next.email.trim().toLowerCase() : "") ||
    existing?.email?.trim().toLowerCase() ||
    "";
  const existingUser = existing?.user ?? null;

  const demoError = demoStaffChangeError({
    isDemoAdminTarget:
      isDemoAdminEmail(existingUser?.email) || isDemoAdminEmail(staffEmail),
    desiredRole,
    staffEmail,
    active: next.active,
    publiclyBookable: next.publiclyBookable,
  });
  if (demoError) {
    return { fieldErrors: { panelRole: [demoError] } };
  }

  if (!manageAccess) return next;

  if (!desiredRole) {
    if (existingUser) {
      if (existingUser.id === user.id) {
        return {
          fieldErrors: {
            panelRole: ["No puedes quitarte el acceso al panel a ti mismo."],
          },
        };
      }
      if (existingUser.role === "customer") {
        return {
          fieldErrors: {
            email: ["Esa cuenta pertenece a un cliente, no al personal."],
          },
        };
      }
      if (existingUser.role === "owner" && (await emailOwnerCount(client)) <= 1) {
        return {
          fieldErrors: {
            panelRole: ["Debe existir al menos un administrador."],
          },
        };
      }
      const customer = await client.customer.findUnique({
        where: { userId: existingUser.id },
        select: { id: true },
      });
      if (customer) {
        return {
          fieldErrors: {
            panelRole: [
              "La cuenta está vinculada a un cliente; no se puede eliminar desde Personal.",
            ],
          },
        };
      }
      await client.$transaction(async (tx) => {
        await lockRbacMutation(tx);
        const target = await tx.user.findUniqueOrThrow({ where: { id: existingUser.id }, select: { role: true } });
        await assertRoleChangeAllowed(tx, {
          actorUserId: user.id, previousRole: target.role, nextRole: null,
          targetUserId: existingUser.id, headers,
        });
        await deleteUserInvitations(tx, existingUser.id);
        const revoked = await tx.session.deleteMany({
          where: { userId: existingUser.id },
        });
        await tx.user.delete({ where: { id: existingUser.id } });
        await assertRbacManagersRemain(tx);
        const actor = auditActorFromUser(user, { channel: "panel" });
        await writeAuditEvent(tx, {
          eventType: AUDIT_EVENT_TYPES.rbacUserRoleChanged,
          entityType: "User",
          entityId: existingUser.id,
          actor,
          reason: "Acceso al panel retirado desde Personal",
          oldValues: { role: target.role },
          newValues: { role: null, sessionCount: revoked.count },
          customerVisible: false,
        });
        if (revoked.count > 0) {
          await writeAuditEvent(tx, {
            eventType: AUDIT_EVENT_TYPES.securitySessionsRevokedAll,
            entityType: "User",
            entityId: existingUser.id,
            actor,
            reason: "Acceso al panel retirado desde Personal",
            newValues: {
              sessionCount: revoked.count,
              scope: "staff_unassign",
            },
            customerVisible: false,
          });
        }
      });
    }
    next.user = null;
    return next;
  }

  if (!staffEmail) {
    return {
      fieldErrors: {
        email: ["Añade un correo electrónico para dar acceso al panel."],
      },
    };
  }

  if (existingUser) {
    if (existingUser.role === "customer") {
      return {
        fieldErrors: {
          email: ["Ese correo pertenece a una cuenta de cliente."],
        },
      };
    }
    const emailChanged = staffEmail !== existingUser.email.trim().toLowerCase();
    if (emailChanged) {
      const clash = await client.user.findUnique({
        where: { email: staffEmail },
        select: { id: true },
      });
      if (clash && clash.id !== existingUser.id) {
        return {
          fieldErrors: {
            email: ["Ya existe otra cuenta con ese correo electrónico."],
          },
        };
      }
    }
    await client.$transaction(async (tx) => {
      await lockRbacMutation(tx);
      const current = await tx.user.findUniqueOrThrow({
        where: { id: existingUser.id },
        select: { role: true, email: true, name: true },
      });
      const roleChanged = current.role !== desiredRole;
      const currentEmailChanged = staffEmail !== current.email.trim().toLowerCase();
      if (roleChanged) {
        await assignUserRoleInTransaction(tx, {
          userId: existingUser.id,
          roleKey: desiredRole,
          actorUserId: user.id,
          reason: "Rol de acceso al panel actualizado",
          headers,
        });
      } else if (currentEmailChanged || current.role === "owner") {
        await assertRoleChangeAllowed(tx, {
          actorUserId: user.id,
          previousRole: current.role,
          nextRole: desiredRole,
          targetUserId: existingUser.id,
          headers,
        });
      }
      if (currentEmailChanged) {
        await tx.user.update({
          where: { id: existingUser.id },
          data: { name, email: staffEmail },
        });
        const revoked = await tx.session.deleteMany({
          where: { userId: existingUser.id },
        });
        await auditStaffAuthChange(tx, {
          userId: existingUser.id,
          actor: auditActorFromUser(user, { channel: "panel" }),
          roleChanged: false,
          previousRole: current.role,
          nextRole: desiredRole,
          emailChanged: true,
          sessionCount: revoked.count,
          reason: "Correo de acceso al panel actualizado",
        });
      } else if (!roleChanged && name !== current.name) {
        await tx.user.update({
          where: { id: existingUser.id },
          data: { name },
        });
      } else if (roleChanged && name !== current.name) {
        await tx.user.update({
          where: { id: existingUser.id },
          data: { name },
        });
      }
    });
    next.user = existingUser.id;
    return next;
  }

  const found = await client.user.findUnique({
    where: { email: staffEmail },
    select: {
      id: true,
      name: true,
      role: true,
      customer: { select: { id: true } },
      staff: { select: { id: true } },
    },
  });
  if (found) {
    if (found.role === "customer" || found.customer) {
      return {
        fieldErrors: {
          email: ["Ese correo pertenece a una cuenta de cliente."],
        },
      };
    }
    if (found.staff && found.staff.id !== id) {
      return {
        fieldErrors: {
          email: ["Ese correo ya está vinculado a otro miembro del personal."],
        },
      };
    }
    await client.$transaction(async (tx) => {
      await lockRbacMutation(tx);
      const current = await tx.user.findUniqueOrThrow({
        where: { id: found.id },
        select: { role: true, name: true },
      });
      const roleChanged = current.role !== desiredRole;
      if (roleChanged) {
        await assignUserRoleInTransaction(tx, {
          userId: found.id,
          roleKey: desiredRole,
          actorUserId: user.id,
          reason: "Rol de acceso al panel actualizado",
          headers,
        });
      } else {
        await assertRoleChangeAllowed(tx, {
          actorUserId: user.id,
          previousRole: current.role,
          nextRole: desiredRole,
          targetUserId: found.id,
          headers,
        });
      }
      if (current.name !== name) {
        await tx.user.update({
          where: { id: found.id },
          data: { name },
        });
      }
    });
    next.user = found.id;
    return next;
  }

  const newUserId = randomUUID();
  let token = "";
  await client.$transaction(async (tx) => {
    await lockRbacMutation(tx);
    await assertRoleChangeAllowed(tx, {
      actorUserId: user.id, previousRole: null, nextRole: desiredRole,
      targetUserId: null, headers,
    });
    await tx.user.create({
      data: {
        id: newUserId,
        name,
        email: staffEmail,
        emailVerified: false,
        role: desiredRole,
      },
    });
    await assertRbacManagersRemain(tx);
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.rbacUserRoleChanged,
      entityType: "User",
      entityId: newUserId,
      actor: auditActorFromUser(user, { channel: "panel" }),
      reason: "Acceso al panel creado desde Personal",
      oldValues: { role: null },
      newValues: { role: desiredRole, sessionCount: 0 },
      customerVisible: false,
    });
    token = await createInvitationRecord(tx, newUserId);
  });
  next.user = newUserId;
  try {
    await sendTeamInvitationMessage(
      { email: staffEmail, name },
      teamInvitationUrl(token),
      desiredRole,
    );
  } catch (error) {
    console.error("No se pudo enviar la invitación de equipo", {
      userId: newUserId,
      error: error instanceof Error ? error.message : String(error),
    });
  }
  return next;
}

/**
 * Server-only write hooks. They normalize contacts before validation and also
 * cover CSV import, replacing the old hand-written normalization in saveResource.
 */
export const writeHooks: WriteHooks<CurrentUser> = {
  Customer: {
    beforeSave: async ({ values, user }) => {
      const permissions = user as unknown as { permissions?: readonly string[] };
      const fieldErrors: Record<string, string[]> = {};
      // Customer.phone/email ya no existen: los contactos se gestionan en la
      // tabla normalizada CustomerContact (extensión de Contactos del cliente).
      if ("phone" in values) {
        fieldErrors.phone = [
          "El teléfono se gestiona en los contactos del cliente (CustomerContact).",
        ];
      }
      if ("email" in values) {
        fieldErrors.email = [
          "El correo se gestiona en los contactos del cliente (CustomerContact).",
        ];
      }
      if (
        "internalNotes" in values &&
        !currentUserCan(permissions, "customer.edit_notes")
      ) {
        fieldErrors.internalNotes = ["No tienes permiso para editar las notas internas."];
      }
      if (Object.keys(fieldErrors).length > 0) return { fieldErrors };
      return values;
    },
  },
  Staff: {
    beforeSave: async (context) => saveStaffBeforeSave(context),
  },
};
