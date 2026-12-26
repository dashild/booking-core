import type {
  BookingStatus,
  BookingSource,
  GroupSession,
  GroupSessionVisibility,
} from "@prisma/client";

import { prisma } from "../lib/prisma";

export type IcsLocale = "es" | "en";

export interface IcsCalendarEvent {
  uid: string;
  startsAt: Date;
  endsAt: Date;
  sequence: number;
  status: "CONFIRMED" | "TENTATIVE" | "CANCELLED";
  summary: string;
  description?: string | null;
  location?: string | null;
  stamp?: Date;
}

export interface IcsBusinessInfo {
  name: string;
  address?: string | null;
  city?: string | null;
  timezone: string;
}

/** Escapa texto según RFC 5545 (backslash, punto y coma, coma y saltos). */
export function escapeIcsText(value: string): string {
  return value
    .replaceAll("\\", "\\\\")
    .replaceAll(";", "\\;")
    .replaceAll(",", "\\,")
    .replace(/\r\n|\r|\n/g, "\\n");
}

/**
 * Pliega líneas a 75 octetos UTF-8 como máximo sin partir caracteres
 * multibyte, usando CRLF + espacio como continuación.
 */
export function foldIcsLine(line: string): string {
  if (Buffer.byteLength(line, "utf8") <= 75) return line;
  const chunks: string[] = [];
  let current = "";
  let currentBytes = 0;
  let firstLine = true;
  for (const char of line) {
    const charBytes = Buffer.byteLength(char, "utf8");
    const limit = firstLine ? 75 : 74;
    if (currentBytes + charBytes > limit) {
      chunks.push(current);
      current = char;
      currentBytes = charBytes;
      firstLine = false;
    } else {
      current += char;
      currentBytes += charBytes;
    }
  }
  if (current.length > 0) chunks.push(current);
  return chunks.join("\r\n ");
}

