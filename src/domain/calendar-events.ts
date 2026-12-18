import type { BookingStatus } from "@prisma/client";

import { BOOKING_STATUS_COLORS, BOOKING_STATUS_LABELS } from "./booking-status";

/**
 * Serializable event data shared by the server page/action and the client
 * CalendarKit wrapper. Dates travel as ISO strings.
 */
export interface CalendarEventDto {
  id: string;
  title: string;
  start: string;
  end: string;
  description: string;
  reference: string;
  customerName: string;
  serviceName: string;
  staffName: string;
  status: BookingStatus;
  calendarId: BookingStatus;
}

export interface CalendarStaffOption {
  id: string;
  firstName: string;
  lastName: string;
  color: string;
}

export const BOOKING_STATUSES = Object.keys(
  BOOKING_STATUS_LABELS,
) as BookingStatus[];

export const BOOKING_CALENDARS = BOOKING_STATUSES.map((status) => ({
  id: status,
  label: BOOKING_STATUS_LABELS[status],
  color: BOOKING_STATUS_COLORS[status],
  active: true,
}));
