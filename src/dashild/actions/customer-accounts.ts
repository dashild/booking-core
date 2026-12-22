import type { ActionHandler, CurrentUser } from "@dashild/core";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";

import {
  CustomerAccountError,
  inviteCustomerAccount,
  linkCustomerAccount,
  resendCustomerInvitation,
  unlinkCustomerAccount,
} from "../../domain/customer-invitations";
import {
  customerInvitationUrl,
  sendCustomerInvitationMessage,
  sendCustomerVerificationEmail,
} from "../../lib/account-emails";

function clientFrom(db: unknown): PrismaClient {
  return db as PrismaClient;
}

function errorMessage(error: unknown): string {
  if (error instanceof CustomerAccountError) return error.message;
  console.error("Error en acción de cuenta de cliente", {
    error: error instanceof Error ? error.message : String(error),
  });
  return "No se pudo completar la acción. Inténtalo de nuevo.";
}

const linkSchema = z.object({
  email: z.string().trim().toLowerCase().email("Introduce un correo válido.").max(254),
});

export const customerAccountActions: Record<string, ActionHandler<CurrentUser>> = {
  inviteCustomer: async ({ db, id }) => {
    if (!id) return { ok: false, message: "Cliente no válido." };
    try {
      const result = await inviteCustomerAccount(clientFrom(db), id);
      try {
        await sendCustomerInvitationMessage(
          { email: result.email, name: result.name },
          customerInvitationUrl(result.token),
        );
      } catch (error) {
        console.error("No se pudo enviar la invitación de cliente", {
          userId: result.userId,
          error: error instanceof Error ? error.message : String(error),
        });
        return {
          ok: true,
          message:
            "Acceso creado, pero no se pudo enviar la invitación. Revisa Resend y usa «Reenviar invitación».",
        };
      }
      return { ok: true, message: `Invitación enviada a ${result.email}.` };
    } catch (error) {
      return { ok: false, message: errorMessage(error) };
    }
  },

  resendCustomerInvite: async ({ db, id }) => {
    if (!id) return { ok: false, message: "Cliente no válido." };
    try {
      const result = await resendCustomerInvitation(clientFrom(db), id);
      try {
        if (result.mode === "invitation") {
          await sendCustomerInvitationMessage(
            result.user,
            customerInvitationUrl(result.token),
          );
          return { ok: true, message: `Invitación reenviada a ${result.user.email}.` };
        }
        await sendCustomerVerificationEmail({
          email: result.user.email,
          userId: result.user.id,
          name: result.user.name,
        });
        return {
          ok: true,
          message: `Correo de verificación reenviado a ${result.user.email}.`,
        };
      } catch (error) {
        console.error("No se pudo reenviar la invitación de cliente", {
          userId: result.user.id,
          error: error instanceof Error ? error.message : String(error),
        });
        return {
          ok: false,
          message: "No se pudo enviar el correo. Revisa la configuración de Resend.",
        };
      }
    } catch (error) {
      return { ok: false, message: errorMessage(error) };
    }
  },

  linkCustomerAccount: async ({ db, id, values }) => {
    if (!id) return { ok: false, message: "Cliente no válido." };
    const parsed = linkSchema.safeParse(values ?? {});
    if (!parsed.success) {
      return {
        ok: false,
        message: parsed.error.issues[0]?.message ?? "Introduce un correo válido.",
      };
    }
    try {
      const result = await linkCustomerAccount(clientFrom(db), id, parsed.data.email);
      return {
        ok: true,
        message: result.verified
          ? `Cuenta verificada vinculada: ${result.email}.`
          : `Cuenta vinculada: ${result.email}. Aún debe verificar su correo.`,
      };
    } catch (error) {
      return { ok: false, message: errorMessage(error) };
    }
  },

  unlinkCustomerAccount: async ({ db, id }) => {
    if (!id) return { ok: false, message: "Cliente no válido." };
    try {
      const result = await unlinkCustomerAccount(clientFrom(db), id);
      return {
        ok: true,
        message: result.removedPendingUser
          ? "Invitación pendiente eliminada y cuenta desvinculada."
          : `Cuenta${result.email ? ` ${result.email}` : ""} desvinculada del cliente.`,
      };
    } catch (error) {
      return { ok: false, message: errorMessage(error) };
    }
  },
};
