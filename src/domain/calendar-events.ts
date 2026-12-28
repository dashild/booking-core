import type { CalendarView } from "./calendar";
import { BOOKING_STATUS_COLORS, BOOKING_STATUS_LABELS } from "./booking-status";
import type { BookingDisplayStatus } from "./booking-status-view";

export type { CalendarView };

export type CalendarEventKind =
  | "booking"
  | "group_session"
  | "absence"
  | "block"
  | "closure"
  | "resource_block"
  | "schedule_exception"
  | "conflict";

/**
 * Serializable event data shared by the server page/action and the client
 * CalendarKit wrapper. Dates travel as ISO strings.
 */
export interface CalendarEventDto {
  id: string;
  type: CalendarEventKind;
  title: string;
  start: string;
  end: string;
  description: string;
  reference?: string;
  customerName?: string;
  serviceName?: string;
  staffName?: string;
  status?: BookingDisplayStatus;
  calendarId: string;
  bookingId?: string;
  itemId?: string;
  staffId?: string;
  resourceId?: string;
  serviceId?: string;
  categoryId?: string;
  editable?: boolean;
  resizable?: boolean;
  allDay?: boolean;
  capacity?: { used: number; max: number };
  conflict?: boolean;
  /** Metadatos de timeline de recursos (asignación concreta). */
  resourceIds?: string[];
  resourceName?: string;
  allocationId?: string;
  allocationKind?: "exclusive" | "shared";
  itemOrder?: number;
}

export interface CalendarFilters {
  staffId?: string;
  resourceId?: string;
  serviceId?: string;
  categoryId?: string;
  status?: BookingDisplayStatus;
  type?: CalendarEventKind | "all";
  includeSessions?: boolean;
  timeline?: "staff" | "resources";
}

export interface CalendarStaffOption {
  id: string;
  firstName: string;
  lastName: string;
  color: string;
}

export interface CalendarResourceOption {
  id: string;
  name: string;
  slug: string;
  kind: "exclusive" | "shared";
  capacity: number;
  color: string;
  displayOrder: number;
}

export interface CalendarServiceOption {
  id: string;
  name: string;
  durationMinutes: number;
  categoryId: string | null;
}

export interface CalendarCategoryOption {
  id: string;
  name: string;
  slug: string;
}

export interface CalendarPayload {
  events: CalendarEventDto[];
  timezone: string;
  staffOptions: CalendarStaffOption[];
  resourceOptions: CalendarResourceOption[];
  serviceOptions: CalendarServiceOption[];
  categoryOptions: CalendarCategoryOption[];
}

export type CalendarMutationResult =
  | { ok: true; event?: CalendarEventDto; message?: string }
  | { ok: false; message: string; code?: string };

export const BOOKING_STATUSES = [
  "pending",
  "confirmed",
  "in_progress",
  "completed",
  "cancelled",
  "no_show",
  "interrupted",
  "expired",
] as const satisfies readonly BookingDisplayStatus[];

export const BOOKING_CALENDARS = BOOKING_STATUSES.map((status) => ({
  id: status,
  label: BOOKING_STATUS_LABELS[status],
  color: BOOKING_STATUS_COLORS[status],
  active: true,
}));

export const EXTRA_CALENDARS = [
  { id: "group_session", label: "Sesiones grupales", color: "#7c3aed", active: true },
  { id: "absence", label: "Ausencias", color: "#6b7280", active: true },
  { id: "block", label: "Bloqueos", color: "#475569", active: true },
  { id: "closure", label: "Cierres", color: "#334155", active: true },
  { id: "resource_block", label: "Bloqueos de recurso", color: "#991b1b", active: true },
  { id: "schedule_exception", label: "Excepciones de horario", color: "#0369a1", active: true },
  { id: "conflict", label: "Conflictos", color: "#dc2626", active: true },
] as const;

export const CALENDAR_KINDS: readonly CalendarEventKind[] = [
  "booking",
  "group_session",
  "absence",
  "block",
  "closure",
  "resource_block",
  "schedule_exception",
  "conflict",
] as const;
