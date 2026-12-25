import { randomUUID } from "node:crypto";

import type { CurrentUser } from "@dashild/core";
import type { WriteHooks } from "@dashild/core/server";
import type { PrismaClient } from "@prisma/client";

import {
  createInvitationRecord,
  deleteUserInvitations,
} from "../domain/customer-invitations";
import {
  normalizeOptionalEmail,
  normalizePhone,
} from "../domain/phone";
import { currentUserCan } from "../domain/rbac";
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

/**
 * Server-only write hooks. They normalize contacts before validation and also
 * cover CSV import, replacing the old hand-written normalization in saveResource.
 */
export const writeHooks: WriteHooks<CurrentUser> = {
  Customer: {
    beforeSave: async ({ values, mode, user }) => {
      const permissions = user as unknown as { permissions?: readonly string[] };
      const fieldErrors: Record<string, string[]> = {};
      if ("email" in values && !currentUserCan(permissions, "customer.edit_contact")) {
        fieldErrors.email = ["No tienes permiso para editar el contacto del cliente."];
      }
      if ("phone" in values && !currentUserCan(permissions, "customer.edit_contact")) {
        fieldErrors.phone = ["No tienes permiso para editar el contacto del cliente."];
      }
      if (
        "internalNotes" in values &&
        !currentUserCan(permissions, "customer.edit_notes")
      ) {
        fieldErrors.internalNotes = ["No tienes permiso para editar las notas internas."];
      }
      if (Object.keys(fieldErrors).length > 0) return { fieldErrors };
      // DSH-A: en edición el payload es un patch; el teléfono solo se exige al
      // crear o cuando se envía explícitamente.
      return normalizeContact(values, { requirePhone: mode === "create" });
    },
  },
  Staff: {
    beforeSave: async ({ db, values, mode, id, user }) => {
      if (
        !currentUserCan(
          user as unknown as { permissions?: readonly string[] },
          "staff.manage",
        )
      ) {
        return { ok: false, message: "No tienes permiso para gestionar el personal." };
      }
      const contact = normalizeContact(values, { requirePhone: false });
      if ("fieldErrors" in contact) return contact;
      const next = contact.values;
      const client = db as PrismaClient;

      const manageAccess =
        mode === "create" || Object.prototype.hasOwnProperty.call(values, "panelRole");
      if (!manageAccess) return next;

      const existing = id
        ? await client.staff.findUnique({
            where: { id },
            select: {
              id: true,
              firstName: true,
              lastName: true,
              email: true,
              user: {
                select: { id: true, email: true, name: true, role: true },
              },
            },
          })
        : null;

      const parsedRole = await resolvePanelRole(client, next.panelRole);
      if (!parsedRole.ok) {
        return { fieldErrors: { panelRole: ["Rol de acceso no válido."] } };
      }
      const desiredRole = parsedRole.role;
      next.panelRole = desiredRole;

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
        isDemoAdminTarget: isDemoAdminEmail(existingUser?.email),
        desiredRole,
        staffEmail,
        active: next.active,
        publiclyBookable: next.publiclyBookable,
      });
      if (demoError) {
        return { fieldErrors: { panelRole: [demoError] } };
      }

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
            await deleteUserInvitations(tx, existingUser.id);
            await tx.session.deleteMany({ where: { userId: existingUser.id } });
            await tx.user.delete({ where: { id: existingUser.id } });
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
        if (
          existingUser.role === "owner" &&
          desiredRole !== "owner" &&
          (await emailOwnerCount(client)) <= 1
        ) {
          return {
            fieldErrors: {
              panelRole: ["Debe existir al menos un administrador."],
            },
          };
        }
        if (staffEmail !== existingUser.email.trim().toLowerCase()) {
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
        await client.user.update({
          where: { id: existingUser.id },
          data: {
            role: desiredRole,
            name,
            ...(staffEmail !== existingUser.email.trim().toLowerCase()
              ? { email: staffEmail }
              : {}),
          },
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
        if (
          found.role === "owner" &&
          desiredRole !== "owner" &&
          (await emailOwnerCount(client)) <= 1
        ) {
          return {
            fieldErrors: {
              panelRole: ["Debe existir al menos un administrador."],
            },
          };
        }
        await client.user.update({
          where: { id: found.id },
          data: { role: desiredRole, name },
        });
        next.user = found.id;
        return next;
      }

      const newUserId = randomUUID();
      let token = "";
      await client.$transaction(async (tx) => {
        await tx.user.create({
          data: {
            id: newUserId,
            name,
            email: staffEmail,
            emailVerified: false,
            role: desiredRole,
          },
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
    },
  },
};
