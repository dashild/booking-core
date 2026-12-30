"use server";

import { redirect } from "next/navigation";

import { customerAuditActor } from "../../domain/audit";
import { BookingError } from "../../domain/booking-error";
import { createGuestBookingArtifacts } from "../../domain/guest-access";
import { linkCustomerForVerifiedUser } from "../../domain/customer-accounts";
import { isCustomerOnlineBlocked } from "../../domain/customer-contacts";
import { issueGroupSessionEnrollmentAccessToken } from "../../domain/group-sessions";
import { normalizePhone } from "../../domain/phone";
import { resolvePublicCustomer } from "../../domain/public-customer";
import { resolvePublicBookingCapabilities } from "../../domain/public-booking-extensions";
import {
  cancelWaitlistEntry,
  convertWaitlistOffer,
  createWaitlistEntry,
  declineWaitlistOffer,
  getWaitlistEntryByAccessToken,
  issueWaitlistEntryAccessToken,
} from "../../domain/waitlist";
import { parseTimeInput } from "../../domain/settings";
import { kickNotificationOutbox } from "../../lib/outbox-kick";
import {
  sendGuestAccessMessage,
  sendGuestVerificationMessage,
} from "../../lib/guest-emails";
import { prisma } from "../../lib/prisma";
import {
  sendGuestSessionEnrollmentMessage,
  sendGuestWaitlistMessage,
} from "../../lib/public-access-emails";
import { isRateLimited } from "../../lib/rate-limit";
import { getCurrentUser } from "../../lib/session";

function field(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

function optional(formData: FormData, key: string): string | null {
  const value = field(formData, key);
  return value || null;
}

function back(error: string, keep?: Record<string, string>): never {
  const query = new URLSearchParams();
  if (keep) {
    for (const [key, value] of Object.entries(keep)) {
      if (value) query.set(key, value);
    }
  }
  query.set("error", error);
  redirect(`/lista-espera?${query.toString()}`);
}

function backToken(token: string, key: "error" | "ok", value: string): never {
  const query = new URLSearchParams();
  query.set(key, value);
  redirect(`/lista-espera/${encodeURIComponent(token)}?${query.toString()}`);
}

function splitGuestName(name: string): { firstName: string; lastName: string } {
  const parts = name.trim().split(/\s+/);
  if (parts.length <= 1) return { firstName: parts[0] || "Invitado", lastName: "." };
  return { firstName: parts[0]!, lastName: parts.slice(1).join(" ") };
}

function timeField(formData: FormData, key: string): number | null {
  const raw = field(formData, key);
  if (!raw) return null;
  const minute = parseTimeInput(raw, false);
  if (minute === null) throw new BookingError("Hora no válida.", "invalid");
  return minute;
}

export async function createPublicWaitlistAction(formData: FormData): Promise<void> {
  const keep = {
    targetType: field(formData, "targetType"),
    serviceId: field(formData, "serviceId"),
    resourceId: field(formData, "resourceId"),
    sessionId: field(formData, "sessionId"),
    staffId: field(formData, "staffId"),
  };
  if (await isRateLimited("public-waitlist", 20, 15 * 60_000)) {
    back("Demasiados intentos. Espera unos minutos antes de volver a intentarlo.", keep);
  }
  if (formData.get("privacyAccepted") !== "on") {
    back("Debes aceptar la política de privacidad para continuar.", keep);
  }
  const settings = await prisma.businessSettings.findUnique({ where: { id: 1 } });
  if (!settings?.onlineBooking) {
    back("Las reservas online no están disponibles en este momento.", keep);
  }
  const capabilities = resolvePublicBookingCapabilities(settings);
  const user = await getCurrentUser();
  if (!user && !capabilities.allowGuests) {
    back("Inicia sesión o crea una cuenta para unirte a la lista de espera.", keep);
  }
  if (user && !capabilities.allowRegistered) {
    back(
      "Las reservas públicas no están disponibles para cuentas registradas en este momento.",
      keep,
    );
  }
  const targetTypeRaw = field(formData, "targetType");
  const targetType =
    targetTypeRaw === "resource"
      ? "resource"
      : targetTypeRaw === "group_session"
        ? "group_session"
        : "service";
  let customerId: string | null = null;
  let guestName: string | null = null;
  let guestPhone: string | null = null;
  let guestEmail: string | null = null;
  if (user) {
    await linkCustomerForVerifiedUser(user.id);
    const customer = await prisma.customer.findUnique({
      where: { userId: user.id },
      select: {
        id: true,
        active: true,
        onlineBookingBlocked: true,
        onlineBookingBlockedUntil: true,
      },
    });
    if (!customer || !customer.active) {
      back("Completa tu perfil de cliente antes de unirte a la lista de espera.", keep);
    }
    if (isCustomerOnlineBlocked(customer)) {
      back(
        "No puedes realizar nuevas reservas online con este perfil. Contacta con el negocio.",
        keep,
      );
    }
    customerId = customer.id;
  } else {
    const firstName = field(formData, "firstName");
    const lastName = field(formData, "lastName");
    const phone = normalizePhone(field(formData, "phone"));
    const email = field(formData, "email").toLowerCase();
    if (!firstName || !lastName) back("Indica tu nombre y apellidos.", keep);
    if (!phone) back("Introduce un teléfono válido.", keep);
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      back("Indica un correo electrónico válido.", keep);
    }
    guestName = `${firstName} ${lastName}`.trim();
    guestPhone = phone;
    guestEmail = email;
  }
  const partyRaw = Number(field(formData, "partySize") || "1");
  const partySize = Number.isInteger(partyRaw) && partyRaw > 0 ? partyRaw : 1;
  let preferredTimeFrom: number | null = null;
  let preferredTimeTo: number | null = null;
  try {
    preferredTimeFrom = timeField(formData, "preferredTimeFrom");
    preferredTimeTo = timeField(formData, "preferredTimeTo");
  } catch (error) {
    if (error instanceof BookingError) back(error.message, keep);
    throw error;
  }
  let target = "";
  try {
    const entry = await createWaitlistEntry({
      customerId,
      guestName,
      guestPhone,
      guestEmail,
      targetType,
      serviceId: optional(formData, "serviceId"),
      resourceId: optional(formData, "resourceId"),
      sessionId: optional(formData, "sessionId"),
      staffId: optional(formData, "staffId"),
      preferredDateFrom: optional(formData, "preferredDateFrom"),
      preferredDateTo: optional(formData, "preferredDateTo"),
      preferredTimeFrom,
      preferredTimeTo,
      partySize,
      notes: optional(formData, "notes"),
      actor: customerAuditActor(user?.id ?? null, user ? "web" : "public"),
    });
    kickNotificationOutbox();
    if (user) {
      target = "/cuenta/lista-espera?creada=1";
    } else {
      const access = await issueWaitlistEntryAccessToken(entry.id);
      const targetLabel =
        targetType === "service"
          ? (
              await prisma.service.findUnique({
                where: { id: entry.serviceId ?? "" },
                select: { name: true },
              })
            )?.name
          : targetType === "resource"
            ? (
                await prisma.resource.findUnique({
                  where: { id: entry.resourceId ?? "" },
                  select: { name: true },
                })
              )?.name
            : (
                await prisma.groupSession.findUnique({
                  where: { id: entry.sessionId ?? "" },
                  select: { name: true },
                })
              )?.name;
      if (guestEmail) {
        await sendGuestWaitlistMessage({
          email: guestEmail,
          name: guestName ?? "Invitado",
          token: access.token,
          targetLabel: targetLabel ?? null,
        }).catch((error: unknown) => {
          console.error("No se pudo enviar el acceso a lista de espera", {
            entryId: entry.id,
            error: error instanceof Error ? error.message : String(error),
          });
        });
      }
      target = `/lista-espera/${encodeURIComponent(access.token)}`;
    }
  } catch (error) {
    if (error instanceof BookingError) back(error.message, keep);
    console.error("No se pudo crear la entrada pública de lista de espera", {
      error: error instanceof Error ? error.message : String(error),
    });
    back("No se pudo añadir a la lista de espera. Inténtalo de nuevo.", keep);
  }
  redirect(target);
}

