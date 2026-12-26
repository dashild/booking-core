import type { ActionHandler, CurrentUser } from "@dashild/core";
import type { PrismaClient } from "@prisma/client";

import {
  AUDIT_EVENT_TYPES,
  auditActorFromUser,
  writeAuditEvent,
} from "../../domain/audit";
import {
  createInvitationRecord,
  deleteUserInvitations,
} from "../../domain/customer-invitations";
import {
  sendTeamInvitationMessage,
  teamInvitationUrl,
} from "../../lib/account-emails";

const resendStaffInvite: ActionHandler<CurrentUser> = async ({ db, id, user }) => {
  if (!id) return { ok: false, message: "Miembro del personal no válido." };
  const client = db as PrismaClient;
  const staff = await client.staff.findUnique({
    where: { id },
    select: {
      id: true,
      email: true,
      user: {
        select: {
          id: true,
          email: true,
          name: true,
          role: true,
          emailVerified: true,
        },
      },
    },
  });
  if (!staff) return { ok: false, message: "Miembro del personal no encontrado." };
  if (!staff.user) {
    return {
      ok: false,
      message: "Asigna primero un rol de acceso al panel a este miembro del personal.",
    };
  }
  if (staff.user.emailVerified) {
    return { ok: false, message: "La cuenta ya está activada. Puede iniciar sesión." };
  }
  const email = staff.user.email || staff.email || "";
  if (!email) {
    return { ok: false, message: "Añade un correo electrónico antes de enviar la invitación." };
  }
  try {
    const token = await client.$transaction(async (tx) => {
      await deleteUserInvitations(tx, staff.user!.id);
      return createInvitationRecord(tx, staff.user!.id);
    });
    await sendTeamInvitationMessage(
      { email, name: staff.user.name },
      teamInvitationUrl(token),
      staff.user.role,
    );
    await writeAuditEvent(client, {
      eventType: AUDIT_EVENT_TYPES.staffInvitationSent,
      entityType: "Staff",
      entityId: staff.id,
      actor: auditActorFromUser(user, { channel: "panel" }),
      reason: "Invitación de acceso al panel reenviada",
      newValues: { method: "invitation", status: "pending" },
      customerVisible: false,
    });
    return { ok: true, message: `Invitación enviada a ${email}.` };
  } catch (error) {
    console.error("No se pudo reenviar la invitación de equipo", {
      staffId: staff.id,
      error: error instanceof Error ? error.message : String(error),
    });
    return {
      ok: false,
      message: "No se pudo enviar la invitación. Revisa la configuración de Resend.",
    };
  }
};

export const staffActions: Record<string, ActionHandler<CurrentUser>> = {
  resendStaffInvite,
};
