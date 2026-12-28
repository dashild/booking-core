"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import {
  Scheduler,
  type CalendarEvent,
  type EventContentProps,
  type EventEditorProps,
  type Resource,
  type ViewType,
} from "calendarkit-pro";
import { useLocale, useTranslations } from "next-intl";
import { enUS, es } from "date-fns/locale";

import { BOOKING_CALENDARS } from "../../domain/calendar-events";
import type { CalendarStaffOption } from "../../domain/calendar-events";
import type { BookingDisplayStatus } from "../../domain/booking-status-view";
import type { CalendarView } from "../../domain/calendar";
import { translateDomainMessage } from "../../i18n/translate-domain-error";
import {
  CALENDAR_EVENT_TYPE_COLORS,
  CALENDAR_EVENT_TYPES,
  calendarTranslations,
  type CalendarEventType,
} from "./calendar-i18n";

export type CalendarViewWithResource = CalendarView | "resource";

export type CalendarActionKey =
  | "load"
  | "move"
  | "resize"
  | "staff"
  | "resource";

export type CalendarActionRunner = (
  key: CalendarActionKey,
  input: Record<string, unknown>,
) => Promise<unknown>;

export interface CalendarResourceOption {
  id: string;
  name: string;
  color?: string;
  capacity?: number;
}

export interface CalendarServiceOption {
  id: string;
  name: string;
  durationMinutes: number;
  categoryId?: string | null;
}

export interface CalendarCategoryOption {
  id: string;
  name: string;
}

export interface CalendarFiltersState {
  resourceId: string;
  serviceId: string;
  categoryId: string;
  status: string;
  type: string;
  sessions: string;
  timeline: string;
}

/**
 * Structural superset of the current `CalendarEventDto`. The extra fields are
 * populated by the H5 calendar backend contract and are optional so this UI
 * can run while only bookings are available.
 */
export interface CalendarEventRecord {
  id: string;
  title: string;
  start: string;
  end: string;
  description?: string;
  reference?: string;
  customerName?: string;
  serviceName?: string;
  staffName?: string;
  status?: BookingDisplayStatus;
  calendarId?: string;
  type?: string;
  bookingId?: string;
  itemId?: string;
  staffId?: string;
  resourceId?: string;
  serviceId?: string;
  categoryId?: string;
  editable?: boolean;
  resizable?: boolean;
  allDay?: boolean;
  capacity?: unknown;
  conflict?: boolean;
  resourceIds?: string[];
  resourceName?: string;
  allocationId?: string;
  allocationKind?: "exclusive" | "shared";
  itemOrder?: number;
}

export interface BookingCalendarProps {
  initialView: CalendarViewWithResource;
  initialDate: string;
  initialEvents: CalendarEventRecord[];
  initialStaffId: string;
  initialFilters?: Partial<CalendarFiltersState>;
  staffOptions?: CalendarStaffOption[];
  resourceOptions?: CalendarResourceOption[];
  serviceOptions?: CalendarServiceOption[];
  categoryOptions?: CalendarCategoryOption[];
  canFilterStaff: boolean;
  canManage?: boolean;
  timezone: string;
  staffLabel: string;
  dayStartHour?: number;
  dayEndHour?: number;
  slotDuration?: number;
  runCalendarAction: CalendarActionRunner;
}

const EMPTY_FILTERS: CalendarFiltersState = {
  resourceId: "",
  serviceId: "",
  categoryId: "",
  status: "",
  type: "",
  sessions: "",
  timeline: "",
};

const FILTERABLE_EVENT_TYPES = CALENDAR_EVENT_TYPES.filter(
  (type) => type !== "margin",
);

const CALENDAR_VIEWS: readonly CalendarViewWithResource[] = [
  "day",
  "week",
  "month",
  "agenda",
  "resource",
];

const STATUS_ITEMS = [
  "pending",
  "confirmed",
  "in_progress",
  "completed",
  "cancelled",
  "no_show",
  "interrupted",
  "expired",
] as const;

const ACTION_MESSAGE_KEYS = {
  move: "actions.move",
  resize: "actions.resize",
  staff: "actions.staff",
  resource: "actions.resource",
} as const;

const ERROR_CODE_MESSAGE_KEYS = {
  invalid: "errors.invalid",
  unavailable: "errors.unavailable",
  conflict: "errors.conflict",
  forbidden: "errors.forbidden",
  unauthenticated: "errors.unauthenticated",
  step_up_required: "errors.stepUpRequired",
  mfa_required: "errors.mfaRequired",
  security_check_failed: "errors.securityCheckFailed",
  rate_limited: "errors.rateLimited",
  demo_isolation: "errors.demoIsolation",
  internal: "errors.internal",
} as const;

function looksLikeUntranslatedZodMessage(message: string): boolean {
  return /^(Invalid|Expected|Too small|Too big|Unrecognized|Required|String must|Number must|Array must|Invalid input|Failed to fetch|NetworkError|Load failed|AbortError|TypeError)/i.test(
    message.trim(),
  );
}

const STATUS_MESSAGE_KEYS = {
  pending: "legend.pending",
  confirmed: "legend.confirmed",
  in_progress: "legend.inProgress",
  completed: "legend.completed",
  cancelled: "legend.cancelled",
  no_show: "legend.noShow",
  interrupted: "legend.interrupted",
  expired: "legend.expired",
} as const;

const TYPE_MESSAGE_KEYS = {
  booking: "legend.types.booking",
  group_session: "legend.types.group_session",
  absence: "legend.types.absence",
  block: "legend.types.block",
  closure: "legend.types.closure",
  resource_block: "legend.types.resource_block",
  schedule_exception: "legend.types.schedule_exception",
  conflict: "legend.types.conflict",
  margin: "legend.types.margin",
} as const;

type StatusMessageKey =
  (typeof STATUS_MESSAGE_KEYS)[keyof typeof STATUS_MESSAGE_KEYS];
type TypeMessageKey = (typeof TYPE_MESSAGE_KEYS)[keyof typeof TYPE_MESSAGE_KEYS];

function statusMessageKey(status: string | undefined): StatusMessageKey | null {
  if (!status) return null;
  return STATUS_MESSAGE_KEYS[status as keyof typeof STATUS_MESSAGE_KEYS] ?? null;
}

function typeMessageKey(type: string | undefined): TypeMessageKey | null {
  if (!type) return null;
  return TYPE_MESSAGE_KEYS[type as keyof typeof TYPE_MESSAGE_KEYS] ?? null;
}

function normalizeRecordType(record: CalendarEventRecord): string {
  return record.type && record.type.trim().length > 0 ? record.type : "booking";
}

function isBookingRecord(record: CalendarEventRecord): boolean {
  return normalizeRecordType(record) === "booking";
}

function isKnownEventType(value: string): value is CalendarEventType {
  return (CALENDAR_EVENT_TYPES as readonly string[]).includes(value);
}

interface EventMappingContext {
  staffOptions: CalendarStaffOption[];
  resourceOptions: CalendarResourceOption[];
  serviceOptions: CalendarServiceOption[];
  timeline?: "staff" | "resources" | "";
}

function resolveRecordStaffId(
  record: CalendarEventRecord,
  staffOptions: CalendarStaffOption[],
): string | undefined {
  if (record.staffId) return record.staffId;
  const fullName = record.staffName?.trim();
  if (!fullName) return undefined;
  const match = staffOptions.find(
    (member) => `${member.firstName} ${member.lastName}`.trim() === fullName,
  );
  return match?.id;
}

function recordDisplayResource(
  record: CalendarEventRecord,
  context: EventMappingContext,
): string {
  if (context.timeline === "staff") {
    const staffId =
      record.resourceId ??
      resolveRecordStaffId(record, context.staffOptions) ??
      record.staffId;
    return staffId ? `staff:${staffId}` : "unassigned";
  }
  if (context.timeline === "resources") {
    const resourceId = record.resourceId ?? record.resourceIds?.[0];
    return resourceId ? `resource:${resourceId}` : "unassigned";
  }
  if (record.resourceId) return `resource:${record.resourceId}`;
  const fallbackResourceId = record.resourceIds?.[0];
  if (fallbackResourceId && !isBookingRecord(record)) {
    return `resource:${fallbackResourceId}`;
  }
  const staffId = resolveRecordStaffId(record, context.staffOptions);
  if (staffId) return `staff:${staffId}`;
  return "unassigned";
}

