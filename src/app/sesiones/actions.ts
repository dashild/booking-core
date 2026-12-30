"use server";

import { redirect } from "next/navigation";

import { customerAuditActor } from "../../domain/audit";
import { BookingError } from "../../domain/booking-error";
import {
  cancelGroupSessionEnrollment,
  confirmGroupSessionEnrollment,
  enrollGroupSession,
  getGroupSessionEnrollmentByAccessToken,
  issueGroupSessionEnrollmentAccessToken,
} from "../../domain/group-sessions";
import { resolvePublicCustomer } from "../../domain/public-customer";
import { resolvePublicBookingCapabilities } from "../../domain/public-booking-extensions";
import { kickNotificationOutbox } from "../../lib/outbox-kick";
import { prisma } from "../../lib/prisma";
import { isRateLimited } from "../../lib/rate-limit";
import { sendGuestSessionEnrollmentMessage } from "../../lib/public-access-emails";
import { getCurrentUser } from "../../lib/session";

function field(formData: FormData, key: string): string {
  return String(formData.get(key) ?? "").trim();
}

function optional(formData: FormData, key: string): string | null {
  const value = field(formData, key);
  return value || null;
}

function back(sessionId: string, error: string): never {
  redirect(`/sesiones/${encodeURIComponent(sessionId)}?error=${encodeURIComponent(error)}`);
}

function backToken(token: string, key: "error" | "ok", value: string): never {
  const query = new URLSearchParams();
  query.set(key, value);
  redirect(`/sesiones/inscripcion/${encodeURIComponent(token)}?${query.toString()}`);
}

export async function enrollSessionPublicAction(formData: FormData): Promise<void> {
  const sessionId = field(formData, "sessionId");
  if (!sessionId) redirect("/sesiones");
  if (await isRateLimited("public-session-enroll", 20, 15 * 60_000)) {
    back(sessionId, "Demasiados intentos. Espera unos minutos antes de volver a intentarlo.");
  }
  if (formData.get("privacyAccepted") !== "on") {
    back(sessionId, "Debes aceptar la política de privacidad para continuar.");
  }
  const settings = await prisma.businessSettings.findUnique({ where: { id: 1 } });
  if (!settings?.onlineBooking) {
    back(sessionId, "Las reservas online no están disponibles en este momento.");
  }
  const capabilities = resolvePublicBookingCapabilities(settings);
  const user = await getCurrentUser();
  if (!user && !capabilities.allowGuests) {
    back(sessionId, "Inicia sesión o crea una cuenta para inscribirte.");
  }
  if (user && !capabilities.allowRegistered) {
    back(
      sessionId,
      "Las reservas públicas no están disponibles para cuentas registradas en este momento.",
    );
  }
  const seatsRaw = Number(field(formData, "seatsCount") || "1");
  const seatsCount = Number.isInteger(seatsRaw) && seatsRaw > 0 ? seatsRaw : 1;
  const session = await prisma.groupSession.findFirst({
    where: { id: sessionId, active: true, archivedAt: null, visibility: "open" },
    select: { id: true, name: true, endsAt: true },
  });
  if (!session || session.endsAt.getTime() <= Date.now()) {
    back(sessionId, "La sesión no está disponible.");
  }
  let customerId: string;
  let displayName = "";
  let email = "";
  try {
    const resolved = await resolvePublicCustomer({
      userId: user?.id ?? null,
      firstName: optional(formData, "firstName"),
      lastName: optional(formData, "lastName"),
      phone: optional(formData, "phone"),
      email: optional(formData, "email"),
      channel: user ? "web" : "public",
    });
    customerId = resolved.customerId;
    displayName = resolved.displayName;
    email = resolved.email;
  } catch (error) {
    if (error instanceof BookingError) back(sessionId, error.message);
    throw error;
  }
  let target = "";
  try {
    const enrollment = await enrollGroupSession({
      sessionId,
      customerId,
      seatsCount,
      participantNames: field(formData, "participantNames")
        .split(/[\n,]+/)
        .map((value) => value.trim())
        .filter(Boolean),
      notes: optional(formData, "notes"),
      requireOpen: true,
      actor: customerAuditActor(user?.id ?? null, user ? "web" : "public"),
    });
    kickNotificationOutbox();
    if (user) {
      target = "/cuenta/sesiones?creada=1";
    } else {
      const access = await issueGroupSessionEnrollmentAccessToken(enrollment.id);
      await sendGuestSessionEnrollmentMessage({
        email,
        name: displayName,
        sessionName: session.name,
        token: access.token,
      }).catch((error: unknown) => {
        console.error("No se pudo enviar el acceso de inscripción a la sesión", {
          enrollmentId: enrollment.id,
          error: error instanceof Error ? error.message : String(error),
        });
      });
      target = `/sesiones/inscripcion/${encodeURIComponent(access.token)}`;
    }
  } catch (error) {
    if (error instanceof BookingError) back(sessionId, error.message);
    console.error("No se pudo inscribir en la sesión pública", {
      sessionId,
      error: error instanceof Error ? error.message : String(error),
    });
    back(sessionId, "No se pudo completar la inscripción. Inténtalo de nuevo.");
  }
  redirect(target);
}

