import { getTranslations } from "next-intl/server";

import { definePage } from "@dashild/core";

import * as calendarActions from "../actions/calendar";
import {
  BookingCalendar,
  type CalendarActionKey,
  type CalendarFiltersState,
  type CalendarViewWithResource,
} from "../../components/dashild/booking-calendar";
import { BookingCreateForm } from "../../components/dashild/booking-create-form";
import { CALENDAR_EVENT_TYPE_COLORS } from "../../components/dashild/calendar-i18n";
import {
  canManageCalendar,
  getCalendarAccess,
  getCalendarPayload,
} from "../../domain/calendar-data";
import {
  parseCalendarDate,
  parseCalendarView,
} from "../../domain/calendar";
import type { BookingDisplayStatus } from "../../domain/booking-status-view";
import {
  BOOKING_CALENDARS,
  CALENDAR_KINDS,
  type CalendarEventKind,
  type CalendarFilters,
  type CalendarPayload,
} from "../../domain/calendar-events";
import { currentUserCan } from "../../domain/rbac";
import { readLabels } from "../../domain/settings";
import { translateDomainMessage } from "../../i18n/translate-domain-error";
import { isDemoMode } from "../../lib/demo";
import { prisma } from "../../lib/prisma";

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

const SLOT_DURATIONS = [5, 10, 15, 20, 30, 60] as const;

const CALENDAR_KIND_SET = new Set<string>(CALENDAR_KINDS);

function isCalendarKind(value: string): value is CalendarEventKind {
  return CALENDAR_KIND_SET.has(value);
}

/**
 * Server-side bridge to the calendar backend actions. It resolves the H5
 * action names (keeping `loadCalendarBookings` as a compatibility fallback)
 * so the UI does not import server-only modules into the client bundle.
 */
const CALENDAR_ACTION_CANDIDATES: Record<
  CalendarActionKey,
  readonly string[]
> = {
  load: ["loadCalendarEvents", "getCalendarPayload", "loadCalendarBookings"],
  move: ["moveCalendarBooking", "rescheduleCalendarBooking"],
  resize: ["resizeCalendarBooking"],
  staff: ["changeCalendarBookingStaff"],
  resource: ["changeCalendarBookingResource"],
};

function calendarActionModule(): Record<string, unknown> {
  return calendarActions as unknown as Record<string, unknown>;
}

function toBackendFilters(
  filters: CalendarFiltersState,
  view: CalendarViewWithResource,
  staffId: string,
): CalendarFilters {
  const result: CalendarFilters = {};
  if (staffId) result.staffId = staffId;
  if (filters.resourceId) result.resourceId = filters.resourceId;
  if (filters.serviceId) result.serviceId = filters.serviceId;
  if (filters.categoryId) result.categoryId = filters.categoryId;
  if (
    filters.status &&
    BOOKING_CALENDARS.some((calendar) => calendar.id === filters.status)
  ) {
    result.status = filters.status as BookingDisplayStatus;
  }
  if (filters.type && isCalendarKind(filters.type)) {
    result.type = filters.type;
  }
  if (filters.sessions === "0") result.includeSessions = false;
  if (view === "resource") {
    result.timeline = filters.timeline === "staff" ? "staff" : "resources";
  }
  return result;
}

function sanitizeFilters(
  filters: CalendarFiltersState,
  payload: CalendarPayload,
  view: CalendarViewWithResource,
): CalendarFiltersState {
  return {
    resourceId: payload.resourceOptions.some(
      (resource) => resource.id === filters.resourceId,
    )
      ? filters.resourceId
      : "",
    serviceId: payload.serviceOptions.some(
      (service) => service.id === filters.serviceId,
    )
      ? filters.serviceId
      : "",
    categoryId: payload.categoryOptions.some(
      (category) => category.id === filters.categoryId,
    )
      ? filters.categoryId
      : "",
    status: BOOKING_CALENDARS.some(
      (calendar) => calendar.id === filters.status,
    )
      ? filters.status
      : "",
    type: isCalendarKind(filters.type) ? filters.type : "",
    sessions: filters.sessions === "0" ? "0" : "",
    timeline:
      view === "resource"
        ? filters.timeline === "staff"
          ? "staff"
          : "resources"
        : filters.timeline === "staff" || filters.timeline === "resources"
          ? filters.timeline
          : "",
  };
}

