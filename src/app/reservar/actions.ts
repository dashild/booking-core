"use server";

import { redirect } from "next/navigation";
import { z } from "zod";

import { customerAuditActor } from "../../domain/audit";
import { localTimeToInstant } from "../../domain/availability";
import { BookingError, createBooking } from "../../domain/bookings";
import { createGuestBookingArtifacts } from "../../domain/guest-access";
import { createResourceOnlyBooking } from "../../domain/resources";
import {
  createCustomerWithContacts,
  findOnlineBlockedCustomerByEmail,
  isCustomerOnlineBlocked,
} from "../../domain/customer-contacts";
import { linkCustomerForVerifiedUser } from "../../domain/customer-accounts";
import { verifyCustomerIdentityInTransaction } from "../../domain/customer-identity";
import { normalizeOptionalEmail, normalizePhone } from "../../domain/phone";
import {
  resolvePublicBookingCapabilities,
  validatePublicThirdPartyRequest,
  type NormalizedThirdPartyBeneficiary,
} from "../../domain/public-booking-extensions";
import { CustomerExtensionError } from "../../domain/customer-extensions";
import { sendBeneficiaryVerificationMessage } from "../../lib/beneficiary-emails";
import { parseTimeInput } from "../../domain/settings";
import {
  sendGuestAccessMessage,
  sendGuestVerificationMessage,
} from "../../lib/guest-emails";
import { prisma } from "../../lib/prisma";
import { kickNotificationOutbox } from "../../lib/outbox-kick";
import { isRateLimited } from "../../lib/rate-limit";
import { getCurrentUser } from "../../lib/session";

const bookingSchema = z.object({
  serviceId: z.string().min(1).max(64),
  variantId: z.string().trim().max(64).optional().default(""),
  staffId: z.string().min(1).max(64),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  firstName: z.string().trim().max(120).optional().default(""),
  lastName: z.string().trim().max(120).optional().default(""),
  phone: z.string().trim().max(32).optional().default(""),
  email: z.preprocess(
    (value) => {
      if (typeof value !== "string") return "";
      const trimmed = value.trim().toLowerCase();
      return trimmed === "" ? "" : trimmed;
    },
    z.union([z.literal(""), z.string().email().max(254)]),
  ),
  customerNotes: z.string().trim().max(2000).optional().default(""),
  thirdParty: z.string().optional(),
  beneficiaryFirstName: z.string().trim().max(120).optional().default(""),
  beneficiaryLastName: z.string().trim().max(120).optional().default(""),
  beneficiaryEmail: z.string().trim().max(254).optional().default(""),
  beneficiaryPhone: z.string().trim().max(40).optional().default(""),
});

function back(
  selection: { serviceId?: string; variantId?: string; staffId?: string; date?: string; time?: string },
  error: string,
): never {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(selection)) {
    if (value && /^[a-zA-Z0-9 _:-]{1,64}$/.test(value)) query.set(key, value);
  }
  query.set("error", error);
  redirect(`/reservar?${query.toString()}`);
}