function recordToCalendarEvent(
  record: CalendarEventRecord,
  context: EventMappingContext,
  canManage: boolean,
): CalendarEvent {
  const type = normalizeRecordType(record);
  const conflict = Boolean(record.conflict) || type === "conflict";
  const statusColor = BOOKING_CALENDARS.find(
    (calendar) =>
      calendar.id === record.calendarId || calendar.id === record.status,
  )?.color;
  const typeColor = isKnownEventType(type)
    ? CALENDAR_EVENT_TYPE_COLORS[type]
    : undefined;
  const color = conflict
    ? CALENDAR_EVENT_TYPE_COLORS.conflict
    : (statusColor ?? typeColor ?? CALENDAR_EVENT_TYPE_COLORS.booking);
  const staffId = resolveRecordStaffId(record, context.staffOptions);
  const editable =
    canManage && isBookingRecord(record) && record.editable !== false;

  return {
    id: record.id,
    title: record.title,
    start: new Date(record.start),
    end: new Date(record.end),
    description: record.description,
    allDay: record.allDay,
    calendarId: conflict
      ? "conflict"
      : (record.calendarId ?? record.type ?? record.status ?? type),
    resourceId: recordDisplayResource(record, context),
    type,
    color,
    draggable: editable,
    resizable: editable && record.resizable !== false,
    reference: record.reference,
    customerName: record.customerName,
    serviceName: record.serviceName,
    staffName: record.staffName,
    status: record.status,
    staffId,
    rawResourceId: record.resourceId,
    capacity: record.capacity,
    conflict,
    bookingId: record.bookingId ?? (isBookingRecord(record) ? record.id : undefined),
    editable,
  };
}

function filterEventRecords(
  records: CalendarEventRecord[],
  staffId: string,
  filters: CalendarFiltersState,
  context: EventMappingContext,
): CalendarEventRecord[] {
  return records.filter((record) => {
    if (staffId) {
      const recordStaffId = resolveRecordStaffId(
        record,
        context.staffOptions,
      );
      if (recordStaffId && recordStaffId !== staffId) return false;
    }
    if (filters.resourceId) {
      const recordResourceIds =
        record.resourceIds ??
        (record.resourceId ? [record.resourceId] : []);
      if (!recordResourceIds.includes(filters.resourceId)) return false;
    }
    if (filters.serviceId) {
      if (record.serviceId) {
        if (record.serviceId !== filters.serviceId) return false;
      } else {
        const selectedService = context.serviceOptions.find(
          (service) => service.id === filters.serviceId,
        );
        if (!selectedService || record.serviceName !== selectedService.name) {
          return false;
        }
      }
    }
    if (filters.categoryId) {
      if (record.categoryId) {
        if (record.categoryId !== filters.categoryId) return false;
      } else {
        const service = context.serviceOptions.find(
          (item) =>
            (record.serviceId !== undefined && item.id === record.serviceId) ||
            (record.serviceId === undefined &&
              record.serviceName !== undefined &&
              item.name === record.serviceName),
        );
        if (!service || service.categoryId !== filters.categoryId) {
          return false;
        }
      }
    }
    if (filters.status && record.status !== filters.status) return false;
    if (filters.type && normalizeRecordType(record) !== filters.type) {
      return false;
    }
    if (
      filters.sessions === "0" &&
      normalizeRecordType(record) === "group_session"
    ) {
      return false;
    }
    return true;
  });
}

function readCapacity(
  value: unknown,
): { booked?: number; total?: number } | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return { total: value };
  }
  if (value && typeof value === "object") {
    const obj = value as Record<string, unknown>;
    const totalRaw =
      obj.capacity ?? obj.total ?? obj.max ?? obj.seats ?? obj.limit;
    const bookedRaw = obj.booked ?? obj.used ?? obj.enrolled ?? obj.taken;
    const asNumber = (input: unknown): number | undefined => {
      if (typeof input === "number" && Number.isFinite(input)) return input;
      if (typeof input === "string" && input.trim().length > 0) {
        const parsed = Number(input);
        if (Number.isFinite(parsed)) return parsed;
      }
      return undefined;
    };
    const total = asNumber(totalRaw);
    const booked = asNumber(bookedRaw);
    if (total !== undefined || booked !== undefined) return { booked, total };
  }
  return null;
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

/** Local wall-clock date used by CalendarKit for the toolbar/current period. */
function localDateKey(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function parseLocalDate(value: string): Date {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day, 12);
}

const zoneFormatterCache = new Map<string, Intl.DateTimeFormat>();

function zoneFormatter(timeZone: string): Intl.DateTimeFormat {
  const existing = zoneFormatterCache.get(timeZone);
  if (existing) return existing;
  const formatter = new Intl.DateTimeFormat("en-GB", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
  });
  zoneFormatterCache.set(timeZone, formatter);
  return formatter;
}

function zonedParts(date: Date, timeZone: string) {
  const parts = zoneFormatter(timeZone).formatToParts(date);
  const values: Record<string, string> = {};
  for (const part of parts) {
    if (part.type !== "literal") values[part.type] = part.value;
  }
  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day),
    hour: Number(values.hour),
    minute: Number(values.minute),
    second: Number(values.second),
  };
}

function dateKeyInTimeZone(date: Date, timeZone: string): string {
  const parts = zonedParts(date, timeZone);
  return `${parts.year}-${pad(parts.month)}-${pad(parts.day)}`;
}

function timeKeyInTimeZone(date: Date, timeZone: string): string {
  const parts = zonedParts(date, timeZone);
  return `${pad(parts.hour)}:${pad(parts.minute)}`;
}

/** Interprets a wall-clock date/time in `timeZone` and returns its instant. */
function zonedDateTimeToDate(
  dateKey: string,
  timeKey: string,
  timeZone: string,
): Date {
  const [year, month, day] = dateKey.split("-").map(Number);
  const [hour, minute] = timeKey.split(":").map(Number);
  const targetUtc = Date.UTC(year, month - 1, day, hour, minute, 0);
  let guess = targetUtc;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const parts = zonedParts(new Date(guess), timeZone);
    const representedAsUtc = Date.UTC(
      parts.year,
      parts.month - 1,
      parts.day,
      parts.hour,
      parts.minute,
      parts.second,
    );
    const difference = representedAsUtc - targetUtc;
    if (difference === 0) break;
    guess -= difference;
  }
  return new Date(guess);
}

function formatRecordRange(
  record: CalendarEventRecord,
  timeZone: string,
  localeTag: string,
): string {
  const start = new Date(record.start);
  const end = new Date(record.end);
  const dateFormatter = new Intl.DateTimeFormat(localeTag, {
    timeZone,
    weekday: "short",
    day: "numeric",
    month: "short",
  });
  if (record.allDay) return dateFormatter.format(start);
  const timeFormatter = new Intl.DateTimeFormat(localeTag, {
    timeZone,
    hour: "2-digit",
    minute: "2-digit",
  });
  return `${dateFormatter.format(start)} · ${timeFormatter.format(start)}–${timeFormatter.format(end)}`;
}