export async function declineGuestWaitlistOfferAction(formData: FormData): Promise<void> {
  const token = field(formData, "token");
  const offerId = field(formData, "offerId");
  if (!token || !offerId) redirect("/lista-espera");
  if (await isRateLimited("guest-waitlist-action", 20, 15 * 60_000)) {
    backToken(token, "error", "Demasiados intentos. Espera unos minutos antes de volver a intentarlo.");
  }
  const entry = await getWaitlistEntryByAccessToken(token);
  if (!entry) redirect("/lista-espera");
  const offer = await prisma.waitlistOffer.findFirst({
    where: { id: offerId, entryId: entry.id },
    select: { id: true },
  });
  if (!offer) backToken(token, "error", "Oferta no encontrada.");
  try {
    await declineWaitlistOffer({ offerId });
  } catch (error) {
    if (error instanceof BookingError) backToken(token, "error", error.message);
    backToken(token, "error", "No se pudo declinar la oferta.");
  }
  backToken(token, "ok", "offer_declined");
}

export async function cancelGuestWaitlistEntryAction(formData: FormData): Promise<void> {
  const token = field(formData, "token");
  if (!token) redirect("/lista-espera");
  if (await isRateLimited("guest-waitlist-action", 20, 15 * 60_000)) {
    backToken(token, "error", "Demasiados intentos. Espera unos minutos antes de volver a intentarlo.");
  }
  const entry = await getWaitlistEntryByAccessToken(token);
  if (!entry) redirect("/lista-espera");
  try {
    await cancelWaitlistEntry({ entryId: entry.id });
  } catch (error) {
    if (error instanceof BookingError) backToken(token, "error", error.message);
    backToken(token, "error", "No se pudo cancelar la entrada.");
  }
  backToken(token, "ok", "entry_cancelled");
}

