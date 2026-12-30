import type {
  BookingSource,
  Prisma,
  PrismaClient,
  Series,
  SeriesFrequency,
  SeriesMonthMissingPolicy,
} from "@prisma/client";
import { Temporal } from "@js-temporal/polyfill";

import { prisma } from "../lib/prisma";
import {
  AUDIT_EVENT_TYPES,
  customerAuditActor,
  resolveAuditActor,
  writeAuditEvent,
} from "./audit";
import { BookingError } from "./booking-error";
import {
  assertQuoteAvailability,
  buildBookingQuote,
  confirmBookingQuoteInTx,
  rescheduleQuoteBookingInTx,
  type BookingQuoteRequest,
  type QuoteItemRequest,
} from "./booking-quote";
import { resolveEffectiveService } from "./catalog";
import { loadEffectiveScheduleWindows } from "./h3-schedules";
import { hashIdempotencyRequest, IDEMPOTENCY_TTL_MS } from "./idempotency";
import { lockOccupancyScopes } from "./locks";
import { cancelBookingInTransaction } from "./booking-lifecycle";
import { deriveBookingDisplayStatus } from "./booking-status-view";
import { requireUserPermission } from "./rbac";
import {
  assertEmailNotBlockedForOnlineBooking,
  isCustomerOnlineBlocked,
} from "./customer-contacts";
import { getCustomerBookingActions } from "./customer-bookings";
import { readBookingPolicySnapshot } from "./booking-policy";
import { listPublicQuoteEligibleStaff } from "./public-booking";
import {
  createResourceOnlyBookingInTx,
  getResourceAvailability,
} from "./resources";
import { dateInTimeZone, localTimeToInstant } from "./time";

type DbClient = Prisma.TransactionClient | PrismaClient;

export const SERIES_HARD_MAX_OCCURRENCES = 60;

export interface SeriesOccurrencePlanInput {
  frequency: SeriesFrequency;
  intervalCount?: number;
  startDate: string;
  endDate?: string | null;
  count?: number | null;
  monthMissingPolicy?: SeriesMonthMissingPolicy;
  maxOccurrences?: number;
}

export interface SeriesOccurrencePlan {
  dates: string[];
  /** Meses omitidos (formato YYYY-MM) cuando la política mensual es `omit`. */
  skipped: string[];
  maxOccurrences: number;
}

function parseDate(value: string, label: string): Temporal.PlainDate {
  try {
    return Temporal.PlainDate.from(value);
  } catch {
    throw new BookingError(`${label} no es válida.`, "invalid");
  }
}

/**
 * Plan determinista de ocurrencias de una serie. Aplica límites (máximo
 * configurable, tope duro 60 y ventana máxima de 1 año) y la política de días
 * inexistentes 29-31 en frecuencia mensual (`omit` o `adjust`).
 */
export function planSeriesOccurrences(
  input: SeriesOccurrencePlanInput,
  limits: { maxOccurrences: number; now?: Date } = { maxOccurrences: 60 },
): SeriesOccurrencePlan {
  const hardCap = Math.min(SERIES_HARD_MAX_OCCURRENCES, limits.maxOccurrences);
  const maxOccurrences = input.maxOccurrences ?? hardCap;
  if (
    !Number.isInteger(maxOccurrences) ||
    maxOccurrences < 1 ||
    maxOccurrences > hardCap
  ) {
    throw new BookingError(
      `El máximo de ocurrencias debe estar entre 1 y ${hardCap}.`,
      "invalid",
    );
  }
  const intervalCount = input.intervalCount ?? 1;
  if (!Number.isInteger(intervalCount) || intervalCount < 1) {
    throw new BookingError("El intervalo de la serie no es válido.", "invalid");
  }
  if (!input.endDate && !input.count) {
    throw new BookingError(
      "La serie necesita una fecha de fin o un número de ocurrencias.",
      "invalid",
    );
  }
  if (input.count !== undefined && input.count !== null) {
    if (
      !Number.isInteger(input.count) ||
      input.count < 1 ||
      input.count > maxOccurrences
    ) {
      throw new BookingError(
        `El número de ocurrencias debe estar entre 1 y ${maxOccurrences}.`,
        "invalid",
      );
    }
  }
  const start = parseDate(input.startDate, "La fecha de inicio");
  const limitDate = start.add({ years: 1 });
  let end: Temporal.PlainDate | null = null;
  if (input.endDate) {
    end = parseDate(input.endDate, "La fecha de fin");
    if (Temporal.PlainDate.compare(end, start) < 0) {
      throw new BookingError(
        "La fecha de fin no puede ser anterior al inicio.",
        "invalid",
      );
    }
    if (Temporal.PlainDate.compare(end, limitDate) > 0) {
      throw new BookingError(
        "La serie no puede superar un año de duración.",
        "invalid",
      );
    }
  }
  const monthMissingPolicy = input.monthMissingPolicy ?? "omit";
  const dates: string[] = [];
  const skipped: string[] = [];
  const guard = 1000;
  if (input.frequency === "monthly") {
    for (let step = 0; step < guard; step += 1) {
      if (input.count && dates.length >= input.count) break;
      if (dates.length >= maxOccurrences) break;
      const monthDate = start.add({ months: step * intervalCount });
      const year = monthDate.year;
      const month = monthDate.month;
      const daysInMonth = monthDate.daysInMonth;
      let candidate: Temporal.PlainDate;
      if (start.day > daysInMonth) {
        if (monthMissingPolicy === "adjust") {
          candidate = Temporal.PlainDate.from({
            year,
            month,
            day: daysInMonth,
          });
        } else {
          skipped.push(
            `${year}-${String(month).padStart(2, "0")}`,
          );
          if (Temporal.PlainDate.compare(monthDate.with({ day: 1 }), limitDate) > 0) {
            break;
          }
          continue;
        }
      } else {
        candidate = Temporal.PlainDate.from({ year, month, day: start.day });
      }
      if (Temporal.PlainDate.compare(candidate, limitDate) > 0) {
        if (input.count && dates.length < input.count) {
          throw new BookingError(
            "La serie no puede superar un año de duración.",
            "invalid",
          );
        }
        break;
      }
      if (end && Temporal.PlainDate.compare(candidate, end) > 0) break;
      dates.push(candidate.toString());
    }
  } else {
    const stepDays =
      input.frequency === "daily"
        ? intervalCount
        : input.frequency === "weekly"
          ? intervalCount * 7
          : intervalCount * 14;
    for (let step = 0; step < guard; step += 1) {
      if (input.count && dates.length >= input.count) break;
      if (dates.length >= maxOccurrences) break;
      const candidate = start.add({ days: step * stepDays });
      if (Temporal.PlainDate.compare(candidate, limitDate) > 0) {
        if (input.count && dates.length < input.count) {
          throw new BookingError(
            "La serie no puede superar un año de duración.",
            "invalid",
          );
        }
        break;
      }
      if (end && Temporal.PlainDate.compare(candidate, end) > 0) break;
      dates.push(candidate.toString());
    }
  }
  if (dates.length === 0) {
    throw new BookingError(
      "La serie no genera ninguna ocurrencia válida.",
      "invalid",
    );
  }
  return { dates, skipped, maxOccurrences };
}

export interface SeriesSessionConfig {
  name: string;
  description?: string | null;
  capacityMax: number;
  capacityMin?: number | null;
  priceMode?: "per_place" | "fixed";
  priceCents: number;
  visibility?: "open" | "private";
  durationMinutes: number;
  resourceId?: string | null;
}

