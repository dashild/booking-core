import { definePage } from "@dashild/core";

import {
  cancelBookingItemPanelAction,
  changeBookingTermsAction,
  cancelEnrollmentAction,
  cancelSeriesAction,
  cancelWaitlistAction,
  confirmEnrollmentAction,
  confirmMultiBookingAction,
  convertOfferAction,
  createGroupSessionAction,
  createSeriesAction,
  createWaitlistAction,
  declineOfferAction,
  enrollSessionAction,
  releaseGapPanelAction,
  rescheduleSeriesAction,
  seatAttendanceAction,
  setGroupSessionActiveAction,
  updateGroupSessionAction,
} from "../actions/advanced";
import {
  buildBookingQuote,
  MAX_BOOKING_ITEMS,
  type BookingQuote,
} from "../../domain/booking-quote";
import { localTimeToInstant } from "../../domain/availability";
import { currentUserCan } from "../../domain/rbac";
import { previewSeries } from "../../domain/series";
import { parseTimeInput } from "../../domain/settings";
import { MultiBookingItems } from "../../components/dashild/multi-booking-items";
import { prisma } from "../../lib/prisma";

const inputClass =
  "min-h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm";
const labelClass = "flex flex-col gap-1.5 text-sm font-medium";
const buttonClass =
  "inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";
const secondaryClass =
  "inline-flex min-h-11 items-center justify-center rounded-md border px-4 text-sm font-medium hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50";
const deleteClass =
  "inline-flex min-h-10 items-center justify-center rounded-md border border-destructive/40 px-3 text-sm text-destructive hover:bg-destructive/10 focus-visible:ring-2 focus-visible:ring-ring";

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className={labelClass}>
      <span>{label}</span>
      {children}
      {hint ? <span className="text-xs font-normal text-muted-foreground">{hint}</span> : null}
    </label>
  );
}

function money(cents: number, currency: string): string {
  return new Intl.NumberFormat("es-ES", { style: "currency", currency }).format(cents / 100);
}

function formatDate(value: Date, timezone: string): string {
  return new Intl.DateTimeFormat("es-ES", {
    timeZone: timezone,
    dateStyle: "short",
    timeStyle: "short",
  }).format(value);
}

function formatDateOnly(value: Date, timezone: string): string {
  return new Intl.DateTimeFormat("es-ES", {
    timeZone: timezone,
    dateStyle: "short",
  }).format(value);
}

function dateInputValue(value: Date, timezone: string): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: timezone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(value);
}