function parseLoadResult(
  raw: unknown,
):
  | { ok: true; events: CalendarEventRecord[] }
  | { ok: false; message?: string; code?: string } {
  if (Array.isArray(raw)) {
    return { ok: true, events: raw as CalendarEventRecord[] };
  }
  if (raw && typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    if (obj.ok === false || obj.success === false) {
      return {
        ok: false,
        message: typeof obj.message === "string" ? obj.message : undefined,
        code: typeof obj.code === "string" ? obj.code : undefined,
      };
    }
    if (Array.isArray(obj.events)) {
      return { ok: true, events: obj.events as CalendarEventRecord[] };
    }
    const payload = obj.payload;
    if (payload && typeof payload === "object") {
      const nested = (payload as Record<string, unknown>).events;
      if (Array.isArray(nested)) {
        return { ok: true, events: nested as CalendarEventRecord[] };
      }
    }
  }
  return { ok: false };
}

function parseMutationResult(raw: unknown): {
  ok: boolean;
  message?: string;
  code?: string;
  unavailable?: boolean;
  action?: string;
} {
  if (raw && typeof raw === "object") {
    const obj = raw as Record<string, unknown>;
    const unavailable = obj.unavailable === true;
    const code = typeof obj.code === "string" ? obj.code : undefined;
    if (obj.ok === false || obj.success === false || unavailable) {
      return {
        ok: false,
        unavailable,
        action: typeof obj.action === "string" ? obj.action : undefined,
        message: typeof obj.message === "string" ? obj.message : undefined,
        code,
      };
    }
    if (typeof obj.error === "string" && obj.error.length > 0) {
      return { ok: false, message: obj.error, code };
    }
    if (obj.ok === true && typeof obj.message === "string") {
      return { ok: true, message: obj.message };
    }
  }
  return { ok: true };
}

function CalendarEventContent({ event, variant }: EventContentProps) {
  const t = useTranslations("calendar");
  const type = typeof event.type === "string" && event.type ? event.type : "booking";
  const conflict = Boolean(event.conflict) || type === "conflict";
  const typeKey = typeMessageKey(type);
  const typeLabel = typeKey ? t(typeKey) : type;
  const capacity = readCapacity(event.capacity);
  const capacityText = capacity
    ? capacity.booked !== undefined && capacity.total !== undefined
      ? t("list.capacity", {
          booked: capacity.booked,
          capacity: capacity.total,
        })
      : capacity.total !== undefined
        ? t("list.capacityOnly", { capacity: capacity.total })
        : null
    : null;

  if (variant === "block") {
    return (
      <span className="flex min-w-0 flex-col gap-0.5">
        <span className="min-w-0 truncate">
          {event.title}
          {conflict ? ` · ${typeLabel}` : ""}
        </span>
        {capacityText ? (
          <span className="truncate text-[10px] font-medium opacity-90">
            {capacityText}
          </span>
        ) : null}
      </span>
    );
  }

  return (
    <span className="min-w-0 truncate">
      {event.title}
      {conflict ? ` · ${typeLabel}` : ""}
    </span>
  );
}

function CalendarEventEditorBridge({
  isOpen,
  onClose,
  event,
  initialDate,
  initialAllDay,
  onCreateRequest,
}: EventEditorProps & {
  onCreateRequest: (date: Date, allDay: boolean) => void;
}) {
  useEffect(() => {
    if (!isOpen) return;
    if (!event && initialDate) {
      onCreateRequest(initialDate, Boolean(initialAllDay));
    }
    onClose();
  }, [
    isOpen,
    event,
    initialDate,
    initialAllDay,
    onCreateRequest,
    onClose,
  ]);

  return null;
}

function CalendarFilterField({
  id,
  label,
  ariaLabel,
  value,
  onChange,
  options,
  allLabel,
}: {
  id: string;
  label: string;
  ariaLabel: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
  allLabel?: string;
}) {
  return (
    <label
      htmlFor={id}
      className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground"
    >
      <span>{label}</span>
      <select
        id={id}
        aria-label={ariaLabel}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="min-h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-base text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:ring-2 focus-visible:ring-ring sm:text-sm"
      >
        {allLabel ? <option value="">{allLabel}</option> : null}
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </label>
  );
}

interface PendingMove {
  id: string;
  start: Date;
  end: Date;
}

type MutationKind = "move" | "resize" | "staff" | "resource";

interface MutationTarget {
  staffId?: string;
  resourceId?: string;
}

