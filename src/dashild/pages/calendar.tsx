import Link from "next/link";

import { definePage } from "@dashild/core";
import type { BookingStatus } from "@prisma/client";

import { createAdminBooking } from "../actions/calendar";
import {
  dateKeyInTimeZone,
  dayName,
  formatCalendarDate,
  formatTime,
  getCalendarRange,
  parseCalendarDate,
  parseCalendarView,
} from "../../domain/calendar";
import { readLabels } from "../../domain/settings";
import { prisma } from "../../lib/prisma";

const statusLabels: Record<BookingStatus, string> = {
  pending: "Pendiente",
  confirmed: "Confirmada",
  in_progress: "En curso",
  completed: "Completada",
  cancelled: "Cancelada",
  no_show: "No presentado",
};

const statusClasses: Record<BookingStatus, string> = {
  pending: "border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200",
  confirmed: "border-primary/40 bg-primary/10 text-primary",
  in_progress: "border-sky-500/40 bg-sky-500/10 text-sky-800 dark:text-sky-200",
  completed: "border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200",
  cancelled: "border-muted-foreground/30 bg-muted text-muted-foreground",
  no_show: "border-destructive/40 bg-destructive/10 text-destructive",
};

const inputClass =
  "min-h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm";
const labelClass = "flex flex-col gap-1.5 text-sm font-medium";
const buttonClass =
  "inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring";

type CalendarBooking = {
  id: string;
  reference: string;
  startsAt: Date;
  endsAt: Date;
  status: BookingStatus;
  priceCents: number;
  customer: { firstName: string; lastName: string; phone: string };
  service: { name: string };
  staff: { firstName: string; lastName: string; color: string };
};

function staffColor(color: string) {
  return /^#[0-9a-fA-F]{6}$/.test(color) ? color : "#315FAA";
}

function BookingCard({
  booking,
  locale,
  timezone,
  showDate = false,
}: {
  booking: CalendarBooking;
  locale: string;
  timezone: string;
  showDate?: boolean;
}) {
  return (
    <Link
      href={`/dashboard/bookings/${booking.id}`}
      className="flex min-h-11 min-w-0 flex-col gap-1 rounded-lg border border-l-4 bg-card p-3 text-sm hover:bg-muted/50"
      style={{ borderLeftColor: staffColor(booking.staff.color) }}
    >
      <span className="flex flex-wrap items-center justify-between gap-2">
        <span className="font-medium">
          {showDate ? `${formatCalendarDate(dateKeyInTimeZone(booking.startsAt, timezone), locale, { day: "numeric", month: "short" })} · ` : ""}
          {formatTime(booking.startsAt, timezone, locale)}–{formatTime(booking.endsAt, timezone, locale)}
        </span>
        <span className={`rounded-full border px-2 py-0.5 text-xs ${statusClasses[booking.status]}`}>
          {statusLabels[booking.status]}
        </span>
      </span>
      <span className="break-words font-medium">
        {booking.customer.firstName} {booking.customer.lastName}
      </span>
      <span className="break-words text-muted-foreground">
        {booking.service.name} · {booking.staff.firstName} {booking.staff.lastName}
      </span>
      <span className="text-xs text-muted-foreground">{booking.reference}</span>
    </Link>
  );
}

