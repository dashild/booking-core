import type { BookingStatus } from "@prisma/client";

export const BOOKING_STATUS_LABELS: Record<BookingStatus, string> = {
  pending: "Pendiente",
  confirmed: "Confirmada",
  in_progress: "En curso",
  completed: "Completada",
  cancelled: "Cancelada",
  no_show: "No presentado",
  interrupted: "Interrumpida",
  expired: "Caducada",
};

export const BOOKING_STATUS_COLORS: Record<BookingStatus, string> = {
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
  BookingStatus,
  readonly BookingStatus[]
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

export const FINAL_BOOKING_STATUSES: readonly BookingStatus[] = [
  "completed",
  "no_show",
  "cancelled",
  "expired",
  "interrupted",
] as const;

export function isFinalBookingStatus(status: BookingStatus): boolean {
  return FINAL_BOOKING_STATUSES.includes(status);
}

export function canTransitionBooking(from: BookingStatus, to: BookingStatus): boolean {
  return BOOKING_STATUS_TRANSITIONS[from].includes(to);
}

export function allowedNextStatuses(from: BookingStatus): readonly BookingStatus[] {
  return BOOKING_STATUS_TRANSITIONS[from];
}
