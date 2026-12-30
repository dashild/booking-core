"use server";

import { redirect } from "next/navigation";

import { BookingError } from "../../../domain/booking-error";
import { CustomerExtensionError } from "../../../domain/customer-extensions";
import { previewSeries, createCustomerSeries, createGuestPublicSeries } from "../../../domain/series";
import { createGuestBookingArtifacts } from "../../../domain/guest-access";
import { resolvePublicCustomer } from "../../../domain/public-customer";
import { resolvePublicBookingCapabilities } from "../../../domain/public-booking-extensions";
import { sendGuestSeriesMessage } from "../../../lib/public-access-emails";
import { parseTimeInput } from "../../../domain/settings";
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

function back(error: string, formData?: FormData): never {
  const query = new URLSearchParams();
  if (formData) {
    for (const key of [
      "serviceId",
      "variantId",
      "packId",
      "staffId",
      "frequency",
      "intervalCount",
      "startDate",
      "endDate",
      "count",
      "time",
      "monthMissingPolicy",
      "skipDates",
    ]) {
      const value = field(formData, key);
      if (value) query.set(key, value);
    }
  }
  query.set("error", error);
  redirect(`/reservar/series?${query.toString()}`);
}

export async function createPublicSeriesAction(formData: FormData): Promise<void> {
  if (await isRateLimited("public-series", 10, 30 * 60_000)) {
    back("Demasiados intentos. Espera unos minutos antes de volver a intentarlo.", formData);
  }
  if (formData.get("privacyAccepted") !== "on") {
    back("Debes aceptar la política de privacidad para continuar.", formData);
  }
  const settings = await prisma.businessSettings.findUnique({ where: { id: 1 } });
  if (!settings?.onlineBooking || !settings.allowPublicSeries) {
    back("La reserva de series online no está disponible en este momento.", formData);
  }
  const capabilities = resolvePublicBookingCapabilities(settings);
  const user = await getCurrentUser();
  if (user && (user.role !== "customer" || !user.emailVerified)) {
    back("Inicia sesión con tu cuenta de cliente para crear una serie.", formData);
  }
  if (!user && !capabilities.allowGuests) {
    back("Inicia sesión con tu cuenta de cliente para crear una serie.", formData);
  }
  if (user && !capabilities.allowRegistered) {
    back(
      "Las reservas públicas no están disponibles para cuentas registradas en este momento.",
      formData,
    );
  }
  let registeredCustomerId: string | null = null;
  if (user) {
    const customer = await prisma.customer.findUnique({
      where: { userId: user.id },
      select: { id: true, active: true },
    });
    if (!customer || !customer.active) {
      back("Completa tu perfil de cliente antes de crear una serie.", formData);
    }
    registeredCustomerId = customer.id;
  }
  const timeMinute = parseTimeInput(field(formData, "time"), false);
  if (timeMinute === null) back("La hora de la serie no es válida.", formData);
  const startDate = field(formData, "startDate");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
    back("Indica una fecha de inicio válida.", formData);
  }
  const endDate = optional(formData, "endDate");
  if (endDate && !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
    back("Indica una fecha de fin válida.", formData);
  }
  const frequencyRaw = field(formData, "frequency");
  const frequency = ["daily", "weekly", "biweekly", "monthly"].includes(frequencyRaw)
    ? (frequencyRaw as "daily" | "weekly" | "biweekly" | "monthly")
    : "weekly";
  const monthPolicyRaw = field(formData, "monthMissingPolicy");
  const monthMissingPolicy: "omit" | "adjust" =
    monthPolicyRaw === "adjust" ? "adjust" : "omit";
  const intervalRaw = Number(field(formData, "intervalCount") || "1");
  const countRaw = field(formData, "count");
  const count = countRaw ? Number(countRaw) : null;
  const serviceId = field(formData, "serviceId");
  const staffId = field(formData, "staffId");
  if (!serviceId || !staffId) {
    back("Selecciona servicio y profesional para la serie.", formData);
  }
  const base = {
    serviceId,
    variantId: optional(formData, "variantId"),
    staffId,
    resourceId: null,
    packId: optional(formData, "packId"),
    frequency,
    intervalCount: Number.isInteger(intervalRaw) && intervalRaw > 0 ? intervalRaw : 1,
    startDate,
    endDate,
    count: count !== null && Number.isInteger(count) && count > 0 ? count : null,
    monthMissingPolicy,
    timeOfDayMinute: timeMinute,
    source: "online" as const,
    customerNotes: optional(formData, "customerNotes"),
    name: optional(formData, "name"),
    now: new Date(),
  };
  let guestCustomer: { customerId: string; email: string; name: string } | null = null;
  if (!user) {
    try {
      const resolved = await resolvePublicCustomer({
        userId: null,
        firstName: field(formData, "firstName") || null,
        lastName: field(formData, "lastName") || null,
        phone: field(formData, "phone") || null,
        email: field(formData, "email") || null,
        channel: "public",
      });
      guestCustomer = {
        customerId: resolved.customerId,
        email: resolved.email,
        name: resolved.displayName,
      };
    } catch (error) {
      if (error instanceof BookingError) back(error.message, formData);
      throw error;
    }
  }
  const customerId = registeredCustomerId ?? guestCustomer!.customerId;
  let target = "/cuenta/series?creada=1";
  try {
    const skipDates = new Set(
      field(formData, "skipDates")
        .split(/[\s,]+/)
        .map((value) => value.trim())
        .filter(Boolean),
    );
    if (formData.get("excludeConflicts") === "on") {
      const preview = await previewSeries({
        ...base,
        customerId,
        skipDates: [...skipDates],
      });
      for (const occurrence of preview.occurrences) {
        if (occurrence.status === "conflict") skipDates.add(occurrence.date);
      }
    }
    if (user) {
      await createCustomerSeries({
        ...base,
        customerId,
        skipDates: [...skipDates].sort(),
        customerUserId: user.id,
      });
    } else {
      const created = await createGuestPublicSeries({
        ...base,
        customerId,
        skipDates: [...skipDates].sort(),
      });
      const firstBookingId = created.bookingIds[0];
      if (!firstBookingId) throw new BookingError("La serie no tiene ocurrencias.", "invalid");
      const artifacts = await createGuestBookingArtifacts(firstBookingId, {
        requireVerification: false,
        method: "link",
      });
      const firstBooking = await prisma.booking.findUnique({
        where: { id: firstBookingId },
        select: { reference: true },
      });
      if (guestCustomer) {
        await sendGuestSeriesMessage({
          email: guestCustomer.email,
          name: guestCustomer.name,
          seriesName: field(formData, "name") || base.name || "Serie",
          reference: firstBooking?.reference ?? "",
          token: artifacts.accessToken,
        }).catch((error: unknown) => {
          console.error("No se pudo enviar el acceso a la serie invitada", {
            seriesId: created.series.id,
            error: error instanceof Error ? error.message : String(error),
          });
        });
      }
      target = `/reserva/${encodeURIComponent(artifacts.accessToken)}`;
    }
  } catch (error) {
    if (!user && guestCustomer) {
      try {
        const [bookings, series, entries, enrollments] = await Promise.all([
          prisma.booking.count({ where: { customerId: guestCustomer.customerId } }),
          prisma.series.count({ where: { customerId: guestCustomer.customerId } }),
          prisma.waitlistEntry.count({ where: { customerId: guestCustomer.customerId } }),
          prisma.groupSessionEnrollment.count({ where: { customerId: guestCustomer.customerId } }),
        ]);
        if (bookings === 0 && series === 0 && entries === 0 && enrollments === 0) {
          await prisma.customer.delete({ where: { id: guestCustomer.customerId } });
        }
      } catch {
        // Limpieza best-effort.
      }
    }
    if (error instanceof BookingError) back(error.message, formData);
    if (error instanceof CustomerExtensionError) back(error.message, formData);
    console.error("No se pudo crear la serie pública", {
      userId: user?.id ?? null,
      error: error instanceof Error ? error.message : String(error),
    });
    back("No se pudo crear la serie. Inténtalo de nuevo.", formData);
  }
  redirect(target);
}
