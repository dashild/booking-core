import type { ActionHandler, CurrentUser } from "@dashild/core";
import type { PrismaClient } from "@prisma/client";
import { z } from "zod";

import {
  CustomerAccountError,
  inviteCustomerAccount,
  resendCustomerInvitation,
  unlinkCustomerAccount,
} from "../../domain/customer-invitations";
import {
  ACCOUNT_MERGE_CONFIRMATION_TTL_MS,
  CustomerIdentityError,
  linkCustomerManually,
  listPendingCustomerClaims,
  mergeCustomers,
  requestAccountMergeConfirmations,
  reviewCustomerClaim,
} from "../../domain/customer-identity";
import {
  customerInvitationUrl,
  sendAccountMergeConfirmationEmail,
  sendCustomerInvitationMessage,
  sendCustomerVerificationEmail,
} from "../../lib/account-emails";

import {
  CustomerBlockError,
  blockCustomerOnline,
  detectCustomerDuplicates,
  getPrimaryCustomerEmail,
  getPrimaryCustomerPhone,
  unblockCustomerOnline,
} from "../../domain/customer-contacts";
import { currentUserCan, PermissionDeniedError } from "../../domain/rbac";
import { StepUpRequiredError } from "../../domain/auth-security";
import { localTimeToInstant } from "../../domain/availability";
import { nextLocalDate } from "../../domain/bookings";
import { Temporal } from "@js-temporal/polyfill";
import { assertPanelActionSecurity } from "../../lib/auth-security";
import { prisma } from "../../lib/prisma";

function clientFrom(db: unknown): PrismaClient {
  return db as PrismaClient;
}

async function stepUpActionError(
  user: CurrentUser,
): Promise<{ ok: false; message: string } | null> {
  try {
    await assertPanelActionSecurity(user);
    return null;
  } catch (error) {
    if (error instanceof StepUpRequiredError) {
      return { ok: false, message: error.message };
    }
    if (error instanceof Error && "code" in error && error.code === "MFA_ENROLLMENT_REQUIRED") {
      return { ok: false, message: error.message };
    }
    console.error("No se pudo comprobar la reautenticación de la sesión", {
      error: error instanceof Error ? error.message : String(error),
    });
    return {
      ok: false,
      message:
        "No se pudo verificar tu sesión. Vuelve a iniciar sesión o confirma tu identidad para continuar.",
    };
  }
}

function errorMessage(error: unknown): string {
  if (error instanceof CustomerAccountError) return error.message;
  if (error instanceof CustomerIdentityError) return error.message;
  if (error instanceof PermissionDeniedError) return error.message;
  console.error("Error en acción de cuenta de cliente", {
    error: error instanceof Error ? error.message : String(error),
  });
  return "No se pudo completar la acción. Inténtalo de nuevo.";
}

const linkSchema = z.object({
  email: z.string().trim().toLowerCase().email("Introduce un correo válido.").max(254),
});

const mergeSchema = z.object({
  targetCustomerId: z
    .string()
    .trim()
    .min(1, "Indica el identificador de la ficha destino.")
    .max(64, "El identificador de la ficha destino no es válido."),
  reason: z
    .string()
    .trim()
    .min(1, "Indica un motivo para la fusión.")
    .max(500, "El motivo no puede superar los 500 caracteres."),
});

const reviewClaimSchema = z.object({
  verificationId: z.string().trim().min(1, "Indica la verificación a revisar.").max(64),
  note: z.string().trim().max(500).optional().default(""),
});

const blockSchema = z.object({
  reason: z
    .string()
    .trim()
    .min(1, "Indica un motivo para bloquear las reservas online.")
    .max(500, "El motivo no puede superar los 500 caracteres."),
  until: z
    .string()
    .trim()
    .optional()
    .default("")
    .refine(
      (value) => value === "" || /^\d{4}-\d{2}-\d{2}$/.test(value),
      "La fecha de fin no es válida.",
    ),
});

function blockErrorMessage(error: unknown): string {
  if (error instanceof CustomerBlockError) return error.message;
  if (error instanceof PermissionDeniedError) return error.message;
  console.error("Error en acción de bloqueo de cliente", {
    error: error instanceof Error ? error.message : String(error),
  });
  return "No se pudo completar la acción. Inténtalo de nuevo.";
}

const duplicateSchema = z.object({
  phone: z.string().trim().max(32).optional().default(""),
  email: z.string().trim().max(254).optional().default(""),
});

