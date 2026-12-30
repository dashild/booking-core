"use server";

import { redirect } from "next/navigation";

import { customerAuditActor } from "../../../domain/audit";
import { localTimeToInstant } from "../../../domain/availability";
import { BookingError } from "../../../domain/booking-error";
import {
  createPublicQuoteBooking,
  type PublicQuoteSelection,
} from "../../../domain/public-booking";
import {
  validatePublicThirdPartyRequest,
  type NormalizedThirdPartyBeneficiary,
} from "../../../domain/public-booking-extensions";
import { resolvePublicCustomer } from "../../../domain/public-customer";
import { createGuestBookingArtifacts } from "../../../domain/guest-access";
import { resolvePublicBookingCapabilities } from "../../../domain/public-booking-extensions";
import { parseTimeInput } from "../../../domain/settings";
import { CustomerExtensionError } from "../../../domain/customer-extensions";
import {
  sendGuestAccessMessage,
  sendGuestVerificationMessage,
} from "../../../lib/guest-emails";
import { sendBeneficiaryVerificationMessage } from "../../../lib/beneficiary-emails";
import { kickNotificationOutbox } from "../../../lib/outbox-kick";
import { prisma } from "../../../lib/prisma";
import { isRateLimited } from "../../../lib/rate-limit";
import { getCurrentUser } from "../../../lib/session";