export interface SeriesRequestInput {
  customerId: string;
  serviceId: string;
  variantId?: string | null;
  staffId?: string | null;
  resourceId?: string | null;
  packId?: string | null;
  items?: readonly QuoteItemRequest[] | null;
  frequency: SeriesFrequency;
  intervalCount?: number;
  startDate: string;
  endDate?: string | null;
  count?: number | null;
  monthMissingPolicy?: SeriesMonthMissingPolicy;
  timeOfDayMinute: number;
  durationMinutes?: number | null;
  source?: BookingSource;
  customerNotes?: string | null;
  internalNotes?: string | null;
  name?: string | null;
  maxOccurrences?: number;
  skipDates?: readonly string[];
  session?: SeriesSessionConfig | null;
  idempotencyKey?: string | null;
  now?: Date;
}

async function loadSeriesSettings(db: DbClient) {
  const settings = await db.businessSettings.findUnique({ where: { id: 1 } });
  return {
    timezone: settings?.timezone ?? "Europe/Madrid",
    maxOccurrences: Math.min(
      SERIES_HARD_MAX_OCCURRENCES,
      settings?.seriesMaxOccurrences ?? SERIES_HARD_MAX_OCCURRENCES,
    ),
    currency: settings?.currency ?? "EUR",
  };
}

function seriesQuoteItems(input: SeriesRequestInput): QuoteItemRequest[] {
  if (input.items && input.items.length > 0) return [...input.items];
  return [
    {
      serviceId: input.serviceId,
      variantId: input.variantId ?? null,
      quantity: 1,
    },
  ];
}

function isResourceOnly(input: SeriesRequestInput): boolean {
  return !input.staffId && Boolean(input.resourceId);
}

export interface SeriesPreviewOccurrence {
  date: string;
  startsAt: string;
  endsAt: string;
  status: "available" | "conflict";
  reason?: string;
  priceCents?: number;
}

export async function previewSeries(
  input: SeriesRequestInput,
): Promise<{
  timezone: string;
  frequency: SeriesFrequency;
  maxOccurrences: number;
  skippedMonths: string[];
  occurrences: SeriesPreviewOccurrence[];
  available: number;
  conflicts: number;
}> {
  const now = input.now ?? new Date();
  const settings = await loadSeriesSettings(prisma);
  if (
    !Number.isInteger(input.timeOfDayMinute) ||
    input.timeOfDayMinute < 0 ||
    input.timeOfDayMinute > 1439
  ) {
    throw new BookingError("La hora de la serie no es válida.", "invalid");
  }
  const plan = planSeriesOccurrences(input, {
    maxOccurrences: settings.maxOccurrences,
  });
  const occurrences: SeriesPreviewOccurrence[] = [];
  if (input.session) {
    if (
      !input.session.name.trim() ||
      !Number.isInteger(input.session.capacityMax) ||
      input.session.capacityMax < 1 ||
      input.session.capacityMax > 500 ||
      !Number.isInteger(input.session.priceCents) ||
      input.session.priceCents < 0 ||
      !Number.isInteger(input.session.durationMinutes) ||
      input.session.durationMinutes < 1
    ) {
      throw new BookingError("Configuración de sesión de serie no válida.", "invalid");
    }
    for (const date of plan.dates) {
      const startsAt = localTimeToInstant(
        date,
        input.timeOfDayMinute,
        settings.timezone,
      );
      const endsAt = new Date(
        startsAt.getTime() + input.session.durationMinutes * 60_000,
      );
      const future = startsAt.getTime() > now.getTime();
      occurrences.push({
        date,
        startsAt: startsAt.toISOString(),
        endsAt: endsAt.toISOString(),
        status: future ? "available" : "conflict",
        ...(future ? {} : { reason: "La ocurrencia está en el pasado." }),
        priceCents: input.session.priceCents,
      });
    }
    return {
      timezone: settings.timezone,
      frequency: input.frequency,
      maxOccurrences: plan.maxOccurrences,
      skippedMonths: plan.skipped,
      occurrences,
      available: occurrences.filter((row) => row.status === "available").length,
      conflicts: occurrences.filter((row) => row.status === "conflict").length,
    };
  }
  for (const date of plan.dates) {
    const startsAt = localTimeToInstant(
      date,
      input.timeOfDayMinute,
      settings.timezone,
    );
    if (isResourceOnly(input)) {
      const service = await prisma.service.findUnique({
        where: { id: input.serviceId },
        select: {
          id: true,
          active: true,
          archivedAt: true,
          priceCents: true,
          durationMinutes: true,
          bufferAfterMinutes: true,
          bufferBeforeMinutes: true,
          bookableOnline: true,
        },
      });
      if (!service || !service.active || service.archivedAt) {
        throw new BookingError("El servicio no está disponible.", "unavailable");
      }
      const variant = input.variantId
        ? await prisma.serviceVariant.findFirst({
            where: { id: input.variantId, serviceId: service.id },
            select: {
              id: true,
              active: true,
              archivedAt: true,
              priceCents: true,
              durationMinutes: true,
              bufferBeforeMinutes: true,
              bufferAfterMinutes: true,
            },
          })
        : null;
      const effective = resolveEffectiveService({
        service: {
          priceCents: service.priceCents,
          durationMinutes: service.durationMinutes,
          bufferBeforeMinutes: service.bufferBeforeMinutes,
          bufferAfterMinutes: service.bufferAfterMinutes,
          bookableOnline: service.bookableOnline,
          active: service.active,
          archivedAt: service.archivedAt,
        },
        variant,
      });
      const duration = input.durationMinutes ?? effective.durationMinutes;
      const endsAt = new Date(startsAt.getTime() + duration * 60_000);
      let conflictReason: string | undefined;
      if (startsAt.getTime() <= now.getTime()) {
        conflictReason = "La ocurrencia está en el pasado.";
      } else {
        const windows = await loadEffectiveScheduleWindows(prisma, {
          date,
          timezone: settings.timezone,
          resourceId: input.resourceId,
        });
        const occupiedFrom = new Date(
          startsAt.getTime() - effective.bufferBeforeMinutes * 60_000,
        );
        const occupiedUntil = new Date(
          endsAt.getTime() + effective.bufferAfterMinutes * 60_000,
        );
        const fitsSchedule = windows.some(
          (window) =>
            window.start.getTime() <= occupiedFrom.getTime() &&
            window.end.getTime() >= occupiedUntil.getTime(),
        );
        if (!fitsSchedule) {
          conflictReason = "El recurso está fuera de su horario efectivo.";
        } else {
          const availability = await getResourceAvailability({
            resourceId: input.resourceId!,
            startsAt: occupiedFrom,
            endsAt: occupiedUntil,
            quantity: 1,
          });
          if (!availability.available) {
            conflictReason =
              availability.reason === "capacity"
                ? "La capacidad compartida del recurso está llena."
                : "El recurso no está disponible en ese horario.";
          }
        }
      }
      occurrences.push({
        date,
        startsAt: startsAt.toISOString(),
        endsAt: endsAt.toISOString(),
        status: conflictReason ? "conflict" : "available",
        ...(conflictReason ? { reason: conflictReason } : {}),
        priceCents: effective.priceCents,
      });
      continue;
    }
    if (!input.staffId) {
      throw new BookingError(
        "La serie necesita un profesional o un recurso.",
        "invalid",
      );
    }
    try {
      const request: BookingQuoteRequest = {
        customerId: input.customerId,
        staffId: input.staffId,
        ...(input.packId
          ? { packId: input.packId }
          : { items: seriesQuoteItems(input) }),
        startsAt: startsAt.toISOString(),
        source: input.source ?? "manual",
        customerNotes: input.customerNotes ?? null,
        internalNotes: input.internalNotes ?? null,
      };
      const quote = await buildBookingQuote(prisma, request);
      if (startsAt.getTime() <= now.getTime()) {
        throw new BookingError(
          "La ocurrencia está en el pasado.",
          "unavailable",
        );
      }
      await assertQuoteAvailability(prisma, quote, now);
      occurrences.push({
        date,
        startsAt: new Date(quote.startsAt).toISOString(),
        endsAt: new Date(quote.endsAt).toISOString(),
        status: "available",
        priceCents: quote.priceCents,
      });
    } catch (error) {
      if (error instanceof BookingError) {
        occurrences.push({
          date,
          startsAt: startsAt.toISOString(),
          endsAt: new Date(
            startsAt.getTime() + (input.durationMinutes ?? 30) * 60_000,
          ).toISOString(),
          status: "conflict",
          reason: error.message,
        });
      } else {
        throw error;
      }
    }
  }
  return {
    timezone: settings.timezone,
    frequency: input.frequency,
    maxOccurrences: plan.maxOccurrences,
    skippedMonths: plan.skipped,
    occurrences,
    available: occurrences.filter((row) => row.status === "available").length,
    conflicts: occurrences.filter((row) => row.status === "conflict").length,
  };
}

