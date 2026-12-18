import { definePage } from "@dashild/core";

import { BookingCalendar } from "../../components/dashild/booking-calendar";
import { createAdminBooking } from "../actions/calendar";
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
import { readLabels } from "../../domain/settings";
import { prisma } from "../../lib/prisma";

const inputClass =
  "min-h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm";
const labelClass = "flex flex-col gap-1.5 text-sm font-medium";
const buttonClass =
  "inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring";

export const calendarPage = definePage({
  slug: "calendar",
  label: "Calendario",
  icon: "calendar",
  group: "Operación",
  canView: ({ user }) =>
    user.roles?.some(
      (role) =>
        role === "owner" || role === "receptionist" || role === "staff",
    ) ?? false,

  async render({ user, searchParams }) {
    const canManage = canManageCalendar(user);
    const settings = await prisma.businessSettings.findUnique({
      where: { id: 1 },
    });
    const timezone = settings?.timezone ?? "Europe/Madrid";
    const labels = readLabels(settings?.labels);
    const view = parseCalendarView(searchParams.view);
    const date = parseCalendarDate(searchParams.date, timezone);
    const access = await getCalendarAccess(user);

    const requestedStaffId =
      typeof searchParams.staffId === "string" ? searchParams.staffId : "";
    const selectedStaffId = access.canManage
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
          staffOptions={access.canManage ? access.staff : []}
          canFilterStaff={access.canManage}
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
              {customers.length === 0 ||
              services.length === 0 ||
              access.staff.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Necesitas al menos un {labels.customer.toLowerCase()} activo,
                  un {labels.service.toLowerCase()} activo y un miembro de{" "}
                  {labels.staffPlural.toLowerCase()} activo.
                </p>
              ) : (
                <form
                  action={createAdminBooking}
                  className="grid gap-4 sm:grid-cols-2"
                >
                  <label className={labelClass}>
                    <span>{labels.customer}</span>
                    <select name="customerId" required className={inputClass}>
                      <option value="">Selecciona</option>
                      {customers.map((customer) => (
                        <option key={customer.id} value={customer.id}>
                          {customer.firstName} {customer.lastName}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className={labelClass}>
                    <span>{labels.service}</span>
                    <select name="serviceId" required className={inputClass}>
                      <option value="">Selecciona</option>
                      {services.map((service) => (
                        <option key={service.id} value={service.id}>
                          {service.name} ({service.durationMinutes} min)
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className={labelClass}>
                    <span>{labels.staffSingular}</span>
                    <select
                      name="staffId"
                      required
                      defaultValue={selectedStaffId}
                      className={inputClass}
                    >
                      <option value="">Selecciona</option>
                      {access.staff.map((member) => (
                        <option key={member.id} value={member.id}>
                          {member.firstName} {member.lastName}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className={labelClass}>
                    <span>Origen</span>
                    <select
                      name="source"
                      defaultValue="manual"
                      className={inputClass}
                    >
                      <option value="manual">Dashboard</option>
                      <option value="phone">Teléfono</option>
                      <option value="whatsapp">WhatsApp</option>
                      <option value="walk_in">Cliente presencial</option>
                    </select>
                  </label>
                  <label className={labelClass}>
                    <span>Fecha</span>
                    <input
                      type="date"
                      name="date"
                      defaultValue={date}
                      required
                      className={inputClass}
                    />
                  </label>
                  <label className={labelClass}>
                    <span>Hora</span>
                    <input
                      type="time"
                      name="time"
                      required
                      className={inputClass}
                    />
                  </label>
                  <label className={`${labelClass} sm:col-span-2`}>
                    <span>Notas del cliente</span>
                    <textarea
                      name="customerNotes"
                      rows={2}
                      maxLength={2000}
                      className={inputClass}
                    />
                  </label>
                  <label className={`${labelClass} sm:col-span-2`}>
                    <span>Notas internas</span>
                    <textarea
                      name="internalNotes"
                      rows={2}
                      maxLength={2000}
                      className={inputClass}
                    />
                  </label>
                  <div className="sm:col-span-2">
                    <button type="submit" className={buttonClass}>
                      Crear {labels.booking.toLowerCase()}
                    </button>
                  </div>
                </form>
              )}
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