function field(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

function optional(formData: FormData, key: string): string | null {
  const value = field(formData, key);
  return value || null;
}

function selectionFromForm(formData: FormData): {
  selection: PublicQuoteSelection;
  keep: Array<[string, string]>;
} {
  const packId = optional(formData, "packId");
  const keep: Array<[string, string]> = [];
  if (packId) keep.push(["packId", packId]);
  const items: Array<{ serviceId: string; variantId: string | null; quantity: number }> = [];
  for (let index = 0; index < 20; index += 1) {
    const serviceId = field(formData, `item${index}ServiceId`);
    if (!serviceId) continue;
    const variantId = optional(formData, `item${index}VariantId`);
    const quantityRaw = Number(field(formData, `item${index}Quantity`) || "1");
    const quantity = Number.isInteger(quantityRaw) && quantityRaw > 0 ? quantityRaw : 1;
    items.push({ serviceId, variantId, quantity });
    keep.push([`item${index}ServiceId`, serviceId]);
    if (variantId) keep.push([`item${index}VariantId`, variantId]);
    keep.push([`item${index}Quantity`, String(quantity)]);
  }
  return {
    selection: packId ? { packId } : { items },
    keep,
  };
}

function back(
  keep: Array<[string, string]>,
  error: string,
  extra: Array<[string, string]> = [],
): never {
  const query = new URLSearchParams();
  for (const [key, value] of [...keep, ...extra]) {
    if (value) query.set(key, value);
  }
  query.set("error", error);
  redirect(`/reservar/avanzada?${query.toString()}`);
}

export async function createPublicAdvancedBookingAction(formData: FormData): Promise<void> {
  const { selection, keep } = selectionFromForm(formData);
  const staffId = field(formData, "staffId");
  const date = field(formData, "date");
  const time = field(formData, "time");
  const extra: Array<[string, string]> = [];
  if (staffId) extra.push(["staff", staffId]);
  if (date) extra.push(["date", date]);
  if (time) extra.push(["time", time]);
  if (await isRateLimited("public-booking", 20, 15 * 60_000)) {
    back(keep, "Demasiados intentos. Espera unos minutos antes de volver a intentarlo.", extra);
  }
  if (formData.get("privacyAccepted") !== "on") {
    back(keep, "Debes aceptar la política de privacidad para continuar.", extra);
  }
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !staffId) {
    back(keep, "Revisa los datos de la reserva.", extra);
  }
  const minute = parseTimeInput(time, false);
  if (minute === null) back(keep, "Revisa los datos de la reserva.", extra);

  const settings = await prisma.businessSettings.findUnique({ where: { id: 1 } });
  if (!settings?.onlineBooking) {
    back(keep, "Las reservas online no están disponibles en este momento.", extra);
  }
  const capabilities = resolvePublicBookingCapabilities(settings);
  const user = await getCurrentUser();
  if (!user && !capabilities.allowGuests) {
    back(keep, "Inicia sesión o crea una cuenta para reservar.", extra);
  }
  if (user && !capabilities.allowRegistered) {
    back(
      keep,
      "Las reservas públicas no están disponibles para cuentas registradas en este momento.",
      extra,
    );
  }
  if (!selection.packId && (!selection.items || selection.items.length === 0)) {
    back(keep, "Selecciona un pack o al menos un servicio.", extra);
  }

  let beneficiary: NormalizedThirdPartyBeneficiary | null = null;
  const thirdParty = formData.get("thirdParty") === "on";
  const beneficiaryFirst = field(formData, "beneficiaryFirstName");
  const beneficiaryLast = field(formData, "beneficiaryLastName");
  const beneficiaryEmail = field(formData, "beneficiaryEmail");
  const beneficiaryPhone = field(formData, "beneficiaryPhone");
  if (!thirdParty && (beneficiaryFirst || beneficiaryLast || beneficiaryEmail || beneficiaryPhone)) {
    back(
      keep,
      "Marca «Reservar para otra persona» para indicar un beneficiario.",
      extra,
    );
  }
  if (thirdParty) {
    try {
      beneficiary = validatePublicThirdPartyRequest(settings, {
        firstName: beneficiaryFirst,
        lastName: beneficiaryLast,
        email: beneficiaryEmail,
        phone: beneficiaryPhone || undefined,
      });
    } catch (error) {
      if (error instanceof CustomerExtensionError) back(keep, error.message, extra);
      throw error;
    }
  }

  let customerId: string;
  let guestName = "";
  let guestEmail = "";
  try {
    const resolved = await resolvePublicCustomer({
      userId: user?.id ?? null,
      firstName: field(formData, "firstName") || null,
      lastName: field(formData, "lastName") || null,
      phone: field(formData, "phone") || null,
      email: field(formData, "email") || null,
      channel: user ? "web" : "public",
    });
    customerId = resolved.customerId;
    guestName = resolved.displayName;
    guestEmail = resolved.email;
  } catch (error) {
    if (error instanceof BookingError) back(keep, error.message, extra);
    throw error;
  }

  const startsAt = localTimeToInstant(date, minute, settings.timezone ?? "Europe/Madrid");
  let target = "";
  try {
    const booking = (await createPublicQuoteBooking({
      request: {
        customerId,
        staffId,
        ...(selection.packId
          ? { packId: selection.packId }
          : { items: [...(selection.items ?? [])] }),
        startsAt: startsAt.toISOString(),
        source: "online",
        customerNotes: optional(formData, "customerNotes"),
      },
      actor: customerAuditActor(user?.id ?? null, user ? "web" : "public"),
      allowGuests: capabilities.allowGuests,
      allowRegistered: capabilities.allowRegistered,
      guestVerificationRequired: !user && Boolean(settings.requireGuestVerification),
      beneficiary,
    })) as Awaited<ReturnType<typeof createPublicQuoteBooking>> & {
      beneficiaryToken?: string;
    };
    kickNotificationOutbox();

    if (beneficiary && booking.beneficiaryToken && beneficiary.email) {
      await sendBeneficiaryVerificationMessage({
        email: beneficiary.email,
        firstName: beneficiary.firstName,
        lastName: beneficiary.lastName,
        reference: booking.reference,
        token: booking.beneficiaryToken,
      }).catch((error: unknown) => {
        console.error("No se pudo enviar la verificación del beneficiario", {
          bookingId: booking.id,
          error: error instanceof Error ? error.message : String(error),
        });
      });
    }

    if (user) {
      target = `/cuenta/citas/${booking.id}?creada=1`;
    }

    if (!user) {
      let accessToken: string | null = null;
      try {
        const artifacts = await createGuestBookingArtifacts(booking.id, {
          requireVerification: Boolean(settings.requireGuestVerification),
          method: settings.guestVerificationMethod,
        });
        accessToken = artifacts.accessToken;
        try {
          if (artifacts.verification) {
            await sendGuestVerificationMessage({
              email: guestEmail,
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
              email: guestEmail,
              name: guestName,
              reference: booking.reference,
              accessToken: artifacts.accessToken,
            });
          }
        } catch (error) {
          console.error("No se pudo enviar el acceso de invitado", {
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
      target = `/reservar/confirmacion?${confirmation.toString()}`;
    }
  } catch (error) {
    if (error instanceof BookingError) back(keep, error.message, extra);
    if (error instanceof CustomerExtensionError) back(keep, error.message, extra);
    console.error("No se pudo confirmar la reserva combinada pública", {
      error: error instanceof Error ? error.message : String(error),
    });
    back(keep, "No se pudo confirmar la reserva. Inténtalo de nuevo.", extra);
  }
  redirect(target);
}