export function formatIcsUtc(date: Date): string {
  const pad = (value: number) => String(value).padStart(2, "0");
  return (
    `${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `T${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`
  );
}

export function icsLocaleFrom(locale: string | null | undefined): IcsLocale {
  return locale?.toLowerCase().startsWith("en") ? "en" : "es";
}

export function bookingStatusToIcsStatus(
  status: BookingStatus,
): IcsCalendarEvent["status"] {
  if (status === "cancelled" || status === "expired") return "CANCELLED";
  if (status === "pending") return "TENTATIVE";
  return "CONFIRMED";
}

export function bookingUid(bookingId: string): string {
  return `booking-${bookingId}@booking-core`;
}

export function sessionUid(sessionId: string): string {
  return `group-session-${sessionId}@booking-core`;
}

export function seriesOccurrenceUid(
  seriesId: string,
  occurrenceKey: string | null | undefined,
  bookingId: string,
): string {
  return occurrenceKey
    ? `series-${seriesId}-${occurrenceKey}@booking-core`
    : bookingUid(bookingId);
}

function builderLines(event: IcsCalendarEvent): string[] {
  const lines = [
    "BEGIN:VEVENT",
    `UID:${escapeIcsText(event.uid)}`,
    `DTSTAMP:${formatIcsUtc(event.stamp ?? new Date())}`,
    `DTSTART:${formatIcsUtc(event.startsAt)}`,
    `DTEND:${formatIcsUtc(event.endsAt)}`,
    `SEQUENCE:${Math.max(0, Math.trunc(event.sequence))}`,
    `STATUS:${event.status}`,
    `SUMMARY:${escapeIcsText(event.summary)}`,
  ];
  if (event.description) {
    lines.push(`DESCRIPTION:${escapeIcsText(event.description)}`);
  }
  if (event.location) {
    lines.push(`LOCATION:${escapeIcsText(event.location)}`);
  }
  lines.push("END:VEVENT");
  return lines;
}

export function generateIcs(input: {
  events: readonly IcsCalendarEvent[];
  locale?: IcsLocale;
}): string {
  const locale = input.locale ?? "es";
  const prodId =
    locale === "en"
      ? "-//Booking Core//Booking Core 1.0//EN"
      : "-//Booking Core//Booking Core 1.0//ES";
  const lines: string[] = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    `PRODID:${prodId}`,
    "CALSCALE:GREGORIAN",
    "METHOD:PUBLISH",
  ];
  for (const event of input.events) {
    lines.push(...builderLines(event));
  }
  lines.push("END:VCALENDAR");
  return `${lines.map((line) => foldIcsLine(line)).join("\r\n")}\r\n`;
}

export function businessLocation(
  business: Pick<IcsBusinessInfo, "address" | "city">,
): string | null {
  const parts = [business.address, business.city]
    .map((part) => part?.trim())
    .filter((part): part is string => Boolean(part));
  return parts.length > 0 ? parts.join(", ") : null;
}

export interface BookingIcsSource {
  id: string;
  reference: string;
  status: BookingStatus;
  startsAt: Date;
  endsAt: Date;
  version: number;
  updatedAt: Date;
  serviceName: string;
  seriesId?: string | null;
  occurrenceKey?: string | null;
  staffName?: string | null;
  customerNotes?: string | null;
  internalNotes?: string | null;
}

export function buildBookingEvent(input: {
  booking: BookingIcsSource;
  business: IcsBusinessInfo;
  locale: IcsLocale;
  now?: Date;
}): IcsCalendarEvent {
  const { booking, business, locale } = input;
  const status = bookingStatusToIcsStatus(booking.status);
  const summary =
    locale === "en"
      ? `${booking.serviceName} — ${business.name}`
      : `${booking.serviceName} — ${business.name}`;
  const parts: string[] = [];
  if (locale === "en") {
    parts.push(`Reference: ${booking.reference}`);
    if (booking.staffName) parts.push(`Professional: ${booking.staffName}`);
    if (booking.seriesId) parts.push("Recurring appointment");
    if (status === "CANCELLED") parts.push("Appointment cancelled");
  } else {
    parts.push(`Referencia: ${booking.reference}`);
    if (booking.staffName) parts.push(`Profesional: ${booking.staffName}`);
    if (booking.seriesId) parts.push("Cita recurrente");
    if (status === "CANCELLED") parts.push("Cita cancelada");
  }
  // Las notas internas nunca se incluyen en el archivo descargable.
  return {
    uid: seriesOccurrenceUid(
      booking.seriesId ?? "",
      booking.occurrenceKey,
      booking.id,
    ),
    startsAt: booking.startsAt,
    endsAt: booking.endsAt,
    sequence: booking.version,
    status,
    summary,
    description: parts.join("\n"),
    location: businessLocation(business),
    stamp: booking.updatedAt,
  };
}

export async function loadIcsBusiness(): Promise<IcsBusinessInfo & {
  locale: string;
}> {
  const settings = await prisma.businessSettings.findUnique({
    where: { id: 1 },
    select: {
      name: true,
      address: true,
      city: true,
      timezone: true,
      locale: true,
    },
  });
  return {
    name: settings?.name ?? "Booking Core",
    address: settings?.address ?? null,
    city: settings?.city ?? null,
    timezone: settings?.timezone ?? "Europe/Madrid",
    locale: settings?.locale ?? "es-ES",
  };
}

export async function generateBookingIcs(
  bookingId: string,
  options: { locale?: string | null; now?: Date } = {},
): Promise<{ ics: string; filename: string; reference: string } | null> {
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    select: {
      id: true,
      reference: true,
      status: true,
      startsAt: true,
      endsAt: true,
      version: true,
      updatedAt: true,
      customerNotes: true,
      internalNotes: true,
      seriesId: true,
      occurrenceKey: true,
      service: { select: { name: true } },
      staff: { select: { firstName: true, lastName: true } },
      items: {
        orderBy: { order: "asc" },
        take: 1,
        select: { serviceNameSnapshot: true },
      },
    },
  });
  if (!booking) return null;
  const business = await loadIcsBusiness();
  const locale = icsLocaleFrom(options.locale ?? business.locale);
  const staffName = booking.staff
    ? `${booking.staff.firstName} ${booking.staff.lastName}`.trim()
    : null;
  const ics = generateIcs({
    locale,
    events: [
      buildBookingEvent({
        locale,
        business,
        booking: {
          id: booking.id,
          reference: booking.reference,
          status: booking.status,
          startsAt: booking.startsAt,
          endsAt: booking.endsAt,
          version: booking.version,
          updatedAt: booking.updatedAt,
          serviceName:
            booking.items[0]?.serviceNameSnapshot ?? booking.service.name,
          seriesId: booking.seriesId,
          occurrenceKey: booking.occurrenceKey,
          staffName,
          customerNotes: booking.customerNotes,
          internalNotes: booking.internalNotes,
        },
      }),
    ],
  });
  return {
    ics,
    filename: `reserva-${booking.reference}.ics`,
    reference: booking.reference,
  };
}

export interface SessionIcsSource {
  id: string;
  name: string;
  description: string | null;
  startsAt: Date;
  endsAt: Date;
  active: boolean;
  archivedAt: Date | null;
  updatedAt: Date;
  capacityMax: number;
  priceMode: "per_place" | "fixed";
  priceCents: number;
  currency: string;
  visibility: GroupSessionVisibility;
  staffName?: string | null;
}

export function buildSessionEvent(input: {
  session: SessionIcsSource;
  business: IcsBusinessInfo;
  locale: IcsLocale;
}): IcsCalendarEvent {
  const { session, business, locale } = input;
  const cancelled = !session.active || session.archivedAt !== null;
  const parts =
    locale === "en"
      ? [
          session.description?.trim() ?? "",
          session.staffName ? `Professional: ${session.staffName}` : "",
          cancelled ? "Session cancelled" : "",
        ]
      : [
          session.description?.trim() ?? "",
          session.staffName ? `Profesional: ${session.staffName}` : "",
          cancelled ? "Sesión cancelada" : "",
        ];
  return {
    uid: sessionUid(session.id),
    startsAt: session.startsAt,
    endsAt: session.endsAt,
    sequence: 0,
    status: cancelled ? "CANCELLED" : "CONFIRMED",
    summary: `${session.name} — ${business.name}`,
    description: parts.filter(Boolean).join("\n") || null,
    location: businessLocation(business),
    stamp: session.updatedAt,
  };
}

export async function generateSessionIcs(
  sessionId: string,
): Promise<{
  ics: string;
  filename: string;
  session: GroupSession;
} | null> {
  const session = await prisma.groupSession.findUnique({
    where: { id: sessionId },
    include: { staff: { select: { firstName: true, lastName: true } } },
  });
  if (!session) return null;
  const business = await loadIcsBusiness();
  const locale = icsLocaleFrom(business.locale);
  const ics = generateIcs({
    locale,
    events: [
      buildSessionEvent({
        locale,
        business,
        session: {
          id: session.id,
          name: session.name,
          description: session.description,
          startsAt: session.startsAt,
          endsAt: session.endsAt,
          active: session.active,
          archivedAt: session.archivedAt,
          updatedAt: session.updatedAt,
          capacityMax: session.capacityMax,
          priceMode: session.priceMode,
          priceCents: session.priceCents,
          currency: session.currency,
          visibility: session.visibility,
          staffName: session.staff
            ? `${session.staff.firstName} ${session.staff.lastName}`.trim()
            : null,
        },
      }),
    ],
  });
  return {
    ics,
    filename: `sesion-${session.id}.ics`,
    session,
  };
}

export async function generateSeriesIcs(
  seriesId: string,
): Promise<{
  ics: string;
  filename: string;
  series: {
    id: string;
    customerId: string;
    staffId: string | null;
    name: string | null;
  };
} | null> {
  const series = await prisma.series.findUnique({
    where: { id: seriesId },
    select: {
      id: true,
      name: true,
      customerId: true,
      staffId: true,
      bookings: {
        orderBy: [{ startsAt: "asc" }, { id: "asc" }],
        select: {
          id: true,
          reference: true,
          status: true,
          startsAt: true,
          endsAt: true,
          version: true,
          updatedAt: true,
          seriesId: true,
          occurrenceKey: true,
          service: { select: { name: true } },
          staff: { select: { firstName: true, lastName: true } },
          items: {
            orderBy: { order: "asc" },
            take: 1,
            select: { serviceNameSnapshot: true },
          },
        },
      },
    },
  });
  if (!series) return null;
  const business = await loadIcsBusiness();
  const locale = icsLocaleFrom(business.locale);
  const events: IcsCalendarEvent[] = series.bookings.map((booking) =>
    buildBookingEvent({
      locale,
      business,
      booking: {
        id: booking.id,
        reference: booking.reference,
        status: booking.status,
        startsAt: booking.startsAt,
        endsAt: booking.endsAt,
        version: booking.version,
        updatedAt: booking.updatedAt,
        serviceName:
          booking.items[0]?.serviceNameSnapshot ?? booking.service.name,
        seriesId: booking.seriesId ?? series.id,
        occurrenceKey: booking.occurrenceKey,
        staffName: booking.staff
          ? `${booking.staff.firstName} ${booking.staff.lastName}`.trim()
          : null,
      },
    }),
  );
  if (events.length === 0) {
    // Serie aún sin ocurrencias materializadas: el archivo sigue siendo válido.
    events.push({
      uid: `series-${series.id}@booking-core`,
      startsAt: new Date(),
      endsAt: new Date(Date.now() + 60_000),
      sequence: 0,
      status: "CANCELLED",
      summary: `${series.name ?? "Serie"} — ${business.name}`,
      description: locale === "en" ? "Series has no occurrences" : "La serie no tiene ocurrencias",
      location: businessLocation(business),
    });
  }
  return {
    ics: generateIcs({ locale, events }),
    filename: `serie-${series.id}.ics`,
    series: {
      id: series.id,
      customerId: series.customerId,
      staffId: series.staffId,
      name: series.name,
    },
  };
}

export type { BookingSource };