export async function createPublicBooking(formData: FormData): Promise<void> {
  const parsed = bookingSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    back({}, "Revisa los datos de la reserva.");
  }
  const input = parsed.data;
  const selection = {
    serviceId: input.serviceId,
    variantId: input.variantId || undefined,
    staffId: input.staffId,
    date: input.date,
    time: input.time,
  };
  if (await isRateLimited("public-booking", 20, 15 * 60_000)) {
    back(selection, "Demasiados intentos. Espera unos minutos antes de volver a intentarlo.");
  }
  if (formData.get("privacyAccepted") !== "on") {
    back(selection, "Debes aceptar la política de privacidad para continuar.");
  }

  const settings = await prisma.businessSettings.findUnique({
    where: { id: 1 },
    select: {
      onlineBooking: true,
      allowResourceOnlyPublicBooking: true,
      allowGuests: true,
      publicRegistration: true,
      publicBookingMode: true,
      timezone: true,
      requireGuestVerification: true,
      guestVerificationMethod: true,
      allowThirdPartyBookings: true,
    },
  });
  if (!settings?.onlineBooking) {
    back(selection, "Las reservas online no están disponibles en este momento.");
  }
  const resourceOnly = input.staffId === "resource";
  if (resourceOnly && !settings.allowResourceOnlyPublicBooking) {
    back(selection, "La reserva sin profesional no está disponible.");
  }
  const capabilities = resolvePublicBookingCapabilities(settings);
  const timezone = settings.timezone;
  const user = await getCurrentUser();
  let beneficiary: NormalizedThirdPartyBeneficiary | null = null;
  const thirdParty = input.thirdParty === "on";
  if (
    !thirdParty &&
    (input.beneficiaryFirstName ||
      input.beneficiaryLastName ||
      input.beneficiaryEmail ||
      input.beneficiaryPhone)
  ) {
    back(selection, "Marca «Reservar para otra persona» para indicar un beneficiario.");
  }
  if (thirdParty) {
    try {
      beneficiary = validatePublicThirdPartyRequest(settings, {
        firstName: input.beneficiaryFirstName,
        lastName: input.beneficiaryLastName,
        email: input.beneficiaryEmail,
        phone: input.beneficiaryPhone || undefined,
      });
    } catch (error) {
      if (error instanceof CustomerExtensionError) back(selection, error.message);
      throw error;
    }
  }
  let customerId: string;
  let guestName = "";

  try {
    if (!user) {
      if (!capabilities.allowGuests) {
        back(selection, "Inicia sesión o crea una cuenta para reservar.");
      }
      if (!input.firstName || !input.lastName || !input.phone) {
        back(selection, "Indica tu nombre, apellidos y teléfono.");
      }
      if (!input.email) {
        back(selection, "Indica un correo electrónico para recibir la confirmación de tu reserva.");
      }
      const phone = normalizePhone(input.phone);
      if (!phone) back(selection, "Introduce un teléfono válido.");
      guestName = `${input.firstName} ${input.lastName}`.trim();
      const email = normalizeOptionalEmail(input.email) as string | null;
      // El correo sí identifica el bloqueo online: no se permite crear una
      // ficha nueva de invitado para saltarse un bloqueo vigente.
      if (email && (await findOnlineBlockedCustomerByEmail(prisma, email))) {
        back(
          selection,
          "No se pueden realizar nuevas reservas online con este perfil. Contacta con el negocio.",
        );
      }
      // Nunca reutilizar una ficha existente solo por teléfono: un número puede
      // ser compartido y no prueba identidad. Se crea una ficha nueva para este
      // invitado y el acceso queda acotado por token/verificación.
      const created = await prisma.$transaction((tx) =>
        createCustomerWithContacts(tx, {
          firstName: input.firstName,
          lastName: input.lastName,
          phone,
          email,
          actor: customerAuditActor(null, "public"),
        }),
      );
      customerId = created.id;
    } else {
      if (!capabilities.allowRegistered) {
        back(
          selection,
          "Las reservas públicas no están disponibles para cuentas registradas en este momento.",
        );
      }
      await linkCustomerForVerifiedUser(user.id);
      const linked = await prisma.customer.findUnique({
        where: { userId: user.id },
        select: {
          id: true,
          active: true,
          onlineBookingBlocked: true,
          onlineBookingBlockedUntil: true,
        },
      });
      if (linked) {
        if (!linked.active) back(selection, "El cliente no está activo.");
        if (isCustomerOnlineBlocked(linked)) {
          back(
            selection,
            "No se pueden realizar nuevas reservas online con este perfil. Contacta con el negocio.",
          );
        }
        customerId = linked.id;
      } else {
        if (!input.phone) back(selection, "Añade un teléfono para completar tu perfil de cliente.");
        const phone = normalizePhone(input.phone);
        if (!phone) back(selection, "Introduce un teléfono válido.");
        const [fallbackFirst, ...rest] = user.name.trim().split(/\s+/);
        const firstName = input.firstName || fallbackFirst || "Cliente";
        const lastName = input.lastName || rest.join(" ") || ".";
        const email = input.email || user.email?.toLowerCase() || null;
        if (email && (await findOnlineBlockedCustomerByEmail(prisma, email))) {
          back(
            selection,
            "No se pueden realizar nuevas reservas online con este perfil. Contacta con el negocio.",
          );
        }
        try {
          const created = await prisma.$transaction(async (tx) => {
            const customer = await createCustomerWithContacts(tx, {
              firstName,
              lastName,
              phone,
              email,
              userId: user.id,
              actor: customerAuditActor(user.id, "web"),
            });
            await verifyCustomerIdentityInTransaction(tx, {
              userId: user.id,
              method: "registration",
              evidence: "verified_booking_profile",
            });
            return customer;
          });
          customerId = created.id;
        } catch {
          back(selection, "No se pudo crear el perfil de cliente. Contacta con el negocio.");
        }
      }
    }
  } catch (error) {
    if (error instanceof Error && !("clientVersion" in error)) throw error;
    back(selection, "No se pudo registrar el cliente. Inténtalo de nuevo.");
  }

  const minute = parseTimeInput(input.time);
  if (minute === null) back(selection, "La hora seleccionada no es válida.");

  try {
    const guestVerificationRequired = !user && Boolean(settings.requireGuestVerification);
    const startsAt = localTimeToInstant(input.date, minute, timezone);
    const booking = resourceOnly
      ? await createResourceOnlyBooking({
          customerId: customerId!,
          serviceId: input.serviceId,
          variantId: input.variantId || null,
          startsAt,
          source: "online",
          customerNotes: input.customerNotes || null,
          guestVerificationRequired,
          beneficiary: beneficiary ?? undefined,
          actor: {
            type: "customer",
            userId: user?.id,
            channel: user ? "web" : "public",
          },
        })
      : await createBooking({
          customerId: customerId!,
          serviceId: input.serviceId,
          variantId: input.variantId || null,
          staffId: input.staffId,
          startsAt,
          source: "online",
          customerNotes: input.customerNotes || null,
          guestVerificationRequired,
          beneficiary: beneficiary
            ? {
                firstName: beneficiary.firstName,
                lastName: beneficiary.lastName,
                email: beneficiary.email ?? undefined,
                phone: beneficiary.phone ?? undefined,
              }
            : undefined,
          actor: {
            type: "customer",
            userId: user?.id,
            channel: user ? "web" : "public",
          },
        });
    kickNotificationOutbox();
    const beneficiaryToken = (booking as { beneficiaryToken?: string }).beneficiaryToken;
    if (beneficiary && beneficiaryToken && beneficiary.email) {
      await sendBeneficiaryVerificationMessage({
        email: beneficiary.email,
        firstName: beneficiary.firstName,
        lastName: beneficiary.lastName,
        reference: booking.reference,
        token: beneficiaryToken,
      }).catch((error: unknown) => {
        console.error("No se pudo enviar la verificación del beneficiario", {
          bookingId: booking.id,
          error: error instanceof Error ? error.message : String(error),
        });
      });
    }
    if (user) {
      redirect(`/cuenta/citas/${booking.id}?creada=1`);
    }

    let accessToken: string | null = null;
    try {
      const artifacts = await createGuestBookingArtifacts(booking.id, {
        requireVerification: guestVerificationRequired,
        method: settings.guestVerificationMethod,
      });
      accessToken = artifacts.accessToken;
      try {
        if (artifacts.verification) {
          await sendGuestVerificationMessage({
            email: input.email,
            name: guestName,
            reference: booking.reference,
            method: artifacts.verification.method,
            verificationToken:
              artifacts.verification.method === "link"
                ? artifacts.verification.token
                : undefined,
            code:
              artifacts.verification.method === "otp"
                ? artifacts.verification.code
                : undefined,
            accessToken: artifacts.accessToken,
          });
        } else {
          await sendGuestAccessMessage({
            email: input.email,
            name: guestName,
            reference: booking.reference,
            accessToken: artifacts.accessToken,
          });
        }
      } catch (error) {
        console.error("No se pudo enviar el enlace de gestión de invitado", {
          bookingId: booking.id,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    } catch (error) {
      console.error("No se pudo crear el token de acceso de invitado", {
        bookingId: booking.id,
        error: error instanceof Error ? error.message : String(error),
      });
    }

    const confirmation = new URLSearchParams({ ref: booking.reference });
    if (accessToken) confirmation.set("token", accessToken);
    redirect(`/reservar/confirmacion?${confirmation.toString()}`);
  } catch (error) {
    if (error instanceof BookingError) back(selection, error.message);
    throw error;
  }
}