async function createSeriesInternal(input: SeriesRequestInput & {
  actorUserId?: string | null;
  actorRole?: string | null;
  customerUserId?: string | null;
  publicGuest?: boolean;
}) {
  const now = input.now ?? new Date();
  const skipDates = new Set(input.skipDates ?? []);
  const settings = await loadSeriesSettings(prisma);
  if (
    !Number.isInteger(input.timeOfDayMinute) ||
    input.timeOfDayMinute < 0 ||
    input.timeOfDayMinute > 1439
  ) {
    throw new BookingError("La hora de la serie no es válida.", "invalid");
  }
  const plan = planSeriesOccurrences(input, {
    maxOccurrences: settings.maxOccurrences,
  });
  for (const date of skipDates) {
    if (!plan.dates.includes(date)) {
      throw new BookingError(
        `La fecha excluida ${date} no pertenece a la serie.`,
        "invalid",
      );
    }
  }
  const items = seriesQuoteItems(input);
  const config: Record<string, unknown> = {
    items,
    variantId: input.variantId ?? null,
    resourceId: input.resourceId ?? null,
    timeOfDayMinute: input.timeOfDayMinute,
    skippedMonths: plan.skipped,
  };
  if (input.packId) {
    config.packId = input.packId;
    delete config.items;
  }
  if (input.session) {
    if (
      !input.session.name.trim() ||
      !Number.isInteger(input.session.capacityMax) ||
      input.session.capacityMax < 1 ||
      input.session.capacityMax > 500 ||
      !Number.isInteger(input.session.priceCents) ||
      input.session.priceCents < 0 ||
      !Number.isInteger(input.session.durationMinutes) ||
      input.session.durationMinutes < 1
    ) {
      throw new BookingError("Configuración de sesión de serie no válida.", "invalid");
    }
    config.kind = "session";
    config.session = input.session;
    delete config.items;
    delete config.packId;
  }
  const requestHash = input.idempotencyKey
    ? hashIdempotencyRequest({
        customerId: input.customerId,
        serviceId: input.serviceId,
        staffId: input.staffId ?? null,
        resourceId: input.resourceId ?? null,
        packId: input.packId ?? null,
        frequency: input.frequency,
        intervalCount: input.intervalCount ?? 1,
        startDate: input.startDate,
        endDate: input.endDate ?? null,
        count: input.count ?? null,
        timeOfDayMinute: input.timeOfDayMinute,
        skipDates: [...skipDates].sort(),
      })
    : null;

  try {
    return await prisma.$transaction(async (tx) => {
      let actor;
      if (input.customerUserId || input.publicGuest) {
        const customer = await tx.customer.findUnique({
          where: { id: input.customerId },
          select: {
            id: true,
            userId: true,
            active: true,
            onlineBookingBlocked: true,
            onlineBookingBlockedUntil: true,
            contacts: { where: { type: "email" }, select: { value: true } },
          },
        });
        if (
          !customer ||
          !customer.active ||
          (!input.publicGuest && customer.userId !== input.customerUserId) ||
          (input.publicGuest && customer.userId !== null)
        ) {
          throw new BookingError("Cliente no encontrado.", "invalid");
        }
        if (isCustomerOnlineBlocked(customer, now)) {
          throw new BookingError(
            "El cliente no puede realizar nuevas reservas online. Contacta con el negocio.",
            "unavailable",
          );
        }
        for (const contact of customer.contacts) {
          await assertEmailNotBlockedForOnlineBooking(tx, contact.value, now);
        }
        if (input.session) {
          throw new BookingError(
            "Las series de sesiones se gestionan desde el panel.",
            "invalid",
          );
        }
        if (!input.staffId) {
          throw new BookingError("La serie necesita un profesional.", "invalid");
        }
        const eligible = await listPublicQuoteEligibleStaff(tx, {
          packId: input.packId ?? null,
          items: seriesQuoteItems(input),
        });
        if (!eligible.some((member) => member.id === input.staffId)) {
          throw new BookingError(
            "El profesional no está disponible para esa serie.",
            "unavailable",
          );
        }
        actor = input.publicGuest
          ? customerAuditActor(null, "public")
          : await resolveAuditActor(tx, {
              actorUserId: input.customerUserId,
              actorType: "customer",
              actorRole: "customer",
              channel: "web",
            });
      } else {
        if (!input.actorUserId) {
          throw new BookingError("Falta el actor de la serie.", "invalid");
        }
        await requireUserPermission(tx, input.actorUserId, "booking.manage");
        actor = await resolveAuditActor(tx, {
          actorUserId: input.actorUserId,
          actorRole: input.actorRole ?? null,
          channel: "panel",
        });
      }
      if (input.idempotencyKey) {
        const existing = await tx.idempotencyRecord.findUnique({
          where: {
            scope_key: { scope: "series.create", key: input.idempotencyKey },
          },
          select: { requestHash: true, resultJson: true },
        });
        if (existing) {
          if (existing.requestHash !== requestHash) {
            throw new BookingError(
              "La clave de idempotencia ya se usó con otra serie.",
              "conflict",
            );
          }
          const seriesId = (existing.resultJson as { seriesId?: string } | null)
            ?.seriesId;
          const series = seriesId
            ? await tx.series.findUnique({ where: { id: seriesId } })
            : null;
          if (!series) {
            throw new BookingError("Serie idempotente no encontrada.", "conflict");
          }
          const bookings = await tx.booking.findMany({
            where: { seriesId: series.id },
            select: { id: true },
          });
          const cfg =
            series.config && typeof series.config === "object"
              ? (series.config as Record<string, unknown>)
              : {};
          const sessions =
            Array.isArray(cfg.sessions)
              ? (cfg.sessions as Array<{ sessionId?: string }>)
                  .map((row) => row.sessionId)
                  .filter((value): value is string => typeof value === "string")
              : [];
          return {
            series,
            bookingIds: bookings.map((row) => row.id),
            sessionIds: sessions,
            skippedDates: [...skipDates].sort(),
          };
        }
      }
      const series = await tx.series.create({
        data: {
          name: input.name?.trim().slice(0, 160) || null,
          customerId: input.customerId,
          serviceId: input.serviceId,
          staffId: input.staffId ?? null,
          resourceId: input.resourceId ?? null,
          packId: input.packId ?? null,
          frequency: input.frequency,
          intervalCount: input.intervalCount ?? 1,
          startDate: new Date(`${input.startDate}T00:00:00.000Z`),
          endDate: input.endDate
            ? new Date(`${input.endDate}T00:00:00.000Z`)
            : null,
          count: input.count ?? null,
          monthMissingPolicy: input.monthMissingPolicy ?? "omit",
          timeOfDayMinute: input.timeOfDayMinute,
          durationMinutes: input.durationMinutes ?? null,
          source: input.source ?? "manual",
          customerNotes: input.customerNotes?.trim().slice(0, 2000) || null,
          internalNotes: input.internalNotes?.trim().slice(0, 2000) || null,
          status: "active",
          maxOccurrences: plan.maxOccurrences,
          config: config as Prisma.InputJsonValue,
        },
      });
      const bookingIds: string[] = [];
      const sessionIds: string[] = [];
      if (input.session) {
        const sessionsConfig: Array<{ date: string; sessionId: string }> = [];
        for (const date of plan.dates) {
          if (skipDates.has(date)) continue;
          const startsAt = localTimeToInstant(
            date,
            input.timeOfDayMinute,
            settings.timezone,
          );
          if (startsAt.getTime() <= now.getTime()) {
            throw new BookingError(
              "La serie incluye ocurrencias en el pasado; elige una fecha de inicio futura.",
              "invalid",
            );
          }
          const endsAt = new Date(
            startsAt.getTime() + input.session.durationMinutes * 60_000,
          );
          const sessionRow = await tx.groupSession.create({
            data: {
              name: input.session.name.trim().slice(0, 160),
              description:
                input.session.description?.trim().slice(0, 2000) || null,
              serviceId: input.serviceId,
              staffId: null,
              resourceId:
                input.session.resourceId ?? input.resourceId ?? null,
              startsAt,
              endsAt,
              capacityMin: input.session.capacityMin ?? null,
              capacityMax: input.session.capacityMax,
              priceMode: input.session.priceMode ?? "per_place",
              priceCents: input.session.priceCents,
              currency: settings.currency,
              visibility: input.session.visibility ?? "open",
              active: true,
            },
            select: { id: true },
          });
          sessionIds.push(sessionRow.id);
          sessionsConfig.push({ date, sessionId: sessionRow.id });
        }
        if (sessionIds.length === 0) {
          throw new BookingError(
            "La serie no ha podido materializar ninguna sesión.",
            "invalid",
          );
        }
        await tx.series.update({
          where: { id: series.id },
          data: {
            config: {
              ...config,
              sessions: sessionsConfig,
            } as Prisma.InputJsonValue,
          },
        });
      } else {
      for (const date of plan.dates) {
        if (skipDates.has(date)) continue;
        const startsAt = localTimeToInstant(
          date,
          input.timeOfDayMinute,
          settings.timezone,
        );
        if (startsAt.getTime() <= now.getTime()) {
          throw new BookingError(
            "La serie incluye ocurrencias en el pasado; elige una fecha de inicio futura.",
            "invalid",
          );
        }
        const occurrenceKey = `${series.id}:${date}`;
        try {
          if (isResourceOnly(input)) {
            const created = await createResourceOnlyBookingInTx(tx, {
              customerId: input.customerId,
              serviceId: input.serviceId,
              variantId: input.variantId ?? null,
              startsAt,
              source: input.source ?? "manual",
              customerNotes: input.customerNotes ?? null,
              internalNotes: input.internalNotes ?? null,
              seriesId: series.id,
              occurrenceKey,
              actor,
              now,
            });
            bookingIds.push(created.id);
          } else {
            const request: BookingQuoteRequest = {
              customerId: input.customerId,
              staffId: input.staffId!,
              ...(input.packId
                ? { packId: input.packId }
                : { items }),
              startsAt: startsAt.toISOString(),
              source: input.source ?? "manual",
              customerNotes: input.customerNotes ?? null,
              internalNotes: input.internalNotes ?? null,
            };
            const quote = await buildBookingQuote(tx, request);
            const created = await confirmBookingQuoteInTx(tx, {
              quote,
              actor,
              seriesId: series.id,
              occurrenceKey,
              now,
            });
            bookingIds.push(created.id);
          }
        } catch (error) {
          if (error instanceof BookingError) {
            if (skipDates.has(date)) continue;
            throw new BookingError(
              `La ocurrencia ${date} no está disponible: ${error.message} Exclúyela explícitamente o cambia la serie.`,
              error.kind === "invalid" ? "invalid" : "conflict",
            );
          }
          throw error;
        }
      }
      }
      if (bookingIds.length === 0 && sessionIds.length === 0) {
        throw new BookingError(
          "La serie no ha podido materializar ninguna ocurrencia.",
          "invalid",
        );
      }
      await writeAuditEvent(tx, {
        eventType: AUDIT_EVENT_TYPES.seriesCreated,
        entityType: "Series",
        entityId: series.id,
        actor,
        reason: "Serie recurrente creada",
        newValues: {
          frequency: series.frequency,
          startsOn: input.startDate,
          occurrences: bookingIds.length + sessionIds.length,
          sessionOccurrences: sessionIds.length,
          skippedDates: [...skipDates],
          staffId: series.staffId,
          resourceId: series.resourceId,
        },
        customerVisible: true,
        createdAt: now,
      });
      if (input.idempotencyKey && requestHash) {
        await tx.idempotencyRecord.create({
          data: {
            scope: "series.create",
            key: input.idempotencyKey,
            actorKey: input.actorUserId ?? input.customerUserId ?? null,
            requestHash,
            resultJson: { seriesId: series.id, bookingIds, sessionIds },
            expiresAt: new Date(now.getTime() + IDEMPOTENCY_TTL_MS),
          },
        });
      }
      return {
        series,
        bookingIds,
        sessionIds,
        skippedDates: [...skipDates].sort(),
      };
    });
  } catch (error) {
    if (error instanceof BookingError) throw error;
    throw error;
  }
}