export async function confirmGuestSessionEnrollmentAction(formData: FormData): Promise<void> {
  const token = field(formData, "token");
  if (!token) redirect("/sesiones");
  if (await isRateLimited("guest-session-confirm", 20, 15 * 60_000)) {
    backToken(token, "error", "Demasiados intentos. Espera unos minutos antes de volver a intentarlo.");
  }
  const enrollment = await getGroupSessionEnrollmentByAccessToken(token);
  if (!enrollment) redirect("/sesiones");
  try {
    await confirmGroupSessionEnrollment({
      enrollmentId: enrollment.id,
      customerId: enrollment.customerId,
    });
    kickNotificationOutbox();
  } catch (error) {
    if (error instanceof BookingError) backToken(token, "error", error.message);
    console.error("No se pudo confirmar la inscripción invitada", {
      enrollmentId: enrollment.id,
      error: error instanceof Error ? error.message : String(error),
    });
    backToken(token, "error", "No se pudo confirmar la inscripción. Inténtalo de nuevo.");
  }
  backToken(token, "ok", "confirmada");
}

export async function cancelGuestSessionEnrollmentAction(formData: FormData): Promise<void> {
  const token = field(formData, "token");
  if (!token) redirect("/sesiones");
  if (await isRateLimited("guest-session-cancel", 20, 15 * 60_000)) {
    backToken(token, "error", "Demasiados intentos. Espera unos minutos antes de volver a intentarlo.");
  }
  const enrollment = await getGroupSessionEnrollmentByAccessToken(token);
  if (!enrollment) redirect("/sesiones");
  const seatIds = formData
    .getAll("seatId")
    .map((value) => String(value).trim())
    .filter(Boolean);
  const seatsRaw = field(formData, "seatsCount");
  const seatsCount = seatsRaw ? Number(seatsRaw) : undefined;
  if (seatsCount !== undefined && (!Number.isInteger(seatsCount) || seatsCount < 1)) {
    backToken(token, "error", "Número de plazas a cancelar no válido.");
  }
  try {
    await cancelGroupSessionEnrollment({
      enrollmentId: enrollment.id,
      customerId: enrollment.customerId,
      ...(seatIds.length > 0 ? { seatIds } : {}),
      ...(seatsCount !== undefined ? { seatsCount } : {}),
      reason: optional(formData, "reason"),
    });
    kickNotificationOutbox();
  } catch (error) {
    if (error instanceof BookingError) backToken(token, "error", error.message);
    console.error("No se pudo cancelar la inscripción invitada", {
      enrollmentId: enrollment.id,
      error: error instanceof Error ? error.message : String(error),
    });
    backToken(token, "error", "No se pudo cancelar la inscripción. Inténtalo de nuevo.");
  }
  backToken(token, "ok", "cancelada");
}
