import type { BookingStatus } from "@prisma/client";

export const BOOKING_STATUS_LABELS: Record<BookingStatus, string> = {
  pending: "Pendiente",
  confirmed: "Confirmada",
  in_progress: "En curso",
  completed: "Completada",
  cancelled: "Cancelada",
  no_show: "No presentado",
};

export const BOOKING_STATUS_COLORS: Record<BookingStatus, string> = {
  pending: "#b45309",
  confirmed: "#2563eb",
  in_progress: "#0369a1",
  completed: "#047857",
  cancelled: "#64748b",
  no_show: "#b91c1c",
};

const transitions: Record<BookingStatus, readonly BookingStatus[]> = {
  pending: ["confirmed", "cancelled"],
  confirmed: ["in_progress", "no_show", "cancelled"],
  in_progress: ["completed"],
  completed: [],
  cancelled: [],
  no_show: [],
};

export function canTransitionBooking(from: BookingStatus, to: BookingStatus): boolean {
  return transitions[from].includes(to);
}

export function allowedNextStatuses(from: BookingStatus): readonly BookingStatus[] {
  return transitions[from];
}
