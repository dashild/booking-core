import { defineWidget } from "@dashild/core";
import type { PrismaClient } from "@prisma/client";

import { dateInTimeZone, localTimeToInstant } from "../../domain/availability";
import { currentUserCan } from "../../domain/rbac";
import { Temporal } from "@js-temporal/polyfill";

export const dashboardOverviewWidget = defineWidget({
  type: "stats",
  title: "Resumen del negocio",
  description: "Reservas e ingresos estimados a partir de las citas registradas.",
  width: "full",
  sort: 0,
  canView: ({ user }) => currentUserCan(user, "booking.view"),

  async data({ db, now }) {
    const client = db as PrismaClient;
    const settings = await client.businessSettings.findUnique({
      where: { id: 1 },
      select: { timezone: true, currency: true },
    });
    const timezone = settings?.timezone ?? "Europe/Madrid";
    const currency = settings?.currency ?? "EUR";
    const localDate = Temporal.PlainDate.from(dateInTimeZone(now, timezone));
    const today = localDate.toString();
    const tomorrow = localDate.add({ days: 1 }).toString();
    const monthFirst = localDate.with({ day: 1 }).toString();
    const monthNext = localDate.with({ day: 1 }).add({ months: 1 }).toString();
    const dayBounds = [localTimeToInstant(today, 0, timezone), localTimeToInstant(tomorrow, 0, timezone)] as const;
    const monthBounds = [localTimeToInstant(monthFirst, 0, timezone), localTimeToInstant(monthNext, 0, timezone)] as const;

    const [todayCount, upcomingCount, pendingCount, completedCount, cancelledCount, staffCount] = await Promise.all([
      client.booking.count({ where: { startsAt: { gte: dayBounds[0], lt: dayBounds[1] } } }),
      client.booking.count({ where: { startsAt: { gte: now }, status: { in: ["pending", "confirmed", "in_progress"] } } }),
      client.booking.count({ where: { status: "pending" } }),
      client.booking.count({ where: { status: "completed" } }),
      client.booking.count({ where: { status: "cancelled" } }),
      client.staff.count({ where: { active: true } }),
    ]);

    const [dayBookings, monthBookings] = await Promise.all([
      client.booking.findMany({
        where: {
          startsAt: { gte: dayBounds[0], lt: dayBounds[1] },
          status: { in: ["confirmed", "in_progress", "completed"] },
        },
        select: { priceCents: true },
      }),
      client.booking.findMany({
        where: {
          startsAt: { gte: monthBounds[0], lt: monthBounds[1] },
          status: { in: ["confirmed", "in_progress", "completed"] },
        },
        select: { priceCents: true },
      }),
    ]);
    const money = new Intl.NumberFormat("es-ES", { style: "currency", currency });
    const dayRevenue = money.format(dayBookings.reduce((sum, row) => sum + row.priceCents, 0) / 100);
    const monthRevenue = money.format(monthBookings.reduce((sum, row) => sum + row.priceCents, 0) / 100);

    return [
      { label: "Reservas de hoy", value: todayCount, href: `/dashboard/calendar?view=day&date=${today}`, descriptionIcon: "calendar" },
      { label: "Próximas reservas", value: upcomingCount, href: `/dashboard/calendar?view=agenda&date=${today}`, descriptionIcon: "calendar" },
      { label: "Pendientes", value: pendingCount, href: "/dashboard/bookings?status=pending", descriptionIcon: "file-text" },
      { label: "Completadas", value: completedCount, href: "/dashboard/bookings?status=completed", descriptionIcon: "file-text" },
      { label: "Canceladas", value: cancelledCount, href: "/dashboard/bookings?status=cancelled", descriptionIcon: "file-text" },
      { label: "Ingresos estimados del día", value: dayRevenue, description: "Reservas confirmadas o completadas" },
      { label: "Ingresos estimados del mes", value: monthRevenue, description: "Reservas confirmadas o completadas" },
      { label: "Personal activo", value: staffCount, href: "/dashboard/staff", descriptionIcon: "users" },
    ];
  },
});

export const upcomingBookingsWidget = defineWidget({
  type: "table",
  title: "Próximas citas",
  description: "Orden cronológico de las reservas pendientes o confirmadas.",
  width: "full",
  sort: 20,
  canView: ({ user }) => currentUserCan(user, "booking.view"),
  empty: "No hay próximas reservas.",
  mobileCards: {
    primary: "reference",
    secondary: ["customer", "service", "staff", "startsAt", "status"],
  },
  columns: [
    { field: "reference", label: "Referencia" },
    { field: "customer", label: "Cliente", display: "firstName" },
    { field: "service", label: "Servicio", display: "name" },
    { field: "staff", label: "Personal", display: "firstName" },
    { field: "startsAt", label: "Inicio", format: "datetime" },
    {
      field: "status",
      label: "Estado",
      format: "badge",
      labels: {
        pending: "Pendiente",
        confirmed: "Confirmada",
        in_progress: "En curso",
        completed: "Completada",
        cancelled: "Cancelada",
        no_show: "No presentada",
        interrupted: "Interrumpida",
        expired: "Caducada",
      },
      tone: {
        pending: "warning",
        confirmed: "info",
        in_progress: "info",
        completed: "success",
        cancelled: "neutral",
        no_show: "danger",
        interrupted: "warning",
        expired: "neutral",
      },
    },
  ],
  async data({ db, now }) {
    const client = db as PrismaClient;
    const rows = await client.booking.findMany({
      where: { startsAt: { gte: now }, status: { in: ["pending", "confirmed"] } },
      orderBy: { startsAt: "asc" },
      take: 8,
      include: {
        customer: { select: { id: true, firstName: true, lastName: true } },
        service: { select: { id: true, name: true } },
        staff: { select: { id: true, firstName: true, lastName: true } },
      },
    });
    return rows.map((row) => ({
      id: row.id,
      reference: row.reference,
      customer: row.customer ? { id: row.customer.id, display: `${row.customer.firstName} ${row.customer.lastName}` } : null,
      service: row.service ? { id: row.service.id, display: row.service.name } : null,
      staff: row.staff ? { id: row.staff.id, display: `${row.staff.firstName} ${row.staff.lastName}` } : null,
      startsAt: row.startsAt,
      status: row.status,
    }));
  },
});
