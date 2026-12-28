"use server";

import { randomUUID } from "node:crypto";
import { hashPassword } from "better-auth/crypto";
import { headers } from "next/headers";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import {
  AUDIT_EVENT_TYPES,
  computeChangedFields,
  customerAuditActor,
  writeAuditEvent,
} from "../../domain/audit";
import {
  BookingError,
} from "../../domain/bookings";
import {
  cancelCustomerBooking,
  rescheduleCustomerBooking,
} from "../../domain/customer-bookings";
import { linkCustomerForVerifiedUser } from "../../domain/customer-accounts";
import {
  InvitationError,
  acceptCustomerInvitation,
} from "../../domain/customer-invitations";
import {
  getPrimaryCustomerEmail,
  getPrimaryCustomerPhone,
  syncPrimaryContacts,
} from "../../domain/customer-contacts";
import {
  CUSTOMER_CLAIM_OTP_TTL_MS,
  CustomerIdentityError,
  claimCustomerFromVerifiedBooking,
  confirmAccountMerge,
  createOrUpdatePendingAccountLink,
  startCustomerClaimByIdentifier,
  verifyCustomerAccountLink,
  verifyCustomerClaimCode,
} from "../../domain/customer-identity";
import { normalizePhone } from "../../domain/phone";
import type { AccountActionState } from "../../lib/account-action-types";
import {
  sendCustomerClaimCodeEmail,
  sendCustomerVerificationEmail,
} from "../../lib/account-emails";
import { getAuth } from "../../lib/auth";
import { prisma } from "../../lib/prisma";
import { kickNotificationOutbox } from "../../lib/outbox-kick";
import { isRateLimited } from "../../lib/rate-limit";
import { getCurrentUser } from "../../lib/session";

class RegistrationConflict extends Error {
  constructor() {
    super("existing");
  }
}