export async function createSeries(input: SeriesRequestInput & {
  actorUserId: string;
  actorRole?: string | null;
}) {
  return createSeriesInternal(input);
}

export async function createCustomerSeries(input: SeriesRequestInput & {
  customerUserId: string;
}) {
  const settings = await prisma.businessSettings.findUnique({
    where: { id: 1 },
    select: {
      onlineBooking: true,
      allowPublicSeries: true,
      timezone: true,
      maxLeadDays: true,
    },
  });
  if (!settings?.onlineBooking || !settings.allowPublicSeries) {
    throw new BookingError(
      "La reserva de series online no está disponible en este momento.",
      "unavailable",
    );
  }
  return createSeriesInternal({
    ...input,
    source: input.source ?? "online",
    customerUserId: input.customerUserId,
  });
}

export async function createGuestPublicSeries(
  input: SeriesRequestInput & { customerId: string },
) {
  const settings = await prisma.businessSettings.findUnique({
    where: { id: 1 },
    select: { onlineBooking: true, allowPublicSeries: true },
  });
  if (!settings?.onlineBooking || !settings.allowPublicSeries) {
    throw new BookingError(
      "La reserva de series online no está disponible en este momento.",
      "unavailable",
    );
  }
  return createSeriesInternal({
    ...input,
    source: input.source ?? "online",
    publicGuest: true,
  });
}

