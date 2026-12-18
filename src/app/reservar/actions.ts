"use server";

import { createHash } from "node:crypto";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";

import { localTimeToInstant } from "../../domain/availability";
import { BookingError, createBooking } from "../../domain/bookings";
import { normalizeOptionalEmail, normalizePhone } from "../../domain/phone";
import { parseTimeInput } from "../../domain/settings";
import { prisma } from "../../lib/prisma";
import { getCurrentUser } from "../../lib/session";

const bookingSchema = z.object({
  serviceId: z.string().min(1).max(64),
  staffId: z.string().min(1).max(64),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  time: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/),
  firstName: z.string().trim().max(120).optional().default(""),
  lastName: z.string().trim().max(120).optional().default(""),
  phone: z.string().trim().max(32).optional().default(""),
  email: z.preprocess(
    (value) => (typeof value === "string" && value.trim() === "" ? "" : value),
    z.union([z.literal(""), z.string().trim().toLowerCase().email().max(254)]),
  ),
  customerNotes: z.string().trim().max(2000).optional().default(""),
});

const WINDOW_MS = 15 * 60_000;
const MAX_ATTEMPTS = 20;

function back(
  selection: { serviceId?: string; staffId?: string; date?: string; time?: string },
  error: string,
): never {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(selection)) {
    if (value && /^[a-zA-Z0-9 _:-]{1,64}$/.test(value)) query.set(key, value);
  }
  query.set("error", error);
  redirect(`/reservar?${query.toString()}`);
}

async function checkRateLimit(): Promise<boolean> {
  const store = await headers();
  const ip = store.get("cf-connecting-ip")
    ?? store.get("x-forwarded-for")?.split(",")[0]?.trim()
    ?? "local";
  const secret = process.env.BETTER_AUTH_SECRET ?? "development-only";
  const key = createHash("sha256").update(`${ip}:${secret}:public-booking`).digest("hex");
  const since = new Date(Date.now() - WINDOW_MS);
  await prisma.rateLimitEvent.deleteMany({ where: { createdAt: { lt: since } } });
  const count = await prisma.rateLimitEvent.count({ where: { key, createdAt: { gte: since } } });
  if (count >= MAX_ATTEMPTS) return true;
  await prisma.rateLimitEvent.create({ data: { key } });
  return false;
}

export async function createPublicBooking(formData: FormData): Promise<void> {
  const parsed = bookingSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    back({}, "Revisa los datos de la reserva.");
  }
  const input = parsed.data;
  const selection = {
    serviceId: input.serviceId,
    staffId: input.staffId,
    date: input.date,
    time: input.time,
  };
  if (await checkRateLimit()) {
    back(selection, "Demasiados intentos. Espera unos minutos antes de volver a intentarlo.");
  }
  if (formData.get("privacyAccepted") !== "on") {
    back(selection, "Debes aceptar la política de privacidad para continuar.");
  }

  const settings = await prisma.businessSettings.findUnique({
    where: { id: 1 },
    select: { onlineBooking: true, allowGuests: true, timezone: true },
  });
  if (!settings?.onlineBooking) {
    back(selection, "Las reservas online no están disponibles en este momento.");
  }
  const timezone = settings.timezone;
  const user = await getCurrentUser();
  let customerId: string;

  try {
    if (!user) {
      if (!settings.allowGuests) {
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
      const existing = await prisma.customer.findUnique({ where: { phone }, select: { id: true, active: true } });
      if (existing) {
        if (!existing.active) back(selection, "El cliente no está activo.");
        customerId = existing.id;
      } else {
        const created = await prisma.customer.create({
          data: {
            firstName: input.firstName,
            lastName: input.lastName,
            phone,
            email: normalizeOptionalEmail(input.email) as string | null,
          },
          select: { id: true },
        });
        customerId = created.id;
      }
    } else {
      const linked = await prisma.customer.findUnique({
        where: { userId: user.id },
        select: { id: true, active: true },
      });
      if (linked) {
        if (!linked.active) back(selection, "El cliente no está activo.");
        customerId = linked.id;
      } else {
        if (!input.phone) back(selection, "Añade un teléfono para completar tu perfil de cliente.");
        const phone = normalizePhone(input.phone);
        if (!phone) back(selection, "Introduce un teléfono válido.");
        const [fallbackFirst, ...rest] = user.name.trim().split(/\s+/);
        const firstName = input.firstName || fallbackFirst || "Cliente";
        const lastName = input.lastName || rest.join(" ") || ".";
        try {
          const created = await prisma.customer.create({
            data: {
              firstName,
              lastName,
              phone,
              email: input.email || user.email?.toLowerCase() || null,
              userId: user.id,
            },
            select: { id: true },
          });
          customerId = created.id;
        } catch {
          back(selection, "No se pudo crear el perfil: el teléfono ya existe en otro cliente. Contacta con el negocio.");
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
    const booking = await createBooking({
      customerId: customerId!,
      serviceId: input.serviceId,
      staffId: input.staffId,
      startsAt: localTimeToInstant(input.date, minute, timezone),
      source: "online",
      customerNotes: input.customerNotes || null,
    });
    redirect(`/reservar/confirmacion?ref=${encodeURIComponent(booking.reference)}`);
  } catch (error) {
    if (error instanceof BookingError) back(selection, error.message);
    throw error;
  }
}
