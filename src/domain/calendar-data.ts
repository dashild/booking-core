import type { CurrentUser } from "@dashild/core";
import type { Prisma } from "@prisma/client";
import { Temporal } from "@js-temporal/polyfill";

import { prisma } from "../lib/prisma";
import { dateInTimeZone, localTimeToInstant } from "./availability";
import { BookingError } from "./booking-error";
import { BOOKING_STATUS_COLORS, BOOKING_STATUS_LABELS } from "./booking-status";
import {
  deriveBookingDisplayStatus,
  displayStatusWhere,
  type BookingDisplayStatus,
} from "./booking-status-view";
import { formatTime, getCalendarFetchRange, getCalendarViewRange, type CalendarView } from "./calendar";
import {
  BOOKING_STATUSES,
  CALENDAR_KINDS,
  type CalendarCategoryOption,
  type CalendarEventDto,
  type CalendarFilters,
  type CalendarPayload,
  type CalendarResourceOption,
  type CalendarServiceOption,
  type CalendarStaffOption,
} from "./calendar-events";
import { PermissionDeniedError, currentUserCan } from "./rbac";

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

export interface CalendarQueryOptions {
  date: string;
  timezone?: string;
  view?: CalendarView;
  filters?: CalendarFilters;
  access?: CalendarAccess;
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

const bookingInclude = {
  customer: { select: { firstName: true, lastName: true } },
  items: {
    orderBy: [{ order: "asc" }, { id: "asc" }],
    select: {
      id: true,
      serviceId: true,
      variantId: true,
      staffId: true,
      order: true,
      startsAt: true,
      endsAt: true,
      durationMinutes: true,
      bufferBeforeMinutes: true,
      bufferAfterMinutes: true,
      gapMinutes: true,
      priceCents: true,
      currency: true,
      fulfillment: true,
      serviceNameSnapshot: true,
      staffNameSnapshot: true,
      service: { select: { id: true, name: true, categoryId: true } },
      variant: { select: { name: true } },
      staff: { select: { id: true, firstName: true, lastName: true, color: true } },
      resourceExclusiveAllocations: {
        where: { releasedAt: null },
        select: {
          id: true,
          resourceId: true,
          occupiedFrom: true,
          occupiedUntil: true,
          resource: { select: { id: true, name: true, kind: true, capacity: true } },
        },
      },
      resourceSharedUsages: {
        where: { releasedAt: null },
        select: {
          id: true,
          resourceId: true,
          startsAt: true,
          endsAt: true,
          quantity: true,
          resource: { select: { id: true, name: true, kind: true, capacity: true } },
        },
      },
    },
  },
  envelope: {
    select: {
      staffId: true,
      envelopeFrom: true,
      envelopeUntil: true,
      gapMinutes: true,
      staff: { select: { id: true, firstName: true, lastName: true, color: true } },
    },
  },
  resourceExclusiveAllocations: {
    where: { releasedAt: null },
    select: {
      id: true,
      bookingItemId: true,
      resourceId: true,
      occupiedFrom: true,
      occupiedUntil: true,
    },
  },
  resourceSharedUsages: {
    where: { releasedAt: null },
    select: {
      id: true,
      bookingItemId: true,
      resourceId: true,
      startsAt: true,
      endsAt: true,
      quantity: true,
    },
  },
  allocations: {
    where: { releasedAt: null },
    select: {
      id: true,
      bookingItemId: true,
      staffId: true,
      occupiedFrom: true,
      occupiedUntil: true,
      staff: { select: { id: true, firstName: true, lastName: true, color: true } },
    },
  },
} satisfies Prisma.BookingInclude;

type BookingRow = Prisma.BookingGetPayload<{ include: typeof bookingInclude }>;

const sessionInclude = {
  staff: { select: { id: true, firstName: true, lastName: true, color: true } },
  service: { select: { id: true, name: true, categoryId: true } },
  resource: { select: { id: true, name: true, kind: true, capacity: true } },
  seats: {
    where: { status: { in: ["held", "booked", "attended", "no_show"] } },
    select: { id: true, status: true },
  },
  enrollments: {
    where: { status: { in: ["pending", "confirmed"] } },
    select: { id: true, status: true, seatsCount: true },
  },
} satisfies Prisma.GroupSessionInclude;

type SessionRow = Prisma.GroupSessionGetPayload<{ include: typeof sessionInclude }>;

const absenceInclude = {
  staff: { select: { id: true, firstName: true, lastName: true, color: true } },
} satisfies Prisma.StaffAbsenceInclude;

type AbsenceRow = Prisma.StaffAbsenceGetPayload<{ include: typeof absenceInclude }>;

const manualBlockInclude = {
  staff: { select: { id: true, firstName: true, lastName: true, color: true } },
} satisfies Prisma.ManualBlockInclude;

type ManualBlockRow = Prisma.ManualBlockGetPayload<{ include: typeof manualBlockInclude }>;

const resourceBlockInclude = {
  resource: { select: { id: true, name: true, kind: true, capacity: true } },
} satisfies Prisma.ResourceBlockInclude;

type ResourceBlockRow = Prisma.ResourceBlockGetPayload<{ include: typeof resourceBlockInclude }>;

const scheduleExceptionInclude = {
  staff: { select: { id: true, firstName: true, lastName: true, color: true } },
  resource: { select: { id: true, name: true } },
} satisfies Prisma.ScheduleExceptionInclude;

type ScheduleExceptionRow = Prisma.ScheduleExceptionGetPayload<{
  include: typeof scheduleExceptionInclude;
}>;

interface NormalizedResourceAllocation {
  allocationId: string;
  kind: "exclusive" | "shared";
  resourceId: string;
  resourceName: string;
  resourceCapacity: number;
  startsAt: Date;
  endsAt: Date;
  quantity: number;
}

interface ConflictSeed {
  id: string;
  title: string;
  start: Date;
  end: Date;
  description: string;
  bookingId: string;
  reference?: string;
  customerName?: string;
  serviceName?: string;
  staffName?: string;
  status?: BookingDisplayStatus;
  staffId?: string;
  resourceId?: string;
  resourceIds?: string[];
  serviceId?: string;
  categoryId?: string;
}

function staffFullName(
  staff: { firstName: string; lastName: string } | null | undefined,
): string {
  return staff ? `${staff.firstName} ${staff.lastName}`.trim() : "Sin profesional";
}

function localHm(value: Date, timezone: string): string {
  return formatTime(value, timezone, "es-ES");
}

function overlapRange(
  left: { start: Date; end: Date },
  right: { start: Date; end: Date },
): { start: Date; end: Date } | null {
  const start = new Date(Math.max(left.start.getTime(), right.start.getTime()));
  const end = new Date(Math.min(left.end.getTime(), right.end.getTime()));
  return start.getTime() < end.getTime() ? { start, end } : null;
}

function bookingDisplayStatus(booking: {
  commercialStatus: "pending" | "confirmed" | "cancelled" | "expired";
  fulfillmentStatus:
    | "scheduled"
    | "in_progress"
    | "completed"
    | "no_show"
    | "interrupted"
    | "cancelled";
}): BookingDisplayStatus {
  return deriveBookingDisplayStatus({
    commercialStatus: booking.commercialStatus,
    fulfillmentStatus: booking.fulfillmentStatus,
  });
}

function activeBookingItems(booking: BookingRow): BookingRow["items"] {
  const active = booking.items.filter((item) => item.fulfillment !== "cancelled");
  return active.length > 0 ? active : booking.items;
}

function itemStaff(booking: BookingRow, item: BookingRow["items"][number]) {
  if (item.staff) return item.staff;
  const allocationStaff = booking.allocations
    .filter((allocation) => allocation.bookingItemId === item.id)
    .map((allocation) => allocation.staff);
  if (allocationStaff.length === 1) return allocationStaff[0] ?? null;
  if (allocationStaff.length > 1) return allocationStaff[0] ?? null;
  if (booking.allocations.length === 1 && booking.allocations[0]?.staff) {
    return booking.allocations[0].staff;
  }
  if (booking.envelope?.staff) return booking.envelope.staff;
  return null;
}

function itemStaffId(booking: BookingRow, item: BookingRow["items"][number]): string | undefined {
  return (
    item.staffId ??
    itemStaff(booking, item)?.id ??
    undefined
  );
}

function itemStaffName(booking: BookingRow, item: BookingRow["items"][number]): string {
  if (item.staffNameSnapshot?.trim()) return item.staffNameSnapshot.trim();
  const staff = itemStaff(booking, item);
  if (staff) return staffFullName(staff);
  return staffFullName(null);
}

function bookingStaffIds(booking: BookingRow): string[] {
  const ids = new Set<string>();
  if (booking.envelope?.staffId) ids.add(booking.envelope.staffId);
  for (const item of booking.items) {
    if (item.staffId) ids.add(item.staffId);
  }
  for (const allocation of booking.allocations) {
    ids.add(allocation.staffId);
  }
  return [...ids];
}

function bookingRange(booking: BookingRow): { start: Date; end: Date } {
  if (booking.envelope) {
    return { start: booking.envelope.envelopeFrom, end: booking.envelope.envelopeUntil };
  }
  const items = activeBookingItems(booking);
  if (items.length === 0) {
    const now = new Date();
    return { start: now, end: now };
  }
  let start = items[0]!.startsAt.getTime() - items[0]!.bufferBeforeMinutes * 60_000;
  let end = items[0]!.endsAt.getTime() + items[0]!.bufferAfterMinutes * 60_000;
  for (const item of items) {
    start = Math.min(start, item.startsAt.getTime() - item.bufferBeforeMinutes * 60_000);
    end = Math.max(
      end,
      item.endsAt.getTime() + (item.bufferAfterMinutes + item.gapMinutes) * 60_000,
    );
  }
  return { start: new Date(start), end: new Date(end) };
}

function bookingStaffId(booking: BookingRow): string | null {
  return (
    booking.envelope?.staffId ??
    booking.items.find((item) => item.staffId)?.staffId ??
    booking.allocations[0]?.staffId ??
    null
  );
}

function itemAllocations(booking: BookingRow, item: BookingRow["items"][number]): NormalizedResourceAllocation[] {
  const includeTopLevelFallback = booking.items.length === 1;
  const result: NormalizedResourceAllocation[] = [];
  for (const allocation of item.resourceExclusiveAllocations) {
    result.push({
      allocationId: allocation.id,
      kind: "exclusive",
      resourceId: allocation.resourceId,
      resourceName: allocation.resource.name,
      resourceCapacity: allocation.resource.capacity,
      startsAt: allocation.occupiedFrom,
      endsAt: allocation.occupiedUntil,
      quantity: 1,
    });
  }
  for (const usage of item.resourceSharedUsages) {
    result.push({
      allocationId: usage.id,
      kind: "shared",
      resourceId: usage.resourceId,
      resourceName: usage.resource.name,
      resourceCapacity: usage.resource.capacity,
      startsAt: usage.startsAt,
      endsAt: usage.endsAt,
      quantity: usage.quantity,
    });
  }
  if (includeTopLevelFallback) {
    const known = new Set(result.map((entry) => `${entry.kind}:${entry.allocationId}`));
    for (const allocation of booking.resourceExclusiveAllocations) {
      const key = `exclusive:${allocation.id}`;
      if (known.has(key)) continue;
      result.push({
        allocationId: allocation.id,
        kind: "exclusive",
        resourceId: allocation.resourceId,
        resourceName: allocation.resourceId,
        resourceCapacity: 1,
        startsAt: allocation.occupiedFrom,
        endsAt: allocation.occupiedUntil,
        quantity: 1,
      });
    }
    for (const usage of booking.resourceSharedUsages) {
      const key = `shared:${usage.id}`;
      if (known.has(key)) continue;
      result.push({
        allocationId: usage.id,
        kind: "shared",
        resourceId: usage.resourceId,
        resourceName: usage.resourceId,
        resourceCapacity: 1,
        startsAt: usage.startsAt,
        endsAt: usage.endsAt,
        quantity: usage.quantity,
      });
    }
  }
  return result;
}

function bookingConflictBase(booking: BookingRow) {
  const customerName = `${booking.customer.firstName} ${booking.customer.lastName}`.trim();
  const displayItems = activeBookingItems(booking);
  const allocatedResourceIds = [
    ...new Set(
      displayItems.flatMap((item) =>
        itemAllocations(booking, item).map((allocation) => allocation.resourceId),
      ),
    ),
  ];
  const first = displayItems[0];
  return {
    customerName,
    displayItems,
    allocatedResourceIds,
    reference: booking.reference,
    status: bookingDisplayStatus(booking),
    serviceId: first?.serviceId,
    categoryId: first?.service.categoryId ?? undefined,
    serviceName:
      first?.serviceNameSnapshot ??
      (first?.variant ? `${first.service.name} · ${first.variant.name}` : first?.service.name),
  };
}

function toBookingItemEvents(input: {
  booking: BookingRow;
  timezone: string;
  timeline?: "staff" | "resources";
  canEdit: boolean;
  conflict: boolean;
  sharedConflictBookingIds: Set<string>;
}): CalendarEventDto[] {
  const { booking, timezone, timeline, canEdit, conflict, sharedConflictBookingIds } = input;
  const base = bookingConflictBase(booking);
  const status = base.status;
  const bookingsEditable =
    canEdit &&
    (status === "pending" || status === "confirmed") &&
    base.displayItems.length > 0;
  const events: CalendarEventDto[] = [];

  if (timeline === "resources") {
    for (const item of base.displayItems) {
      const staffId = itemStaffId(booking, item);
      const staffName = itemStaffName(booking, item);
      const serviceName =
        item.serviceNameSnapshot ??
        (item.variant ? `${item.service.name} · ${item.variant.name}` : item.service.name);
      const allocations = itemAllocations(booking, item);
      for (const allocation of allocations) {
        const sharedConflict =
          allocation.kind === "shared" && sharedConflictBookingIds.has(booking.id);
        const eventConflict = conflict || sharedConflict;
        const occupiedFrom = new Date(
          item.startsAt.getTime() - item.bufferBeforeMinutes * 60_000,
        );
        const occupiedUntil = new Date(
          item.endsAt.getTime() +
            (item.bufferAfterMinutes + item.gapMinutes) * 60_000,
        );
        const description = [
          booking.reference,
          BOOKING_STATUS_LABELS[status],
          staffName,
          `Recurso: ${allocation.resourceName} (${allocation.kind === "shared" ? "compartido" : "exclusivo"})`,
          `Margen ${item.bufferBeforeMinutes} min antes / ${item.bufferAfterMinutes} min después`,
          `Ocupación ${localHm(occupiedFrom, timezone)}–${localHm(occupiedUntil, timezone)}`,
        ].join(" · ");
        events.push({
          id: `allocation:${allocation.allocationId}`,
          type: "booking",
          title: `${base.customerName} · ${serviceName}`,
          start: allocation.startsAt.toISOString(),
          end: allocation.endsAt.toISOString(),
          description,
          reference: booking.reference,
          customerName: base.customerName,
          serviceName,
          staffName,
          status,
          calendarId: status,
          bookingId: booking.id,
          itemId: item.id,
          staffId,
          resourceId: allocation.resourceId,
          resourceIds: [allocation.resourceId],
          resourceName: allocation.resourceName,
          serviceId: item.serviceId,
          categoryId: item.service.categoryId ?? undefined,
          editable: bookingsEditable,
          resizable: bookingsEditable && base.displayItems.length <= 1 && !booking.packId,
          allDay: false,
          capacity:
            allocation.kind === "shared"
              ? { used: allocation.quantity, max: allocation.resourceCapacity }
              : undefined,
          conflict: eventConflict || undefined,
          allocationId: allocation.allocationId,
          allocationKind: allocation.kind,
          itemOrder: item.order,
        });
      }
    }
    return events;
  }

  const multi = base.displayItems.length > 1;
  const itemsToEmit = multi ? base.displayItems : base.displayItems.slice(0, 1);
  for (const item of itemsToEmit) {
    const staffId = itemStaffId(booking, item);
    if (timeline === "staff" && !staffId) continue;
    const staffName = itemStaffName(booking, item);
    const serviceName =
      item.serviceNameSnapshot ??
      (item.variant ? `${item.service.name} · ${item.variant.name}` : item.service.name);
    const startsAt = item.startsAt;
    const endsAt = item.endsAt;
    const bufferBefore = item.bufferBeforeMinutes;
    const bufferAfter = item.bufferAfterMinutes;
    const gapMinutes = item.gapMinutes;
    const occupiedFrom = new Date(startsAt.getTime() - bufferBefore * 60_000);
    const occupiedUntil = new Date(
      endsAt.getTime() + (bufferAfter + gapMinutes) * 60_000,
    );
    const allocations = itemAllocations(booking, item);
    const resourceIds =
      allocations.length > 0
        ? [...new Set(allocations.map((allocation) => allocation.resourceId))]
        : base.allocatedResourceIds;
    const description = [
      booking.reference,
      BOOKING_STATUS_LABELS[status],
      staffName,
      `Margen ${bufferBefore} min antes / ${bufferAfter} min después${
        gapMinutes > 0 ? ` + gap ${gapMinutes} min` : ""
      }`,
      `Ocupación ${localHm(occupiedFrom, timezone)}–${localHm(occupiedUntil, timezone)}`,
    ].join(" · ");
    const id = multi ? `item:${item.id}` : `booking:${booking.id}`;
    events.push({
      id,
      type: "booking",
      title: `${base.customerName} · ${serviceName}`,
      start: startsAt.toISOString(),
      end: endsAt.toISOString(),
      description,
      reference: booking.reference,
      customerName: base.customerName,
      serviceName,
      staffName,
      status,
      calendarId: status,
      bookingId: booking.id,
      itemId: item.id,
      staffId,
      resourceId: timeline === "staff" ? staffId : undefined,
      resourceIds: resourceIds.length > 0 ? resourceIds : undefined,
      serviceId: item.serviceId,
      categoryId: item.service.categoryId ?? undefined,
      editable: bookingsEditable,
      resizable: bookingsEditable && base.displayItems.length <= 1 && !booking.packId,
      allDay: false,
      conflict: conflict || (sharedConflictBookingIds.has(booking.id) ? true : undefined),
      itemOrder: item.order,
    });
  }
  return events;
}

function toSessionEvent(session: SessionRow): CalendarEventDto {
  const staffName = staffFullName(session.staff);
  const used = session.seats.length;
  const serviceName = session.service?.name ?? "Sesión grupal";
  const description = [
    serviceName,
    staffName,
    `${used}/${session.capacityMax} plazas ocupadas`,
    session.resource ? `Recurso: ${session.resource.name}` : null,
    session.description,
  ]
    .filter(Boolean)
    .join(" · ");
  return {
    id: `session:${session.id}`,
    type: "group_session",
    title: session.name,
    start: session.startsAt.toISOString(),
    end: session.endsAt.toISOString(),
    description,
    serviceName,
    staffName,
    calendarId: "group_session",
    staffId: session.staffId ?? undefined,
    resourceId: session.resourceId ?? undefined,
    resourceIds: session.resourceId ? [session.resourceId] : undefined,
    resourceName: session.resource?.name,
    serviceId: session.serviceId ?? undefined,
    categoryId: session.service?.categoryId ?? undefined,
    editable: false,
    resizable: false,
    allDay: false,
    capacity: { used, max: session.capacityMax },
    conflict: used > session.capacityMax ? true : undefined,
  };
}

function toAbsenceEvent(absence: AbsenceRow): CalendarEventDto {
  const title =
    absence.kind === "vacation"
      ? `${staffFullName(absence.staff)} · Vacaciones`
      : `${staffFullName(absence.staff)} · Ausencia`;
  const durationMs = absence.endsAt.getTime() - absence.startsAt.getTime();
  return {
    id: `absence:${absence.id}`,
    type: "absence",
    title,
    start: absence.startsAt.toISOString(),
    end: absence.endsAt.toISOString(),
    description: absence.notes ?? "Ausencia de personal",
    staffName: staffFullName(absence.staff),
    calendarId: "absence",
    staffId: absence.staffId,
    resourceIds: undefined,
    editable: false,
    resizable: false,
    allDay: durationMs >= 24 * 60 * 60_000,
  };
}

function toManualBlockEvent(block: ManualBlockRow): CalendarEventDto {
  return {
    id: `block:${block.id}`,
    type: "block",
    title: block.staff
      ? `${staffFullName(block.staff)} · Bloqueo`
      : "Bloqueo de agenda",
    start: block.startsAt.toISOString(),
    end: block.endsAt.toISOString(),
    description: block.reason ?? "Bloqueo manual",
    staffName: block.staff ? staffFullName(block.staff) : undefined,
    calendarId: "block",
    staffId: block.staffId ?? undefined,
    editable: false,
    resizable: false,
    allDay: false,
  };
}

function toClosureEvent(closure: {
  id: string;
  startsAt: Date;
  endsAt: Date;
  reason: string;
}): CalendarEventDto {
  const durationMs = closure.endsAt.getTime() - closure.startsAt.getTime();
  return {
    id: `closure:${closure.id}`,
    type: "closure",
    title: `Cierre · ${closure.reason}`,
    start: closure.startsAt.toISOString(),
    end: closure.endsAt.toISOString(),
    description: closure.reason,
    calendarId: "closure",
    editable: false,
    resizable: false,
    allDay: durationMs >= 24 * 60 * 60_000,
  };
}

function toResourceBlockEvent(block: ResourceBlockRow): CalendarEventDto {
  return {
    id: `resource_block:${block.id}`,
    type: "resource_block",
    title: `${block.resource.name} · ${block.kind === "maintenance" ? "Mantenimiento" : "Bloqueo"}`,
    start: block.startsAt.toISOString(),
    end: block.endsAt.toISOString(),
    description: block.reason ?? "Recurso bloqueado",
    calendarId: "resource_block",
    resourceId: block.resourceId,
    resourceIds: [block.resourceId],
    resourceName: block.resource.name,
    editable: false,
    resizable: false,
    allDay: false,
  };
}

function toScheduleExceptionEvent(
  exception: ScheduleExceptionRow,
  timezone: string,
): CalendarEventDto {
  const dateKey = exception.date.toISOString().slice(0, 10);
  const scopeName =
    exception.scopeType === "STAFF"
      ? staffFullName(exception.staff)
      : exception.scopeType === "RESOURCE"
        ? exception.resource?.name ?? "Recurso"
        : "Negocio";
  const allDay = exception.kind === "closed";
  const start =
    exception.kind === "closed" || exception.opensMinute === null
      ? localTimeToInstant(dateKey, 0, timezone)
      : localTimeToInstant(dateKey, exception.opensMinute, timezone);
  const end =
    exception.kind === "closed" || exception.closesMinute === null
      ? localTimeToInstant(
          Temporal.PlainDate.from(dateKey).add({ days: 1 }).toString(),
          0,
          timezone,
        )
      : localTimeToInstant(dateKey, exception.closesMinute, timezone);
  const description =
    exception.kind === "closed"
      ? `Cerrado: ${exception.reason}`
      : `Horario especial ${localHm(start, timezone)}–${localHm(end, timezone)}: ${exception.reason}`;
  return {
    id: `schedule_exception:${exception.id}`,
    type: "schedule_exception",
    title: `${scopeName} · ${exception.kind === "closed" ? "Cierre puntual" : "Horario especial"}`,
    start: start.toISOString(),
    end: end.toISOString(),
    description,
    staffName: exception.staff ? staffFullName(exception.staff) : undefined,
    calendarId: "schedule_exception",
    staffId: exception.staffId ?? undefined,
    resourceId: exception.resourceId ?? undefined,
    resourceIds: exception.resourceId ? [exception.resourceId] : undefined,
    resourceName: exception.resource?.name,
    editable: false,
    resizable: false,
    allDay,
  };
}

function toConflictEvent(
  seed: ConflictSeed,
  timeline?: "staff" | "resources",
): CalendarEventDto | null {
  const resourceId =
    timeline === "staff"
      ? seed.staffId
      : timeline === "resources"
        ? (seed.resourceId ?? seed.resourceIds?.[0])
        : seed.resourceId;
  if (timeline && !resourceId) return null;
  return {
    id: seed.id,
    type: "conflict",
    title: seed.title,
    start: seed.start.toISOString(),
    end: seed.end.toISOString(),
    description: seed.description,
    reference: seed.reference,
    customerName: seed.customerName,
    serviceName: seed.serviceName,
    staffName: seed.staffName,
    status: seed.status,
    calendarId: "conflict",
    bookingId: seed.bookingId,
    staffId: seed.staffId,
    resourceId,
    resourceIds: seed.resourceIds ?? (seed.resourceId ? [seed.resourceId] : undefined),
    serviceId: seed.serviceId,
    categoryId: seed.categoryId,
    editable: false,
    resizable: false,
    allDay: false,
    conflict: true,
  };
}

export function detectSharedCapacityConflicts(
  usages: Array<{
    id: string;
    resourceId: string;
    bookingId: string;
    startsAt: Date;
    endsAt: Date;
    quantity: number;
    resource: { id: string; name: string; capacity: number };
    booking: {
      id: string;
      commercialStatus: "pending" | "confirmed" | "cancelled" | "expired";
      fulfillmentStatus:
        | "scheduled"
        | "in_progress"
        | "completed"
        | "no_show"
        | "interrupted"
        | "cancelled";
      envelope: { staffId: string | null } | null;
      items: Array<{ staffId: string | null }>;
    };
  }>,
): {
  conflictBookingIds: Set<string>;
  conflicts: Array<{
    usageId: string;
    resourceId: string;
    resourceName: string;
    capacity: number;
    peak: number;
    start: Date;
    end: Date;
    bookingId: string;
    staffId: string | null;
    status: BookingDisplayStatus;
  }>;
} {
  const conflictBookingIds = new Set<string>();
  const conflicts: Array<{
    usageId: string;
    resourceId: string;
    resourceName: string;
    capacity: number;
    peak: number;
    start: Date;
    end: Date;
    bookingId: string;
    staffId: string | null;
    status: BookingDisplayStatus;
  }> = [];
  const byResource = new Map<string, typeof usages>();
  for (const usage of usages) {
    const list = byResource.get(usage.resourceId) ?? [];
    list.push(usage);
    byResource.set(usage.resourceId, list);
  }
  const seen = new Set<string>();
  for (const [resourceId, list] of byResource) {
    const capacity = list[0]?.resource.capacity ?? 0;
    if (capacity <= 0) continue;
    const times = [
      ...new Set(
        list.flatMap((usage) => [usage.startsAt.getTime(), usage.endsAt.getTime()]),
      ),
    ].sort((left, right) => left - right);
    for (let index = 0; index < times.length - 1; index += 1) {
      const segmentStart = times[index]!;
      const segmentEnd = times[index + 1]!;
      if (segmentEnd <= segmentStart) continue;
      const active = list.filter(
        (usage) =>
          usage.startsAt.getTime() <= segmentStart &&
          usage.endsAt.getTime() >= segmentEnd,
      );
      const total = active.reduce((sum, usage) => sum + usage.quantity, 0);
      if (total <= capacity) continue;
      for (const usage of active) {
        conflictBookingIds.add(usage.bookingId);
        const key = `${resourceId}:${usage.id}`;
        if (seen.has(key)) continue;
        seen.add(key);
        conflicts.push({
          usageId: usage.id,
          resourceId,
          resourceName: usage.resource.name,
          capacity,
          peak: total,
          start: new Date(segmentStart),
          end: new Date(segmentEnd),
          bookingId: usage.bookingId,
          staffId:
            usage.booking.envelope?.staffId ??
            usage.booking.items.find((item) => item.staffId)?.staffId ??
            null,
          status: bookingDisplayStatus(usage.booking),
        });
      }
    }
  }
  return { conflictBookingIds, conflicts };
}
async function resolvePayloadOptions() {
  const [resources, services, categories] = await Promise.all([
    prisma.resource.findMany({
      where: { active: true, archivedAt: null },
      orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
      select: {
        id: true,
        name: true,
        slug: true,
        kind: true,
        capacity: true,
        displayOrder: true,
      },
    }),
    prisma.service.findMany({
      where: { active: true, archivedAt: null },
      orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
      select: { id: true, name: true, durationMinutes: true, categoryId: true },
    }),
    prisma.serviceCategory.findMany({
      where: { active: true, archivedAt: null },
      orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
      select: { id: true, name: true, slug: true },
    }),
  ]);
  const resourceOptions: CalendarResourceOption[] = resources.map((resource) => ({
    id: resource.id,
    name: resource.name,
    slug: resource.slug,
    kind: resource.kind === "shared" ? "shared" : "exclusive",
    capacity: resource.capacity,
    color: resource.kind === "shared" ? "#0e7490" : "#475569",
    displayOrder: resource.displayOrder,
  }));
  const serviceOptions: CalendarServiceOption[] = services;
  const categoryOptions: CalendarCategoryOption[] = categories;
  return { resourceOptions, serviceOptions, categoryOptions };
}

export function validateCalendarFilters(input: {
  access: CalendarAccess;
  actor: CalendarActor;
  filters: CalendarFilters;
  options: {
    staffOptions: CalendarStaffOption[];
    resourceOptions: CalendarResourceOption[];
    serviceOptions: CalendarServiceOption[];
    categoryOptions: CalendarCategoryOption[];
  };
}): { filters: CalendarFilters; staffScopeIds: string[] | null } {
  const { access, actor, options } = input;
  const raw = input.filters ?? {};
  const restricted = !access.canManage && !access.canViewOthers;
  let requestedStaff = raw.staffId?.trim() || undefined;

  if (requestedStaff) {
    const valid = options.staffOptions.some((member) => member.id === requestedStaff);
    if (!valid) {
      if (restricted) {
        throw new PermissionDeniedError(
          "No tienes permiso para ver la agenda de otro profesional.",
        );
      }
      throw new BookingError("El profesional seleccionado no es válido.", "invalid");
    }
  }

  if (restricted) {
    if (!access.ownStaffId) {
      if (requestedStaff) {
        throw new PermissionDeniedError(
          "No tienes permiso para ver la agenda de otro profesional.",
        );
      }
    } else if (requestedStaff && requestedStaff !== access.ownStaffId) {
      throw new PermissionDeniedError(
        "No tienes permiso para ver la agenda de otro profesional.",
      );
    } else {
      requestedStaff = access.ownStaffId;
    }
  }

  if (
    raw.resourceId &&
    !options.resourceOptions.some((resource) => resource.id === raw.resourceId)
  ) {
    throw new BookingError("El recurso seleccionado no es válido.", "invalid");
  }
  if (
    raw.serviceId &&
    !options.serviceOptions.some((service) => service.id === raw.serviceId)
  ) {
    throw new BookingError("El servicio seleccionado no es válido.", "invalid");
  }
  if (
    raw.categoryId &&
    !options.categoryOptions.some((category) => category.id === raw.categoryId)
  ) {
    throw new BookingError("La categoría seleccionada no es válida.", "invalid");
  }
  if (raw.status && !BOOKING_STATUSES.includes(raw.status)) {
    throw new BookingError("El estado seleccionado no es válido.", "invalid");
  }
  if (
    raw.type &&
    raw.type !== "all" &&
    !(CALENDAR_KINDS as readonly string[]).includes(raw.type)
  ) {
    throw new BookingError("El tipo de evento seleccionado no es válido.", "invalid");
  }
  if (raw.timeline && raw.timeline !== "staff" && raw.timeline !== "resources") {
    throw new BookingError("La vista de timeline no es válida.", "invalid");
  }
  void actor;

  const staffScopeIds = restricted
    ? requestedStaff
      ? [requestedStaff]
      : []
    : requestedStaff
      ? [requestedStaff]
      : null;

  return {
    filters: {
      staffId: requestedStaff,
      resourceId: raw.resourceId,
      serviceId: raw.serviceId,
      categoryId: raw.categoryId,
      status: raw.status,
      type: raw.type ?? "all",
      includeSessions: raw.includeSessions,
      timeline: raw.timeline,
    },
    staffScopeIds,
  };
}

export function calendarEventMatchesFilters(
  event: CalendarEventDto,
  filters: CalendarFilters,
): boolean {
  if (filters.type && filters.type !== "all" && event.type !== filters.type) {
    return false;
  }
  if (filters.status && event.status !== filters.status) return false;
  if (filters.serviceId && event.serviceId !== filters.serviceId) return false;
  if (filters.categoryId && event.categoryId !== filters.categoryId) return false;
  if (filters.staffId) {
    if (event.staffId && event.staffId !== filters.staffId) return false;
  }
  if (filters.resourceId) {
    const resourceIds =
      event.resourceIds ?? (event.resourceId ? [event.resourceId] : []);
    if (!resourceIds.includes(filters.resourceId)) return false;
  }
  if (filters.includeSessions === false && event.type === "group_session") {
    return false;
  }
  return true;
}

export async function getCalendarPayload(
  actor: CalendarActor,
  options: CalendarQueryOptions,
): Promise<CalendarPayload> {
  const access = options.access ?? (await getCalendarAccess(actor));
  let timezone = options.timezone;
  if (!timezone) {
    const settings = await prisma.businessSettings.findUnique({
      where: { id: 1 },
      select: { timezone: true },
    });
    timezone = settings?.timezone ?? "Europe/Madrid";
  }
  if (!canViewCalendar(actor)) {
    return {
      events: [],
      timezone,
      staffOptions: [],
      resourceOptions: [],
      serviceOptions: [],
      categoryOptions: [],
    };
  }

  const staffOptions = access.staff;
  const optionData = await resolvePayloadOptions();
  const { resourceOptions, serviceOptions, categoryOptions } = optionData;
  const { filters, staffScopeIds } = validateCalendarFilters({
    access,
    actor,
    filters: options.filters ?? {},
    options: { staffOptions, ...optionData },
  });
  const restricted = !access.canManage && !access.canViewOthers;
  if (restricted && !access.ownStaffId) {
    return {
      events: [],
      timezone,
      staffOptions,
      resourceOptions,
      serviceOptions,
      categoryOptions,
    };
  }

  const view = options.view;
  let rangeStart: Date;
  let rangeEnd: Date;
  if (view) {
    const viewRange = getCalendarViewRange(view, options.date, timezone);
    rangeStart = viewRange.fetchStart;
    rangeEnd = viewRange.fetchEnd;
  } else {
    const fetchRange = getCalendarFetchRange(options.date, timezone);
    rangeStart = fetchRange.start;
    rangeEnd = fetchRange.end;
  }
  const includeSessions =
    filters.includeSessions !== false &&
    (!filters.type ||
      filters.type === "all" ||
      filters.type === "group_session");
  const needsConflicts =
    !filters.type ||
    filters.type === "all" ||
    filters.type === "booking" ||
    filters.type === "conflict";

  const bookingFilters: Prisma.BookingWhereInput[] = [];
  if (staffScopeIds !== null) {
    bookingFilters.push(
      staffScopeIds.length === 0
        ? { id: { in: [] } }
        : {
            OR: [
              { items: { some: { staffId: { in: staffScopeIds } } } },
              {
                allocations: {
                  some: { staffId: { in: staffScopeIds }, releasedAt: null },
                },
              },
              { envelope: { is: { staffId: { in: staffScopeIds } } } },
            ],
          },
    );
  }
  if (filters.resourceId) {
    bookingFilters.push({
      OR: [
        {
          resourceExclusiveAllocations: {
            some: {
              resourceId: filters.resourceId,
              releasedAt: null,
              occupiedFrom: { lt: rangeEnd },
              occupiedUntil: { gt: rangeStart },
            },
          },
        },
        {
          resourceSharedUsages: {
            some: {
              resourceId: filters.resourceId,
              releasedAt: null,
              startsAt: { lt: rangeEnd },
              endsAt: { gt: rangeStart },
            },
          },
        },
      ],
    });
  }
  if (filters.status) bookingFilters.push(displayStatusWhere(filters.status));
  if (filters.serviceId || filters.categoryId) {
    bookingFilters.push({
      items: {
        some: {
          ...(filters.serviceId ? { serviceId: filters.serviceId } : {}),
          ...(filters.categoryId
            ? { service: { categoryId: filters.categoryId } }
            : {}),
        },
      },
    });
  }

  const startDateKey = dateInTimeZone(rangeStart, timezone);
  const endDateKey = dateInTimeZone(new Date(rangeEnd.getTime() - 1), timezone);

  const [
    bookings,
    sessions,
    absences,
    manualBlocks,
    closures,
    resourceBlocks,
    scheduleExceptions,
    sharedUsageRows,
  ] = await Promise.all([
    prisma.booking.findMany({
      where: {
        AND: [
          {
            OR: [
              {
                envelope: {
                  is: { envelopeFrom: { lt: rangeEnd }, envelopeUntil: { gt: rangeStart } },
                },
              },
              {
                items: {
                  some: {
                    startsAt: { lt: rangeEnd },
                    endsAt: { gt: rangeStart },
                    fulfillment: { not: "cancelled" },
                  },
                },
              },
            ],
          },
          ...bookingFilters,
        ],
      },
      include: bookingInclude,
      orderBy: [
        { envelope: { envelopeFrom: "asc" } },
        { createdAt: "asc" },
        { id: "asc" },
      ],
    }),
    includeSessions
      ? prisma.groupSession.findMany({
          where: {
            active: true,
            archivedAt: null,
            startsAt: { lt: rangeEnd },
            endsAt: { gt: rangeStart },
            ...(staffScopeIds !== null
              ? staffScopeIds.length === 0
                ? { id: { in: [] } }
                : { staffId: { in: staffScopeIds } }
              : {}),
            ...(filters.resourceId ? { resourceId: filters.resourceId } : {}),
            ...(filters.serviceId ? { serviceId: filters.serviceId } : {}),
            ...(filters.categoryId
              ? { service: { categoryId: filters.categoryId } }
              : {}),
          },
          include: sessionInclude,
          orderBy: [{ startsAt: "asc" }, { id: "asc" }],
        })
      : Promise.resolve([] as SessionRow[]),
    prisma.staffAbsence.findMany({
      where: {
        startsAt: { lt: rangeEnd },
        endsAt: { gt: rangeStart },
        ...(staffScopeIds !== null
          ? staffScopeIds.length === 0
            ? { id: { in: [] } }
            : { staffId: { in: staffScopeIds } }
          : {}),
      },
      include: absenceInclude,
      orderBy: [{ startsAt: "asc" }, { id: "asc" }],
    }),
    prisma.manualBlock.findMany({
      where: {
        startsAt: { lt: rangeEnd },
        endsAt: { gt: rangeStart },
        ...(staffScopeIds !== null
          ? staffScopeIds.length === 0
            ? { id: { in: [] } }
            : { OR: [{ staffId: null }, { staffId: { in: staffScopeIds } }] }
          : {}),
      },
      include: manualBlockInclude,
      orderBy: [{ startsAt: "asc" }, { id: "asc" }],
    }),
    prisma.businessClosure.findMany({
      where: { startsAt: { lt: rangeEnd }, endsAt: { gt: rangeStart } },
      orderBy: [{ startsAt: "asc" }, { id: "asc" }],
    }),
    prisma.resourceBlock.findMany({
      where: {
        startsAt: { lt: rangeEnd },
        endsAt: { gt: rangeStart },
        ...(filters.resourceId ? { resourceId: filters.resourceId } : {}),
      },
      include: resourceBlockInclude,
      orderBy: [{ startsAt: "asc" }, { id: "asc" }],
    }),
    prisma.scheduleException.findMany({
      where: {
        active: true,
        date: {
          gte: new Date(`${startDateKey}T00:00:00.000Z`),
          lte: new Date(`${endDateKey}T00:00:00.000Z`),
        },
      },
      include: scheduleExceptionInclude,
      orderBy: [{ date: "asc" }, { id: "asc" }],
    }),
    needsConflicts
      ? prisma.resourceSharedUsage.findMany({
          where: {
            releasedAt: null,
            startsAt: { lt: rangeEnd },
            endsAt: { gt: rangeStart },
            booking: {
              commercialStatus: { notIn: ["cancelled", "expired"] },
            },
          },
          select: {
            id: true,
            resourceId: true,
            bookingId: true,
            startsAt: true,
            endsAt: true,
            quantity: true,
            resource: { select: { id: true, name: true, capacity: true } },
            booking: {
              select: {
                id: true,
                commercialStatus: true,
                fulfillmentStatus: true,
                envelope: { select: { staffId: true } },
                items: {
                  orderBy: [{ order: "asc" }, { id: "asc" }],
                  take: 1,
                  select: { staffId: true },
                },
              },
            },
          },
        })
      : Promise.resolve([] as Array<{
          id: string;
          resourceId: string;
          bookingId: string;
          startsAt: Date;
          endsAt: Date;
          quantity: number;
          resource: { id: string; name: string; capacity: number };
          booking: {
            id: string;
            commercialStatus: "pending" | "confirmed" | "cancelled" | "expired";
            fulfillmentStatus:
              | "scheduled"
              | "in_progress"
              | "completed"
              | "no_show"
              | "interrupted"
              | "cancelled";
            envelope: { staffId: string | null } | null;
            items: Array<{ staffId: string | null }>;
          };
        }>),
  ]);

  const bookingById = new Map(bookings.map((booking) => [booking.id, booking]));
  const sharedConflicts = needsConflicts
    ? detectSharedCapacityConflicts(sharedUsageRows)
    : { conflictBookingIds: new Set<string>(), conflicts: [] as ReturnType<typeof detectSharedCapacityConflicts>["conflicts"] };

  const conflictSeeds: ConflictSeed[] = [];
  const bookingConflictIds = new Set<string>(sharedConflicts.conflictBookingIds);
  const seedBase = (booking: BookingRow) => {
    const base = bookingConflictBase(booking);
    const firstItem = base.displayItems[0];
    return {
      bookingId: booking.id,
      reference: booking.reference,
      customerName: base.customerName,
      serviceName: base.serviceName,
      staffName: firstItem
        ? itemStaffName(booking, firstItem)
        : staffFullName(booking.envelope?.staff ?? booking.allocations[0]?.staff),
      status: base.status,
      staffId: bookingStaffId(booking) ?? undefined,
      resourceIds:
        base.allocatedResourceIds.length > 0
          ? base.allocatedResourceIds
          : undefined,
      serviceId: base.serviceId,
      categoryId: base.categoryId,
    };
  };

  for (const booking of bookings) {
    const displayStatus = bookingDisplayStatus(booking);
    if (displayStatus === "cancelled" || displayStatus === "expired") {
      continue;
    }
    const base = bookingConflictBase(booking);
    const conflictRange = bookingRange(booking);
    const staffIds = new Set(bookingStaffIds(booking));
    const staffId = bookingStaffId(booking);
    const common = seedBase(booking);
    const addConflict = (
      suffix: string,
      title: string,
      range: { start: Date; end: Date },
      description: string,
      extra: Partial<ConflictSeed> = {},
    ) => {
      bookingConflictIds.add(booking.id);
      conflictSeeds.push({
        id: `conflict:${booking.id}:${suffix}`,
        title,
        start: range.start,
        end: range.end,
        description,
        ...common,
        ...extra,
      });
    };

    for (const absence of absences) {
      if (!staffIds.has(absence.staffId)) continue;
      const overlap = overlapRange(conflictRange, {
        start: absence.startsAt,
        end: absence.endsAt,
      });
      if (!overlap) continue;
      addConflict(
        `absence:${absence.id}`,
        `Conflicto · Ausencia de ${staffFullName(absence.staff)}`,
        overlap,
        `La reserva ${booking.reference} coincide con una ausencia (${absence.notes ?? (absence.kind === "vacation" ? "vacaciones" : "ausencia")}).`,
        { staffId: absence.staffId },
      );
    }
    for (const block of manualBlocks) {
      if (block.staffId !== null && !staffIds.has(block.staffId)) continue;
      const overlap = overlapRange(conflictRange, {
        start: block.startsAt,
        end: block.endsAt,
      });
      if (!overlap) continue;
      addConflict(
        `block:${block.id}`,
        block.staff
          ? `Conflicto · Bloqueo de ${staffFullName(block.staff)}`
          : "Conflicto · Bloqueo de agenda",
        overlap,
        `La reserva ${booking.reference} coincide con un bloqueo (${block.reason ?? "bloqueo manual"}).`,
        { staffId: block.staffId ?? undefined },
      );
    }
    for (const closure of closures) {
      const overlap = overlapRange(conflictRange, {
        start: closure.startsAt,
        end: closure.endsAt,
      });
      if (!overlap) continue;
      addConflict(
        `closure:${closure.id}`,
        `Conflicto · Cierre (${closure.reason})`,
        overlap,
        `La reserva ${booking.reference} coincide con un cierre del negocio: ${closure.reason}.`,
      );
    }
    if (base.allocatedResourceIds.length > 0) {
      for (const resourceBlock of resourceBlocks) {
        if (!base.allocatedResourceIds.includes(resourceBlock.resourceId)) {
          continue;
        }
        const overlap = overlapRange(conflictRange, {
          start: resourceBlock.startsAt,
          end: resourceBlock.endsAt,
        });
        if (!overlap) continue;
        addConflict(
          `resource_block:${resourceBlock.id}:${resourceBlock.resourceId}`,
          `Conflicto · ${resourceBlock.resource.name} bloqueado`,
          overlap,
          `La reserva ${booking.reference} usa un recurso bloqueado (${resourceBlock.reason ?? resourceBlock.kind}).`,
          {
            resourceId: resourceBlock.resourceId,
            resourceIds: [resourceBlock.resourceId],
          },
        );
      }
    }
    void staffId;
  }

  for (const shared of sharedConflicts.conflicts) {
    const booking = bookingById.get(shared.bookingId);
    const base = booking ? seedBase(booking) : null;
    conflictSeeds.push({
      id: `conflict:${shared.bookingId}:shared:${shared.resourceId}:${shared.usageId}`,
      title: `Conflicto · Sobrecapacidad de ${shared.resourceName}`,
      start: shared.start,
      end: shared.end,
      description: `Uso compartido ${shared.peak}/${shared.capacity} en ${shared.resourceName}${
        base?.reference ? ` para la reserva ${base.reference}` : ""
      }.`,
      bookingId: shared.bookingId,
      reference: base?.reference,
      customerName: base?.customerName,
      serviceName: base?.serviceName,
      staffName: base?.staffName,
      status: booking ? bookingDisplayStatus(booking) : shared.status,
      staffId: (booking ? bookingStaffId(booking) : null) ?? shared.staffId ?? undefined,
      resourceId: shared.resourceId,
      resourceIds: [shared.resourceId],
      serviceId: base?.serviceId,
      categoryId: base?.categoryId,
    });
  }

  const canEdit =
    currentUserCan(actor, "calendar.manage") ||
    currentUserCan(actor, "booking.reschedule");
  const timeline = filters.timeline;
  const events: CalendarEventDto[] = [];

  if (timeline !== "resources") {
    for (const booking of bookings) {
      events.push(
        ...toBookingItemEvents({
          booking,
          timezone,
          timeline,
          canEdit,
          conflict: bookingConflictIds.has(booking.id),
          sharedConflictBookingIds: sharedConflicts.conflictBookingIds,
        }),
      );
    }
    if (timeline !== "staff") {
      for (const session of sessions) events.push(toSessionEvent(session));
      for (const absence of absences) events.push(toAbsenceEvent(absence));
      for (const block of manualBlocks) events.push(toManualBlockEvent(block));
      for (const closure of closures) events.push(toClosureEvent(closure));
      for (const block of resourceBlocks) events.push(toResourceBlockEvent(block));
      for (const exception of scheduleExceptions) {
        events.push(toScheduleExceptionEvent(exception, timezone));
      }
    } else {
      // Timeline staff: solo eventos con fila de profesional.
      for (const session of sessions) {
        const event = toSessionEvent(session);
        if (!event.staffId) continue;
        event.resourceId = event.staffId;
        events.push(event);
      }
      for (const absence of absences) {
        const event = toAbsenceEvent(absence);
        event.resourceId = absence.staffId;
        events.push(event);
      }
      for (const block of manualBlocks) {
        if (!block.staffId) continue;
        const event = toManualBlockEvent(block);
        event.resourceId = block.staffId;
        events.push(event);
      }
      for (const exception of scheduleExceptions) {
        if (exception.scopeType !== "STAFF" || !exception.staffId) continue;
        const event = toScheduleExceptionEvent(exception, timezone);
        event.resourceId = exception.staffId;
        events.push(event);
      }
    }
    for (const seed of conflictSeeds) {
      const event = toConflictEvent(seed, timeline === "staff" ? "staff" : undefined);
      if (event) events.push(event);
    }
  } else {
    // Timeline resources: allocations, bloqueos y excepciones de recurso.
    for (const booking of bookings) {
      events.push(
        ...toBookingItemEvents({
          booking,
          timezone,
          timeline: "resources",
          canEdit,
          conflict: bookingConflictIds.has(booking.id),
          sharedConflictBookingIds: sharedConflicts.conflictBookingIds,
        }),
      );
    }
    for (const session of sessions) {
      if (!session.resourceId) continue;
      events.push(toSessionEvent(session));
    }
    for (const block of resourceBlocks) {
      events.push(toResourceBlockEvent(block));
    }
    for (const exception of scheduleExceptions) {
      if (exception.scopeType !== "RESOURCE" || !exception.resourceId) continue;
      events.push(toScheduleExceptionEvent(exception, timezone));
    }
    for (const seed of conflictSeeds) {
      const event = toConflictEvent(seed, "resources");
      if (event) events.push(event);
    }
  }

  // Excepciones de negocio/recurso en vista staff no se duplican por fila.
  const filtered = events.filter((event) => calendarEventMatchesFilters(event, filters));
  filtered.sort(
    (left, right) =>
      left.start.localeCompare(right.start) ||
      left.end.localeCompare(right.end) ||
      left.id.localeCompare(right.id),
  );

  return {
    events: filtered,
    timezone,
    staffOptions,
    resourceOptions,
    serviceOptions,
    categoryOptions,
  };
}

export async function getCalendarBookingEvents(
  actor: CalendarActor,
  bookingId: string,
  timezone: string,
): Promise<CalendarEventDto[]> {
  if (!canViewCalendar(actor)) return [];
  const booking = await prisma.booking.findUnique({
    where: { id: bookingId },
    include: bookingInclude,
  });
  if (!booking) return [];
  const canEdit =
    currentUserCan(actor, "calendar.manage") ||
    currentUserCan(actor, "booking.reschedule");
  return toBookingItemEvents({
    booking,
    timezone,
    canEdit,
    conflict: false,
    sharedConflictBookingIds: new Set(),
  });
}

export async function getCalendarEvents(
  actor: CalendarActor,
  options: {
    date: string;
    timezone: string;
    staffId?: string;
    access?: CalendarAccess;
    filters?: CalendarFilters;
    view?: CalendarView;
  },
): Promise<CalendarEventDto[]> {
  const access = options.access ?? (await getCalendarAccess(actor));
  if (!canViewCalendar(actor)) return [];
  const restricted = !access.canManage && !access.canViewOthers;
  let staffId: string | undefined;
  if (restricted) {
    staffId = access.ownStaffId ?? undefined;
    if (!staffId) return [];
  } else if (options.staffId) {
    staffId = access.staff.some((member) => member.id === options.staffId)
      ? options.staffId
      : undefined;
  }
  const payload = await getCalendarPayload(actor, {
    date: options.date,
    timezone: options.timezone,
    view: options.view,
    access,
    filters: {
      ...(options.filters ?? {}),
      ...(staffId ? { staffId } : {}),
    },
  });
  return payload.events;
}

export { BOOKING_STATUS_COLORS };