export const calendarPage = definePage({
  slug: "calendar",
  label: "Calendario",
  icon: "calendar",
  group: "Operación",
  canView: ({ user }) =>
    user.roles?.some((role) => role === "owner" || role === "receptionist" || role === "staff") ?? false,

  async render({ user, path, searchParams }) {
    const canManage = user.roles?.some((role) => role === "owner" || role === "receptionist") ?? false;
    const settings = await prisma.businessSettings.findUnique({ where: { id: 1 } });
    const timezone = settings?.timezone ?? "Europe/Madrid";
    const locale = settings?.locale ?? "es-ES";
    const labels = readLabels(settings?.labels);
    const view = parseCalendarView(searchParams.view);
    const date = parseCalendarDate(searchParams.date, timezone);
    const range = getCalendarRange(view, date, timezone);
    const today = dateKeyInTimeZone(new Date(), timezone);

    const allStaff = await prisma.staff.findMany({
      where: canManage ? { active: true } : { active: true },
      orderBy: [{ displayOrder: "asc" }, { firstName: "asc" }],
      select: { id: true, firstName: true, lastName: true, color: true, userId: true },
    });
    let selectedStaffId = typeof searchParams.staffId === "string" && searchParams.staffId
      ? searchParams.staffId
      : "";
    if (!canManage) {
      const ownStaff = allStaff.find((member) => member.userId === user.id);
      selectedStaffId = ownStaff?.id ?? "";
    }
    const visibleStaff = canManage ? allStaff : allStaff.filter((member) => member.id === selectedStaffId);

    const bookings = await prisma.booking.findMany({
      where: {
        startsAt: { gte: range.start, lt: range.end },
        ...(selectedStaffId ? { staffId: selectedStaffId } : {}),
        ...(!canManage ? { staffId: { in: visibleStaff.map((member) => member.id) } } : {}),
      },
      include: {
        customer: { select: { firstName: true, lastName: true, phone: true } },
        service: { select: { name: true } },
        staff: { select: { firstName: true, lastName: true, color: true } },
      },
      orderBy: { startsAt: "asc" },
    });

    const [customers, services] = canManage
      ? await Promise.all([
          prisma.customer.findMany({
            where: { active: true },
            orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
            select: { id: true, firstName: true, lastName: true },
          }),
          prisma.service.findMany({
            where: { active: true },
            orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
            select: { id: true, name: true, durationMinutes: true },
          }),
        ])
      : [[], []];

    const byDay = new Map<string, CalendarBooking[]>();
    for (const booking of bookings) {
      const key = dateKeyInTimeZone(booking.startsAt, timezone);
      const list = byDay.get(key) ?? [];
      list.push(booking);
      byDay.set(key, list);
    }

    const base = `${path}/calendar`;
    const href = (overrides: { view?: string; date?: string; staffId?: string }) => {
      const query = new URLSearchParams();
      query.set("view", overrides.view ?? view);
      query.set("date", overrides.date ?? date);
      const staff = overrides.staffId ?? selectedStaffId;
      if (staff) query.set("staffId", staff);
      return `${base}?${query.toString()}`;
    };

    const created = typeof searchParams.created === "string" ? searchParams.created : undefined;
    const error = typeof searchParams.error === "string" ? searchParams.error : undefined;
    const viewLabel =
      view === "week" ? "Semana" : view === "month" ? "Mes" : view === "agenda" ? "Próximas citas" : "Día";

    return (
      <div className="flex min-w-0 max-w-full flex-col gap-4">
        <div className="flex min-w-0 flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <h1 className="text-2xl font-semibold tracking-tight">Calendario</h1>
            <p className="text-sm text-muted-foreground">
              {labels.booking}s · {viewLabel} · {formatCalendarDate(date, locale)}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link href={href({ date: range.previous })} className="inline-flex min-h-11 items-center rounded-md border px-3 text-sm hover:bg-muted">
              ← Anterior
            </Link>
            <Link href={href({ date: today })} className="inline-flex min-h-11 items-center rounded-md border px-3 text-sm hover:bg-muted">
              Hoy
            </Link>
            <Link href={href({ date: range.next })} className="inline-flex min-h-11 items-center rounded-md border px-3 text-sm hover:bg-muted">
              Siguiente →
            </Link>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3">
          <nav aria-label="Vista del calendario" className="flex flex-wrap gap-2">
            {(["day", "week", "month", "agenda"] as const).map((item) => (
              <Link
                key={item}
                href={href({ view: item })}
                aria-current={view === item ? "page" : undefined}
                className={`inline-flex min-h-11 items-center rounded-md px-3 text-sm ${
                  view === item ? "bg-primary font-medium text-primary-foreground" : "border hover:bg-muted"
                }`}
              >
                {item === "day" ? "Día" : item === "week" ? "Semana" : item === "month" ? "Mes" : "Próximas"}
              </Link>
            ))}
          </nav>
          {canManage ? (
            <form action={base} method="get" className="flex flex-wrap items-end gap-2">
              <input type="hidden" name="view" value={view} />
              <input type="hidden" name="date" value={date} />
              <label className="flex min-w-44 flex-col gap-1 text-xs font-medium text-muted-foreground">
                Filtrar por {labels.staffSingular.toLowerCase()}
                <select name="staffId" defaultValue={selectedStaffId} className={inputClass}>
                  <option value="">Todos</option>
                  {allStaff.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.firstName} {member.lastName}
                    </option>
                  ))}
                </select>
              </label>
              <button type="submit" className="inline-flex min-h-11 items-center rounded-md border px-3 text-sm hover:bg-muted">
                Filtrar
              </button>
            </form>
          ) : null}
        </div>

        {created ? (
          <p role="status" className="rounded-md border border-primary/30 bg-primary/10 px-3 py-2 text-sm">
            Reserva creada: {created}.
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
            {error}
          </p>
        ) : null}

        {canManage ? (
          <details className="rounded-lg border" open={searchParams.new === "1"}>
            <summary className="flex min-h-11 cursor-pointer list-none items-center px-4 text-sm font-medium">
              + Crear {labels.booking.toLowerCase()}
            </summary>
            <div className="border-t p-4">
              {customers.length === 0 || services.length === 0 || visibleStaff.length === 0 ? (
                <p className="text-sm text-muted-foreground">
                  Necesitas al menos un {labels.customer.toLowerCase()} activo, un {labels.service.toLowerCase()} activo y un miembro de {labels.staffPlural.toLowerCase()} activo.
                </p>
              ) : (
                <form action={createAdminBooking} className="grid gap-4 sm:grid-cols-2">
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
                    <select name="staffId" required defaultValue={selectedStaffId} className={inputClass}>
                      <option value="">Selecciona</option>
                      {visibleStaff.map((member) => (
                        <option key={member.id} value={member.id}>
                          {member.firstName} {member.lastName}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className={labelClass}>
                    <span>Origen</span>
                    <select name="source" defaultValue="manual" className={inputClass}>
                      <option value="manual">Dashboard</option>
                      <option value="phone">Teléfono</option>
                      <option value="whatsapp">WhatsApp</option>
                      <option value="walk_in">Cliente presencial</option>
                    </select>
                  </label>
                  <label className={labelClass}>
                    <span>Fecha</span>
                    <input type="date" name="date" defaultValue={date} required className={inputClass} />
                  </label>
                  <label className={labelClass}>
                    <span>Hora</span>
                    <input type="time" name="time" required className={inputClass} />
                  </label>
                  <label className={`${labelClass} sm:col-span-2`}>
                    <span>Notas del cliente</span>
                    <textarea name="customerNotes" rows={2} maxLength={2000} className={inputClass} />
                  </label>
                  <label className={`${labelClass} sm:col-span-2`}>
                    <span>Notas internas</span>
                    <textarea name="internalNotes" rows={2} maxLength={2000} className={inputClass} />
                  </label>
                  <div className="sm:col-span-2">
                    <button type="submit" className={buttonClass}>Crear {labels.booking.toLowerCase()}</button>
                  </div>
                </form>
              )}
            </div>
          </details>
        ) : null}

        {!canManage && visibleStaff.length === 0 ? (
          <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
            Tu usuario no tiene un perfil de {labels.staffSingular.toLowerCase()} vinculado.
          </p>
        ) : null}

        {view === "agenda" ? (
          <section aria-label="Próximas reservas" className="flex min-w-0 flex-col gap-2">
            {bookings.length === 0 ? (
              <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">No hay reservas en los próximos 30 días.</p>
            ) : (
              bookings.map((booking) => (
                <BookingCard key={booking.id} booking={booking} locale={locale} timezone={timezone} showDate />
              ))
            )}
          </section>
        ) : view === "day" ? (
          <section aria-label={`Reservas del ${date}`} className="flex min-w-0 flex-col gap-2">
            {(byDay.get(range.days[0]) ?? []).length === 0 ? (
              <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">No hay reservas para este día.</p>
            ) : (
              (byDay.get(range.days[0]) ?? []).map((booking) => (
                <BookingCard key={booking.id} booking={booking} locale={locale} timezone={timezone} />
              ))
            )}
          </section>
        ) : (
          <section className="grid min-w-0 gap-3 md:grid-cols-7">
            {range.days.map((day) => (
              <div
                key={day}
                className={`flex min-w-0 flex-col gap-2 rounded-lg border p-2 ${day === today ? "border-primary/50" : ""} ${view === "month" ? "md:min-h-28" : ""}`}
              >
                <h2 className="text-sm font-medium capitalize">
                  {dayName(day, locale)} <span className="text-muted-foreground">{formatCalendarDate(day, locale, { day: "numeric", month: "short", year: undefined })}</span>
                </h2>
                {(byDay.get(day) ?? []).length === 0 ? (
                  <span className="text-xs text-muted-foreground">Sin reservas</span>
                ) : (
                  (byDay.get(day) ?? []).map((booking) => (
                    <BookingCard key={booking.id} booking={booking} locale={locale} timezone={timezone} />
                  ))
                )}
              </div>
            ))}
          </section>
        )}
      </div>
    );
  },
});