const registrationSchema = z
  .object({
    firstName: z.string().trim().min(1, "Indica tu nombre.").max(120),
    lastName: z.string().trim().min(1, "Indica tus apellidos.").max(120),
    phone: z.string().trim().min(6, "Indica un teléfono válido.").max(32),
    email: z.string().trim().toLowerCase().email("El correo electrónico no es válido.").max(254),
    password: z
      .string()
      .min(12, "La contraseña debe tener al menos 12 caracteres.")
      .max(128, "La contraseña es demasiado larga."),
    confirmPassword: z.string(),
    privacyAccepted: z.string().optional(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    path: ["confirmPassword"],
    message: "Las contraseñas no coinciden.",
  })
  .refine((data) => data.privacyAccepted === "on", {
    path: ["privacyAccepted"],
    message: "Debes aceptar la política de privacidad y las condiciones.",
  });

export async function registerCustomerAction(
  _previous: AccountActionState,
  formData: FormData,
): Promise<AccountActionState> {
  if (String(formData.get("website") ?? "").trim() !== "") {
    return { status: "success", message: "Revisa tu correo para activar tu cuenta." };
  }
  const raw = Object.fromEntries(formData);
  const parsed = registrationSchema.safeParse(raw);
  if (!parsed.success) {
    return {
      status: "error",
      message: parsed.error.issues[0]?.message ?? "Revisa los datos del formulario.",
    };
  }
  const input = parsed.data;
  const phone = normalizePhone(input.phone);
  if (!phone) return { status: "error", message: "Introduce un teléfono válido." };

  const settings = await prisma.businessSettings.findUnique({
    where: { id: 1 },
    select: { publicRegistration: true, publicBookingMode: true },
  });
  if (!settings?.publicRegistration || settings.publicBookingMode === "guests") {
    return {
      status: "error",
      message: "El registro público está cerrado. Contacta con el negocio para que te cree una cuenta.",
    };
  }
  if (await isRateLimited("customer-register", 10, 30 * 60_000)) {
    return {
      status: "error",
      message: "Demasiados intentos. Espera unos minutos antes de volver a intentarlo.",
    };
  }

  const email = input.email.toLowerCase();
  const fullName = `${input.firstName} ${input.lastName}`.trim();

  const existingUser = await prisma.user.findUnique({
    where: { email },
    select: { id: true, name: true, role: true, emailVerified: true },
  });
  if (existingUser) {
    if (existingUser.role === "customer" && !existingUser.emailVerified) {
      await sendCustomerVerificationEmail({
        email,
        userId: existingUser.id,
        name: existingUser.name,
      }).catch((error: unknown) => {
        console.error("No se pudo reenviar la verificación de cliente", {
          userId: existingUser.id,
          error: error instanceof Error ? error.message : String(error),
        });
      });
    }
    return {
      status: "success",
      message:
        "Si ese correo se puede registrar, recibirás un enlace de verificación en unos minutos. Revisa también la carpeta de spam.",
    };
  }

  let passwordHash: string;
  try {
    passwordHash = await hashPassword(input.password);
  } catch {
    return { status: "error", message: "No se pudo procesar la contraseña." };
  }

  let created: { userId: string; name: string; email: string };
  try {
    created = await prisma.$transaction(async (tx) => {
      const existing = await tx.user.findUnique({
        where: { email },
        select: { id: true },
      });
      if (existing) throw new RegistrationConflict();

      // BC-SEC-03: una cuenta nueva siempre recibe su propia ficha. No se
      // reutiliza ni se vincula ninguna ficha legacy por coincidencia de correo
      // (un correo histórico sin verificar no acredita titularidad).
      const userId = randomUUID();
      await tx.user.create({
        data: {
          id: userId,
          name: fullName,
          email,
          emailVerified: false,
          role: "customer",
        },
      });
      await tx.account.create({
        data: {
          id: randomUUID(),
          providerId: "credential",
          accountId: userId,
          userId,
          password: passwordHash,
        },
      });

      // Un teléfono puede compartirse entre varias personas: no es una clave
      // única ni prueba de identidad.
      const customer = await tx.customer.create({
        data: {
          firstName: input.firstName,
          lastName: input.lastName,
          userId,
        },
        select: { id: true },
      });
      await syncPrimaryContacts(tx, customer.id, { phone, email });
      await writeAuditEvent(tx, {
        eventType: AUDIT_EVENT_TYPES.customerCreated,
        entityType: "Customer",
        entityId: customer.id,
        actor: customerAuditActor(userId, "web"),
        newValues: {
          active: true,
          onlineBookingBlocked: false,
          hasPhone: true,
          hasEmail: true,
          userId,
        },
        customerVisible: false,
      });
      await createOrUpdatePendingAccountLink(tx, {
        customerId: customer.id,
        userId,
        method: "registration",
        evidence: "registration_pending",
      });
      return { userId, name: fullName, email };
    });
  } catch (error) {
    if (error instanceof RegistrationConflict) {
      return {
        status: "success",
        message:
          "Si ese correo se puede registrar, recibirás un enlace de verificación en unos minutos. Revisa también la carpeta de spam.",
      };
    }
    const code = (error as { code?: string }).code;
    if (code === "P2002") {
      return {
        status: "success",
        message:
          "Si ese correo se puede registrar, recibirás un enlace de verificación en unos minutos. Revisa también la carpeta de spam.",
      };
    }
    console.error("No se pudo registrar el cliente", {
      error: error instanceof Error ? error.message : String(error),
    });
    return { status: "error", message: "No se pudo crear la cuenta. Inténtalo de nuevo." };
  }

  try {
    await sendCustomerVerificationEmail(created);
    return {
      status: "success",
      message:
        "Te hemos enviado un correo para verificar tu cuenta. Abre el enlace antes de iniciar sesión; caduca en 1 hora.",
    };
  } catch (error) {
    console.error("No se pudo enviar la verificación de cliente", {
      userId: created.userId,
      error: error instanceof Error ? error.message : String(error),
    });
    return {
      status: "error",
      message:
        "Hemos creado tu cuenta, pero no pudimos enviar el correo de verificación. Intenta iniciar sesión más tarde para recibir un nuevo enlace.",
    };
  }
}

const invitationSchema = z
  .object({
    token: z.string().min(20, "El enlace no es válido.").max(200, "El enlace no es válido."),
    password: z
      .string()
      .min(12, "La contraseña debe tener al menos 12 caracteres.")
      .max(128, "La contraseña es demasiado larga."),
    confirmPassword: z.string(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    path: ["confirmPassword"],
    message: "Las contraseñas no coinciden.",
  });

export async function acceptCustomerInvitationAction(
  _previous: AccountActionState,
  formData: FormData,
): Promise<AccountActionState> {
  const parsed = invitationSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return {
      status: "error",
      message: parsed.error.issues[0]?.message ?? "Revisa los datos del formulario.",
    };
  }
  if (await isRateLimited("customer-accept-invitation", 10, 30 * 60_000)) {
    return {
      status: "error",
      message: "Demasiados intentos. Espera unos minutos antes de volver a intentarlo.",
    };
  }
  let passwordHash: string;
  try {
    passwordHash = await hashPassword(parsed.data.password);
  } catch {
    return { status: "error", message: "No se pudo procesar la contraseña." };
  }
  let activatedRole = "customer";
  try {
    const activated = await acceptCustomerInvitation({
      rawToken: parsed.data.token,
      passwordHash,
    });
    activatedRole = activated.role;
  } catch (error) {
    if (error instanceof InvitationError) {
      return { status: "error", message: error.message };
    }
    console.error("No se pudo activar la invitación de cliente", {
      error: error instanceof Error ? error.message : String(error),
    });
    return { status: "error", message: "No se pudo activar la cuenta. Inténtalo de nuevo." };
  }
  revalidatePath("/cuenta/login");
  revalidatePath("/login");
  redirect(activatedRole === "customer" ? "/cuenta/login?activada=1" : "/login?activada=1");
}

const profileSchema = z.object({
  firstName: z.string().trim().min(1, "Indica tu nombre.").max(120),
  lastName: z.string().trim().min(1, "Indica tus apellidos.").max(120),
  phone: z.string().trim().min(6, "Indica un teléfono válido.").max(32),
});

export async function updateCustomerProfileAction(
  _previous: AccountActionState,
  formData: FormData,
): Promise<AccountActionState> {
  const user = await getCurrentUser();
  if (!user || user.role !== "customer" || !user.emailVerified) {
    return { status: "error", message: "Tu sesión ha caducado. Vuelve a iniciar sesión." };
  }
  const parsed = profileSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return {
      status: "error",
      message: parsed.error.issues[0]?.message ?? "Revisa los datos del perfil.",
    };
  }
  const phone = normalizePhone(parsed.data.phone);
  if (!phone) return { status: "error", message: "Introduce un teléfono válido." };

  try {
    await linkCustomerForVerifiedUser(user.id);
    const fullName = `${parsed.data.firstName} ${parsed.data.lastName}`.trim();
    await prisma.$transaction(async (tx) => {
      const existing = await tx.customer.findUnique({
        where: { userId: user.id },
        select: {
          id: true,
          firstName: true,
          lastName: true,
          identityStatus: true,
          contacts: {
            where: { isPrimary: true },
            select: { type: true, value: true, isPrimary: true },
          },
        },
      });
      const email = user.email.toLowerCase();
      const previousPhone = existing
        ? getPrimaryCustomerPhone(existing.contacts)
        : null;
      const previousEmail = existing
        ? getPrimaryCustomerEmail(existing.contacts)
        : null;
      let customerId: string;
      if (existing) {
        customerId = existing.id;
        await tx.customer.update({
          where: { id: existing.id },
          data: {
            firstName: parsed.data.firstName,
            lastName: parsed.data.lastName,
          },
        });
      } else {
        const customer = await tx.customer.create({
          data: {
            firstName: parsed.data.firstName,
            lastName: parsed.data.lastName,
            userId: user.id,
            identityStatus: "verified",
          },
          select: { id: true },
        });
        customerId = customer.id;
        await verifyCustomerAccountLink(tx, {
          customerId: customer.id,
          userId: user.id,
          method: "registration",
          evidence: "verified_profile_creation",
        });
      }
      await syncPrimaryContacts(tx, customerId, { phone, email });
      const changedFields = computeChangedFields(
        existing
          ? {
              firstName: existing.firstName,
              lastName: existing.lastName,
              phone: previousPhone,
              email: previousEmail,
            }
          : null,
        {
          firstName: parsed.data.firstName,
          lastName: parsed.data.lastName,
          phone,
          email,
        },
      );
      await writeAuditEvent(tx, {
        eventType: AUDIT_EVENT_TYPES.customerProfileUpdated,
        entityType: "Customer",
        entityId: customerId,
        actor: customerAuditActor(user.id, "web"),
        reason: "Perfil actualizado por el cliente",
        oldValues: existing
          ? {
              hasPhone: Boolean(previousPhone),
              hasEmail: Boolean(previousEmail),
              identityStatus: existing.identityStatus,
            }
          : null,
        newValues: {
          hasPhone: true,
          hasEmail: true,
          identityStatus: "verified",
          changedFields: changedFields.length > 0 ? changedFields : ["profile"],
        },
        customerVisible: false,
      });
      await tx.user.update({
        where: { id: user.id },
        data: { name: fullName },
      });
    });
  } catch (error) {
    console.error("No se pudo actualizar el perfil del cliente", {
      userId: user.id,
      error: error instanceof Error ? error.message : String(error),
    });
    return { status: "error", message: "No se pudo guardar el perfil. Inténtalo de nuevo." };
  }
  revalidatePath("/cuenta");
  revalidatePath("/cuenta/perfil");
  revalidatePath("/reservar");
  return { status: "success", message: "Perfil actualizado." };
}