export function BookingCalendar({
  initialView,
  initialDate,
  initialEvents,
  initialStaffId,
  initialFilters = {},
  staffOptions = [],
  resourceOptions = [],
  serviceOptions = [],
  categoryOptions = [],
  canFilterStaff,
  canManage = false,
  timezone,
  staffLabel,
  dayStartHour,
  dayEndHour,
  slotDuration,
  runCalendarAction,
}: BookingCalendarProps) {
  const t = useTranslations("calendar");
  const uiLocale = useLocale();
  const localeTag = uiLocale === "es" ? "es-ES" : "en-US";
  const dateLocale = uiLocale === "es" ? es : enUS;
  const router = useRouter();

  const localizeMessage = useCallback(
    (message?: string | null, code?: string): string | null => {
      const trimmed = message?.trim() ?? "";
      if (trimmed && !looksLikeUntranslatedZodMessage(trimmed)) {
        if (uiLocale === "en") {
          const translated = translateDomainMessage(uiLocale, trimmed);
          if (translated !== trimmed) return translated;
        } else {
          return trimmed;
        }
      }
      const codeKey = code
        ? ERROR_CODE_MESSAGE_KEYS[code as keyof typeof ERROR_CODE_MESSAGE_KEYS]
        : undefined;
      return codeKey ? t(codeKey) : null;
    },
    [t, uiLocale],
  );

  const [view, setView] = useState<CalendarViewWithResource>(initialView);
  const [currentDate, setCurrentDate] = useState<Date>(() =>
    parseLocalDate(initialDate),
  );
  const [staffId, setStaffId] = useState(initialStaffId);
  const [filters, setFilters] = useState<CalendarFiltersState>(() => {
    const next: CalendarFiltersState = {
      ...EMPTY_FILTERS,
      ...initialFilters,
    };
    if (next.timeline !== "staff" && next.timeline !== "resources") {
      next.timeline = "";
    }
    if (initialView === "resource" && !next.timeline) {
      next.timeline = "resources";
    }
    return next;
  });
  const [records, setRecords] =
    useState<CalendarEventRecord[]>(initialEvents);
  const [isLoading, setIsLoading] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mutationError, setMutationError] = useState<string | null>(null);
  const [mutationStatus, setMutationStatus] = useState<string | null>(null);
  const [detailRecord, setDetailRecord] =
    useState<CalendarEventRecord | null>(null);
  const [editingRecord, setEditingRecord] =
    useState<CalendarEventRecord | null>(null);
  const [editDate, setEditDate] = useState("");
  const [editTime, setEditTime] = useState("");
  const [editDuration, setEditDuration] = useState("30");
  const [editStaffId, setEditStaffId] = useState("");
  const [editResourceId, setEditResourceId] = useState("");
  const [editError, setEditError] = useState<string | null>(null);
  const [editPending, setEditPending] = useState(false);

  const requestRef = useRef(0);
  const recordsRef = useRef(records);
  const pendingMoveRef = useRef<PendingMove | null>(null);
  const mutationInFlightRef = useRef(false);
  const editDialogRef = useRef<HTMLDialogElement>(null);
  const editDateInputRef = useRef<HTMLInputElement>(null);
  const editReturnFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    recordsRef.current = records;
  }, [records]);

  const staffById = useMemo(
    () => new Map(staffOptions.map((member) => [member.id, member])),
    [staffOptions],
  );
  const resourceById = useMemo(
    () => new Map(resourceOptions.map((resource) => [resource.id, resource])),
    [resourceOptions],
  );
  const effectiveTimeline: "staff" | "resources" | "" =
    view === "resource"
      ? filters.timeline === "staff"
        ? "staff"
        : "resources"
      : "";
  const mappingContext = useMemo<EventMappingContext>(
    () => ({
      staffOptions,
      resourceOptions,
      serviceOptions,
      timeline: effectiveTimeline,
    }),
    [staffOptions, resourceOptions, serviceOptions, effectiveTimeline],
  );

  const visibleRecords = useMemo(
    () =>
      filterEventRecords(
        records,
        staffId,
        filters,
        mappingContext,
      ),
    [records, staffId, filters, mappingContext],
  );

  const sortedRecords = useMemo(
    () =>
      [...visibleRecords].sort(
        (left, right) =>
          new Date(left.start).getTime() - new Date(right.start).getTime(),
      ),
    [visibleRecords],
  );

  const calendarEvents = useMemo(
    () =>
      visibleRecords.map((record) =>
        recordToCalendarEvent(record, mappingContext, canManage),
      ),
    [visibleRecords, mappingContext, canManage],
  );

  const schedulerResources = useMemo<Resource[]>(() => {
    const staffRows: Resource[] = staffOptions.map((member) => ({
      id: `staff:${member.id}`,
      label: `${member.firstName} ${member.lastName}`.trim(),
      color: member.color,
    }));
    const resourceRows: Resource[] = resourceOptions.map((resource) => ({
      id: `resource:${resource.id}`,
      label: resource.name,
      color: resource.color,
    }));
    const rows: Resource[] =
      effectiveTimeline === "staff"
        ? [...staffRows]
        : effectiveTimeline === "resources"
          ? [...resourceRows]
          : [...staffRows, ...resourceRows];
    if (
      visibleRecords.some(
        (record) =>
          recordDisplayResource(record, mappingContext) === "unassigned",
      )
    ) {
      rows.push({ id: "unassigned", label: t("list.unassigned") });
    }
    return rows;
  }, [
    staffOptions,
    resourceOptions,
    visibleRecords,
    mappingContext,
    effectiveTimeline,
    t,
  ]);

  const statusLabel = useCallback(
    (status: string) => {
      const key = statusMessageKey(status);
      return key ? t(key) : status;
    },
    [t],
  );

  const eventTypeLabel = useCallback(
    (type: string) => {
      const key = typeMessageKey(type);
      return key ? t(key) : type;
    },
    [t],
  );

  const schedulerCalendars = useMemo(
    () => [
      ...BOOKING_CALENDARS.map((calendar) => ({
        id: calendar.id,
        label: statusLabel(calendar.id),
        color: calendar.color,
        active: true,
      })),
      ...CALENDAR_EVENT_TYPES.map((type) => ({
        id: type,
        label: eventTypeLabel(type),
        color: CALENDAR_EVENT_TYPE_COLORS[type],
        active: true,
      })),
    ],
    [statusLabel, eventTypeLabel],
  );

  const schedulerTranslations = useMemo(() => {
    if (uiLocale === "es") {
      return { ...calendarTranslations, idLabel: " " };
    }
    return { idLabel: " " };
  }, [uiLocale]);

  const viewLabel = useCallback(
    (value: CalendarViewWithResource) => {
      switch (value) {
        case "day":
          return t("views.day");
        case "week":
          return t("views.week");
        case "month":
          return t("views.month");
        case "agenda":
          return t("views.agenda");
        case "resource":
          return t("views.resource");
      }
    },
    [t],
  );

  const syncUrl = useCallback(
    (
      nextView: CalendarViewWithResource,
      dateKey: string,
      nextStaffId: string,
      nextFilters: CalendarFiltersState,
    ) => {
      if (typeof window === "undefined") return;
      const url = new URL(window.location.href);
      url.searchParams.set("view", nextView);
      url.searchParams.set("date", dateKey);
      const setOrDelete = (name: string, value: string) => {
        if (value) url.searchParams.set(name, value);
        else url.searchParams.delete(name);
      };
      setOrDelete("staffId", nextStaffId);
      setOrDelete("resourceId", nextFilters.resourceId);
      setOrDelete("serviceId", nextFilters.serviceId);
      setOrDelete("categoryId", nextFilters.categoryId);
      setOrDelete("status", nextFilters.status);
      setOrDelete("type", nextFilters.type);
      setOrDelete("sessions", nextFilters.sessions);
      setOrDelete("timeline", nextFilters.timeline);
      window.history.replaceState(
        null,
        "",
        `${url.pathname}?${url.searchParams.toString()}`,
      );
    },
    [],
  );

  const reloadEvents = useCallback(
    async (
      dateKey: string,
      nextView: CalendarViewWithResource,
      nextStaffId: string,
      nextFilters: CalendarFiltersState,
      options?: { fallback?: CalendarEventRecord[]; silent?: boolean },
    ) => {
      const requestId = ++requestRef.current;
      if (!options?.silent) setIsLoading(true);
      setLoadError(null);
      try {
        const filtersPayload: Record<string, unknown> = {};
        if (nextFilters.resourceId) {
          filtersPayload.resourceId = nextFilters.resourceId;
        }
        if (nextFilters.serviceId) {
          filtersPayload.serviceId = nextFilters.serviceId;
        }
        if (nextFilters.categoryId) {
          filtersPayload.categoryId = nextFilters.categoryId;
        }
        if (nextFilters.status) filtersPayload.status = nextFilters.status;
        if (
          nextFilters.type &&
          nextFilters.type !== "margin" &&
          isKnownEventType(nextFilters.type)
        ) {
          filtersPayload.type = nextFilters.type;
        }
        if (nextFilters.sessions === "0") {
          filtersPayload.includeSessions = false;
        }
        if (nextView === "resource") {
          filtersPayload.timeline =
            nextFilters.timeline === "staff" ? "staff" : "resources";
        }
        const payload: Record<string, unknown> = {
          date: dateKey,
          view: nextView,
        };
        if (nextStaffId) payload.staffId = nextStaffId;
        if (Object.keys(filtersPayload).length > 0) {
          payload.filters = filtersPayload;
        }

        const raw = await runCalendarAction("load", payload);
        if (requestId !== requestRef.current) return;
        const outcome = parseLoadResult(raw);
        if (!outcome.ok) {
          if (options?.fallback) setRecords(options.fallback);
          setLoadError(localizeMessage(outcome.message, outcome.code) ?? t("loadError"));
          return;
        }
        setRecords(outcome.events);
      } catch {
        if (requestId !== requestRef.current) return;
        if (options?.fallback) setRecords(options.fallback);
        setLoadError(t("loadError"));
      } finally {
        if (requestId === requestRef.current) setIsLoading(false);
      }
    },
    [localizeMessage, runCalendarAction, t],
  );

  const executeAction = useCallback(
    async (
      kind: MutationKind,
      record: CalendarEventRecord,
      start: Date,
      end: Date,
      target?: MutationTarget,
    ): Promise<{ ok: boolean; message?: string }> => {
      const bookingId =
        record.bookingId ??
        (isBookingRecord(record) ? record.id : undefined);
      if (!bookingId) {
        return { ok: false, message: t("edit.invalid") };
      }
      const durationMinutes = Math.max(
        1,
        Math.round((end.getTime() - start.getTime()) / 60000),
      );
      const parseOutcome = (
        raw: unknown,
        actionKind: MutationKind,
      ): { ok: boolean; message?: string } => {
        const parsed = parseMutationResult(raw);
        if (!parsed.ok) {
          if (parsed.unavailable) {
            return {
              ok: false,
              message: t("mutationUnavailable", {
                action: ACTION_MESSAGE_KEYS[actionKind]
                  ? t(ACTION_MESSAGE_KEYS[actionKind])
                  : actionKind,
              }),
            };
          }
          return {
            ok: false,
            message: localizeMessage(parsed.message, parsed.code) ?? t("mutationError"),
          };
        }
        return { ok: true };
      };
      try {
        if (kind === "move") {
          const payload: Record<string, unknown> = {
            bookingId,
            startsAt: start.toISOString(),
          };
          if (target?.staffId) payload.staffId = target.staffId;
          return parseOutcome(await runCalendarAction("move", payload), kind);
        }
        if (kind === "resize") {
          const payload: Record<string, unknown> = {
            bookingId,
            durationMinutes,
          };
          if (record.itemId) payload.itemId = record.itemId;
          return parseOutcome(await runCalendarAction("resize", payload), kind);
        }
        if (kind === "staff") {
          if (!target?.staffId) {
            return { ok: false, message: t("edit.invalid") };
          }
          return parseOutcome(
            await runCalendarAction("staff", {
              bookingId,
              staffId: target.staffId,
            }),
            kind,
          );
        }
        if (!target?.resourceId) {
          return { ok: false, message: t("edit.invalid") };
        }
        const originalStart = new Date(record.start).getTime();
        const originalEnd = new Date(record.end).getTime();
        if (
          start.getTime() !== originalStart ||
          end.getTime() !== originalEnd
        ) {
          const moved = parseOutcome(
            await runCalendarAction("move", {
              bookingId,
              startsAt: start.toISOString(),
            }),
            "move",
          );
          if (!moved.ok) return moved;
        }
        const resourcePayload: Record<string, unknown> = {
          bookingId,
          resourceId: target.resourceId,
        };
        if (record.itemId) resourcePayload.itemId = record.itemId;
        return parseOutcome(
          await runCalendarAction("resource", resourcePayload),
          kind,
        );
      } catch (error) {
        const rawMessage =
          error instanceof Error && error.message.length > 0
            ? error.message
            : null;
        const safeMessage =
          rawMessage && !/digest|server components/i.test(rawMessage)
            ? rawMessage
            : null;
        return {
          ok: false,
          message: localizeMessage(safeMessage) ?? t("mutationError"),
        };
      }
    },
    [localizeMessage, runCalendarAction, t],
  );

  const applyOptimistic = useCallback(
    (
      recordId: string,
      start: Date,
      end: Date,
      target?: MutationTarget,
    ) => {
      setRecords((current) =>
        current.map((record) => {
          if (record.id !== recordId) return record;
          const next: CalendarEventRecord = {
            ...record,
            start: start.toISOString(),
            end: end.toISOString(),
          };
          if (target?.staffId) {
            next.staffId = target.staffId;
            if (effectiveTimeline === "staff") {
              next.resourceId = target.staffId;
            }
            const member = staffById.get(target.staffId);
            if (member) {
              next.staffName = `${member.firstName} ${member.lastName}`.trim();
            }
          }
          if (target?.resourceId) {
            next.resourceId = target.resourceId;
            next.resourceIds = [target.resourceId];
          }
          return next;
        }),
      );
    },
    [effectiveTimeline, staffById],
  );

  const runMutation = useCallback(
    async (
      kind: MutationKind,
      record: CalendarEventRecord,
      start: Date,
      end: Date,
      target: MutationTarget | undefined,
      statusKey:
        | "drag.savingMove"
        | "drag.savingResize"
        | "drag.savingStaff"
        | "drag.savingResource",
    ) => {
      if (mutationInFlightRef.current) return;
      mutationInFlightRef.current = true;
      const previous = recordsRef.current;
      setMutationError(null);
      setMutationStatus(t(statusKey));
      applyOptimistic(record.id, start, end, target);

      const outcome = await executeAction(kind, record, start, end, target);
      const dateKey = localDateKey(currentDate);
      if (!outcome.ok) {
        setMutationStatus(null);
        setMutationError(outcome.message ?? t("mutationError"));
        await reloadEvents(dateKey, view, staffId, filters, {
          fallback: previous,
          silent: true,
        });
      } else {
        setMutationStatus(t("edit.saveSuccess"));
        await reloadEvents(dateKey, view, staffId, filters, { silent: true });
      }
      mutationInFlightRef.current = false;
    },
    [
      applyOptimistic,
      currentDate,
      executeAction,
      filters,
      reloadEvents,
      staffId,
      t,
      view,
    ],
  );

  const handleDropRecord = useCallback(
    async (
      record: CalendarEventRecord,
      start: Date,
      end: Date,
      targetDisplayResource: string | undefined,
    ) => {
      let kind: MutationKind = "move";
      let target: MutationTarget | undefined;
      const currentStaffId = resolveRecordStaffId(record, staffOptions);
      if (targetDisplayResource?.startsWith("staff:")) {
        const targetStaffId = targetDisplayResource.slice("staff:".length);
        if (targetStaffId && targetStaffId !== currentStaffId) {
          kind = "move";
          target = { staffId: targetStaffId };
        }
      } else if (targetDisplayResource?.startsWith("resource:")) {
        const targetResourceId = targetDisplayResource.slice(
          "resource:".length,
        );
        if (targetResourceId && targetResourceId !== (record.resourceId ?? "")) {
          kind = "resource";
          target = { resourceId: targetResourceId };
        }
      }

      const statusKey = target?.staffId
        ? "drag.savingStaff"
        : kind === "resource"
          ? "drag.savingResource"
          : "drag.savingMove";
      await runMutation(kind, record, start, end, target, statusKey);
    },
    [runMutation, staffOptions],
  );

  function handleViewChange(nextView: ViewType) {
    const normalized = asCalendarView(nextView);
    let nextFilters = filters;
    if (
      normalized === "resource" &&
      nextFilters.timeline !== "staff" &&
      nextFilters.timeline !== "resources"
    ) {
      nextFilters = {
        ...nextFilters,
        timeline: resourceOptions.length > 0 ? "resources" : "staff",
      };
      setFilters(nextFilters);
    }
    setView(normalized);
    setMutationError(null);
    const dateKey = localDateKey(currentDate);
    syncUrl(normalized, dateKey, staffId, nextFilters);
    void reloadEvents(dateKey, normalized, staffId, nextFilters);
  }

  function handleDateChange(nextDate: Date) {
    const dateKey = localDateKey(nextDate);
    setCurrentDate(nextDate);
    setMutationError(null);
    syncUrl(view, dateKey, staffId, filters);
    void reloadEvents(dateKey, view, staffId, filters);
  }

  function updateFilters(
    nextFilters: CalendarFiltersState,
    nextStaffId = staffId,
  ) {
    setFilters(nextFilters);
    setStaffId(nextStaffId);
    setMutationError(null);
    const dateKey = localDateKey(currentDate);
    syncUrl(view, dateKey, nextStaffId, nextFilters);
    void reloadEvents(dateKey, view, nextStaffId, nextFilters);
  }

  function handleStaffChange(nextStaffId: string) {
    updateFilters(filters, nextStaffId);
  }

  function handleFilterChange(patch: Partial<CalendarFiltersState>) {
    updateFilters({ ...filters, ...patch });
  }

  function clearFilters() {
    updateFilters({
      ...EMPTY_FILTERS,
      timeline:
        view === "resource"
          ? filters.timeline === "staff"
            ? "staff"
            : "resources"
          : "",
    });
  }

  function handleEventClick(event: CalendarEvent) {
    const record = recordsRef.current.find((item) => item.id === event.id);
    if (!record) return;
    if (isBookingRecord(record)) {
      const bookingId = record.bookingId ?? record.id;
      setDetailRecord(null);
      router.push(`/dashboard/bookings/${encodeURIComponent(bookingId)}`);
    } else {
      setDetailRecord(record);
    }
  }

  function handleEventDrop(event: CalendarEvent, start: Date, end: Date) {
    if (!canManage) return;
    const record = recordsRef.current.find((item) => item.id === event.id);
    if (!record || !isBookingRecord(record) || record.editable === false) {
      return;
    }
    pendingMoveRef.current = { id: event.id, start, end };
  }

  function handleEventsChange(nextEvents: CalendarEvent[]) {
    const pending = pendingMoveRef.current;
    if (!pending) return;
    pendingMoveRef.current = null;
    const record = recordsRef.current.find(
      (item) => item.id === pending.id,
    );
    if (!record) return;
    const updated = nextEvents.find((item) => item.id === pending.id);
    void handleDropRecord(
      record,
      pending.start,
      pending.end,
      updated?.resourceId,
    );
  }

  function handleEventResize(event: CalendarEvent, start: Date, end: Date) {
    pendingMoveRef.current = null;
    if (!canManage) return;
    const record = recordsRef.current.find((item) => item.id === event.id);
    if (
      !record ||
      !isBookingRecord(record) ||
      record.editable === false ||
      record.resizable === false
    ) {
      return;
    }
    if (end.getTime() <= start.getTime()) return;
    void runMutation(
      "resize",
      record,
      start,
      end,
      undefined,
      "drag.savingResize",
    );
  }

  const handleCreateRequest = useCallback(
    (wallDate: Date, allDay: boolean) => {
      if (!canManage || typeof window === "undefined") return;
      const dateKey = localDateKey(wallDate);
      const timeKey = allDay
        ? ""
        : `${pad(wallDate.getHours())}:${pad(wallDate.getMinutes())}`;
      const url = new URL(window.location.href);
      url.searchParams.set("new", "1");
      url.searchParams.set("date", dateKey);
      if (timeKey) url.searchParams.set("time", timeKey);
      else url.searchParams.delete("time");
      if (staffId) url.searchParams.set("staffId", staffId);
      else url.searchParams.delete("staffId");
      url.searchParams.delete("created");
      url.searchParams.delete("error");
      router.replace(`${url.pathname}?${url.searchParams.toString()}`, {
        scroll: false,
      });
    },
    [canManage, router, staffId],
  );

  const schedulerComponents = useMemo(
    () => ({
      EventContent: CalendarEventContent,
      EventEditor: (props: EventEditorProps) => (
        <CalendarEventEditorBridge
          {...props}
          onCreateRequest={handleCreateRequest}
        />
      ),
    }),
    [handleCreateRequest],
  );

  function openEditDialog(record: CalendarEventRecord) {
    editReturnFocusRef.current =
      typeof document !== "undefined" &&
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    const start = new Date(record.start);
    const end = new Date(record.end);
    setEditDate(dateKeyInTimeZone(start, timezone));
    setEditTime(timeKeyInTimeZone(start, timezone));
    setEditDuration(
      String(
        Math.max(
          1,
          Math.round((end.getTime() - start.getTime()) / 60000),
        ),
      ),
    );
    setEditStaffId(resolveRecordStaffId(record, staffOptions) ?? "");
    setEditResourceId(record.resourceId ?? "");
    setEditError(null);
    setEditPending(false);
    setEditingRecord(record);
  }

  function closeEditDialog() {
    if (editPending) return;
    setEditingRecord(null);
    restoreEditFocus();
  }

  useEffect(() => {
    const dialog = editDialogRef.current;
    if (!dialog) return;
    let frame: number | null = null;
    if (editingRecord) {
      if (!dialog.open) {
        dialog.showModal();
        frame = window.requestAnimationFrame(() => {
          editDateInputRef.current?.focus();
        });
      }
    } else if (dialog.open) {
      dialog.close();
    }
    return () => {
      if (frame !== null) window.cancelAnimationFrame(frame);
    };
  }, [editingRecord]);

  function restoreEditFocus() {
    const target = editReturnFocusRef.current;
    editReturnFocusRef.current = null;
    if (target && target.isConnected) {
      window.requestAnimationFrame(() => target.focus());
    }
  }

  async function handleEditSubmit(
    event: React.FormEvent<HTMLFormElement>,
  ) {
    event.preventDefault();
    if (!editingRecord || editPending || !canManage) return;
    const record = editingRecord;
    const bookingId =
      record.bookingId ?? (isBookingRecord(record) ? record.id : undefined);
    if (!bookingId) {
      setEditError(t("edit.invalid"));
      return;
    }
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(editDate) ||
      !/^([01]\d|2[0-3]):[0-5]\d$/.test(editTime)
    ) {
      setEditError(t("edit.invalid"));
      return;
    }
    const durationMinutes = Number.parseInt(editDuration, 10);
    if (!Number.isFinite(durationMinutes) || durationMinutes < 1) {
      setEditError(t("edit.invalid"));
      return;
    }
    let newStart: Date;
    try {
      newStart = zonedDateTimeToDate(editDate, editTime, timezone);
      if (Number.isNaN(newStart.getTime())) throw new Error("invalid");
    } catch {
      setEditError(t("edit.invalid"));
      return;
    }
    const newEnd = new Date(newStart.getTime() + durationMinutes * 60000);
    const originalStart = new Date(record.start);
    const originalEnd = new Date(record.end);
    const originalDuration = Math.round(
      (originalEnd.getTime() - originalStart.getTime()) / 60000,
    );
    const startChanged = newStart.getTime() !== originalStart.getTime();
    const durationChanged = durationMinutes !== originalDuration;
    const currentStaffId = resolveRecordStaffId(record, staffOptions) ?? "";
    const staffChanged =
      editStaffId.length > 0 && editStaffId !== currentStaffId;
    const currentResourceId = record.resourceId ?? "";
    const resourceChanged =
      editResourceId.length > 0 && editResourceId !== currentResourceId;

    if (!startChanged && !durationChanged && !staffChanged && !resourceChanged) {
      closeEditDialog();
      return;
    }

    setEditPending(true);
    setEditError(null);
    setMutationError(null);
    setMutationStatus(t("edit.saving"));
    const previous = recordsRef.current;

    // Order matters: staff/move/resource re-quote the booking using catalog
    // durations, so the explicit duration override (resize) must run last.
    const steps: Array<{
      kind: MutationKind;
      target?: MutationTarget;
    }> = [];
    if (staffChanged) {
      steps.push({ kind: "staff", target: { staffId: editStaffId } });
    }
    if (resourceChanged) {
      steps.push({
        kind: "resource",
        target: { resourceId: editResourceId },
      });
    } else if (startChanged) {
      steps.push({ kind: "move" });
    }
    if (durationChanged) steps.push({ kind: "resize" });

    let failure: string | null = null;
    for (const step of steps) {
      const outcome = await executeAction(
        step.kind,
        record,
        newStart,
        newEnd,
        step.target,
      );
      if (!outcome.ok) {
        failure = outcome.message ?? t("mutationError");
        break;
      }
    }

    const dateKey = localDateKey(currentDate);
    if (failure) {
      setEditError(failure);
      setMutationStatus(null);
      await reloadEvents(dateKey, view, staffId, filters, {
        fallback: previous,
        silent: true,
      });
      setEditPending(false);
      return;
    }

    setMutationStatus(t("edit.saveSuccess"));
    setEditingRecord(null);
    await reloadEvents(dateKey, view, staffId, filters, { silent: true });
    setEditPending(false);
  }

  const editStaffOptions = useMemo(() => {
    const list = [...staffOptions];
    if (editingRecord) {
      const current = resolveRecordStaffId(editingRecord, staffOptions);
      if (current && !list.some((member) => member.id === current)) {
        const fullName = editingRecord.staffName?.trim();
        const [firstName, ...rest] = (fullName ?? current).split(" ");
        list.push({
          id: current,
          firstName: firstName || current,
          lastName: rest.join(" "),
          color: "#64748b",
        });
      }
    }
    return list;
  }, [editingRecord, staffOptions]);

  const editResourceOptions = useMemo(() => {
    const list = [...resourceOptions];
    if (
      editingRecord?.resourceId &&
      !list.some((resource) => resource.id === editingRecord.resourceId)
    ) {
      list.push({
        id: editingRecord.resourceId,
        name: editingRecord.resourceId,
      });
    }
    return list;
  }, [editingRecord, resourceOptions]);

  const capacityTextFor = (record: CalendarEventRecord): string | null => {
    const capacity = readCapacity(record.capacity);
    if (!capacity) return null;
    if (capacity.booked !== undefined && capacity.total !== undefined) {
      return t("list.capacity", {
        booked: capacity.booked,
        capacity: capacity.total,
      });
    }
    if (capacity.total !== undefined) {
      return t("list.capacityOnly", { capacity: capacity.total });
    }
    return null;
  };

  return (
    <div className="flex min-w-0 max-w-full flex-col gap-3">
      <div className="flex min-w-0 flex-col gap-3">
        <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
          <p
            role="status"
            aria-live="polite"
            className="min-h-5 min-w-0 text-sm text-muted-foreground"
            data-calendar-status
          >
            {isLoading ? t("loadingBookings") : (mutationStatus ?? "")}
          </p>
          <div
            role="group"
            aria-label={t("views.aria")}
            className="flex min-w-0 max-w-full flex-wrap gap-1"
          >
            {CALENDAR_VIEWS.map((item) => (
              <button
                key={item}
                type="button"
                aria-pressed={view === item}
                aria-controls="calendar-region"
                onClick={() => handleViewChange(item)}
                data-calendar-view={item}
                className={`inline-flex min-h-11 min-w-0 items-center justify-center rounded-md border px-2.5 text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-ring ${
                  view === item
                    ? "border-primary bg-primary text-primary-foreground"
                    : "border-input bg-background text-foreground hover:bg-accent hover:text-accent-foreground"
                }`}
              >
                {viewLabel(item)}
              </button>
            ))}
          </div>
        </div>

        <fieldset
          className="m-0 grid min-w-0 grid-cols-1 gap-3 border-0 p-0 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-7"
          data-calendar-filters
        >
          <legend className="sr-only">{t("filters.legend")}</legend>
          {canFilterStaff ? (
            <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-muted-foreground">
              <span>{t("filterBy", { label: staffLabel.toLowerCase() })}</span>
              <select
                aria-label={t("filterBy", {
                  label: staffLabel.toLowerCase(),
                })}
                value={staffId}
                onChange={(event) => handleStaffChange(event.target.value)}
                className="min-h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-base text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:ring-2 focus-visible:ring-ring sm:text-sm"
              >
                <option value="">{t("all")}</option>
                {staffOptions.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.firstName} {member.lastName}
                  </option>
                ))}
              </select>
            </label>
          ) : null}

          <CalendarFilterField
            id="calendar-filter-resource"
            label={t("filters.resource")}
            ariaLabel={t("filters.filterLabel", {
              label: t("filters.resource"),
            })}
            value={filters.resourceId}
            onChange={(value) => handleFilterChange({ resourceId: value })}
            options={resourceOptions.map((resource) => ({
              value: resource.id,
              label: resource.name,
            }))}
            allLabel={t("filters.allResources")}
          />
          <CalendarFilterField
            id="calendar-filter-service"
            label={t("filters.service")}
            ariaLabel={t("filters.filterLabel", {
              label: t("filters.service"),
            })}
            value={filters.serviceId}
            onChange={(value) => handleFilterChange({ serviceId: value })}
            options={serviceOptions.map((service) => ({
              value: service.id,
              label: service.name,
            }))}
            allLabel={t("filters.allServices")}
          />
          <CalendarFilterField
            id="calendar-filter-category"
            label={t("filters.category")}
            ariaLabel={t("filters.filterLabel", {
              label: t("filters.category"),
            })}
            value={filters.categoryId}
            onChange={(value) => handleFilterChange({ categoryId: value })}
            options={categoryOptions.map((category) => ({
              value: category.id,
              label: category.name,
            }))}
            allLabel={t("filters.allCategories")}
          />
          <CalendarFilterField
            id="calendar-filter-status"
            label={t("filters.status")}
            ariaLabel={t("filters.filterLabel", {
              label: t("filters.status"),
            })}
            value={filters.status}
            onChange={(value) => handleFilterChange({ status: value })}
            options={STATUS_ITEMS.map((status) => ({
              value: status,
              label: statusLabel(status),
            }))}
            allLabel={t("filters.allStatuses")}
          />
          <CalendarFilterField
            id="calendar-filter-type"
            label={t("filters.type")}
            ariaLabel={t("filters.filterLabel", {
              label: t("filters.type"),
            })}
            value={filters.type}
            onChange={(value) => handleFilterChange({ type: value })}
            options={FILTERABLE_EVENT_TYPES.map((type) => ({
              value: type,
              label: eventTypeLabel(type),
            }))}
            allLabel={t("filters.allTypes")}
          />
          <CalendarFilterField
            id="calendar-filter-sessions"
            label={t("filters.sessions")}
            ariaLabel={t("filters.filterLabel", {
              label: t("filters.sessions"),
            })}
            value={filters.sessions}
            onChange={(value) => handleFilterChange({ sessions: value })}
            options={[{ value: "0", label: t("filters.sessionsHide") }]}
            allLabel={t("filters.sessionsAll")}
          />
          {view === "resource" ? (
            <CalendarFilterField
              id="calendar-filter-timeline"
              label={t("filters.timeline")}
              ariaLabel={t("filters.filterLabel", {
                label: t("filters.timeline"),
              })}
              value={effectiveTimeline === "staff" ? "staff" : "resources"}
              onChange={(value) => handleFilterChange({ timeline: value })}
              options={[
                { value: "staff", label: t("filters.timelineStaff") },
                {
                  value: "resources",
                  label: t("filters.timelineResources"),
                },
              ]}
            />
          ) : null}
          <div className="flex min-w-0 items-end">
            <button
              type="button"
              onClick={clearFilters}
              className="inline-flex min-h-11 w-full items-center justify-center rounded-md border border-input bg-background px-3 text-sm font-medium text-foreground hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
            >
              {t("filters.clear")}
            </button>
          </div>
        </fieldset>
      </div>

      {loadError ? (
        <p
          role="alert"
          data-calendar-load-error
          className="rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-foreground"
        >
          {loadError}
        </p>
      ) : null}

      {mutationError ? (
        <p
          role="alert"
          data-calendar-error
          className="rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-foreground"
        >
          {mutationError}
        </p>
      ) : null}

      {detailRecord ? (
        <div
          role="status"
          aria-live="polite"
          data-calendar-detail
          className="flex min-w-0 flex-wrap items-start justify-between gap-2 rounded-md border border-input bg-muted/30 px-3 py-2 text-sm"
        >
          <div className="min-w-0">
            <p className="break-words font-medium">
              {t("list.nonBookingDetail", { title: detailRecord.title })}
            </p>
            <p className="text-xs text-muted-foreground">
              {eventTypeLabel(normalizeRecordType(detailRecord))} ·{" "}
              {formatRecordRange(detailRecord, timezone, localeTag)}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setDetailRecord(null)}
            className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-md border border-input px-3 text-sm font-medium hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring"
          >
            {t("edit.close")}
          </button>
        </div>
      ) : null}

      <div
        data-calendar-shell
        id="calendar-region"
        role="region"
        aria-label={t("regionAria")}
        aria-busy={isLoading}
        className="h-[calc(100dvh-13rem)] min-h-[32rem] max-h-[52rem] w-full min-w-0 overflow-hidden rounded-xl border bg-background"
      >
        <Scheduler
          events={calendarEvents}
          view={view}
          onViewChange={handleViewChange}
          onEventsChange={handleEventsChange}
          date={currentDate}
          onDateChange={handleDateChange}
          onEventClick={handleEventClick}
          onEventDrop={handleEventDrop}
          onEventResize={handleEventResize}
          timezone={timezone}
          locale={dateLocale}
          language="en"
          translations={schedulerTranslations}
          calendars={schedulerCalendars}
          resources={schedulerResources}
          components={schedulerComponents}
          readOnly={!canManage}
          layout="focus"
          hideViewSwitcher
          dayStartHour={dayStartHour}
          dayEndHour={dayEndHour}
          slotDuration={slotDuration}
          injectStyles={false}
          isLoading={isLoading}
          className="h-full w-full"
        />
      </div>

      <section
        aria-labelledby="calendar-event-list-title"
        aria-describedby="calendar-event-list-description"
        data-calendar-event-list
        className="min-w-0 rounded-xl border bg-background p-4"
      >
        <div className="flex min-w-0 flex-wrap items-baseline justify-between gap-2">
          <h2
            id="calendar-event-list-title"
            className="text-base font-semibold"
          >
            {t("list.title")}
          </h2>
          <p
            id="calendar-event-list-description"
            className="min-w-0 text-xs text-muted-foreground"
          >
            {t("list.description")}
          </p>
        </div>
        {sortedRecords.length === 0 ? (
          <p className="mt-3 text-sm text-muted-foreground">
            {t("list.empty")}
          </p>
        ) : (
          <ul className="mt-3 flex min-w-0 flex-col gap-2">
            {sortedRecords.map((record) => {
              const type = normalizeRecordType(record);
              const conflict =
                Boolean(record.conflict) || type === "conflict";
              const booking = isBookingRecord(record);
              const recordStaffId = resolveRecordStaffId(record, staffOptions);
              const staffMember = recordStaffId
                ? staffById.get(recordStaffId)
                : undefined;
              const staffName = staffMember
                ? `${staffMember.firstName} ${staffMember.lastName}`.trim()
                : record.staffName;
              const recordResourceIds =
                record.resourceIds ??
                (record.resourceId ? [record.resourceId] : []);
              const resourceName =
                record.resourceName ??
                (recordResourceIds.length > 0
                  ? (resourceById.get(recordResourceIds[0]!)?.name ??
                    recordResourceIds[0])
                  : undefined);
              const capacityText = capacityTextFor(record);
              const statusKey = statusMessageKey(record.status);

              return (
                <li
                  key={record.id}
                  data-calendar-event-id={record.id}
                  data-calendar-event-type={type}
                  data-calendar-event-conflict={conflict ? "true" : undefined}
                  className="flex min-w-0 flex-col gap-2 rounded-lg border p-3 sm:flex-row sm:items-start sm:justify-between"
                >
                  <div className="min-w-0 flex-1">
                    <p className="break-words text-sm font-medium">
                      {record.title}
                    </p>
                    <p className="mt-0.5 break-words text-xs text-muted-foreground">
                      {formatRecordRange(record, timezone, localeTag)} ·{" "}
                      {eventTypeLabel(type)}
                      {statusKey ? ` · ${t(statusKey)}` : ""}
                      {staffName ? ` · ${t("list.staff")}: ${staffName}` : ""}
                      {resourceName
                        ? ` · ${t("list.resource")}: ${resourceName}`
                        : ""}
                    </p>
                    {capacityText ? (
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        {capacityText}
                      </p>
                    ) : null}
                    {conflict ? (
                      <p className="mt-0.5 text-xs font-medium text-destructive">
                        {t("list.conflict")}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex min-w-0 shrink-0 flex-wrap gap-2">
                    {booking ? (
                      <>
                        <Link
                          href={`/dashboard/bookings/${encodeURIComponent(record.bookingId ?? record.id)}`}
                          className="inline-flex min-h-11 items-center justify-center rounded-md border border-input px-3 text-sm font-medium hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring"
                        >
                          {t("list.openBooking", {
                            reference: record.reference ?? record.id,
                          })}
                        </Link>
                        {canManage && record.editable !== false ? (
                          <button
                            type="button"
                            data-calendar-manage
                            aria-label={t("list.manageAria", {
                              title: record.title,
                            })}
                            onClick={() => openEditDialog(record)}
                            className="inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-3 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            {t("list.manage")}
                          </button>
                        ) : null}
                      </>
                    ) : (
                      <button
                        type="button"
                        data-calendar-detail-trigger
                        onClick={() => setDetailRecord(record)}
                        className="inline-flex min-h-11 items-center justify-center rounded-md border border-input px-3 text-sm font-medium hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        {t("list.viewDetail")}
                      </button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {editingRecord ? (
      <dialog
        ref={editDialogRef}
        data-calendar-edit-dialog
        aria-labelledby="calendar-edit-title"
        aria-describedby="calendar-edit-description"
        onClose={() => {
          if (!editPending) setEditingRecord(null);
          restoreEditFocus();
        }}
        onCancel={(event) => {
          if (editPending) event.preventDefault();
        }}
        onClick={(event) => {
          if (
            event.target === event.currentTarget &&
            !editPending
          ) {
            setEditingRecord(null);
          }
        }}
        className="m-auto max-h-[90dvh] w-[min(94vw,34rem)] overflow-y-auto rounded-xl border bg-background p-0 text-foreground shadow-2xl backdrop:bg-black/60"
      >
        <form
          onSubmit={handleEditSubmit}
          aria-describedby={editError ? "calendar-edit-error" : undefined}
          aria-busy={editPending}
          className="flex min-w-0 flex-col gap-4 p-5"
        >
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2
                id="calendar-edit-title"
                className="text-lg font-semibold"
              >
                {t("edit.title")}
              </h2>
              <p id="calendar-edit-description" className="text-sm text-muted-foreground">
                {t("edit.description")}
              </p>
            </div>
            <button
              type="button"
              onClick={closeEditDialog}
              disabled={editPending}
              className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-md border border-input px-3 text-sm font-medium hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
            >
              {t("edit.close")}
            </button>
          </div>

          <div className="grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2">
            <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
              <span>{t("edit.date")}</span>
              <input
                ref={editDateInputRef}
                type="date"
                required
                value={editDate}
                onChange={(event) => setEditDate(event.target.value)}
                className="min-h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-base text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:ring-2 focus-visible:ring-ring sm:text-sm"
              />
            </label>
            <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
              <span>{t("edit.time")}</span>
              <input
                type="time"
                required
                value={editTime}
                onChange={(event) => setEditTime(event.target.value)}
                className="min-h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-base text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:ring-2 focus-visible:ring-ring sm:text-sm"
              />
            </label>
            <label className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
              <span>{t("edit.duration")}</span>
              <input
                type="number"
                min={5}
                step={5}
                required
                value={editDuration}
                onChange={(event) => setEditDuration(event.target.value)}
                className="min-h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-base text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:ring-2 focus-visible:ring-ring sm:text-sm"
              />
            </label>
            <div className="flex min-w-0 flex-col gap-1.5 text-sm font-medium">
              <label htmlFor="calendar-edit-staff">{t("edit.staff")}</label>
              <select
                id="calendar-edit-staff"
                value={editStaffId}
                onChange={(event) => setEditStaffId(event.target.value)}
                className="min-h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-base text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:ring-2 focus-visible:ring-ring sm:text-sm"
              >
                <option value="">{t("edit.keepStaff")}</option>
                {editStaffOptions.map((member) => (
                  <option key={member.id} value={member.id}>
                    {member.firstName} {member.lastName}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex min-w-0 flex-col gap-1.5 text-sm font-medium sm:col-span-2">
              <label htmlFor="calendar-edit-resource">{t("edit.resource")}</label>
              <select
                id="calendar-edit-resource"
                value={editResourceId}
                onChange={(event) => setEditResourceId(event.target.value)}
                className="min-h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-base text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:ring-2 focus-visible:ring-ring sm:text-sm"
              >
                <option value="">{t("edit.keepResource")}</option>
                {editResourceOptions.map((resource) => (
                  <option key={resource.id} value={resource.id}>
                    {resource.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          {editError ? (
            <p
              id="calendar-edit-error"
              role="alert"
              data-calendar-edit-error
              className="rounded-md border border-destructive/50 bg-destructive/10 px-3 py-2 text-sm text-foreground"
            >
              {editError}
            </p>
          ) : null}

          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              onClick={closeEditDialog}
              disabled={editPending}
              className="inline-flex min-h-11 items-center justify-center rounded-md border border-input px-4 text-sm font-medium hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
            >
              {t("edit.cancel")}
            </button>
            <button
              type="submit"
              disabled={editPending}
              className="inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
            >
              {editPending ? t("edit.saving") : t("edit.save")}
            </button>
          </div>
        </form>
      </dialog>
      ) : null}
    </div>
  );
}

function asCalendarView(view: ViewType): CalendarViewWithResource {
  return CALENDAR_VIEWS.includes(view as CalendarViewWithResource)
    ? (view as CalendarViewWithResource)
    : "day";
}
