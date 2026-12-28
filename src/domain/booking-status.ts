import {
  BOOKING_DISPLAY_STATUSES,
  FINAL_BOOKING_DISPLAY_STATUSES,
  type BookingDisplayStatus,
} from "./booking-status-view";

export type { BookingDisplayStatus };

export const BOOKING_STATUS_LABELS: Record<BookingDisplayStatus, string> = {
  pending: "Pendiente",
  confirmed: "Confirmada",
  in_progress: "En curso",
  completed: "Completada",
  cancelled: "Cancelada",
  no_show: "No presentado",
  interrupted: "Interrumpida",
  expired: "Caducada",
};

export const BOOKING_STATUS_COLORS: Record<BookingDisplayStatus, string> = {
  pending: "#b45309",
  confirmed: "#2563eb",
  in_progress: "#0369a1",
  completed: "#047857",
  cancelled: "#64748b",
  no_show: "#b91c1c",
  interrupted: "#b45309",
  expired: "#475569",
};

export const BOOKING_STATUS_TRANSITIONS: Record<
  BookingDisplayStatus,
  readonly BookingDisplayStatus[]
> = {
  pending: ["confirmed", "cancelled", "expired"],
  confirmed: ["in_progress", "no_show", "cancelled"],
  in_progress: ["completed", "interrupted"],
  completed: [],
  cancelled: [],
  no_show: [],
  interrupted: [],
  expired: [],
};

export const BOOKING_STATUSES: readonly BookingDisplayStatus[] =
  BOOKING_DISPLAY_STATUSES;

export const FINAL_BOOKING_STATUSES: readonly BookingDisplayStatus[] =
  FINAL_BOOKING_DISPLAY_STATUSES;

export function isFinalBookingStatus(status: BookingDisplayStatus): boolean {
  return FINAL_BOOKING_STATUSES.includes(status);
}

export function canTransitionBooking(
  from: BookingDisplayStatus,
  to: BookingDisplayStatus,
): boolean {
  return BOOKING_STATUS_TRANSITIONS[from].includes(to);
}

export function allowedNextStatuses(
  from: BookingDisplayStatus,
): readonly BookingDisplayStatus[] {
  return BOOKING_STATUS_TRANSITIONS[from];
}
