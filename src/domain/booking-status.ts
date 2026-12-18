import type { BookingStatus } from "@prisma/client";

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