export async function cancelSeriesOccurrences(input: {
  seriesId: string;
  mode: "this" | "following" | "all";
  bookingId?: string | null;
  occurrenceDate?: string | null;
  actorUserId?: string | null;
  actorRole?: string | null;
  customerUserId?: string | null;
  customerId?: string | null;
  reason: string;
  now?: Date;
}) {
  const now = input.now ?? new Date();
  const reason = input.reason.trim().slice(0, 1000);
  if (!reason) {
    throw new BookingError("Indica el motivo de la cancelación de la serie.", "invalid");
  }
  return prisma.$transaction(async (tx) => {
    const customerMode = Boolean(input.customerId);
    if (customerMode) {
      // La autorización de cliente/ invitado se valida en la acción que
      // aporta customerId (sesión verificada o token de invitado).
    } else {
      if (!input.actorUserId) {
        throw new BookingError("Falta el actor de la cancelación.", "invalid");
      }
      await requireUserPermission(tx, input.actorUserId, "booking.change_status");
    }
    await tx.$queryRaw`SELECT "id" FROM "Series" WHERE "id" = ${input.seriesId} FOR UPDATE`;
    const series = await tx.series.findUnique({ where: { id: input.seriesId } });
    if (!series) throw new BookingError("Serie no encontrada.", "invalid");
    if (customerMode && series.customerId !== input.customerId) {
      throw new BookingError("Serie no encontrada.", "invalid");
    }
    const actor = customerMode
      ? await resolveAuditActor(tx, {
          actorUserId: input.customerUserId,
          actorType: "customer",
          actorRole: "customer",
          channel: "web",
        })
      : await resolveAuditActor(tx, {
          actorUserId: input.actorUserId,
          actorRole: input.actorRole ?? null,
          channel: "panel",
        });
    const seriesConfig =
      series.config && typeof series.config === "object"
        ? (series.config as Record<string, unknown>)
        : {};
    if (seriesConfig.kind === "session") {
      if (customerMode) {
        throw new BookingError(
          "Las series de sesiones se gestionan desde el panel.",
          "invalid",
        );
      }
      const entries = Array.isArray(seriesConfig.sessions)
        ? (seriesConfig.sessions as Array<{ date: string; sessionId: string }>)
        : [];
      let referenceDate: string | null = input.occurrenceDate ?? null;
      if (!referenceDate && input.bookingId) {
        referenceDate =
          entries.find((entry) => entry.sessionId === input.bookingId)?.date ??
          null;
      }
      if (input.mode !== "all" && !referenceDate) {
        throw new BookingError(
          "Indica la fecha de la ocurrencia de la serie.",
          "invalid",
        );
      }
      const targetSessions = await tx.groupSession.findMany({
        where: { id: { in: entries.map((entry) => entry.sessionId) } },
        orderBy: { startsAt: "asc" },
      });
      const reference = referenceDate
        ? targetSessions.find(
            (row) =>
              entries.find((entry) => entry.sessionId === row.id)?.date ===
              referenceDate,
          )
        : null;
      if (input.mode !== "all") {
        if (!reference) {
          throw new BookingError(
            "Indica la ocurrencia concreta de la serie.",
            "invalid",
          );
        }
        if (reference.startsAt.getTime() <= now.getTime()) {
          throw new BookingError(
            "No se pueden cancelar ocurrencias pasadas de una serie.",
            "invalid",
          );
        }
      }
      const cancellable = targetSessions.filter((session) => {
        if (session.startsAt.getTime() <= now.getTime()) return false;
        if (input.mode === "all") return true;
        if (input.mode === "this") return session.id === reference!.id;
        return session.startsAt.getTime() >= reference!.startsAt.getTime();
      });
      if (cancellable.length === 0) {
        throw new BookingError(
          "No hay ocurrencias futuras que cancelar.",
          "invalid",
        );
      }
      const cancelledSessionIds = cancellable.map((session) => session.id);
      await tx.groupSession.updateMany({
        where: { id: { in: cancelledSessionIds } },
        data: { active: false, archivedAt: now },
      });
      const remainingSessions = await tx.groupSession.findMany({
        where: { id: { in: entries.map((entry) => entry.sessionId) } },
        select: { startsAt: true, active: true },
      });
      const remainingActive = remainingSessions.filter((row) => row.active);
      const hasFuture = remainingActive.some(
        (row) => row.startsAt.getTime() > now.getTime(),
      );
      const nextStatus = hasFuture
        ? series.status
        : remainingActive.length > 0
          ? "completed"
          : "cancelled";
      const updated = await tx.series.update({
        where: { id: series.id },
        data: {
          status: nextStatus,
          config: {
            ...seriesConfig,
            lastSplit: {
              mode: input.mode,
              occurrenceDate: referenceDate,
              at: now.toISOString(),
              cancelledSessionIds,
            },
          } as Prisma.InputJsonValue,
        },
      });
      await writeAuditEvent(tx, {
        eventType: AUDIT_EVENT_TYPES.seriesCancelled,
        entityType: "Series",
        entityId: series.id,
        actor,
        reason,
        oldValues: { status: series.status, endDate: series.endDate },
        newValues: {
          status: updated.status,
          mode: input.mode,
          cancelledSessionIds,
        },
        customerVisible: true,
        createdAt: now,
      });
      return {
        series: updated,
        cancelledBookingIds: [] as string[],
        cancelledSessionIds,
      };
    }
    const rawBookings = await tx.booking.findMany({
      where: { seriesId: series.id },
      include: {
        items: {
          orderBy: [{ order: "asc" }, { id: "asc" }],
          select: { startsAt: true, fulfillment: true, policySnapshot: true },
        },
      },
    });
    const startsAtOf = (row: (typeof rawBookings)[number]): Date | null => {
      const active = row.items.filter((item) => item.fulfillment !== "cancelled");
      const items = active.length > 0 ? active : row.items;
      if (items.length === 0) return null;
      return items.reduce(
        (min, item) => (item.startsAt.getTime() < min.getTime() ? item.startsAt : min),
        items[0]!.startsAt,
      );
    };
    const bookings = [...rawBookings].sort((left, right) => {
      const leftStart = startsAtOf(left)?.getTime() ?? Number.POSITIVE_INFINITY;
      const rightStart = startsAtOf(right)?.getTime() ?? Number.POSITIVE_INFINITY;
      return leftStart - rightStart || left.id.localeCompare(right.id);
    });
    let targetReference: (typeof bookings)[number] | undefined;
    if (input.mode !== "all") {
      if (input.bookingId) {
        targetReference = bookings.find((row) => row.id === input.bookingId);
      } else if (input.occurrenceDate) {
        targetReference = bookings.find((row) =>
          row.occurrenceKey?.endsWith(`:${input.occurrenceDate}`),
        );
      }
      if (!targetReference) {
        throw new BookingError(
          "Indica la ocurrencia concreta de la serie.",
          "invalid",
        );
      }
      const targetStartsAt = startsAtOf(targetReference);
      if (!targetStartsAt || targetStartsAt.getTime() <= now.getTime()) {
        throw new BookingError(
          "No se pueden cancelar ocurrencias pasadas de una serie.",
          "invalid",
        );
      }
    }
    const targets = bookings.filter((booking) => {
      const status = deriveBookingDisplayStatus({
        commercialStatus: booking.commercialStatus,
        fulfillmentStatus: booking.fulfillmentStatus,
      });
      if (status === "cancelled" || status === "expired") {
        return false;
      }
      const bookingStartsAt = startsAtOf(booking);
      if (!bookingStartsAt || bookingStartsAt.getTime() <= now.getTime()) {
        // El pasado es inmutable: nunca se cancela ni se reprograma.
        return false;
      }
      if (input.mode === "all") return true;
      if (input.mode === "this") return booking.id === targetReference!.id;
      const referenceStartsAt = startsAtOf(targetReference!);
      return (
        Boolean(referenceStartsAt) &&
        bookingStartsAt.getTime() >= referenceStartsAt!.getTime()
      );
    });
    if (targets.length === 0) {
      throw new BookingError(
        "No hay ocurrencias futuras que cancelar.",
        "invalid",
      );
    }
    if (customerMode) {
      const settings = await tx.businessSettings.findUnique({ where: { id: 1 } });
      for (const target of targets) {
        const targetStart = startsAtOf(target);
        if (!targetStart) continue;
        const targetItemPolicy = target.items.find(
          (item) => item.fulfillment !== "cancelled",
        )?.policySnapshot;
        const policy = readBookingPolicySnapshot(target.policySnapshot) ??
          readBookingPolicySnapshot(targetItemPolicy) ?? {
            allowCancellation: settings?.allowCancellation ?? false,
            allowRescheduling: settings?.allowRescheduling ?? false,
            cancellationMinutes: settings?.cancellationMinutes ?? 1440,
            reschedulingMinutes: settings?.reschedulingMinutes ?? 1440,
          };
        const actions = getCustomerBookingActions(
          {
            commercialStatus: target.commercialStatus,
            fulfillmentStatus: target.fulfillmentStatus,
            startsAt: targetStart,
          },
          policy,
          now,
        );
        if (!actions.canCancel) {
          throw new BookingError(
            actions.cancelBlockedReason ?? "No se puede cancelar esta ocurrencia.",
            "unavailable",
          );
        }
      }
    }
    const cancelledIds: string[] = [];
    for (const target of targets) {
      await cancelBookingInTransaction(tx, {
        bookingId: target.id,
        actor,
        reason,
        now,
      });
      cancelledIds.push(target.id);
    }
    const remaining = await tx.booking.findMany({
      where: { seriesId: series.id },
      select: {
        commercialStatus: true,
        fulfillmentStatus: true,
        items: {
          orderBy: [{ order: "asc" }, { id: "asc" }],
          select: { startsAt: true, fulfillment: true },
        },
      },
    });
    const remainingActive = remaining.filter((row) => {
      const status = deriveBookingDisplayStatus({
        commercialStatus: row.commercialStatus,
        fulfillmentStatus: row.fulfillmentStatus,
      });
      return status !== "cancelled" && status !== "expired";
    });
    const hasFuture = remainingActive.some((row) => {
      const active = row.items.filter((item) => item.fulfillment !== "cancelled");
      const items = active.length > 0 ? active : row.items;
      return items.some((item) => item.startsAt.getTime() > now.getTime());
    });
    const existingConfig =
      series.config && typeof series.config === "object"
        ? (series.config as Record<string, unknown>)
        : {};
    const nextConfig = {
      ...existingConfig,
      lastSplit:
        input.mode === "this"
          ? {
              mode: "this",
              bookingId: targetReference!.id,
              at: now.toISOString(),
            }
          : {
              mode: input.mode === "all" ? "all" : "following",
              occurrenceDate: targetReference
                ? targetReference.occurrenceKey
                : null,
              at: now.toISOString(),
              cancelledIds,
            },
    };
    const nextStatus = hasFuture
      ? series.status
      : remainingActive.length > 0
        ? "completed"
        : "cancelled";
    const updated = await tx.series.update({
      where: { id: series.id },
      data: {
        status: nextStatus,
        ...(input.mode === "following" && targetReference
          ? {
              endDate: new Date(
                new Date(
                  (startsAtOf(targetReference) ?? now).getTime() - 86_400_000,
                )
                  .toISOString()
                  .slice(0, 10) + "T00:00:00.000Z",
              ),
            }
          : {}),
        config: nextConfig as Prisma.InputJsonValue,
      },
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.seriesCancelled,
      entityType: "Series",
      entityId: series.id,
      actor,
      reason,
      oldValues: {
        status: series.status,
        endDate: series.endDate,
      },
      newValues: {
        status: updated.status,
        mode: input.mode,
        cancelledBookings: cancelledIds.length,
        cancelledIds,
      },
      customerVisible: true,
      createdAt: now,
    });
    return {
      series: updated,
      cancelledBookingIds: cancelledIds,
      cancelledSessionIds: [] as string[],
    };
  });
}