export const calendarPage = definePage({
  slug: "calendar",
  label: { es: "Calendario", en: "Calendar" },
  icon: "calendar",
  group: "Panel",
  order: 10,
  canView: ({ user }) => currentUserCan(user, "calendar.view"),

  async render({ user, locale, searchParams }) {
    async function runCalendarAction(
      key: CalendarActionKey,
      input: Record<string, unknown>,
    ): Promise<unknown> {
      "use server";
      const candidates = CALENDAR_ACTION_CANDIDATES[key];
      if (!candidates) {
        return { ok: false, message: "Acción de calendario no válida." };
      }
      const actionModule = calendarActionModule();
      for (const name of candidates) {
        const action = actionModule[name];
        if (typeof action === "function") {
          return await (
            action as (payload: Record<string, unknown>) => Promise<unknown>
          )(input);
        }
      }
      return { ok: false, unavailable: true, action: candidates[0] };
    }

    const t = await getTranslations("calendar");
    const canManage = canManageCalendar(user);
    const settings = await prisma.businessSettings.findUnique({
      where: { id: 1 },
    });
    const timezone = settings?.timezone ?? "Europe/Madrid";
    const labels = readLabels(settings?.labels);
    const rawView = first(searchParams.view).trim();
    const explicitView = rawView.length > 0;
    const view: CalendarViewWithResource =
      rawView === "resource"
        ? "resource"
        : !explicitView && isDemoMode()
          ? "week"
          : parseCalendarView(searchParams.view);
    const date = parseCalendarDate(searchParams.date, timezone);
    const access = await getCalendarAccess(user);

    const requestedStaffId = first(searchParams.staffId).trim();
    const canFilterStaff = access.canManage || access.canViewOthers;
    const selectedStaffId = canFilterStaff
      ? access.staff.some((member) => member.id === requestedStaffId)
        ? requestedStaffId
        : ""
      : (access.ownStaffId ?? "");
    const canEditCalendar =
      access.canManage || currentUserCan(user, "booking.reschedule");

    const rawResourceId = first(searchParams.resourceId).trim();
    const rawServiceId = first(searchParams.serviceId).trim();
    const rawCategoryId = first(searchParams.categoryId).trim();
    const rawStatus = first(searchParams.status).trim();
    const rawType = first(searchParams.type).trim();
    const rawSessions = first(searchParams.sessions).trim();
    const rawTimeline = first(searchParams.timeline).trim();

    const requestedFilters: CalendarFiltersState = {
      resourceId: rawResourceId,
      serviceId: rawServiceId,
      categoryId: rawCategoryId,
      status: BOOKING_CALENDARS.some((calendar) => calendar.id === rawStatus)
        ? rawStatus
        : "",
      type: isCalendarKind(rawType) ? rawType : "",
      sessions: rawSessions === "0" ? "0" : "",
      timeline:
        view === "resource"
          ? rawTimeline === "staff"
            ? "staff"
            : "resources"
          : rawTimeline === "staff" || rawTimeline === "resources"
            ? rawTimeline
            : "",
    };

    let payload: CalendarPayload;
    let usedFallback = false;
    try {
      payload = await getCalendarPayload(user, {
        date,
        timezone,
        view,
        access,
        filters: toBackendFilters(requestedFilters, view, selectedStaffId),
      });
    } catch {
      usedFallback = true;
      payload = await getCalendarPayload(user, {
        date,
        timezone,
        view,
        access,
        filters: toBackendFilters(
          { ...requestedFilters, resourceId: "", serviceId: "", categoryId: "" },
          view,
          selectedStaffId,
        ),
      });
    }

    let filters = sanitizeFilters(requestedFilters, payload, view);
    if (
      usedFallback &&
      (filters.resourceId || filters.serviceId || filters.categoryId)
    ) {
      try {
        payload = await getCalendarPayload(user, {
          date,
          timezone,
          view,
          access,
          filters: toBackendFilters(filters, view, selectedStaffId),
        });
        filters = sanitizeFilters(filters, payload, view);
      } catch {
        // The first payload remains usable; invalid query filters are ignored.
      }
    }

    if (
      view === "resource" &&
      !rawTimeline &&
      payload.resourceOptions.length === 0 &&
      filters.timeline !== "staff"
    ) {
      filters = { ...filters, timeline: "staff" };
      try {
        payload = await getCalendarPayload(user, {
          date,
          timezone,
          view,
          access,
          filters: toBackendFilters(filters, view, selectedStaffId),
        });
        filters = sanitizeFilters(filters, payload, view);
      } catch {
        // Keep the initial payload if the retry fails.
      }
    }

    const [customers, hourTotals] = await Promise.all([
      canManage
        ? prisma.customer.findMany({
            where: { active: true },
            orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
            select: { id: true, firstName: true, lastName: true },
          })
        : Promise.resolve([]),
      prisma.businessHour.aggregate({
        _min: { opensMinute: true },
        _max: { closesMinute: true },
      }),
    ]);

    const rawTime = first(searchParams.time).trim();
    const defaultTime = /^([01]\d|2[0-3]):[0-5]\d$/.test(rawTime)
      ? rawTime
      : "";
    const created =
      typeof searchParams.created === "string"
        ? searchParams.created
        : undefined;
    const rawError =
      typeof searchParams.error === "string" ? searchParams.error : undefined;
    const error = rawError ? translateDomainMessage(locale, rawError) : undefined;

    const minOpen = hourTotals._min.opensMinute;
    const maxClose = hourTotals._max.closesMinute;
    const dayStartHour =
      minOpen === null
        ? undefined
        : Math.max(0, Math.min(23, Math.floor(minOpen / 60)));
    const dayEndHour =
      maxClose === null
        ? undefined
        : Math.max(
            (dayStartHour ?? 0) + 1,
            Math.min(24, Math.ceil(maxClose / 60)),
          );
    const slotDuration = (SLOT_DURATIONS as readonly number[]).includes(
      settings?.slotMinutes ?? 0,
    )
      ? (settings?.slotMinutes ?? 15)
      : 15;

    const statusLegend = [
      { id: "pending", label: t("legend.pending") },
      { id: "confirmed", label: t("legend.confirmed") },
      { id: "in_progress", label: t("legend.inProgress") },
      { id: "completed", label: t("legend.completed") },
      { id: "cancelled", label: t("legend.cancelled") },
      { id: "no_show", label: t("legend.noShow") },
      { id: "interrupted", label: t("legend.interrupted") },
      { id: "expired", label: t("legend.expired") },
    ].map((item) => ({
      ...item,
      color:
        BOOKING_CALENDARS.find((calendar) => calendar.id === item.id)?.color ??
        "#64748b",
    }));

    const typeLegend = [
      { id: "booking", label: t("legend.types.booking") },
      { id: "group_session", label: t("legend.types.group_session") },
      { id: "absence", label: t("legend.types.absence") },
      { id: "block", label: t("legend.types.block") },
      { id: "closure", label: t("legend.types.closure") },
      { id: "resource_block", label: t("legend.types.resource_block") },
      { id: "schedule_exception", label: t("legend.types.schedule_exception") },
      { id: "conflict", label: t("legend.types.conflict") },
      { id: "margin", label: t("legend.types.margin") },
    ].map((item) => ({
      ...item,
      color:
        CALENDAR_EVENT_TYPE_COLORS[
          item.id as keyof typeof CALENDAR_EVENT_TYPE_COLORS
        ] ?? "#64748b",
    }));

    const resourceOnlyServices = canManage
      ? await prisma.service.findMany({
          where: {
            active: true,
            archivedAt: null,
            resourceRequirements: { some: {} },
          },
          orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
          select: {
            id: true,
            name: true,
            variants: {
              where: { active: true, archivedAt: null },
              orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
              select: { id: true, name: true },
            },
          },
        })
      : [];
    const allResourceOnlyVariants = resourceOnlyServices.flatMap((service) =>
      service.variants.map((variant) => ({
        id: variant.id,
        label: `${service.name} · ${variant.name}`,
      })),
    );
    const variantRows = await prisma.serviceVariant.findMany({
      where: {
        active: true,
        archivedAt: null,
        service: { active: true, archivedAt: null },
      },
      orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
      select: { id: true, name: true, serviceId: true },
    });
    const variantsByService = new Map<string, Array<{ id: string; name: string }>>();
    for (const variant of variantRows) {
      const list = variantsByService.get(variant.serviceId) ?? [];
      list.push({ id: variant.id, name: variant.name });
      variantsByService.set(variant.serviceId, list);
    }

    return (
      <div className="flex min-w-0 max-w-full flex-col gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">
            {t("title")}
          </h1>
          <p className="text-sm text-muted-foreground">
            {labels.booking}s · {labels.staffPlural} · {timezone}
          </p>
        </div>

        <section
          aria-label={t("legend.aria")}
          className="flex min-w-0 flex-col gap-2"
        >
          <div className="min-w-0">
            <p
              id="calendar-legend-statuses-title"
              className="text-xs font-medium text-muted-foreground"
            >
              {t("legend.statusesTitle")}
            </p>
            <ul
              aria-labelledby="calendar-legend-statuses-title"
              className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground"
            >
              {statusLegend.map((item) => (
                <li key={item.id} className="flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="inline-block size-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: item.color }}
                  />
                  {item.label}
                </li>
              ))}
            </ul>
          </div>
          <div className="min-w-0">
            <p
              id="calendar-legend-types-title"
              className="text-xs font-medium text-muted-foreground"
            >
              {t("legend.typesTitle")}
            </p>
            <ul
              aria-labelledby="calendar-legend-types-title"
              className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground"
            >
              {typeLegend.map((item) => (
                <li key={item.id} className="flex items-center gap-1.5">
                  <span
                    aria-hidden="true"
                    className="inline-block size-2.5 shrink-0 rounded-full"
                    style={{ backgroundColor: item.color }}
                  />
                  {item.label}
                </li>
              ))}
            </ul>
          </div>
        </section>

        {created ? (
          <p
            role="status"
            className="rounded-md border border-primary/30 bg-primary/10 px-3 py-2 text-sm"
          >
            {t("createdNotice", { reference: created })}
          </p>
        ) : null}
        {error ? (
          <p
            role="alert"
            className="rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-foreground"
          >
            {error}
          </p>
        ) : null}

        <BookingCalendar
          key={`${view}|${date}|${selectedStaffId}|${created ?? ""}|${error ?? ""}|${payload.events.map((event) => `${event.id}:${event.start}`).join(",")}`}
          initialView={view}
          initialDate={date}
          initialEvents={payload.events}
          initialStaffId={selectedStaffId}
          initialFilters={filters}
          staffOptions={payload.staffOptions}
          resourceOptions={payload.resourceOptions}
          serviceOptions={payload.serviceOptions}
          categoryOptions={payload.categoryOptions}
          canFilterStaff={canFilterStaff}
          canManage={canEditCalendar}
          timezone={timezone}
          staffLabel={labels.staffSingular}
          dayStartHour={dayStartHour}
          dayEndHour={dayEndHour}
          slotDuration={slotDuration}
          runCalendarAction={runCalendarAction}
        />

        {canManage ? (
          <details
            id="booking-create"
            className="rounded-lg border"
            open={searchParams.new === "1"}
          >
            <summary className="flex min-h-11 cursor-pointer list-none items-center rounded-t-lg px-4 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
              {t("createToggle", { booking: labels.booking.toLowerCase() })}
            </summary>
            <div className="border-t p-4">
              <BookingCreateForm
                customers={customers}
                services={payload.serviceOptions.map((service) => ({
                  ...service,
                  variants: variantsByService.get(service.id) ?? [],
                }))}
                staff={access.staff}
                defaultDate={date}
                defaultTime={defaultTime}
                selectedStaffId={selectedStaffId}
                labels={labels}
              />
            </div>
          </details>
        ) : null}

        {canManage ? (
          <details
            id="resource-booking-create"
            className="rounded-lg border"
            open={searchParams.resourceNew === "1"}
          >
            <summary className="flex min-h-11 cursor-pointer list-none items-center rounded-t-lg px-4 text-sm font-medium focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring">
              Nueva reserva solo recurso (sin profesional)
            </summary>
            <form action={calendarActions.createResourceOnlyAdminBooking} className="grid gap-3 border-t p-4 sm:grid-cols-2">
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                <span>Cliente (solo recurso)</span>
                <select name="resourceCustomerId" required className="min-h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-base sm:text-sm">
                  <option value="">Selecciona</option>
                  {customers.map((customer) => (
                    <option key={customer.id} value={customer.id}>
                      {customer.firstName} {customer.lastName}
                    </option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                <span>Servicio (solo recurso)</span>
                <select name="resourceServiceId" required className="min-h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-base sm:text-sm">
                  <option value="">Selecciona</option>
                  {resourceOnlyServices.map((service) => (
                    <option key={service.id} value={service.id}>{service.name}</option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                <span>Variante (solo recurso, opcional)</span>
                <select name="resourceVariantId" className="min-h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-base sm:text-sm">
                  <option value="">Sin variante</option>
                  {allResourceOnlyVariants.map((variant) => (
                    <option key={variant.id} value={variant.id}>{variant.label}</option>
                  ))}
                </select>
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                <span>Origen (solo recurso)</span>
                <select name="resourceSource" defaultValue="manual" className="min-h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-base sm:text-sm">
                  <option value="manual">Panel</option>
                  <option value="phone">Teléfono</option>
                  <option value="whatsapp">WhatsApp</option>
                  <option value="walk_in">Presencial</option>
                </select>
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                <span>Fecha (solo recurso)</span>
                <input type="date" name="resourceDate" defaultValue={date} required className="min-h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-base sm:text-sm" />
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-medium">
                <span>Hora (solo recurso)</span>
                <input type="time" name="resourceTime" defaultValue={defaultTime || "10:00"} required className="min-h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-base sm:text-sm" />
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-medium sm:col-span-2">
                <span>Notas del cliente (solo recurso)</span>
                <textarea name="resourceCustomerNotes" rows={2} maxLength={2000} className="min-h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-base sm:text-sm" />
              </label>
              <label className="flex flex-col gap-1.5 text-sm font-medium sm:col-span-2">
                <span>Notas internas (solo recurso)</span>
                <textarea name="resourceInternalNotes" rows={2} maxLength={2000} className="min-h-11 w-full rounded-md border border-input bg-background px-3 py-2 text-base sm:text-sm" />
              </label>
              <div className="sm:col-span-2">
                <button type="submit" className="inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90">
                  Crear reserva de recurso
                </button>
              </div>
            </form>
          </details>
        ) : null}

        {!canManage && access.staff.length === 0 ? (
          <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
            {t("noStaffProfile", {
              staff: labels.staffSingular.toLowerCase(),
            })}
          </p>
        ) : null}
      </div>
    );
  },
});
