import { definePage } from "@dashild/core";

import { BookingCalendar } from "../../components/dashild/booking-calendar";
import { BookingCreateForm } from "../../components/dashild/booking-create-form";
import {
  canManageCalendar,
  getCalendarAccess,
  getCalendarEvents,
} from "../../domain/calendar-data";
import {
  parseCalendarDate,
  parseCalendarView,
} from "../../domain/calendar";
import { BOOKING_CALENDARS } from "../../domain/calendar-events";
import { currentUserCan } from "../../domain/rbac";
import { readLabels } from "../../domain/settings";
import { isDemoMode } from "../../lib/demo";
import { prisma } from "../../lib/prisma";

export const calendarPage = definePage({
  slug: "calendar",
  label: "Calendario",
  icon: "calendar",
  group: "Panel",
  order: 10,
  canView: ({ user }) => currentUserCan(user, "calendar.view"),

  async render({ user, searchParams }) {
    const canManage = canManageCalendar(user);
    const settings = await prisma.businessSettings.findUnique({
      where: { id: 1 },
    });
    const timezone = settings?.timezone ?? "Europe/Madrid";
    const labels = readLabels(settings?.labels);
    const explicitView = typeof searchParams.view === "string" && searchParams.view.length > 0;
    const view = !explicitView && isDemoMode() ? "week" : parseCalendarView(searchParams.view);
    const date = parseCalendarDate(searchParams.date, timezone);
    const access = await getCalendarAccess(user);

    const requestedStaffId =
      typeof searchParams.staffId === "string" ? searchParams.staffId : "";
    const canFilterStaff = access.canManage || access.canViewOthers;
    const selectedStaffId = canFilterStaff
      ? access.staff.some((member) => member.id === requestedStaffId)
        ? requestedStaffId
        : ""
      : (access.ownStaffId ?? "");

    const [events, customers, services] = await Promise.all([
      getCalendarEvents(user, {
        date,
        timezone,
        staffId: selectedStaffId,
        access,
      }),
      canManage
        ? prisma.customer.findMany({
            where: { active: true },
            orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
            select: { id: true, firstName: true, lastName: true },
          })
        : Promise.resolve([]),
      canManage
        ? prisma.service.findMany({
            where: { active: true },
            orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
            select: { id: true, name: true, durationMinutes: true },
          })
        : Promise.resolve([]),
    ]);

    const created =
      typeof searchParams.created === "string"
        ? searchParams.created
        : undefined;
    const error =
      typeof searchParams.error === "string" ? searchParams.error : undefined;

    return (
      <div className="flex min-w-0 max-w-full flex-col gap-4">
        <div className="min-w-0">
          <h1 className="text-2xl font-semibold tracking-tight">Calendario</h1>
          <p className="text-sm text-muted-foreground">
            {labels.booking}s · {labels.staffPlural} · {timezone}
          </p>
        </div>

        <ul
          aria-label="Estados de las reservas"
          className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground"
        >
          {BOOKING_CALENDARS.map((calendar) => (
            <li key={calendar.id} className="flex items-center gap-1.5">
              <span
                aria-hidden="true"
                className="inline-block size-2.5 rounded-full"
                style={{ backgroundColor: calendar.color }}
              />
              {calendar.label}
            </li>
          ))}
        </ul>

        {created ? (
          <p
            role="status"
            className="rounded-md border border-primary/30 bg-primary/10 px-3 py-2 text-sm"
          >
            Reserva creada: {created}.
          </p>
        ) : null}
        {error ? (
          <p
            role="alert"
            className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            {error}
          </p>
        ) : null}

        <BookingCalendar
          key={`${view}|${date}|${selectedStaffId}|${created ?? ""}|${error ?? ""}|${events.map((event) => `${event.id}:${event.start}`).join(",")}`}
          initialView={view}
          initialDate={date}
          initialEvents={events}
          initialStaffId={selectedStaffId}
          staffOptions={canFilterStaff ? access.staff : []}
          canFilterStaff={canFilterStaff}
          timezone={timezone}
          staffLabel={labels.staffSingular}
        />

        {canManage ? (
          <details
            className="rounded-lg border"
            open={searchParams.new === "1"}
          >
            <summary className="flex min-h-11 cursor-pointer list-none items-center px-4 text-sm font-medium">
              + Crear {labels.booking.toLowerCase()}
            </summary>
            <div className="border-t p-4">
              <BookingCreateForm
                customers={customers}
                services={services}
                staff={access.staff}
                defaultDate={date}
                selectedStaffId={selectedStaffId}
                labels={labels}
              />
            </div>
          </details>
        ) : null}

        {!canManage && access.staff.length === 0 ? (
          <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
            Tu usuario no tiene un perfil de{" "}
            {labels.staffSingular.toLowerCase()} vinculado.
          </p>
        ) : null}
      </div>
    );
  },
});