async function currentCustomer() {
  const user = await getCurrentUser();
  if (!user || user.role !== "customer" || !user.emailVerified) return null;
  const customer = await prisma.customer.findUnique({
    where: { userId: user.id },
    select: { id: true },
  });
  if (!customer) return null;
  return { user, customer };
}

export async function cancelCustomerBookingAction(
  _previous: AccountActionState,
  formData: FormData,
): Promise<AccountActionState> {
  const account = await currentCustomer();
  if (!account) {
    return { status: "error", message: "Tu sesión ha caducado. Vuelve a iniciar sesión." };
  }
  const bookingId = String(formData.get("bookingId") ?? "");
  const reason = String(formData.get("reason") ?? "").trim();
  if (!bookingId || bookingId.length > 64) {
    return { status: "error", message: "Reserva no válida." };
  }
  if (reason.length > 1000) {
    return { status: "error", message: "El motivo no puede superar los 1000 caracteres." };
  }
  try {
    await cancelCustomerBooking({
      bookingId,
      customerId: account.customer.id,
      reason: reason || null,
      actorUserId: account.user.id,
    });
    kickNotificationOutbox();
  } catch (error) {
    if (error instanceof BookingError) {
      return { status: "error", message: error.message };
    }
    console.error("No se pudo cancelar la reserva del cliente", {
      bookingId,
      error: error instanceof Error ? error.message : String(error),
    });
    return { status: "error", message: "No se pudo cancelar la reserva. Inténtalo de nuevo." };
  }
  revalidatePath("/cuenta");
  revalidatePath("/cuenta/citas");
  revalidatePath(`/cuenta/citas/${bookingId}`);
  redirect(`/cuenta/citas/${bookingId}?cancelada=1`);
}