async function cleanupGuestCustomer(customerId: string): Promise<void> {
  try {
    const [bookings, series, entries, enrollments] = await Promise.all([
      prisma.booking.count({ where: { customerId } }),
      prisma.series.count({ where: { customerId } }),
      prisma.waitlistEntry.count({ where: { customerId } }),
      prisma.groupSessionEnrollment.count({ where: { customerId } }),
    ]);
    if (bookings === 0 && series === 0 && entries === 0 && enrollments === 0) {
      await prisma.customer.delete({ where: { id: customerId } });
    }
  } catch {
    // Limpieza best-effort; no ocultar el error original.
  }
}

export async function convertGuestWaitlistOfferAction(formData: FormData): Promise<void> {
  const token = field(formData, "token");
  const offerId = field(formData, "offerId");
  if (!token || !offerId) redirect("/lista-espera");
  if (await isRateLimited("guest-waitlist-action", 20, 15 * 60_000)) {
    backToken(token, "error", "Demasiados intentos. Espera unos minutos antes de volver a intentarlo.");
  }
  const entry = await getWaitlistEntryByAccessToken(token);
  if (!entry) redirect("/lista-espera");
  if (entry.status === "converted") {
    backToken(token, "error", "La entrada ya se convirtió.");
  }
  const offer = await prisma.waitlistOffer.findFirst({
    where: { id: offerId, entryId: entry.id },
    include: { entry: true },
  });
  if (!offer) backToken(token, "error", "Oferta no encontrada.");
  const settings = await prisma.businessSettings.findUnique({ where: { id: 1 } });
  let customerId = entry.customerId;
  if (!customerId && (!entry.guestEmail || !entry.guestPhone)) {
    backToken(token, "error", "La entrada de invitado necesita correo y teléfono para convertirla.");
  }
  let createdGuestCustomer = false;
  let target = "";
  try {
    if (!customerId) {
      const name = splitGuestName(entry.guestName ?? "Invitado");
      const resolved = await resolvePublicCustomer({
        userId: null,
        firstName: name.firstName,
        lastName: name.lastName,
        phone: entry.guestPhone,
        email: entry.guestEmail,
        channel: "public",
      });
      customerId = resolved.customerId;
      createdGuestCustomer = true;
    }
    const result = await convertWaitlistOffer({
      offerId,
      actor: customerAuditActor(null, "public"),
      customerId,
      serviceId: optional(formData, "serviceId"),
    });
    kickNotificationOutbox();
    if (entry.targetType === "group_session") {
      const enrollment = await prisma.groupSessionEnrollment.findUnique({
        where: { id: result.bookingId },
        include: { session: { select: { name: true } } },
      });
      const access = await issueGroupSessionEnrollmentAccessToken(result.bookingId);
      if (entry.guestEmail) {
        await sendGuestSessionEnrollmentMessage({
          email: entry.guestEmail,
          name: entry.guestName ?? "Invitado",
          sessionName: enrollment?.session.name ?? "Sesión",
          token: access.token,
        }).catch(() => undefined);
      }
      target = `/sesiones/inscripcion/${encodeURIComponent(access.token)}`;
    }
    if (!target) {
    const booking = await prisma.booking.findUnique({
      where: { id: result.bookingId },
      select: { id: true, reference: true },
    });
    if (!booking) throw new BookingError("Reserva convertida no encontrada.", "invalid");
    const guestName = entry.guestName ?? "Invitado";
    const guestEmail = entry.guestEmail ?? null;
    let accessToken: string | null = null;
    if (!settings?.onlineBooking) {
      // La conversión ya estaba validada por la oferta; el acceso de invitado
      // sigue siendo válido para gestionar la reserva creada.
    }
    const artifacts = await createGuestBookingArtifacts(booking.id, {
      requireVerification: Boolean(settings?.requireGuestVerification),
      method: settings?.guestVerificationMethod ?? "link",
    });
    accessToken = artifacts.accessToken;
    if (guestEmail) {
      try {
        if (artifacts.verification) {
          await sendGuestVerificationMessage({
            email: guestEmail,
            name: guestName,
            reference: booking.reference,
            method: artifacts.verification.method,
            verificationToken:
              artifacts.verification.method === "link" ? artifacts.verification.token : undefined,
            code: artifacts.verification.method === "otp" ? artifacts.verification.code : undefined,
            accessToken,
          });
        } else {
          await sendGuestAccessMessage({
            email: guestEmail,
            name: guestName,
            reference: booking.reference,
            accessToken,
          });
        }
      } catch (error) {
        console.error("No se pudo enviar el acceso tras convertir lista de espera", {
          bookingId: booking.id,
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
    target = `/reserva/${encodeURIComponent(accessToken)}`;
    }
  } catch (error) {
    if (createdGuestCustomer && customerId) {
      const count = await prisma.booking.count({ where: { customerId } }).catch(() => 1);
      if (count === 0) await cleanupGuestCustomer(customerId);
    }
    if (error instanceof BookingError) backToken(token, "error", error.message);
    console.error("No se pudo convertir la oferta pública de lista de espera", {
      entryId: entry.id,
      error: error instanceof Error ? error.message : String(error),
    });
    backToken(token, "error", "No se pudo convertir la oferta. Inténtalo de nuevo.");
  }
  redirect(target);
}
