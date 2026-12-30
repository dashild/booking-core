import { prisma } from "../lib/prisma";
import { BookingError } from "./booking-error";
import { customerAuditActor } from "./audit";
import { linkCustomerForVerifiedUser } from "./customer-accounts";
import {
  getPrimaryCustomerPhone,
  isCustomerOnlineBlocked,
  createCustomerWithContacts,
  findOnlineBlockedCustomerByEmail,
} from "./customer-contacts";
import { verifyCustomerIdentityInTransaction } from "./customer-identity";
import { normalizePhone } from "./phone";

export interface PublicCustomerIdentityInput {
  userId?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  phone?: string | null;
  email?: string | null;
  channel: "web" | "public";
}

export interface ResolvedPublicCustomer {
  customerId: string;
  displayName: string;
  phone: string;
  email: string;
  isGuest: boolean;
}

/**
 * Resuelve o crea la ficha de cliente para un flujo público (reserva,
 * inscripción de sesión, lista de espera o serie). Mantiene las garantías de
 * identidad: un invitado nunca reutiliza una ficha existente por teléfono, y
 * una cuenta registrada se vincula solo tras verificación de identidad.
 */
export async function resolvePublicCustomer(
  input: PublicCustomerIdentityInput,
): Promise<ResolvedPublicCustomer> {
  const userId = input.userId ?? null;
  if (userId) {
    await linkCustomerForVerifiedUser(userId);
    const linked = await prisma.customer.findUnique({
      where: { userId },
      select: {
        id: true,
        firstName: true,
        lastName: true,
        active: true,
        onlineBookingBlocked: true,
        onlineBookingBlockedUntil: true,
        contacts: {
          where: { isPrimary: true },
          select: { type: true, value: true, isPrimary: true },
        },
      },
    });
    if (linked) {
      if (!linked.active) throw new BookingError("El cliente no está activo.", "invalid");
      if (isCustomerOnlineBlocked(linked)) {
        throw new BookingError(
          "No se pueden realizar nuevas reservas online con este perfil. Contacta con el negocio.",
          "unavailable",
        );
      }
      const accountEmail = await prisma.user.findUnique({
        where: { id: userId },
        select: { email: true },
      });
      const email =
        normalizePublicEmail(input.email) ??
        normalizePublicEmail(linked.contacts.find((c) => c.type === "email")?.value) ??
        normalizePublicEmail(accountEmail?.email) ??
        null;
      if (!email) {
        throw new BookingError("Indica un correo electrónico.", "invalid");
      }
      return {
        customerId: linked.id,
        displayName: `${linked.firstName} ${linked.lastName}`.trim(),
        phone: getPrimaryCustomerPhone(linked.contacts) ?? input.phone ?? "",
        email,
        isGuest: false,
      };
    }
    if (!input.phone) {
      throw new BookingError("Añade un teléfono para completar tu perfil de cliente.", "invalid");
    }
    const phone = normalizePhone(input.phone);
    if (!phone) throw new BookingError("Introduce un teléfono válido.", "invalid");
    const account = await prisma.user.findUnique({
      where: { id: userId },
      select: { name: true, email: true },
    });
    const email =
      normalizePublicEmail(input.email) ?? normalizePublicEmail(account?.email) ?? null;
    if (!email) throw new BookingError("Indica un correo electrónico.", "invalid");
    if (await findOnlineBlockedCustomerByEmail(prisma, email)) {
      throw new BookingError(
        "No se pueden realizar nuevas reservas online con este perfil. Contacta con el negocio.",
        "unavailable",
      );
    }
    const [fallbackFirst, ...rest] = (account?.name ?? "").trim().split(/\s+/);
    const firstName = input.firstName?.trim() || fallbackFirst || "Cliente";
    const lastName = input.lastName?.trim() || rest.join(" ") || ".";
    try {
      const created = await prisma.$transaction(async (tx) => {
        const customer = await createCustomerWithContacts(tx, {
          firstName,
          lastName,
          phone,
          email,
          userId,
          actor: customerAuditActor(userId, input.channel),
        });
        await verifyCustomerIdentityInTransaction(tx, {
          userId,
          method: "registration",
          evidence: "verified_public_profile",
        });
        return customer;
      });
      return {
        customerId: created.id,
        displayName: `${firstName} ${lastName}`.trim(),
        phone,
        email,
        isGuest: false,
      };
    } catch (error) {
      console.error("No se pudo crear el perfil público del cliente", {
        userId,
        error: error instanceof Error ? error.message : String(error),
      });
      throw new BookingError(
        "No se pudo crear el perfil de cliente. Contacta con el negocio.",
        "unavailable",
      );
    }
  }

  const firstName = input.firstName?.trim() ?? "";
  const lastName = input.lastName?.trim() ?? "";
  if (!firstName || !lastName) {
    throw new BookingError("Indica tu nombre y apellidos.", "invalid");
  }
  const phone = normalizePhone(input.phone ?? "");
  if (!phone) throw new BookingError("Introduce un teléfono válido.", "invalid");
  const email = normalizePublicEmail(input.email ?? "");
  if (!email) {
    throw new BookingError("Indica un correo electrónico.", "invalid");
  }
  if (await findOnlineBlockedCustomerByEmail(prisma, email)) {
    throw new BookingError(
      "No se pueden realizar nuevas reservas online con este perfil. Contacta con el negocio.",
      "unavailable",
    );
  }
  try {
    const created = await prisma.$transaction((tx) =>
      createCustomerWithContacts(tx, {
        firstName,
        lastName,
        phone,
        email,
        actor: customerAuditActor(null, input.channel),
      }),
    );
    return {
      customerId: created.id,
      displayName: `${firstName} ${lastName}`.trim(),
      phone,
      email,
      isGuest: true,
    };
  } catch (error) {
    console.error("No se pudo registrar el cliente invitado", {
      error: error instanceof Error ? error.message : String(error),
    });
    throw new BookingError("No se pudo registrar el cliente. Inténtalo de nuevo.", "unavailable");
  }
}

function normalizePublicEmail(raw: unknown, required = false): string | null {
  if (typeof raw !== "string" || !raw.trim()) {
    if (required) throw new BookingError("Indica un correo electrónico.", "invalid");
    return null;
  }
  const value = raw.trim().toLowerCase();
  if (value.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) {
    throw new BookingError("El correo electrónico no es válido.", "invalid");
  }
  return value;
}