const rescheduleSchema = z.object({
  bookingId: z.string().min(1).max(64),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  slot: z.string().min(10).max(64),
});

export async function rescheduleCustomerBookingAction(
  _previous: AccountActionState,
  formData: FormData,
): Promise<AccountActionState> {
  const account = await currentCustomer();
  if (!account) {
    return { status: "error", message: "Tu sesión ha caducado. Vuelve a iniciar sesión." };
  }
  const parsed = rescheduleSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { status: "error", message: "Selecciona una nueva fecha y hora." };
  }
  const startsAt = new Date(parsed.data.slot);
  if (Number.isNaN(startsAt.getTime())) {
    return { status: "error", message: "La nueva fecha u hora no es válida." };
  }
  if (await isRateLimited("customer-reschedule", 20, 15 * 60_000)) {
    return {
      status: "error",
      message: "Demasiados intentos. Espera unos minutos antes de volver a intentarlo.",
    };
  }
  try {
    await rescheduleCustomerBooking({
      bookingId: parsed.data.bookingId,
      customerId: account.customer.id,
      startsAt,
      actorUserId: account.user.id,
    });
    kickNotificationOutbox();
  } catch (error) {
    if (error instanceof BookingError) {
      return { status: "error", message: error.message };
    }
    console.error("No se pudo reprogramar la reserva del cliente", {
      bookingId: parsed.data.bookingId,
      error: error instanceof Error ? error.message : String(error),
    });
    return { status: "error", message: "No se pudo reprogramar la reserva. Inténtalo de nuevo." };
  }
  revalidatePath("/cuenta");
  revalidatePath("/cuenta/citas");
  revalidatePath(`/cuenta/citas/${parsed.data.bookingId}`);
  redirect(`/cuenta/citas/${parsed.data.bookingId}?reprogramada=1`);
}