function timeInputValue(value: Date, timezone: string): string {
  return new Intl.DateTimeFormat("en-GB", {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).format(value);
}

function minutesToTime(minutes: number | null | undefined): string {
  if (minutes === null || minutes === undefined) return "";
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `${String(hours).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
}


export const advancedBookingsPage = definePage({
  slug: "advanced-bookings",
  label: "Reservas avanzadas",
  icon: "calendar-clock",
  group: "Operaciones",
  order: 30,
  canView: ({ user }) =>
    currentUserCan(user, "booking.manage") ||
    currentUserCan(user, "booking.view") ||
    currentUserCan(user, "booking.change_status") ||
    currentUserCan(user, "availability.manage"),

  async render({ user, path, searchParams }) {
    const canManage = currentUserCan(user, "booking.manage");
    const canStatus = currentUserCan(user, "booking.change_status");
    const canReschedule = currentUserCan(user, "booking.reschedule");
    const canAvailability = currentUserCan(user, "availability.manage");
    const canSeries = canManage || canStatus || canReschedule;
    const canSessions = canAvailability || canManage;
    const settings = await prisma.businessSettings.findUnique({
      where: { id: 1 },
      select: { timezone: true, currency: true },
    });
    const timezone = settings?.timezone ?? "Europe/Madrid";
    const currency = settings?.currency ?? "EUR";
    const bookingFilter = first(searchParams.qBooking).trim();

    const [
      customers,
      staff,
      services,
      packs,
      resources,
      bookings,
      sessions,
      seriesList,
      waitlist,
    ] = await Promise.all([
      prisma.customer.findMany({
        where: { active: true },
        orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
        select: { id: true, firstName: true, lastName: true },
        take: 400,
      }),
      prisma.staff.findMany({
        where: { active: true, archivedAt: null },
        orderBy: [{ firstName: "asc" }],
        select: { id: true, firstName: true, lastName: true },
        take: 300,
      }),
      prisma.service.findMany({
        where: { active: true, archivedAt: null },
        orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
        select: {
          id: true,
          name: true,
          priceCents: true,
          durationMinutes: true,
          variants: {
            where: { active: true, archivedAt: null },
            orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
            select: { id: true, name: true },
          },
        },
        take: 300,
      }),
      prisma.pack.findMany({
        where: { active: true, archivedAt: null },
        orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
        select: {
          id: true,
          name: true,
          pricingMode: true,
          fixedPriceCents: true,
          items: { select: { id: true } },
        },
        take: 100,
      }),
      prisma.resource.findMany({
        where: { active: true, archivedAt: null },
        orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
        select: { id: true, name: true, kind: true },
        take: 200,
      }),
      canStatus
        ? prisma.booking.findMany({
            where: {
              commercialStatus: { in: ["pending", "confirmed"] },
              items: { some: { fulfillment: { not: "cancelled" } } },
              ...(bookingFilter
                ? { reference: { contains: bookingFilter, mode: "insensitive" as const } }
                : {}),
            },
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            take: 80,
            select: {
              id: true,
              reference: true,
              customer: { select: { firstName: true, lastName: true } },
              commercialStatus: true,
              fulfillmentStatus: true,
              priceCents: true,
              currency: true,
              pack: { select: { name: true, pricingMode: true } },
              items: {
                orderBy: [{ order: "asc" }, { id: "asc" }],
                select: {
                  id: true,
                  order: true,
                  serviceNameSnapshot: true,
                  staffNameSnapshot: true,
                  startsAt: true,
                  endsAt: true,
                  priceCents: true,
                  currency: true,
                  fulfillment: true,
                  durationMinutes: true,
                },
              },
              gaps: {
                where: { releasedAt: null },
                orderBy: [{ startsAt: "asc" }, { id: "asc" }],
                select: { id: true, startsAt: true, endsAt: true, reason: true },
              },
            },
          })
        : Promise.resolve([]),
      canSessions
        ? prisma.groupSession.findMany({
            orderBy: [{ startsAt: "asc" }, { id: "asc" }],
            take: 80,
            include: {
              service: { select: { id: true, name: true } },
              staff: { select: { id: true, firstName: true, lastName: true } },
              resource: { select: { id: true, name: true } },
              enrollments: {
                orderBy: [{ createdAt: "asc" }, { id: "asc" }],
                include: {
                  customer: { select: { firstName: true, lastName: true } },
                  seats: { orderBy: [{ seatNumber: "asc" }, { id: "asc" }] },
                },
              },
            },
          })
        : Promise.resolve([]),
      canSeries
        ? prisma.series.findMany({
            orderBy: [{ createdAt: "desc" }, { id: "desc" }],
            take: 40,
            include: {
              customer: { select: { firstName: true, lastName: true } },
              service: { select: { name: true } },
              staff: { select: { firstName: true, lastName: true } },
              resource: { select: { name: true } },
              bookings: {
                orderBy: [{ occurrenceKey: "asc" }, { id: "asc" }],
                select: {
                  id: true,
                  reference: true,
                  occurrenceKey: true,
                  commercialStatus: true,
                  fulfillmentStatus: true,
                  items: {
                    orderBy: [{ order: "asc" }, { id: "asc" }],
                    take: 1,
                    select: { startsAt: true, fulfillment: true },
                  },
                },
              },
            },
          })
        : Promise.resolve([]),
      canManage
        ? prisma.waitlistEntry.findMany({
            orderBy: [{ createdAt: "asc" }, { id: "asc" }],
            take: 200,
            include: {
              customer: { select: { firstName: true, lastName: true } },
              service: { select: { name: true } },
              resource: { select: { name: true } },
              session: { select: { name: true, startsAt: true } },
              staff: { select: { firstName: true, lastName: true } },
              convertedBooking: { select: { reference: true } },
              offers: {
                orderBy: [{ createdAt: "desc" }, { id: "desc" }],
                take: 5,
                include: {
                  staff: { select: { firstName: true, lastName: true } },
                  resource: { select: { name: true } },
                  session: { select: { name: true } },
                },
              },
            },
          })
        : Promise.resolve([]),
    ]);

    const seriesSessionIds = new Set<string>();
    for (const series of seriesList) {
      const config = (series.config ?? {}) as Record<string, unknown>;
      if (Array.isArray(config.sessions)) {
        for (const entry of config.sessions as Array<{ sessionId?: string }>) {
          if (entry.sessionId) seriesSessionIds.add(entry.sessionId);
        }
      }
    }
    const seriesSessions = seriesSessionIds.size > 0
      ? await prisma.groupSession.findMany({
          where: { id: { in: [...seriesSessionIds] } },
          select: { id: true, name: true, startsAt: true, endsAt: true, active: true },
        })
      : [];
    const seriesSessionMap = new Map(seriesSessions.map((row) => [row.id, row]));

    const variants = services.flatMap((service) =>
      service.variants.map((variant) => ({
        id: variant.id,
        serviceId: service.id,
        label: `${service.name} · ${variant.name}`,
      })),
    );

    const saved = searchParams.saved === "1";
    const error = typeof searchParams.error === "string" ? searchParams.error : null;
    const now = new Date();

    // Cotización multi-servicio/pack (GET)
    const quoteDate = first(searchParams.qDate).trim();
    const quoteTime = first(searchParams.qTime).trim();
    const quoteCustomer = first(searchParams.qCustomerId).trim();
    const quoteStaff = first(searchParams.qStaffId).trim();
    const quotePack = first(searchParams.qPackId).trim();
    const quoteSourceRaw = first(searchParams.qSource).trim();
    const quoteSource = ["manual", "phone", "whatsapp", "walk_in"].includes(quoteSourceRaw)
      ? quoteSourceRaw
      : "manual";
    const quoteCustomerNotes = first(searchParams.qCustomerNotes).trim();
    const quoteInternalNotes = first(searchParams.qInternalNotes).trim();
    let quoteMaxRow = -1;
    for (let index = 0; index < MAX_BOOKING_ITEMS; index += 1) {
      if (
        searchParams[`qItem${index}ServiceId`] !== undefined ||
        searchParams[`qItem${index}VariantId`] !== undefined ||
        searchParams[`qItem${index}Quantity`] !== undefined
      ) {
        quoteMaxRow = index;
      }
    }
    const initialQuoteRows = Array.from({ length: Math.max(0, quoteMaxRow + 1) }, (_v, index) => ({
      serviceId: first(searchParams[`qItem${index}ServiceId`]).trim(),
      variantId: first(searchParams[`qItem${index}VariantId`]).trim(),
      quantity: first(searchParams[`qItem${index}Quantity`]).trim() || "1",
    }));
    let quote: BookingQuote | null = null;
    let quoteError: string | null = null;
    if (quoteDate && quoteTime && quoteCustomer && quoteStaff) {
      try {
        const items: Array<{ serviceId: string; variantId: string | null; quantity: number }> = [];
        for (let index = 0; index < MAX_BOOKING_ITEMS; index += 1) {
          const serviceId = first(searchParams[`qItem${index}ServiceId`]).trim();
          if (!serviceId) continue;
          const quantityRaw = Number(first(searchParams[`qItem${index}Quantity`]) || "1");
          items.push({
            serviceId,
            variantId: first(searchParams[`qItem${index}VariantId`]).trim() || null,
            quantity: Number.isInteger(quantityRaw) && quantityRaw > 0 ? quantityRaw : 1,
          });
        }
        const minute = parseTimeInput(quoteTime, false);
        if (minute === null) throw new Error("Hora de inicio no válida.");
        quote = await buildBookingQuote(prisma, {
          customerId: quoteCustomer,
          staffId: quoteStaff,
          startsAt: localTimeToInstant(quoteDate, minute, timezone).toISOString(),
          source: quoteSource as "manual" | "phone" | "whatsapp" | "walk_in",
          customerNotes: quoteCustomerNotes || null,
          internalNotes: quoteInternalNotes || null,
          ...(quotePack ? { packId: quotePack } : { items }),
        });
      } catch (caught) {
        quoteError = caught instanceof Error ? caught.message : "No se pudo cotizar.";
      }
    }

    // Previsualización de serie (GET)
    let seriesPreview: Awaited<ReturnType<typeof previewSeries>> | null = null;
    let seriesPreviewError: string | null = null;
    if (first(searchParams.previewSeries) === "1") {
      try {
        const date = first(searchParams.sSeriesStartDate).trim();
        const time = first(searchParams.sSeriesTime).trim();
        const minute = parseTimeInput(time, false);
        if (minute === null) throw new Error("Hora de serie no válida.");
        const kind = first(searchParams.sSeriesKind) === "session" ? "session" : "booking";
        const frequency = first(searchParams.sSeriesFrequency) || "weekly";
        const monthPolicy = first(searchParams.sSeriesMonthPolicy) === "adjust" ? "adjust" : "omit";
        seriesPreview = await previewSeries({
          customerId: first(searchParams.sSeriesCustomerId).trim(),
          serviceId: first(searchParams.sSeriesServiceId).trim(),
          variantId: first(searchParams.sSeriesVariantId).trim() || null,
          staffId: first(searchParams.sSeriesStaffId).trim() || null,
          resourceId: first(searchParams.sSeriesResourceId).trim() || null,
          frequency: (["daily", "weekly", "biweekly", "monthly"].includes(frequency)
            ? frequency
            : "weekly") as "daily" | "weekly" | "biweekly" | "monthly",
          intervalCount: Number(first(searchParams.sSeriesInterval) || "1"),
          startDate: date,
          endDate: first(searchParams.sSeriesEndDate).trim() || null,
          count: first(searchParams.sSeriesCount) ? Number(first(searchParams.sSeriesCount)) : null,
          monthMissingPolicy: monthPolicy,
          timeOfDayMinute: minute,
          skipDates: first(searchParams.sSeriesSkipDates)
            .split(/[\s,]+/)
            .map((value) => value.trim())
            .filter(Boolean),
          ...(kind === "session"
            ? {
                session: {
                  name: first(searchParams.sSeriesSessionName) || "Sesión de la serie",
                  description: first(searchParams.sSeriesDescription) || null,
                  capacityMax: Number(first(searchParams.sSeriesCapacityMax) || "10"),
                  capacityMin: first(searchParams.sSeriesCapacityMin)
                    ? Number(first(searchParams.sSeriesCapacityMin))
                    : null,
                  priceCents: Number(first(searchParams.sSeriesPriceCents) || "0"),
                  durationMinutes: Number(first(searchParams.sSeriesDuration) || "60"),
                  priceMode:
                    first(searchParams.sSeriesPriceMode) === "fixed" ? "fixed" : "per_place",
                  visibility:
                    first(searchParams.sSeriesVisibility) === "private" ? "private" : "open",
                },
              }
            : {}),
        });
      } catch (caught) {
        seriesPreviewError = caught instanceof Error ? caught.message : "No se pudo previsualizar.";
      }
    }
    const excludeConflictsChecked = first(searchParams.sSeriesExcludeConflicts) === "on";

    const seriesDefaults = {
      name: first(searchParams.sSeriesName),
      kind: first(searchParams.sSeriesKind),
      customerId: first(searchParams.sSeriesCustomerId),
      serviceId: first(searchParams.sSeriesServiceId),
      variantId: first(searchParams.sSeriesVariantId),
      staffId: first(searchParams.sSeriesStaffId),
      resourceId: first(searchParams.sSeriesResourceId),
      packId: first(searchParams.sSeriesPackId),
      frequency: first(searchParams.sSeriesFrequency),
      interval: first(searchParams.sSeriesInterval),
      startDate: first(searchParams.sSeriesStartDate),
      endDate: first(searchParams.sSeriesEndDate),
      count: first(searchParams.sSeriesCount),
      time: first(searchParams.sSeriesTime),
      monthPolicy: first(searchParams.sSeriesMonthPolicy),
      skipDates: first(searchParams.sSeriesSkipDates),
      duration: first(searchParams.sSeriesDuration),
      sessionName: first(searchParams.sSeriesSessionName),
      description: first(searchParams.sSeriesDescription),
      capacityMax: first(searchParams.sSeriesCapacityMax),
      capacityMin: first(searchParams.sSeriesCapacityMin),
      priceMode: first(searchParams.sSeriesPriceMode),
      priceCents: first(searchParams.sSeriesPriceCents),
      visibility: first(searchParams.sSeriesVisibility),
      customerNotes: first(searchParams.sSeriesCustomerNotes),
      internalNotes: first(searchParams.sSeriesInternalNotes),
    };

    const seriesFields = (prefix: string, defaults: Record<string, string>) => (
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Tipo">
          <select name={`${prefix}Kind`} defaultValue={defaults.kind || "booking"} className={inputClass}>
            <option value="booking">Cita / pack / recurso</option>
            <option value="session">Sesión grupal</option>
          </select>
        </Field>
        <Field label="Nombre de la serie (opcional)">
          <input name={`${prefix}Name`} defaultValue={defaults.name ?? ""} className={inputClass} />
        </Field>
        <Field label="Cliente">
          <select name={`${prefix}CustomerId`} required defaultValue={defaults.customerId ?? ""} className={inputClass}>
            <option value="">Selecciona</option>
            {customers.map((customer) => (
              <option key={customer.id} value={customer.id}>{customer.firstName} {customer.lastName}</option>
            ))}
          </select>
        </Field>
        <Field label="Servicio">
          <select name={`${prefix}ServiceId`} required defaultValue={defaults.serviceId ?? ""} className={inputClass}>
            <option value="">Selecciona</option>
            {services.map((service) => (
              <option key={service.id} value={service.id}>{service.name}</option>
            ))}
          </select>
        </Field>
        <Field label="Variante (opcional)">
          <select name={`${prefix}VariantId`} defaultValue={defaults.variantId ?? ""} className={inputClass}>
            <option value="">Sin variante</option>
            {variants.map((variant) => (
              <option key={variant.id} value={variant.id}>{variant.label}</option>
            ))}
          </select>
        </Field>
        <Field label="Profesional (opcional)">
          <select name={`${prefix}StaffId`} defaultValue={defaults.staffId ?? ""} className={inputClass}>
            <option value="">Sin profesional (recurso si aplica)</option>
            {staff.map((member) => (
              <option key={member.id} value={member.id}>{member.firstName} {member.lastName}</option>
            ))}
          </select>
        </Field>
        <Field label="Recurso (opcional)">
          <select name={`${prefix}ResourceId`} defaultValue={defaults.resourceId ?? ""} className={inputClass}>
            <option value="">Ninguno</option>
            {resources.map((resource) => (
              <option key={resource.id} value={resource.id}>{resource.name}</option>
            ))}
          </select>
        </Field>
        <Field label="Pack (opcional)">
          <select name={`${prefix}PackId`} defaultValue={defaults.packId ?? ""} className={inputClass}>
            <option value="">Ninguno</option>
            {packs.map((pack) => (
              <option key={pack.id} value={pack.id}>{pack.name}</option>
            ))}
          </select>
        </Field>
        <Field label="Frecuencia">
          <select name={`${prefix}Frequency`} defaultValue={defaults.frequency || "weekly"} className={inputClass}>
            <option value="daily">Diaria</option>
            <option value="weekly">Semanal</option>
            <option value="biweekly">Quincenal</option>
            <option value="monthly">Mensual</option>
          </select>
        </Field>
        <Field label="Intervalo">
          <input name={`${prefix}Interval`} type="number" min={1} max={12} defaultValue={defaults.interval || "1"} className={inputClass} />
        </Field>
        <Field label="Fecha inicio">
          <input name={`${prefix}StartDate`} type="date" required defaultValue={defaults.startDate ?? ""} className={inputClass} />
        </Field>
        <Field label="Fecha fin (opcional)">
          <input name={`${prefix}EndDate`} type="date" defaultValue={defaults.endDate ?? ""} className={inputClass} />
        </Field>
        <Field label="Número de ocurrencias">
          <input name={`${prefix}Count`} type="number" min={1} max={60} defaultValue={defaults.count ?? ""} className={inputClass} />
        </Field>
        <Field label="Hora">
          <input name={`${prefix}Time`} type="time" required defaultValue={defaults.time || "10:00"} className={inputClass} />
        </Field>
        <Field label="Día 29-31">
          <select name={`${prefix}MonthPolicy`} defaultValue={defaults.monthPolicy || "omit"} className={inputClass}>
            <option value="omit">Omitir</option>
            <option value="adjust">Ajustar al último día</option>
          </select>
        </Field>
        <Field label="Fechas excluidas (coma)">
          <input name={`${prefix}SkipDates`} defaultValue={defaults.skipDates ?? ""} className={inputClass} />
        </Field>
        <Field label="Duración sesión (min)">
          <input name={`${prefix}Duration`} type="number" min={1} defaultValue={defaults.duration || "60"} className={inputClass} />
        </Field>
        <Field label="Nombre sesión">
          <input name={`${prefix}SessionName`} defaultValue={defaults.sessionName ?? ""} className={inputClass} />
        </Field>
        <Field label="Descripción sesión">
          <input name={`${prefix}Description`} defaultValue={defaults.description ?? ""} className={inputClass} />
        </Field>
        <Field label="Plazas máx.">
          <input name={`${prefix}CapacityMax`} type="number" min={1} max={500} defaultValue={defaults.capacityMax || "10"} className={inputClass} />
        </Field>
        <Field label="Plazas mín.">
          <input name={`${prefix}CapacityMin`} type="number" min={1} max={500} defaultValue={defaults.capacityMin ?? ""} className={inputClass} />
        </Field>
        <Field label="Modo precio sesión">
          <select name={`${prefix}PriceMode`} defaultValue={defaults.priceMode || "per_place"} className={inputClass}>
            <option value="per_place">Por plaza</option>
            <option value="fixed">Fijo grupo privado</option>
          </select>
        </Field>
        <Field label="Precio sesión (céntimos)">
          <input name={`${prefix}PriceCents`} type="number" min={0} defaultValue={defaults.priceCents || "0"} className={inputClass} />
        </Field>
        <Field label="Visibilidad sesión">
          <select name={`${prefix}Visibility`} defaultValue={defaults.visibility || "open"} className={inputClass}>
            <option value="open">Abierta</option>
            <option value="private">Privada</option>
          </select>
        </Field>
        <Field label="Notas cliente">
          <input name={`${prefix}CustomerNotes`} defaultValue={defaults.customerNotes ?? ""} className={inputClass} />
        </Field>
        <Field label="Notas internas">
          <input name={`${prefix}InternalNotes`} defaultValue={defaults.internalNotes ?? ""} className={inputClass} />
        </Field>
      </div>
    );

    const seriesHiddenNames: Record<string, string> = {
      sSeriesName: "name",
      sSeriesKind: "kind",
      sSeriesCustomerId: "customerId",
      sSeriesServiceId: "serviceId",
      sSeriesVariantId: "variantId",
      sSeriesStaffId: "staffId",
      sSeriesResourceId: "resourceId",
      sSeriesPackId: "packId",
      sSeriesFrequency: "frequency",
      sSeriesInterval: "intervalCount",
      sSeriesStartDate: "startDate",
      sSeriesEndDate: "endDate",
      sSeriesCount: "count",
      sSeriesTime: "time",
      sSeriesMonthPolicy: "monthMissingPolicy",
      sSeriesSkipDates: "skipDates",
      sSeriesDuration: "durationMinutes",
      sSeriesSessionName: "sessionName",
      sSeriesDescription: "description",
      sSeriesCapacityMax: "capacityMax",
      sSeriesCapacityMin: "capacityMin",
      sSeriesPriceMode: "priceMode",
      sSeriesPriceCents: "priceCents",
      sSeriesVisibility: "visibility",
      sSeriesCustomerNotes: "customerNotes",
      sSeriesInternalNotes: "internalNotes",
      sSeriesExcludeConflicts: "excludeConflicts",
    };

    const quotePackName = quote?.packId
      ? packs.find((pack) => pack.id === quote.packId)?.name ?? quote.packId
      : null;

    return (
      <div className="flex min-w-0 max-w-6xl flex-col gap-8">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Reservas avanzadas</h1>
          <p className="text-sm text-muted-foreground">
            Cotización múltiple/pack, cancelación parcial, huecos internos, sesiones grupales, recurrencia y lista de espera.
          </p>
        </div>
        {saved ? (
          <p role="status" className="rounded-md border border-primary/30 bg-primary/10 px-3 py-2 text-sm">
            Cambios guardados.
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </p>
        ) : null}

        {canManage ? (
          <section id="multi-booking" aria-labelledby="multi-heading" className="flex flex-col gap-3">
            <h2 id="multi-heading" className="text-lg font-medium">Cotización multi-servicio y packs</h2>
            <form
              id="multi-booking-quote-form"
              method="get"
              action={`${path}/advanced-bookings`}
              className="grid gap-3 rounded-lg border p-4 sm:grid-cols-3"
            >
              <Field label="Cliente">
                <select name="qCustomerId" required defaultValue={quoteCustomer} className={inputClass}>
                  <option value="">Selecciona</option>
                  {customers.map((customer) => (
                    <option key={customer.id} value={customer.id}>{customer.firstName} {customer.lastName}</option>
                  ))}
                </select>
              </Field>
              <Field label="Profesional">
                <select name="qStaffId" required defaultValue={quoteStaff} className={inputClass}>
                  <option value="">Selecciona</option>
                  {staff.map((member) => (
                    <option key={member.id} value={member.id}>{member.firstName} {member.lastName}</option>
                  ))}
                </select>
              </Field>
              <Field label="Pack (opcional, prevalece sobre items)">
                <select name="qPackId" defaultValue={quotePack} className={inputClass}>
                  <option value="">Sin pack</option>
                  {packs.map((pack) => (
                    <option key={pack.id} value={pack.id}>
                      {pack.name} ({pack.pricingMode === "fixed" ? money(pack.fixedPriceCents ?? 0, currency) : "suma"})
                    </option>
                  ))}
                </select>
              </Field>
              <Field label="Fecha">
                <input name="qDate" type="date" required defaultValue={quoteDate} className={inputClass} />
              </Field>
              <Field label="Hora">
                <input name="qTime" type="time" required defaultValue={quoteTime || "10:00"} className={inputClass} />
              </Field>
              <Field label="Origen">
                <select name="qSource" defaultValue={quoteSource} className={inputClass}>
                  <option value="manual">Manual</option>
                  <option value="phone">Teléfono</option>
                  <option value="whatsapp">WhatsApp</option>
                  <option value="walk_in">Mostrador</option>
                </select>
              </Field>
              <Field label="Notas cliente">
                <input name="qCustomerNotes" defaultValue={quoteCustomerNotes} className={inputClass} />
              </Field>
              <Field label="Notas internas">
                <input name="qInternalNotes" defaultValue={quoteInternalNotes} className={inputClass} />
              </Field>
              <MultiBookingItems
                key={initialQuoteRows.map((row) => `${row.serviceId}:${row.variantId}:${row.quantity}`).join("|")}
                services={services}
                initialRows={initialQuoteRows}
              />
              <div className="sm:col-span-3">
                <button type="submit" className={secondaryClass}>Cotizar</button>
              </div>
            </form>
            {quoteError ? <p role="alert" className="text-sm text-destructive">{quoteError}</p> : null}
            {quote ? (
              <div id="multi-booking-quote" className="flex flex-col gap-3 rounded-lg border p-4 text-sm">
                <p className="font-medium">
                  Cotización v{quote.version}: {quote.lines.length} línea(s) · {quote.durationMinutes} min ·{" "}
                  {money(quote.priceCents, quote.currency)}
                  {quotePackName ? ` · pack ${quotePackName}` : ""}
                </p>
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[36rem] border-collapse text-left text-xs">
                    <caption className="sr-only">Detalle de la cotización</caption>
                    <thead>
                      <tr className="border-b">
                        <th scope="col" className="py-1 pr-2">#</th>
                        <th scope="col" className="py-1 pr-2">Servicio</th>
                        <th scope="col" className="py-1 pr-2">Inicio–fin</th>
                        <th scope="col" className="py-1 pr-2">Duración</th>
                        <th scope="col" className="py-1">Precio</th>
                      </tr>
                    </thead>
                    <tbody>
                      {quote.lines.map((line) => (
                        <tr key={`${line.order}-${line.serviceId}`} className="border-b last:border-0">
                          <td className="py-1 pr-2">{line.order}</td>
                          <td className="py-1 pr-2">{line.serviceName}</td>
                          <td className="py-1 pr-2">
                            {formatDate(new Date(line.startsAt), timezone)}–{timeInputValue(new Date(line.endsAt), timezone)}
                          </td>
                          <td className="py-1 pr-2">{line.durationMinutes} min</td>
                          <td className="py-1">{money(line.priceCents, line.currency)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p className="text-xs text-muted-foreground">
                  Política combinada (la más restrictiva): cancelación{" "}
                  {quote.policy.allowCancellation
                    ? `hasta ${quote.policy.cancellationMinutes} min antes`
                    : "no permitida"}{" "}
                  · reprogramación{" "}
                  {quote.policy.allowRescheduling
                    ? `hasta ${quote.policy.reschedulingMinutes} min antes`
                    : "no permitida"}
                  . Un pack nunca relaja las políticas de sus componentes.
                </p>
                <p className="text-xs text-muted-foreground">
                  Hash de cotización: <code>{quote.quoteHash.slice(0, 16)}…</code> · Profesional: {quote.staffName}
                  {quote.gapMinutes > 0 ? ` · Gap entre servicios: ${quote.gapMinutes} min` : ""}
                </p>
                <form action={confirmMultiBookingAction} className="flex flex-wrap items-end gap-2">
                  <input type="hidden" name="customerId" value={quote.request.customerId} />
                  <input type="hidden" name="staffId" value={quote.staffId} />
                  <input type="hidden" name="date" value={quoteDate} />
                  <input type="hidden" name="time" value={quoteTime} />
                  <input type="hidden" name="source" value={quote.request.source} />
                  <input type="hidden" name="customerNotes" value={quote.request.customerNotes ?? ""} />
                  <input type="hidden" name="internalNotes" value={quote.request.internalNotes ?? ""} />
                  {quote.packId ? (
                    <input type="hidden" name="packId" value={quote.packId} />
                  ) : (
                    (quote.request.items ?? []).map((item, index) => (
                      <span key={`${index}-${item.serviceId}`}>
                        <input type="hidden" name={`item-${index}-serviceId`} value={item.serviceId} />
                        <input type="hidden" name={`item-${index}-variantId`} value={item.variantId ?? ""} />
                        <input type="hidden" name={`item-${index}-quantity`} value={String(item.quantity ?? 1)} />
                      </span>
                    ))
                  )}
                  <button type="submit" className={buttonClass}>Confirmar reserva múltiple</button>
                </form>
              </div>
            ) : null}
          </section>
        ) : null}

        {canStatus ? (
          <section id="partial-cancellation" aria-labelledby="partial-heading" className="flex flex-col gap-3">
            <h2 id="partial-heading" className="text-lg font-medium">Cancelación parcial y huecos internos</h2>
            <form method="get" action={`${path}/advanced-bookings#partial-cancellation`} className="flex flex-wrap items-end gap-2">
              <Field label="Buscar reserva por referencia">
                <input name="qBooking" defaultValue={bookingFilter} placeholder="BK-…" className={inputClass} />
              </Field>
              <button type="submit" className={secondaryClass}>Buscar</button>
              {bookingFilter ? (
                <a href={`${path}/advanced-bookings#partial-cancellation`} className="text-sm underline">Limpiar</a>
              ) : null}
            </form>
            <p className="text-xs text-muted-foreground">
              Selecciona el item o hueco concreto. Cancelar el último item activo cancela la reserva completa.
              Los huecos internos no se ofrecen automáticamente; liberarlos exige confirmación y validación de ocupaciones.
            </p>
            {bookings.length === 0 ? (
              <p className="text-sm text-muted-foreground">Sin reservas activas.</p>
            ) : (
              <ul className="flex flex-col gap-3">
                {bookings.map((booking) => (
                  <li key={booking.id} id={`booking-${booking.reference}`} className="flex flex-col gap-2 rounded-lg border p-3 text-sm">
                    <p className="font-medium">
                      {booking.reference} · {booking.customer.firstName} {booking.customer.lastName} ·{" "}
                      {booking.commercialStatus}/{booking.fulfillmentStatus} · {money(booking.priceCents, booking.currency)}
                      {booking.pack ? ` · Pack ${booking.pack.name} (${booking.pack.pricingMode === "fixed" ? "fijo" : "suma"})` : ""}
                    </p>
                    <ul className="flex flex-col gap-1">
                      {booking.items.map((item) => (
                        <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 border-t pt-1">
                          <span>
                            #{item.order} {item.serviceNameSnapshot}
                            {item.staffNameSnapshot ? ` · ${item.staffNameSnapshot}` : ""} ·{" "}
                            {formatDate(item.startsAt, timezone)}–{timeInputValue(item.endsAt, timezone)} ·{" "}
                            {item.durationMinutes} min · {money(item.priceCents, item.currency)} · {item.fulfillment}
                          </span>
                          {item.fulfillment !== "cancelled" ? (
                            <form action={cancelBookingItemPanelAction} className="flex flex-wrap items-end gap-2">
                              <input type="hidden" name="bookingId" value={booking.id} />
                              <input type="hidden" name="itemId" value={item.id} />
                              <input type="hidden" name="order" value={item.order} />
                              <input
                                name="reason"
                                required
                                placeholder="Motivo cancelación"
                                aria-label={`Motivo cancelación ${booking.reference} item ${item.order}`}
                                className={`${inputClass} w-48`}
                              />
                              <button type="submit" className={deleteClass}>Cancelar item #{item.order}</button>
                            </form>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                    {canManage && !booking.items.some((item) => item.fulfillment === "cancelled") ? (
                      <details className="rounded border p-2 text-xs">
                        <summary className="cursor-pointer font-medium">Cambiar condiciones</summary>
                        <form action={changeBookingTermsAction} className="mt-2 flex flex-wrap items-end gap-2">
                          <input type="hidden" name="bookingId" value={booking.id} />
                          <Field label="Profesional (vacío mantiene)">
                            <select name="staffId" className={inputClass}>
                              <option value="">Mantener</option>
                              {staff.map((member) => (
                                <option key={member.id} value={member.id}>{member.firstName} {member.lastName}</option>
                              ))}
                            </select>
                          </Field>
                          <Field label="Servicio (vacío mantiene)">
                            <select name="serviceId" className={inputClass}>
                              <option value="">Mantener</option>
                              {services.map((service) => (
                                <option key={service.id} value={service.id}>{service.name}</option>
                              ))}
                            </select>
                          </Field>
                          <Field label="Variante (opcional)">
                            <select name="variantId" className={inputClass}>
                              <option value="">Sin variante / mantener</option>
                              {variants.map((variant) => (
                                <option key={variant.id} value={variant.id}>{variant.label}</option>
                              ))}
                            </select>
                          </Field>
                          <Field label="Pack (opcional)">
                            <select name="packId" className={inputClass}>
                              <option value="">Sin pack</option>
                              {packs.map((pack) => (
                                <option key={pack.id} value={pack.id}>{pack.name}</option>
                              ))}
                            </select>
                          </Field>
                          <Field label="Nueva fecha (opcional)">
                            <input name="date" type="date" className={inputClass} />
                          </Field>
                          <Field label="Nueva hora (opcional)">
                            <input name="time" type="time" className={inputClass} />
                          </Field>
                          <button type="submit" className={secondaryClass}>Recotizar y cambiar</button>
                        </form>
                        <p className="mt-1 text-muted-foreground">
                          Se revalidan ocupación, recursos y política; el cambio queda auditado y no modifica snapshots históricos de otras reservas.
                        </p>
                      </details>
                    ) : null}
                    {booking.gaps.length > 0 ? (
                      <ul className="flex flex-col gap-1 text-xs">
                        {booking.gaps.map((gap) => (
                          <li key={gap.id} className="flex flex-wrap items-center justify-between gap-2">
                            <span>
                              Hueco interno: {formatDate(gap.startsAt, timezone)}–{timeInputValue(gap.endsAt, timezone)}
                              {gap.reason ? ` · ${gap.reason}` : ""}
                            </span>
                            <form action={releaseGapPanelAction} className="flex flex-wrap items-end gap-2">
                              <input type="hidden" name="bookingId" value={booking.id} />
                              <input type="hidden" name="gapId" value={gap.id} />
                              <input
                                name="reason"
                                required
                                placeholder="Motivo liberación"
                                aria-label={`Motivo liberación hueco ${booking.reference}`}
                                className={`${inputClass} w-44`}
                              />
                              <button type="submit" className={secondaryClass}>Liberar hueco</button>
                            </form>
                          </li>
                        ))}
                      </ul>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : null}

        {canSessions ? (
          <section id="group-sessions" aria-labelledby="sessions-heading" className="flex flex-col gap-3">
            <h2 id="sessions-heading" className="text-lg font-medium">Sesiones grupales</h2>
            {canAvailability ? (
              <form
                id="group-session-create-form"
                action={createGroupSessionAction}
                className="grid gap-3 rounded-lg border p-4 sm:grid-cols-3"
              >
                <h3 className="text-sm font-medium sm:col-span-3">Nueva sesión grupal</h3>
                <Field label="Nombre sesión">
                  <input name="name" required maxLength={160} className={inputClass} />
                </Field>
                <Field label="Descripción (opcional)">
                  <input name="description" className={inputClass} />
                </Field>
                <Field label="Servicio">
                  <select name="serviceId" className={inputClass}>
                    <option value="">Opcional</option>
                    {services.map((service) => <option key={service.id} value={service.id}>{service.name}</option>)}
                  </select>
                </Field>
                <Field label="Profesional (opcional)">
                  <select name="staffId" className={inputClass}>
                    <option value="">Ninguno</option>
                    {staff.map((member) => <option key={member.id} value={member.id}>{member.firstName} {member.lastName}</option>)}
                  </select>
                </Field>
                <Field label="Recurso (opcional)">
                  <select name="resourceId" className={inputClass}>
                    <option value="">Ninguno</option>
                    {resources.map((resource) => <option key={resource.id} value={resource.id}>{resource.name}</option>)}
                  </select>
                </Field>
                <Field label="Fecha">
                  <input name="date" type="date" required className={inputClass} />
                </Field>
                <Field label="Inicio">
                  <input name="startTime" type="time" required defaultValue="10:00" className={inputClass} />
                </Field>
                <Field label="Fin">
                  <input name="endTime" type="time" required defaultValue="11:00" className={inputClass} />
                </Field>
                <Field label="Plazas máximas">
                  <input name="capacityMax" type="number" min={1} max={500} required defaultValue={10} className={inputClass} />
                </Field>
                <Field label="Plazas mínimas (aviso)" hint="El mínimo solo avisa; no cancela automáticamente.">
                  <input name="capacityMin" type="number" min={1} max={500} className={inputClass} />
                </Field>
                <Field label="Modo precio">
                  <select name="priceMode" className={inputClass}>
                    <option value="per_place">Por plaza</option>
                    <option value="fixed">Fijo grupo privado</option>
                  </select>
                </Field>
                <Field label="Precio (céntimos)">
                  <input name="priceCents" type="number" min={0} required defaultValue={0} className={inputClass} />
                </Field>
                <Field label="Visibilidad">
                  <select name="visibility" className={inputClass}>
                    <option value="open">Abierta</option>
                    <option value="private">Privada</option>
                  </select>
                </Field>
                <div className="sm:col-span-3">
                  <button type="submit" className={buttonClass}>Crear sesión grupal</button>
                </div>
              </form>
            ) : null}
            <ul className="flex flex-col gap-3">
              {sessions.map((session) => {
                const occupied = session.enrollments
                  .flatMap((enrollment) => enrollment.seats)
                  .filter((seat) => ["held", "booked", "attended", "no_show"].includes(seat.status)).length;
                const belowMin = session.capacityMin !== null && occupied < session.capacityMin;
                const inactive = !session.active || Boolean(session.archivedAt);
                return (
                  <li key={session.id} id={`session-${session.id}`} className="flex flex-col gap-2 rounded-lg border p-3 text-sm">
                    <p className="font-medium">
                      {session.name} · {formatDate(session.startsAt, timezone)}–{timeInputValue(session.endsAt, timezone)} ·{" "}
                      {session.priceMode === "fixed"
                        ? `fijo ${money(session.priceCents, session.currency)}`
                        : `${money(session.priceCents, session.currency)}/plaza`} ·{" "}
                      {session.visibility === "private" ? "privada" : "abierta"} · {occupied}/{session.capacityMax} plazas
                      {inactive ? " · inactiva/archivada" : ""}
                      {session.service ? ` · ${session.service.name}` : ""}
                      {session.staff ? ` · ${session.staff.firstName} ${session.staff.lastName}` : ""}
                      {session.resource ? ` · ${session.resource.name}` : ""}
                    </p>
                    {session.description ? <p className="text-xs text-muted-foreground">{session.description}</p> : null}
                    {belowMin ? (
                      <p role="status" className="text-xs text-amber-700 dark:text-amber-300">
                        Aviso: por debajo del mínimo ({occupied}/{session.capacityMin}). No se cancela automáticamente.
                      </p>
                    ) : null}
                    {canAvailability ? (
                      <details className="rounded border p-2 text-xs">
                        <summary className="cursor-pointer font-medium">Editar sesión</summary>
                        <form action={updateGroupSessionAction} className="mt-2 grid gap-2 sm:grid-cols-3">
                          <input type="hidden" name="sessionId" value={session.id} />
                          <Field label="Nombre">
                            <input name="name" required maxLength={160} defaultValue={session.name} className={inputClass} />
                          </Field>
                          <Field label="Descripción">
                            <input name="description" defaultValue={session.description ?? ""} className={inputClass} />
                          </Field>
                          <Field label="Servicio">
                            <select name="serviceId" defaultValue={session.serviceId ?? ""} className={inputClass}>
                              <option value="">Ninguno</option>
                              {services.map((service) => <option key={service.id} value={service.id}>{service.name}</option>)}
                            </select>
                          </Field>
                          <Field label="Profesional">
                            <select name="staffId" defaultValue={session.staffId ?? ""} className={inputClass}>
                              <option value="">Ninguno</option>
                              {staff.map((member) => <option key={member.id} value={member.id}>{member.firstName} {member.lastName}</option>)}
                            </select>
                          </Field>
                          <Field label="Recurso">
                            <select name="resourceId" defaultValue={session.resourceId ?? ""} className={inputClass}>
                              <option value="">Ninguno</option>
                              {resources.map((resource) => <option key={resource.id} value={resource.id}>{resource.name}</option>)}
                            </select>
                          </Field>
                          <Field label="Fecha">
                            <input name="date" type="date" required defaultValue={dateInputValue(session.startsAt, timezone)} className={inputClass} />
                          </Field>
                          <Field label="Inicio">
                            <input name="startTime" type="time" required defaultValue={timeInputValue(session.startsAt, timezone)} className={inputClass} />
                          </Field>
                          <Field label="Fin">
                            <input name="endTime" type="time" required defaultValue={timeInputValue(session.endsAt, timezone)} className={inputClass} />
                          </Field>
                          <Field label="Plazas máximas">
                            <input name="capacityMax" type="number" min={1} max={500} required defaultValue={session.capacityMax} className={inputClass} />
                          </Field>
                          <Field label="Plazas mínimas">
                            <input name="capacityMin" type="number" min={1} max={500} defaultValue={session.capacityMin ?? ""} className={inputClass} />
                          </Field>
                          <Field label="Modo precio">
                            <select name="priceMode" defaultValue={session.priceMode} className={inputClass}>
                              <option value="per_place">Por plaza</option>
                              <option value="fixed">Fijo grupo privado</option>
                            </select>
                          </Field>
                          <Field label="Precio (céntimos)">
                            <input name="priceCents" type="number" min={0} required defaultValue={session.priceCents} className={inputClass} />
                          </Field>
                          <Field label="Visibilidad">
                            <select name="visibility" defaultValue={session.visibility} className={inputClass}>
                              <option value="open">Abierta</option>
                              <option value="private">Privada</option>
                            </select>
                          </Field>
                          <label className="flex min-h-11 items-center gap-2 text-sm">
                            <input type="checkbox" name="active" defaultChecked={session.active} className="size-4 accent-primary" />
                            <span>Activa</span>
                          </label>
                          <div className="sm:col-span-3">
                            <button type="submit" className={secondaryClass}>Guardar sesión</button>
                          </div>
                        </form>
                      </details>
                    ) : null}
                    {canAvailability ? (
                      <form action={setGroupSessionActiveAction}>
                        <input type="hidden" name="sessionId" value={session.id} />
                        <input type="hidden" name="active" value={session.active ? "false" : "true"} />
                        <button type="submit" className={deleteClass}>
                          {session.active ? "Desactivar sesión" : "Reactivar sesión"}
                        </button>
                      </form>
                    ) : null}
                    <ul className="flex flex-col gap-2">
                      {session.enrollments.map((enrollment) => {
                        const activeSeats = enrollment.seats.filter((seat) =>
                          ["held", "booked"].includes(seat.status),
                        );
                        return (
                          <li key={enrollment.id} className="flex flex-col gap-1 rounded border p-2 text-xs">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <span>
                                {enrollment.customer.firstName} {enrollment.customer.lastName} · {enrollment.status} ·{" "}
                                {enrollment.seatsCount} plaza(s) · {money(enrollment.totalPriceCents, session.currency)}
                                {enrollment.notes ? ` · ${enrollment.notes}` : ""}
                              </span>
                              {canManage ? (
                                <div className="flex flex-wrap items-center gap-2">
                                  {enrollment.status === "pending" ? (
                                    <form action={confirmEnrollmentAction}>
                                      <input type="hidden" name="enrollmentId" value={enrollment.id} />
                                      <button type="submit" className={secondaryClass}>Confirmar inscripción</button>
                                    </form>
                                  ) : null}
                                </div>
                              ) : null}
                            </div>
                            {enrollment.seats.length > 0 ? (
                              <ul className="flex flex-wrap gap-2">
                                {enrollment.seats.map((seat) => (
                                  <li key={seat.id} className="flex flex-wrap items-center gap-1 rounded border px-2 py-1">
                                    <span>
                                      #{seat.seatNumber} {seat.participantName ?? ""} ({seat.status})
                                    </span>
                                    {canManage && seat.status === "booked" && session.startsAt <= now ? (
                                      <>
                                        <form action={seatAttendanceAction}>
                                          <input type="hidden" name="seatId" value={seat.id} />
                                          <input type="hidden" name="status" value="attended" />
                                          <button type="submit" className="underline">Asistió</button>
                                        </form>
                                        <form action={seatAttendanceAction}>
                                          <input type="hidden" name="seatId" value={seat.id} />
                                          <input type="hidden" name="status" value="no_show" />
                                          <button type="submit" className="underline">No-show</button>
                                        </form>
                                      </>
                                    ) : null}
                                  </li>
                                ))}
                              </ul>
                            ) : null}
                            {canManage && enrollment.status !== "cancelled" && activeSeats.length > 0 ? (
                              <form action={cancelEnrollmentAction} className="flex flex-wrap items-end gap-2 rounded border border-dashed p-2">
                                <input type="hidden" name="enrollmentId" value={enrollment.id} />
                                <fieldset className="flex flex-wrap items-center gap-2">
                                  <legend className="sr-only">Plazas a cancelar</legend>
                                  {activeSeats.map((seat) => (
                                    <label key={seat.id} className="flex items-center gap-1">
                                      <input
                                        type="checkbox"
                                        name="seatId"
                                        value={seat.id}
                                        aria-label={`Seleccionar plaza ${seat.seatNumber} ${seat.participantName ?? ""}`}
                                      />
                                      <span>#{seat.seatNumber}{seat.participantName ? ` ${seat.participantName}` : ""}</span>
                                    </label>
                                  ))}
                                </fieldset>
                                <input
                                  name="seatsCount"
                                  type="number"
                                  min={1}
                                  max={enrollment.seatsCount}
                                  placeholder="Nº plazas"
                                  aria-label="Número de plazas a cancelar si no seleccionas plazas"
                                  className={`${inputClass} w-24`}
                                />
                                <input name="reason" placeholder="Motivo" aria-label="Motivo cancelación plazas" className={`${inputClass} w-28`} />
                                <button type="submit" className={deleteClass}>Cancelar plazas</button>
                              </form>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
                    {canManage && !inactive && session.endsAt > now ? (
                      <form action={enrollSessionAction} className="flex flex-wrap items-end gap-2 rounded border border-dashed p-2">
                        <input type="hidden" name="sessionId" value={session.id} />
                        <Field label="Cliente">
                          <select name="customerId" required aria-label={`Cliente inscripción ${session.name}`} className={inputClass}>
                            <option value="">Cliente</option>
                            {customers.map((customer) => (
                              <option key={customer.id} value={customer.id}>{customer.firstName} {customer.lastName}</option>
                            ))}
                          </select>
                        </Field>
                        <Field label="Plazas">
                          <input name="seatsCount" type="number" min={1} max={session.capacityMax} defaultValue={1} aria-label={`Plazas inscripción ${session.name}`} className={`${inputClass} w-24`} />
                        </Field>
                        <Field label="Participantes (texto o líneas)">
                          <textarea name="participantNames" rows={2} aria-label="Participantes" className={inputClass} />
                        </Field>
                        <Field label="Notas">
                          <input name="notes" className={`${inputClass} w-44`} />
                        </Field>
                        <button type="submit" className={secondaryClass}>Inscribir</button>
                      </form>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}

        {canSeries ? (
          <section id="series" aria-labelledby="series-heading" className="flex flex-col gap-3">
            <h2 id="series-heading" className="text-lg font-medium">Recurrencia y series</h2>
            {canManage ? (
              <>
                <form
                  id="series-preview-form"
                  method="get"
                  action={`${path}/advanced-bookings#series`}
                  className="flex flex-col gap-3 rounded-lg border p-4"
                >
                  <input type="hidden" name="previewSeries" value="1" />
                  {seriesFields("sSeries", seriesDefaults)}
                  <label className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      name="sSeriesExcludeConflicts"
                      defaultChecked={excludeConflictsChecked}
                      className="size-4 accent-primary"
                    />
                    <span>Excluir automáticamente las ocurrencias conflictivas (solo si lo marcas)</span>
                  </label>
                  <div>
                    <button type="submit" className={secondaryClass}>Previsualizar serie</button>
                  </div>
                </form>
                {seriesPreviewError ? <p role="alert" className="text-sm text-destructive">{seriesPreviewError}</p> : null}
                {seriesPreview ? (
                  <div id="series-preview" className="flex flex-col gap-2 rounded-lg border p-4 text-sm">
                    <p className="font-medium">
                      Previsualización: {seriesPreview.available} disponibles, {seriesPreview.conflicts} conflictos, {seriesPreview.timezone}
                      {seriesPreview.skippedMonths.length > 0
                        ? ` · meses omitidos: ${seriesPreview.skippedMonths.join(", ")}`
                        : ""}
                    </p>
                    <ul className="max-h-64 overflow-auto text-xs">
                      {seriesPreview.occurrences.map((occurrence) => (
                        <li key={occurrence.date}>
                          {occurrence.date} · {occurrence.status === "available" ? "disponible" : "conflicto"}
                          {occurrence.reason ? ` · ${occurrence.reason}` : ""}
                        </li>
                      ))}
                    </ul>
                    <form action={createSeriesAction} className="flex flex-wrap gap-2">
                      {Object.entries(searchParams).flatMap(([key, value]) => {
                        const target = seriesHiddenNames[key];
                        if (!target || value === undefined) return [];
                        const val = Array.isArray(value) ? value[0] ?? "" : value;
                        return [[target, val]] as Array<[string, string]>;
                      }).map(([name, value]) => (
                        <input key={name} type="hidden" name={name} value={value} />
                      ))}
                      <button type="submit" className={buttonClass}>Crear serie</button>
                    </form>
                    <p className="text-xs text-muted-foreground">
                      La creación es atómica: si alguna ocurrencia no excluida falla, no se crea ninguna.
                    </p>
                  </div>
                ) : null}
              </>
            ) : null}
            <ul className="flex flex-col gap-3">
              {seriesList.map((series) => {
                const config = (series.config ?? {}) as Record<string, unknown>;
                const sessionEntries = Array.isArray(config.sessions)
                  ? (config.sessions as Array<{ date: string; sessionId: string }>)
                  : [];
                const isSessionSeries = config.kind === "session";
                return (
                  <li key={series.id} className="flex flex-col gap-2 rounded-lg border p-3 text-sm">
                    <p className="font-medium">
                      {series.name ?? `Serie ${series.id.slice(0, 8)}`} · {series.customer.firstName} {series.customer.lastName} ·{" "}
                      {isSessionSeries ? "sesiones" : "citas"} · {series.frequency} · {series.status} ·{" "}
                      {series.service.name}
                      {series.staff ? ` · ${series.staff.firstName} ${series.staff.lastName}` : ""}
                      {series.resource ? ` · ${series.resource.name}` : ""}
                    </p>
                    <ul className="flex flex-col gap-1 text-xs">
                      {series.bookings.map((booking) => {
                        const item = booking.items[0];
                        const future = item ? item.startsAt > now : false;
                        const active =
                          booking.commercialStatus !== "cancelled" && booking.fulfillmentStatus !== "cancelled";
                        return (
                          <li key={booking.id} className="flex flex-wrap items-center justify-between gap-2 border-t pt-1">
                            <span>
                              {booking.occurrenceKey ?? booking.reference} · {booking.commercialStatus}/{booking.fulfillmentStatus}
                              {item ? ` · ${formatDate(item.startsAt, timezone)}` : ""}
                            </span>
                            {active && future ? (
                              <div className="flex flex-wrap items-end gap-2">
                                {canStatus ? (
                                  <form action={cancelSeriesAction} className="flex items-end gap-1">
                                    <input type="hidden" name="seriesId" value={series.id} />
                                    <input type="hidden" name="bookingId" value={booking.id} />
                                    <input
                                      type="hidden"
                                      name="occurrenceDate"
                                      value={booking.occurrenceKey?.split(":").slice(-1)[0] ?? ""}
                                    />
                                    <input type="hidden" name="mode" value="this" />
                                    <input
                                      name="reason"
                                      required
                                      placeholder="Motivo"
                                      aria-label={`Motivo cancelar ocurrencia ${booking.reference}`}
                                      className={`${inputClass} w-32`}
                                    />
                                    <button type="submit" className={deleteClass}>Cancelar esta</button>
                                  </form>
                                ) : null}
                                {canReschedule ? (
                                  <form action={rescheduleSeriesAction} className="flex flex-wrap items-end gap-1">
                                    <input type="hidden" name="seriesId" value={series.id} />
                                    <input type="hidden" name="bookingId" value={booking.id} />
                                    <select name="mode" aria-label="Alcance reprogramación" className={inputClass}>
                                      <option value="this">Esta</option>
                                      <option value="following">Siguientes</option>
                                      <option value="all">Todas las futuras</option>
                                    </select>
                                    <input
                                      name="date"
                                      type="date"
                                      required
                                      aria-label={`Nueva fecha ocurrencia ${booking.reference}`}
                                      className={`${inputClass} w-36`}
                                    />
                                    <input
                                      name="time"
                                      type="time"
                                      required
                                      aria-label={`Nueva hora ocurrencia ${booking.reference}`}
                                      className={`${inputClass} w-28`}
                                    />
                                    <button type="submit" className={secondaryClass}>Reprogramar</button>
                                  </form>
                                ) : null}
                              </div>
                            ) : null}
                          </li>
                        );
                      })}
                      {sessionEntries.map((entry) => {
                        const session = seriesSessionMap.get(entry.sessionId);
                        const future = session ? session.startsAt > now : false;
                        return (
                          <li key={entry.sessionId} className="flex flex-wrap items-center justify-between gap-2 border-t pt-1">
                            <span>
                              Sesión {session?.name ?? entry.date} ·{" "}
                              {session ? formatDate(session.startsAt, timezone) : entry.date}
                              {session ? (session.active ? " · activa" : " · cancelada/inactiva") : ""}
                            </span>
                            {session && future && session.active ? (
                              <div className="flex flex-wrap items-end gap-2">
                                {canStatus ? (
                                  <form action={cancelSeriesAction} className="flex items-end gap-1">
                                    <input type="hidden" name="seriesId" value={series.id} />
                                    <input type="hidden" name="occurrenceDate" value={entry.date} />
                                    <input type="hidden" name="mode" value="this" />
                                    <input
                                      name="reason"
                                      required
                                      placeholder="Motivo"
                                      aria-label={`Motivo cancelar sesión ${session.name}`}
                                      className={`${inputClass} w-32`}
                                    />
                                    <button type="submit" className={deleteClass}>Cancelar esta</button>
                                  </form>
                                ) : null}
                                {canReschedule ? (
                                  <form action={rescheduleSeriesAction} className="flex flex-wrap items-end gap-1">
                                    <input type="hidden" name="seriesId" value={series.id} />
                                    <input type="hidden" name="occurrenceDate" value={entry.date} />
                                    <select name="mode" aria-label="Alcance reprogramación sesión" className={inputClass}>
                                      <option value="this">Esta</option>
                                      <option value="following">Siguientes</option>
                                      <option value="all">Todas las futuras</option>
                                    </select>
                                    <input
                                      name="date"
                                      type="date"
                                      required
                                      aria-label={`Nueva fecha sesión ${session.name}`}
                                      className={`${inputClass} w-36`}
                                    />
                                    <input
                                      name="time"
                                      type="time"
                                      required
                                      aria-label={`Nueva hora sesión ${session.name}`}
                                      className={`${inputClass} w-28`}
                                    />
                                    <button type="submit" className={secondaryClass}>Reprogramar</button>
                                  </form>
                                ) : null}
                              </div>
                            ) : null}
                          </li>
                        );
                      })}
                    </ul>
                    {canStatus && series.status === "active" ? (
                      <form action={cancelSeriesAction} className="flex flex-wrap items-end gap-2">
                        <input type="hidden" name="seriesId" value={series.id} />
                        <select name="mode" aria-label={`Alcance cancelación serie ${series.id}`} className={inputClass}>
                          <option value="following">Cancelar siguientes</option>
                          <option value="all">Cancelar todas las futuras</option>
                        </select>
                        <input
                          name="reason"
                          required
                          placeholder="Motivo cancelación serie"
                          aria-label={`Motivo cancelar serie ${series.id}`}
                          className={`${inputClass} w-48`}
                        />
                        <button type="submit" className={deleteClass}>Cancelar serie/ocurrencias</button>
                      </form>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}

        {canManage ? (
          <section id="waitlist" aria-labelledby="waitlist-heading" className="flex flex-col gap-3">
            <h2 id="waitlist-heading" className="text-lg font-medium">Lista de espera</h2>
            <p className="text-xs text-muted-foreground">
              Las ofertas no bloquean plazas ni crean reservas automáticamente. La conversión se confirma de forma explícita
              y la oferta caduca según la configuración del negocio.
            </p>
            <form
              id="waitlist-create-form"
              action={createWaitlistAction}
              className="grid gap-3 rounded-lg border p-4 sm:grid-cols-3"
            >
              <h3 className="text-sm font-medium sm:col-span-3">Nueva entrada</h3>
              <Field label="Tipo de destino">
                <select name="targetType" className={inputClass}>
                  <option value="service">Servicio</option>
                  <option value="resource">Recurso</option>
                  <option value="group_session">Sesión grupal</option>
                </select>
              </Field>
              <Field label="Servicio">
                <select name="serviceId" className={inputClass}>
                  <option value="">Ninguno</option>
                  {services.map((service) => <option key={service.id} value={service.id}>{service.name}</option>)}
                </select>
              </Field>
              <Field label="Recurso">
                <select name="resourceId" className={inputClass}>
                  <option value="">Ninguno</option>
                  {resources.map((resource) => <option key={resource.id} value={resource.id}>{resource.name}</option>)}
                </select>
              </Field>
              <Field label="Sesión">
                <select name="sessionId" className={inputClass}>
                  <option value="">Ninguna</option>
                  {sessions.map((session) => (
                    <option key={session.id} value={session.id}>{session.name} · {formatDate(session.startsAt, timezone)}</option>
                  ))}
                </select>
              </Field>
              <Field label="Profesional preferido">
                <select name="staffId" className={inputClass}>
                  <option value="">Cualquiera</option>
                  {staff.map((member) => <option key={member.id} value={member.id}>{member.firstName} {member.lastName}</option>)}
                </select>
              </Field>
              <Field label="Cliente o invitado">
                <select name="customerId" className={inputClass}>
                  <option value="">Invitado</option>
                  {customers.map((customer) => <option key={customer.id} value={customer.id}>{customer.firstName} {customer.lastName}</option>)}
                </select>
              </Field>
              <Field label="Nombre invitado">
                <input name="guestName" className={inputClass} />
              </Field>
              <Field label="Teléfono invitado">
                <input name="guestPhone" className={inputClass} />
              </Field>
              <Field label="Email invitado">
                <input name="guestEmail" type="email" className={inputClass} />
              </Field>
              <Field label="Personas">
                <input name="partySize" type="number" min={1} defaultValue={1} className={inputClass} />
              </Field>
              <Field label="Desde">
                <input name="preferredDateFrom" type="date" className={inputClass} />
              </Field>
              <Field label="Hasta">
                <input name="preferredDateTo" type="date" className={inputClass} />
              </Field>
              <Field label="Hora preferida desde">
                <input name="preferredTimeFrom" type="time" className={inputClass} />
              </Field>
              <Field label="Hora preferida hasta">
                <input name="preferredTimeTo" type="time" className={inputClass} />
              </Field>
              <Field label="Notas">
                <input name="notes" className={inputClass} />
              </Field>
              <div className="sm:col-span-3">
                <button type="submit" className={buttonClass}>Añadir a lista de espera</button>
              </div>
            </form>
            <ul className="flex flex-col gap-3">
              {waitlist.map((entry) => {
                const activeOffers = entry.offers.filter(
                  (offer) => offer.status === "active" && offer.expiresAt > now,
                );
                const effectiveStatus =
                  entry.status === "offered" && activeOffers.length === 0 ? "waiting" : entry.status;
                return (
                  <li key={entry.id} className="flex flex-col gap-2 rounded-lg border p-3 text-sm">
                    <p className="font-medium">
                      {entry.customer
                        ? `${entry.customer.firstName} ${entry.customer.lastName}`
                        : entry.guestName ?? "Invitado"}
                      {entry.guestPhone ? ` · ${entry.guestPhone}` : ""}
                      {entry.guestEmail ? ` · ${entry.guestEmail}` : ""} ·{" "}
                      {entry.targetType === "service"
                        ? `servicio ${entry.service?.name ?? "—"}`
                        : entry.targetType === "resource"
                          ? `recurso ${entry.resource?.name ?? "—"}`
                          : `sesión ${entry.session?.name ?? "—"}`} ·{" "}
                      {effectiveStatus} · {entry.partySize} persona(s)
                      {entry.staff ? ` · ${entry.staff.firstName} ${entry.staff.lastName}` : ""}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      Preferencias:
                      {entry.preferredDateFrom
                        ? ` desde ${formatDateOnly(entry.preferredDateFrom, timezone)}`
                        : ""}
                      {entry.preferredDateTo
                        ? ` hasta ${formatDateOnly(entry.preferredDateTo, timezone)}`
                        : ""}
                      {entry.preferredTimeFrom !== null
                        ? ` · ${minutesToTime(entry.preferredTimeFrom)}–${minutesToTime(entry.preferredTimeTo) || "fin"}`
                        : ""}
                      {entry.notes ? ` · ${entry.notes}` : ""}
                      {entry.convertedBooking ? ` · reserva ${entry.convertedBooking.reference}` : ""}
                    </p>
                    <div className="flex flex-wrap gap-2">
                      {entry.offers.map((offer) => {
                        const offerExpired = offer.status === "expired" || offer.expiresAt <= now;
                        return (
                          <div key={offer.id} className="flex flex-wrap items-end gap-2 rounded border p-2 text-xs">
                            <span>
                              Oferta {offerExpired && offer.status === "active" ? "caducada" : offer.status}:{" "}
                              {formatDate(offer.startsAt, timezone)}–{timeInputValue(offer.endsAt, timezone)} · caduca{" "}
                              {formatDate(offer.expiresAt, timezone)}
                              {offer.staff ? ` · ${offer.staff.firstName} ${offer.staff.lastName}` : ""}
                              {offer.resource ? ` · ${offer.resource.name}` : ""}
                              {offer.session ? ` · ${offer.session.name}` : ""}
                            </span>
                            {!offerExpired && offer.status === "active" ? (
                              <>
                                <form action={declineOfferAction}>
                                  <input type="hidden" name="offerId" value={offer.id} />
                                  <button type="submit" className={deleteClass}>Declinar oferta</button>
                                </form>
                                <form action={convertOfferAction} className="flex flex-wrap items-end gap-1">
                                  <input type="hidden" name="offerId" value={offer.id} />
                                  {entry.customerId ? (
                                    <input type="hidden" name="customerId" value={entry.customerId} />
                                  ) : (
                                    <select
                                      name="customerId"
                                      required
                                      aria-label="Cliente para convertir oferta de invitado"
                                      className={inputClass}
                                      defaultValue=""
                                    >
                                      <option value="">Cliente para convertir</option>
                                      {customers.map((customer) => (
                                        <option key={customer.id} value={customer.id}>
                                          {customer.firstName} {customer.lastName}
                                        </option>
                                      ))}
                                    </select>
                                  )}
                                  {entry.targetType === "resource" ? (
                                    <select
                                      name="serviceId"
                                      required
                                      aria-label="Servicio para convertir oferta de recurso"
                                      className={inputClass}
                                      defaultValue=""
                                    >
                                      <option value="">Servicio para recurso</option>
                                      {services.map((service) => (
                                        <option key={service.id} value={service.id}>{service.name}</option>
                                      ))}
                                    </select>
                                  ) : null}
                                  <button type="submit" className={secondaryClass}>Convertir oferta</button>
                                </form>
                              </>
                            ) : null}
                          </div>
                        );
                      })}
                      {effectiveStatus !== "converted" && effectiveStatus !== "cancelled" ? (
                        <form action={cancelWaitlistAction}>
                          <input type="hidden" name="entryId" value={entry.id} />
                          <button type="submit" className={deleteClass}>Cancelar entrada</button>
                        </form>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}
      </div>
    );
  },
});