export async function cancelCustomerSeriesOccurrences(input: {
  seriesId: string;
  customerId: string;
  customerUserId?: string | null;
  mode: "this" | "following" | "all";
  bookingId?: string | null;
  occurrenceDate?: string | null;
  reason: string;
  now?: Date;
}) {
  return cancelSeriesOccurrences({ ...input, customerUserId: input.customerUserId ?? null });
}

export async function rescheduleSeriesOccurrence(input: {
  bookingId: string;
  startsAt: Date;
  actorUserId: string;
  actorRole?: string | null;
  now?: Date;
}) {
  const now = input.now ?? new Date();
  return prisma.$transaction(async (tx) => {
    await requireUserPermission(tx, input.actorUserId, "booking.reschedule");
    const booking = await tx.booking.findUnique({
      where: { id: input.bookingId },
      select: {
        id: true,
        seriesId: true,
        occurrenceKey: true,
        items: {
          orderBy: [{ order: "asc" }, { id: "asc" }],
          select: { startsAt: true, fulfillment: true },
        },
      },
    });
    if (!booking || !booking.seriesId) {
      throw new BookingError("La reserva no pertenece a una serie.", "invalid");
    }
    const bookingActiveItems = booking.items.filter(
      (item) => item.fulfillment !== "cancelled",
    );
    const bookingItems =
      bookingActiveItems.length > 0 ? bookingActiveItems : booking.items;
    const bookingStartsAt = bookingItems[0]?.startsAt ?? null;
    if (!bookingStartsAt) {
      throw new BookingError(
        "La reserva no tiene items para reprogramar.",
        "invalid",
      );
    }
    if (bookingStartsAt.getTime() <= now.getTime()) {
      throw new BookingError(
        "No se pueden modificar ocurrencias pasadas de una serie.",
        "invalid",
      );
    }
    const actor = await resolveAuditActor(tx, {
      actorUserId: input.actorUserId,
      actorRole: input.actorRole ?? null,
      channel: "panel",
    });
    const settings = await tx.businessSettings.findUnique({
      where: { id: 1 },
      select: {
        timezone: true,
        allowCancellation: true,
        allowRescheduling: true,
        cancellationMinutes: true,
        reschedulingMinutes: true,
      },
    });
    const timezone = settings?.timezone ?? "Europe/Madrid";
    const updated = await rescheduleQuoteBookingInTx(tx, {
      bookingId: booking.id,
      startsAt: input.startsAt,
      actor,
      now,
    });
    let finalBooking = updated;
    const newFirstItem = await tx.bookingItem.findFirst({
      where: { bookingId: booking.id, fulfillment: { not: "cancelled" } },
      orderBy: [{ order: "asc" }, { id: "asc" }],
      select: { startsAt: true },
    });
    const newStartsAt = newFirstItem?.startsAt ?? input.startsAt;
    const newDate = dateInTimeZone(newStartsAt, timezone);
    const occurrenceKey = `${booking.seriesId}:${newDate}`;
    if (occurrenceKey !== booking.occurrenceKey) {
      const clash = await tx.booking.findFirst({
        where: { occurrenceKey, id: { not: booking.id } },
        select: { id: true },
      });
      if (clash) {
        throw new BookingError(
          "Ya existe otra ocurrencia de la serie en esa fecha.",
          "conflict",
        );
      }
      finalBooking = await tx.booking.update({
        where: { id: booking.id },
        data: { occurrenceKey },
      });
    }
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.seriesUpdated,
      entityType: "Series",
      entityId: booking.seriesId,
      actor,
      reason: "Ocurrencia reprogramada",
      oldValues: {
        bookingId: booking.id,
        startsAt: bookingStartsAt,
        occurrenceKey: booking.occurrenceKey,
      },
      newValues: {
        bookingId: booking.id,
        startsAt: newStartsAt,
        occurrenceKey,
      },
      customerVisible: true,
      createdAt: now,
    });
    return finalBooking;
  });
}



export interface RescheduleSeriesOccurrencesInput {
  seriesId?: string | null;
  bookingId?: string | null;
  occurrenceDate?: string | null;
  mode: "this" | "following" | "all";
  startsAt: Date;
  actorUserId?: string | null;
  actorRole?: string | null;
  customerUserId?: string | null;
  customerId?: string | null;
  now?: Date;
}

/**
 * Reprograma ocurrencias de una serie (esta, las siguientes o todas las
 * futuras) desplazando el bloque en el tiempo y respetando el pasado.
 * Todo ocurre en una única transacción: cualquier conflicto revierte.
 */