const claimHistorySchema = z.object({
  reference: z
    .string()
    .trim()
    .min(4, "Indica la referencia de la reserva.")
    .max(64, "La referencia no es válida."),
});

export async function claimCustomerHistoryAction(
  _previous: AccountActionState,
  formData: FormData,
): Promise<AccountActionState> {
  const user = await getCurrentUser();
  if (!user || user.role !== "customer" || !user.emailVerified) {
    return { status: "error", message: "Tu sesión ha caducado. Vuelve a iniciar sesión." };
  }
  const parsed = claimHistorySchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return {
      status: "error",
      message: parsed.error.issues[0]?.message ?? "Revisa la referencia.",
    };
  }
  if (await isRateLimited("customer-claim", 10, 30 * 60_000)) {
    return {
      status: "error",
      message: "Demasiados intentos. Espera unos minutos antes de volver a intentarlo.",
    };
  }
  try {
    const result = await claimCustomerFromVerifiedBooking({
      userId: user.id,
      reference: parsed.data.reference,
    });
    revalidatePath("/cuenta");
    revalidatePath("/cuenta/citas");
    if (result.status === "verified") {
      return {
        status: "success",
        message: result.alreadyLinked
          ? "Esta reserva ya está vinculada a tu cuenta."
          : "Historial vinculado correctamente a tu cuenta.",
      };
    }
    return {
      status: "success",
      message:
        "Solicitud registrada. El negocio revisará la reclamación antes de vincular el historial.",
    };
  } catch (error) {
    if (error instanceof CustomerIdentityError) {
      return { status: "error", message: error.message };
    }
    console.error("No se pudo reclamar el historial de la reserva", {
      userId: user.id,
      error: error instanceof Error ? error.message : String(error),
    });
    return {
      status: "error",
      message: "No se pudo verificar la reserva. Inténtalo de nuevo.",
    };
  }
}

const legacyClaimSchema = z.object({
  identifier: z
    .string()
    .trim()
    .min(3, "Indica el correo o el identificador de tu ficha.")
    .max(254, "El dato introducido no es válido."),
});

export async function startCustomerClaimAction(
  _previous: AccountActionState,
  formData: FormData,
): Promise<AccountActionState> {
  const user = await getCurrentUser();
  if (!user || user.role !== "customer" || !user.emailVerified) {
    return { status: "error", message: "Tu sesión ha caducado. Vuelve a iniciar sesión." };
  }
  const parsed = legacyClaimSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return {
      status: "error",
      message:
        parsed.error.issues[0]?.message ??
        "Indica el correo o el identificador de tu ficha.",
    };
  }
  if (await isRateLimited("customer-claim-otp", 10, 30 * 60_000)) {
    return {
      status: "error",
      message: "Demasiados intentos. Espera unos minutos antes de volver a intentarlo.",
    };
  }
  try {
    const started = await startCustomerClaimByIdentifier({
      userId: user.id,
      identifier: parsed.data.identifier,
    });
    await sendCustomerClaimCodeEmail({
      email: started.email,
      name: user.name,
      code: started.code,
      expiresMinutes: Math.round(CUSTOMER_CLAIM_OTP_TTL_MS / 60_000),
    });
    return {
      status: "success",
      message:
        "Te hemos enviado un código de 6 dígitos al correo de la ficha. Introdúcelo para verificar la titularidad.",
      verificationId: started.verificationId,
    };
  } catch (error) {
    if (error instanceof CustomerIdentityError) {
      return { status: "error", message: error.message };
    }
    console.error("No se pudo iniciar la reclamación de historial", {
      userId: user.id,
      error: error instanceof Error ? error.message : String(error),
    });
    return {
      status: "error",
      message: "No se pudo enviar el código de verificación. Inténtalo de nuevo.",
    };
  }
}

