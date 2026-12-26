import type { CurrentUser } from "@dashild/core";
import type { BookingStatus } from "@prisma/client";

import { prisma } from "../lib/prisma";
import { BOOKING_STATUS_LABELS } from "./booking-status";
import { getCalendarFetchRange } from "./calendar";
import { currentUserCan } from "./rbac";
import type {
  CalendarEventDto,
  CalendarStaffOption,
} from "./calendar-events";

export type { CalendarStaffOption } from "./calendar-events";

export interface CalendarActor {
  id: string;
  roles?: string[];
  permissions?: readonly string[];
}

export interface CalendarAccess {
  canManage: boolean;
  canViewOthers: boolean;
  staff: CalendarStaffOption[];
  ownStaffId: string | null;
}

export function canViewCalendar(
  actor: Pick<CurrentUser, "roles"> & { permissions?: readonly string[] },
): boolean {
  return currentUserCan(actor, "calendar.view");
}

export function canManageCalendar(
  actor: Pick<CurrentUser, "roles"> & { permissions?: readonly string[] },
): boolean {
  return currentUserCan(actor, "calendar.manage");
}

export function canViewOthersCalendar(
  actor: Pick<CurrentUser, "roles"> & { permissions?: readonly string[] },
): boolean {
  return currentUserCan(actor, "calendar.view_others");
}

export async function getCalendarAccess(
  actor: CalendarActor,
): Promise<CalendarAccess> {
  const canManage = canManageCalendar(actor);
  const canViewOthers = canViewOthersCalendar(actor);
  if (!canViewCalendar(actor)) {
    return { canManage: false, canViewOthers: false, staff: [], ownStaffId: null };
  }

  const staff = await prisma.staff.findMany({
    where: canManage || canViewOthers
      ? { active: true }
      : { active: true, userId: actor.id },
    orderBy: [{ displayOrder: "asc" }, { firstName: "asc" }],
    select: {
      id: true,
      firstName: true,
      lastName: true,
      color: true,
      userId: true,
    },
  });

  return {
    canManage,
    canViewOthers,
    staff: staff.map(({ id, firstName, lastName, color }) => ({
      id,
      firstName,
      lastName,
      color,
    })),
    ownStaffId: canManage || canViewOthers ? null : (staff[0]?.id ?? null),
  };
}

type CalendarBookingRow = {
  id: string;
  reference: string;
  startsAt: Date;
  endsAt: Date;
  status: BookingStatus;
  customer: { firstName: string; lastName: string };
  service: { name: string };
  staff: { firstName: string; lastName: string } | null;
};

function toEventDto(booking: CalendarBookingRow): CalendarEventDto {
  const customerName = `${booking.customer.firstName} ${booking.customer.lastName}`.trim();
  const staffName = booking.staff
    ? `${booking.staff.firstName} ${booking.staff.lastName}`.trim()
    : "Sin profesional";
  return {
    id: booking.id,
    title: `${customerName} · ${booking.service.name}`,
    start: booking.startsAt.toISOString(),
    end: booking.endsAt.toISOString(),
    description: `${booking.reference} · ${BOOKING_STATUS_LABELS[booking.status]} · ${staffName}`,
    reference: booking.reference,
    customerName,
    serviceName: booking.service.name,
    staffName,
    status: booking.status,
    calendarId: booking.status,
  };
}

export async function getCalendarEvents(
  actor: CalendarActor,
  options: {
    date: string;
    timezone: string;
    staffId?: string;
    access?: CalendarAccess;
  },
): Promise<CalendarEventDto[]> {
  const access = options.access ?? (await getCalendarAccess(actor));
  if (!canViewCalendar(actor)) return [];

  let staffFilter: string | string[] | undefined;
  if (access.canManage || access.canViewOthers) {
    const valid =
      options.staffId &&
      access.staff.some((member) => member.id === options.staffId);
    staffFilter = valid ? options.staffId : undefined;
    if (!staffFilter && access.staff.length === 0) return [];
    if (!staffFilter) staffFilter = access.staff.map((member) => member.id);
  } else {
    const own = access.staff[0];
    if (!own) return [];
    staffFilter = own.id;
  }

  const range = getCalendarFetchRange(options.date, options.timezone);
  const whereStaff =
    typeof staffFilter === "string" ? staffFilter : { in: staffFilter };

  const bookings = await prisma.booking.findMany({
    where: {
      staffId: whereStaff,
      startsAt: { lt: range.end },
      endsAt: { gt: range.start },
    },
    include: {
      customer: { select: { firstName: true, lastName: true } },
      service: { select: { name: true } },
      staff: { select: { firstName: true, lastName: true } },
    },
    orderBy: { startsAt: "asc" },
  });

  return bookings.map(toEventDto);
}