export async function rescheduleSeriesOccurrences(
  input: RescheduleSeriesOccurrencesInput,
) {
  const now = input.now ?? new Date();
  if (Number.isNaN(input.startsAt.getTime())) {
    throw new BookingError("La nueva fecha de la ocurrencia no es válida.", "invalid");
  }
  if (!["this", "following", "all"].includes(input.mode)) {
    throw new BookingError("Alcance de reprogramación no válido.", "invalid");
  }
  return prisma.$transaction(async (tx) => {
    const customerMode = Boolean(input.customerId);
    if (customerMode) {
      // La autorización de cliente/invitado se valida en la acción que aporta
      // customerId (sesión verificada o token de invitado).
    } else {
      if (!input.actorUserId) {
        throw new BookingError("Falta el actor de la reprogramación.", "invalid");
      }
      await requireUserPermission(tx, input.actorUserId, "booking.reschedule");
    }
    let seriesId = input.seriesId ?? null;
    if (input.bookingId) {
      const referenceBooking = await tx.booking.findUnique({
        where: { id: input.bookingId },
        select: { seriesId: true },
      });
      if (!referenceBooking?.seriesId) {
        throw new BookingError("La reserva no pertenece a una serie.", "invalid");
      }
      seriesId = referenceBooking.seriesId;
    }
    if (!seriesId) {
      throw new BookingError("Indica la serie a reprogramar.", "invalid");
    }
    await tx.$queryRaw`SELECT "id" FROM "Series" WHERE "id" = ${seriesId} FOR UPDATE`;
    const series = await tx.series.findUnique({ where: { id: seriesId } });
    if (!series) throw new BookingError("Serie no encontrada.", "invalid");
    if (customerMode && series.customerId !== input.customerId) {
      throw new BookingError("Serie no encontrada.", "invalid");
    }
    const actor = customerMode
      ? await resolveAuditActor(tx, {
          actorUserId: input.customerUserId,
          actorType: "customer",
          actorRole: "customer",
          channel: "web",
        })
      : await resolveAuditActor(tx, {
          actorUserId: input.actorUserId,
          actorRole: input.actorRole ?? null,
          channel: "panel",
        });
    const settings = await tx.businessSettings.findUnique({
      where: { id: 1 },
      select: {
        timezone: true,
        allowCancellation: true,
        allowRescheduling: true,
        cancellationMinutes: true,
        reschedulingMinutes: true,
      },
    });
    const timezone = settings?.timezone ?? "Europe/Madrid";
    const seriesConfig =
      series.config && typeof series.config === "object"
        ? (series.config as Record<string, unknown>)
        : {};

    if (seriesConfig.kind === "session") {
      if (customerMode) {
        throw new BookingError(
          "Las series de sesiones se gestionan desde el panel.",
          "invalid",
        );
      }
      const entries = Array.isArray(seriesConfig.sessions)
        ? (seriesConfig.sessions as Array<{ date: string; sessionId: string }>)
        : [];
      const sessions = entries.length
        ? await tx.groupSession.findMany({
            where: { id: { in: entries.map((entry) => entry.sessionId) } },
            orderBy: [{ startsAt: "asc" }, { id: "asc" }],
          })
        : [];
      const byId = new Map(sessions.map((row) => [row.id, row]));
      const entryDateBySession = new Map(
        entries.map((entry) => [entry.sessionId, entry.date]),
      );
      const reference =
        (input.bookingId ? byId.get(input.bookingId) : undefined) ??
        (input.occurrenceDate
          ? sessions.find(
              (row) => entryDateBySession.get(row.id) === input.occurrenceDate,
            )
          : undefined);
      if (!reference) {
        throw new BookingError(
          "Indica la ocurrencia concreta de la serie a reprogramar.",
          "invalid",
        );
      }
      if (reference.startsAt.getTime() <= now.getTime()) {
        throw new BookingError(
          "No se pueden modificar ocurrencias pasadas de una serie.",
          "invalid",
        );
      }
      const deltaMs = input.startsAt.getTime() - reference.startsAt.getTime();
      const targets = sessions.filter((row) => {
        if (row.startsAt.getTime() <= now.getTime()) return false;
        if (input.mode === "this") return row.id === reference.id;
        if (input.mode === "following") {
          return row.startsAt.getTime() >= reference.startsAt.getTime();
        }
        return true;
      });
      if (targets.length === 0 || !targets.some((row) => row.id === reference.id)) {
        throw new BookingError(
          "No hay ocurrencias futuras que reprogramar.",
          "invalid",
        );
      }
      for (const target of targets) {
        if (target.startsAt.getTime() + deltaMs <= now.getTime()) {
          throw new BookingError(
            "La reprogramación movería alguna ocurrencia al pasado.",
            "invalid",
          );
        }
      }
      const ordered = [...targets].sort((left, right) =>
        deltaMs >= 0
          ? right.startsAt.getTime() - left.startsAt.getTime()
          : left.startsAt.getTime() - right.startsAt.getTime(),
      );
      const movedSessionIds: string[] = [];
      const changes: Array<{ sessionId: string; from: Date; to: Date }> = [];
      for (const target of ordered) {
        await lockOccupancyScopes(tx, [
          { type: "GroupSession", id: target.id },
        ]);
        const durationMs = target.endsAt.getTime() - target.startsAt.getTime();
        const nextStart = new Date(target.startsAt.getTime() + deltaMs);
        const nextEnd = new Date(nextStart.getTime() + durationMs);
        await tx.groupSession.update({
          where: { id: target.id },
          data: { startsAt: nextStart, endsAt: nextEnd },
        });
        const entryDate = entryDateBySession.get(target.id);
        if (entryDate) {
          const nextDate = dateInTimeZone(nextStart, timezone);
          const updatedEntries = entries.map((entry) =>
            entry.sessionId === target.id ? { ...entry, date: nextDate } : entry,
          );
          const currentConfig =
            ((await tx.series.findUnique({
              where: { id: series.id },
              select: { config: true },
            }))?.config as Record<string, unknown> | null) ?? {};
          await tx.series.update({
            where: { id: series.id },
            data: {
              config: {
                ...currentConfig,
                sessions: updatedEntries,
              } as Prisma.InputJsonValue,
            },
          });
          entries.splice(
            0,
            entries.length,
            ...updatedEntries.map((entry) => ({ ...entry })),
          );
        }
        movedSessionIds.push(target.id);
        changes.push({
          sessionId: target.id,
          from: target.startsAt,
          to: nextStart,
        });
      }
      await writeAuditEvent(tx, {
        eventType: AUDIT_EVENT_TYPES.seriesUpdated,
        entityType: "Series",
        entityId: series.id,
        actor,
        reason: "Ocurrencias de serie reprogramadas",
        oldValues: { sessions: changes.map((row) => row.from) },
        newValues: {
          mode: input.mode,
          movedSessionIds,
          sessions: changes.map((row) => row.to),
          referenceDate: input.occurrenceDate ?? null,
        },
        customerVisible: true,
        createdAt: now,
      });
      return {
        seriesId: series.id,
        movedBookingIds: [] as string[],
        movedSessionIds,
      };
    }

    const rawBookings = await tx.booking.findMany({
      where: { seriesId: series.id },
      include: {
        items: {
          orderBy: [{ order: "asc" }, { id: "asc" }],
          select: { startsAt: true, fulfillment: true, policySnapshot: true },
        },
      },
    });
    const startsAtOf = (row: (typeof rawBookings)[number]): Date | null => {
      const active = row.items.filter((item) => item.fulfillment !== "cancelled");
      const items = active.length > 0 ? active : row.items;
      if (items.length === 0) return null;
      return items.reduce(
        (min, item) => (item.startsAt.getTime() < min.getTime() ? item.startsAt : min),
        items[0]!.startsAt,
      );
    };
    const bookings = [...rawBookings].sort((left, right) => {
      const leftStart = startsAtOf(left)?.getTime() ?? Number.POSITIVE_INFINITY;
      const rightStart = startsAtOf(right)?.getTime() ?? Number.POSITIVE_INFINITY;
      return leftStart - rightStart || left.id.localeCompare(right.id);
    });
    let reference: (typeof bookings)[number] | undefined;
    if (input.bookingId) {
      reference = bookings.find((row) => row.id === input.bookingId);
    } else if (input.occurrenceDate) {
      reference = bookings.find((row) =>
        row.occurrenceKey?.endsWith(`:${input.occurrenceDate}`),
      );
    }
    if (!reference) {
      throw new BookingError(
        "Indica la ocurrencia concreta de la serie a reprogramar.",
        "invalid",
      );
    }
    const referenceStart = startsAtOf(reference);
    if (!referenceStart || referenceStart.getTime() <= now.getTime()) {
      throw new BookingError(
        "No se pueden modificar ocurrencias pasadas de una serie.",
        "invalid",
      );
    }
    if (customerMode) {
      const settings = await tx.businessSettings.findUnique({ where: { id: 1 } });
      const referenceItemPolicy = reference.items.find(
        (item) => item.fulfillment !== "cancelled",
      )?.policySnapshot;
      const policy = readBookingPolicySnapshot(reference.policySnapshot) ??
        readBookingPolicySnapshot(referenceItemPolicy) ?? {
          allowCancellation: settings?.allowCancellation ?? false,
          allowRescheduling: settings?.allowRescheduling ?? false,
          cancellationMinutes: settings?.cancellationMinutes ?? 1440,
          reschedulingMinutes: settings?.reschedulingMinutes ?? 1440,
        };
      const actions = getCustomerBookingActions(
        {
          commercialStatus: reference.commercialStatus,
          fulfillmentStatus: reference.fulfillmentStatus,
          startsAt: referenceStart,
        },
        policy,
        now,
      );
      if (!actions.canReschedule) {
        throw new BookingError(
          actions.rescheduleBlockedReason ?? "No se puede reprogramar esta ocurrencia.",
          "unavailable",
        );
      }
    }
    const deltaMs = input.startsAt.getTime() - referenceStart.getTime();
    const targets = bookings.filter((booking) => {
      const status = deriveBookingDisplayStatus({
        commercialStatus: booking.commercialStatus,
        fulfillmentStatus: booking.fulfillmentStatus,
      });
      if (status === "cancelled" || status === "expired") return false;
      const bookingStart = startsAtOf(booking);
      if (!bookingStart || bookingStart.getTime() <= now.getTime()) return false;
      if (input.mode === "this") return booking.id === reference!.id;
      if (input.mode === "following") {
        return bookingStart.getTime() >= referenceStart.getTime();
      }
      return true;
    });
    if (targets.length === 0 || !targets.some((row) => row.id === reference!.id)) {
      throw new BookingError(
        "No hay ocurrencias futuras que reprogramar.",
        "invalid",
      );
    }
    const planned = targets.map((booking) => {
      const start = startsAtOf(booking);
      if (!start) {
        throw new BookingError(
          "La reserva no tiene items para reprogramar.",
          "invalid",
        );
      }
      const nextStart = new Date(start.getTime() + deltaMs);
      if (nextStart.getTime() <= now.getTime()) {
        throw new BookingError(
          "La reprogramación movería alguna ocurrencia al pasado.",
          "invalid",
        );
      }
      const nextKey = `${series.id}:${dateInTimeZone(nextStart, timezone)}`;
      return { booking, start, nextStart, nextKey };
    });
    if (customerMode) {
      for (const row of planned) {
        const rowItemPolicy = row.booking.items.find(
          (item) => item.fulfillment !== "cancelled",
        )?.policySnapshot;
        const policy = readBookingPolicySnapshot(row.booking.policySnapshot) ??
          readBookingPolicySnapshot(rowItemPolicy) ?? {
            allowCancellation: settings?.allowCancellation ?? false,
            allowRescheduling: settings?.allowRescheduling ?? false,
            cancellationMinutes: settings?.cancellationMinutes ?? 1440,
            reschedulingMinutes: settings?.reschedulingMinutes ?? 1440,
          };
        const actions = getCustomerBookingActions(
          {
            commercialStatus: row.booking.commercialStatus,
            fulfillmentStatus: row.booking.fulfillmentStatus,
            startsAt: row.start,
          },
          policy,
          now,
        );
        if (!actions.canReschedule) {
          throw new BookingError(
            actions.rescheduleBlockedReason ?? "No se puede reprogramar esta ocurrencia.",
            "unavailable",
          );
        }
      }
    }
    const targetIds = new Set(planned.map((row) => row.booking.id));
    const plannedKeys = new Set<string>();
    for (const row of planned) {
      if (plannedKeys.has(row.nextKey)) {
        throw new BookingError(
          "La reprogramación genera dos ocurrencias en la misma fecha.",
          "conflict",
        );
      }
      plannedKeys.add(row.nextKey);
    }
    const clashes = await tx.booking.findMany({
      where: {
        occurrenceKey: { in: [...plannedKeys] },
        id: { notIn: [...targetIds] },
      },
      select: { occurrenceKey: true },
    });
    if (clashes.length > 0) {
      throw new BookingError(
        "Ya existe otra ocurrencia de la serie en la nueva fecha.",
        "conflict",
      );
    }
    // Limpia claves antiguas antes de mover para evitar colisiones con las
    // claves nuevas (la transacción revierte si algo falla).
    await tx.booking.updateMany({
      where: { id: { in: [...targetIds] } },
      data: { occurrenceKey: null },
    });
    const ordered = [...planned].sort((left, right) =>
      deltaMs >= 0
        ? right.start.getTime() - left.start.getTime()
        : left.start.getTime() - right.start.getTime(),
    );
    const movedBookingIds: string[] = [];
    for (const row of ordered) {
      await rescheduleQuoteBookingInTx(tx, {
        bookingId: row.booking.id,
        startsAt: row.nextStart,
        actor,
        now,
      });
      const firstItem = await tx.bookingItem.findFirst({
        where: { bookingId: row.booking.id, fulfillment: { not: "cancelled" } },
        orderBy: [{ order: "asc" }, { id: "asc" }],
        select: { startsAt: true },
      });
      const actualStart = firstItem?.startsAt ?? row.nextStart;
      const occurrenceKey = `${series.id}:${dateInTimeZone(actualStart, timezone)}`;
      await tx.booking.update({
        where: { id: row.booking.id },
        data: { occurrenceKey },
      });
      movedBookingIds.push(row.booking.id);
    }
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.seriesUpdated,
      entityType: "Series",
      entityId: series.id,
      actor,
      reason: "Ocurrencias de serie reprogramadas",
      oldValues: {
        mode: input.mode,
        bookings: planned.map((row) => ({
          bookingId: row.booking.id,
          startsAt: row.start,
        })),
      },
      newValues: {
        mode: input.mode,
        movedBookingIds,
        bookings: planned.map((row) => ({
          bookingId: row.booking.id,
          startsAt: row.nextStart,
        })),
      },
      customerVisible: true,
      createdAt: now,
    });
    return {
      seriesId: series.id,
      movedBookingIds,
      movedSessionIds: [] as string[],
    };
  });
}

export async function rescheduleCustomerSeriesOccurrences(
  input: Omit<RescheduleSeriesOccurrencesInput, "customerUserId" | "customerId"> & {
    customerUserId?: string | null;
    customerId: string;
  },
) {
  return rescheduleSeriesOccurrences({
    ...input,
    customerUserId: input.customerUserId ?? null,
  });
}

export type { Series };