const legacyClaimVerifySchema = z.object({
  verificationId: z.string().trim().min(1, "La solicitud no es válida.").max(64),
  code: z.string().trim().regex(/^\d{6}$/, "El código debe tener 6 dígitos."),
});

export async function verifyCustomerClaimCodeAction(
  _previous: AccountActionState,
  formData: FormData,
): Promise<AccountActionState> {
  const user = await getCurrentUser();
  if (!user || user.role !== "customer" || !user.emailVerified) {
    return { status: "error", message: "Tu sesión ha caducado. Vuelve a iniciar sesión." };
  }
  const parsed = legacyClaimVerifySchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return {
      status: "error",
      message: parsed.error.issues[0]?.message ?? "Revisa el código.",
    };
  }
  if (await isRateLimited("customer-claim-otp-verify", 20, 15 * 60_000)) {
    return {
      status: "error",
      message: "Demasiados intentos. Espera unos minutos antes de volver a intentarlo.",
    };
  }
  try {
    const result = await verifyCustomerClaimCode({
      userId: user.id,
      verificationId: parsed.data.verificationId,
      code: parsed.data.code,
    });
    revalidatePath("/cuenta");
    revalidatePath("/cuenta/citas");
    if (result.status === "verified") {
      return {
        status: "success",
        message: "Historial vinculado correctamente a tu cuenta.",
      };
    }
    return {
      status: "success",
      message:
        "Código verificado. El negocio revisará la reclamación antes de vincular el historial.",
    };
  } catch (error) {
    if (error instanceof CustomerIdentityError) {
      return { status: "error", message: error.message };
    }
    console.error("No se pudo verificar el código de reclamación", {
      userId: user.id,
      error: error instanceof Error ? error.message : String(error),
    });
    return {
      status: "error",
      message: "No se pudo verificar el código. Inténtalo de nuevo.",
    };
  }
}

const mergeConfirmationSchema = z.object({
  verificationId: z.string().trim().min(1, "El enlace no es válido.").max(64),
  code: z.string().trim().regex(/^\d{6}$/, "El código debe tener 6 dígitos."),
});

export async function confirmAccountMergeAction(
  _previous: AccountActionState,
  formData: FormData,
): Promise<AccountActionState> {
  const user = await getCurrentUser();
  if (!user || user.role !== "customer" || !user.emailVerified) {
    return { status: "error", message: "Tu sesión ha caducado. Vuelve a iniciar sesión." };
  }
  const parsed = mergeConfirmationSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return {
      status: "error",
      message: parsed.error.issues[0]?.message ?? "Revisa el código.",
    };
  }
  if (await isRateLimited("customer-merge-confirm", 10, 15 * 60_000)) {
    return {
      status: "error",
      message: "Demasiados intentos. Espera unos minutos antes de volver a intentarlo.",
    };
  }
  try {
    await confirmAccountMerge({
      userId: user.id,
      verificationId: parsed.data.verificationId,
      code: parsed.data.code,
    });
    return {
      status: "success",
      message:
        "Confirmación registrada. El negocio podrá completar la fusión cuando el otro titular también confirme.",
    };
  } catch (error) {
    if (error instanceof CustomerIdentityError) {
      return { status: "error", message: error.message };
    }
    console.error("No se pudo confirmar la fusión de cuentas", {
      userId: user.id,
      error: error instanceof Error ? error.message : String(error),
    });
    return { status: "error", message: "No se pudo confirmar. Inténtalo de nuevo." };
  }
}

export async function signOutCustomerAction(): Promise<void> {
  await getAuth().api.signOut({ headers: await headers() });
  redirect("/cuenta/login");
}