export const customerAccountActions: Record<string, ActionHandler<CurrentUser>> = {
  inviteCustomer: async ({ db, id, user }) => {
    if (!id) return { ok: false, message: "Cliente no válido." };
    const stepUp = await stepUpActionError(user);
    if (stepUp) return stepUp;
    try {
      const result = await inviteCustomerAccount(clientFrom(db), id, user.id);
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

  resendCustomerInvite: async ({ db, id, user }) => {
    if (!id) return { ok: false, message: "Cliente no válido." };
    const stepUp = await stepUpActionError(user);
    if (stepUp) return stepUp;
    try {
      const result = await resendCustomerInvitation(clientFrom(db), id, user.id);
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

  linkCustomerAccount: async ({ id, values, user }) => {
    if (!id) return { ok: false, message: "Cliente no válido." };
    const parsed = linkSchema.safeParse(values ?? {});
    if (!parsed.success) {
      return {
        ok: false,
        message: parsed.error.issues[0]?.message ?? "Introduce un correo válido.",
      };
    }
    const stepUp = await stepUpActionError(user);
    if (stepUp) return stepUp;
    try {
      const result = await linkCustomerManually({
        customerId: id,
        rawEmail: parsed.data.email,
        actorUserId: user.id,
      });
      return {
        ok: true,
        message: `Cuenta verificada vinculada: ${result.email}.`,
      };
    } catch (error) {
      return { ok: false, message: errorMessage(error) };
    }
  },

  unlinkCustomerAccount: async ({ db, id, user }) => {
    if (!id) return { ok: false, message: "Cliente no válido." };
    const stepUp = await stepUpActionError(user);
    if (stepUp) return stepUp;
    try {
      const result = await unlinkCustomerAccount(clientFrom(db), id, user.id);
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

  mergeCustomers: async ({ id, values, user }) => {
    if (!id) return { ok: false, message: "Cliente no válido." };
    const parsed = mergeSchema.safeParse(values ?? {});
    if (!parsed.success) {
      return {
        ok: false,
        message: parsed.error.issues[0]?.message ?? "Revisa los datos de la fusión.",
      };
    }
    const stepUp = await stepUpActionError(user);
    if (stepUp) return stepUp;
    try {
      const summary = await mergeCustomers({
        sourceCustomerId: id,
        targetCustomerId: parsed.data.targetCustomerId,
        actorUserId: user.id,
        reason: parsed.data.reason,
      });
      return {
        ok: true,
        message: `Fichas fusionadas: ${summary.movedBookings} reservas, ${summary.movedContacts} contactos, ${summary.movedSeries} series, ${summary.movedEnrollments} inscripciones, ${summary.movedWaitlistEntries} entradas de lista de espera y ${summary.movedHolds} retenciones movidas a la ficha destino.`,
      };
    } catch (error) {
      return { ok: false, message: errorMessage(error) };
    }
  },

  requestMergeConfirmations: async ({ id, values, user }) => {
    if (!id) return { ok: false, message: "Cliente no válido." };
    const parsed = mergeSchema.safeParse(values ?? {});
    if (!parsed.success) {
      return {
        ok: false,
        message: parsed.error.issues[0]?.message ?? "Revisa los datos de la fusión.",
      };
    }
    const stepUp = await stepUpActionError(user);
    if (stepUp) return stepUp;
    try {
      const confirmations = await requestAccountMergeConfirmations({
        sourceCustomerId: id,
        targetCustomerId: parsed.data.targetCustomerId,
        actorUserId: user.id,
      });
      const expiresMinutes = Math.round(
        ACCOUNT_MERGE_CONFIRMATION_TTL_MS / 60_000,
      );
      await Promise.all(
        confirmations.map((confirmation) =>
          sendAccountMergeConfirmationEmail({
            email: confirmation.email,
            code: confirmation.code,
            verificationId: confirmation.verificationId,
            expiresMinutes,
          }),
        ),
      );
      return {
        ok: true,
        message:
          "Se han enviado códigos de confirmación a ambos titulares. La fusión podrá ejecutarse cuando ambos los validen.",
      };
    } catch (error) {
      return { ok: false, message: errorMessage(error) };
    }
  },

  reviewCustomerClaim: async ({ values, user }) => {
    const parsed = reviewClaimSchema.safeParse(values ?? {});
    if (!parsed.success) {
      return {
        ok: false,
        message: parsed.error.issues[0]?.message ?? "Revisa la solicitud.",
      };
    }
    const stepUp = await stepUpActionError(user);
    if (stepUp) return stepUp;
    try {
      const result = await reviewCustomerClaim({
        verificationId: parsed.data.verificationId,
        reviewerUserId: user.id,
        approve: true,
        note: parsed.data.note || null,
      });
      return {
        ok: true,
        message:
          result.status === "verified"
            ? "Reclamación aprobada y ficha vinculada."
            : "Reclamación rechazada.",
      };
    } catch (error) {
      return { ok: false, message: errorMessage(error) };
    }
  },

  rejectCustomerClaim: async ({ values, user }) => {
    const parsed = reviewClaimSchema.safeParse(values ?? {});
    if (!parsed.success) {
      return {
        ok: false,
        message: parsed.error.issues[0]?.message ?? "Revisa la solicitud.",
      };
    }
    const stepUp = await stepUpActionError(user);
    if (stepUp) return stepUp;
    try {
      await reviewCustomerClaim({
        verificationId: parsed.data.verificationId,
        reviewerUserId: user.id,
        approve: false,
        note: parsed.data.note || null,
      });
      return { ok: true, message: "Reclamación rechazada." };
    } catch (error) {
      return { ok: false, message: errorMessage(error) };
    }
  },

  listCustomerClaims: async ({ user }) => {
    if (!currentUserCan(user, "customer.review_claim")) {
      return {
        ok: false,
        message: "No tienes permiso para revisar reclamaciones.",
      };
    }
    try {
      const pending = await listPendingCustomerClaims();
      if (pending.length === 0) {
        return {
          ok: true,
          message: "No hay reclamaciones pendientes de revisión.",
        };
      }
      const lines = pending.map(
        (claim) =>
          `${claim.verificationId} · ficha ${claim.customerId} · ${claim.purpose} · caduca ${claim.expiresAt.toISOString()}`,
      );
      return {
        ok: true,
        message: `Reclamaciones pendientes (${pending.length}): ${lines.join(" | ")}`,
      };
    } catch (error) {
      return { ok: false, message: errorMessage(error) };
    }
  },

  findCustomerDuplicates: async ({ db, id, values, user }) => {
    if (!currentUserCan(user, "customer.view")) {
      return {
        ok: false,
        message: "No tienes permiso para consultar clientes.",
      };
    }
    const parsed = duplicateSchema.safeParse(values ?? {});
    if (!parsed.success) {
      return {
        ok: false,
        message: parsed.error.issues[0]?.message ?? "Revisa los datos de búsqueda.",
      };
    }
    let phone = parsed.data.phone || null;
    let email = parsed.data.email || null;
    if (!phone && !email && id) {
      const client = db ? clientFrom(db) : prisma;
      const customer = await client.customer.findUnique({
        where: { id },
        select: {
          contacts: {
            where: { isPrimary: true },
            select: { type: true, value: true, isPrimary: true },
          },
        },
      });
      phone = getPrimaryCustomerPhone(customer?.contacts);
      email = getPrimaryCustomerEmail(customer?.contacts);
    }
    if (!phone && !email) {
      return {
        ok: false,
        message: "Indica un teléfono o un correo para buscar posibles duplicados.",
      };
    }
    try {
      const duplicates = await detectCustomerDuplicates({
        phone,
        email,
        excludeCustomerId: id,
      });
      if (duplicates.length === 0) {
        return {
          ok: true,
          message: "No se encontraron posibles fichas duplicadas.",
        };
      }
      const lines = duplicates.map(
        (entry) =>
          `${entry.customerId} (${entry.reasons.join(", ")})`,
      );
      return {
        ok: true,
        message: `Posibles duplicados sin fusionar (${duplicates.length}): ${lines.join(" | ")}. Revisa las fichas y usa la fusión manual si procede.`,
      };
    } catch (error) {
      return { ok: false, message: errorMessage(error) };
    }
  },

  blockCustomerOnline: async ({ id, values, user }) => {
    if (!currentUserCan(user, "customer.block_online")) {
      return { ok: false, message: "No tienes permiso para bloquear reservas online." };
    }
    if (!id) return { ok: false, message: "Cliente no válido." };
    const parsed = blockSchema.safeParse(values ?? {});
    if (!parsed.success) {
      return {
        ok: false,
        message: parsed.error.issues[0]?.message ?? "Revisa los datos del bloqueo.",
      };
    }
    let until: Date | null = null;
    if (parsed.data.until) {
      try {
        Temporal.PlainDate.from(parsed.data.until);
        const settings = await prisma.businessSettings.findUnique({
          where: { id: 1 },
          select: { timezone: true },
        });
        const timezone = settings?.timezone ?? "Europe/Madrid";
        until = localTimeToInstant(
          nextLocalDate(parsed.data.until),
          0,
          timezone,
        );
      } catch {
        return { ok: false, message: "La fecha de fin no es válida." };
      }
    }
    const stepUp = await stepUpActionError(user);
    if (stepUp) return stepUp;
    try {
      await blockCustomerOnline({
        customerId: id,
        reason: parsed.data.reason,
        until,
        actorUserId: user.id,
      });
      return {
        ok: true,
        message: until
          ? `Reservas online bloqueadas hasta el ${parsed.data.until} (incluido).`
          : "Reservas online bloqueadas. El historial y el acceso web se conservan.",
      };
    } catch (error) {
      return { ok: false, message: blockErrorMessage(error) };
    }
  },

  unblockCustomerOnline: async ({ id, values, user }) => {
    if (!currentUserCan(user, "customer.block_online")) {
      return { ok: false, message: "No tienes permiso para desbloquear reservas online." };
    }
    if (!id) return { ok: false, message: "Cliente no válido." };
    const reason =
      typeof values?.reason === "string" ? values.reason.trim().slice(0, 500) : "";
    const stepUp = await stepUpActionError(user);
    if (stepUp) return stepUp;
    try {
      await unblockCustomerOnline({
        customerId: id,
        reason: reason || null,
        actorUserId: user.id,
      });
      return { ok: true, message: "Reservas online reactivadas." };
    } catch (error) {
      return { ok: false, message: blockErrorMessage(error) };
    }
  },
};
