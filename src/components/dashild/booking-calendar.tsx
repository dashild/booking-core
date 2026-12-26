"use client";

import { useCallback, useRef, useState } from "react";
import { useRouter } from "next/navigation";

import {
  Scheduler,
  type CalendarEvent,
  type ViewType,
} from "calendarkit-pro";
import { useLocale, useTranslations } from "next-intl";
import { enUS, es } from "date-fns/locale";

import { loadCalendarBookings } from "../../dashild/actions/calendar";
import { BOOKING_CALENDARS } from "../../domain/calendar-events";
import type { CalendarEventDto, CalendarStaffOption } from "../../domain/calendar-events";
import type { CalendarView } from "../../domain/calendar";
import { calendarTranslations } from "./calendar-i18n";

export interface BookingCalendarProps {
  initialView: CalendarView;
  initialDate: string;
  initialEvents: CalendarEventDto[];
  initialStaffId: string;
  staffOptions: CalendarStaffOption[];
  canFilterStaff: boolean;
  timezone: string;
  staffLabel: string;
}

const CALENDAR_VIEWS: readonly CalendarView[] = [
  "day",
  "week",
  "month",
  "agenda",
];

function asCalendarView(view: ViewType): CalendarView {
  return CALENDAR_VIEWS.includes(view as CalendarView)
    ? (view as CalendarView)
    : "day";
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

function toCalendarEvent(event: CalendarEventDto): CalendarEvent {
  return {
    id: event.id,
    title: event.title,
    start: new Date(event.start),
    end: new Date(event.end),
    description: event.description,
    calendarId: event.calendarId,
    reference: event.reference,
    customerName: event.customerName,
    serviceName: event.serviceName,
    staffName: event.staffName,
    status: event.status,
  };
}

export function BookingCalendar({
  initialView,
  initialDate,
  initialEvents,
  initialStaffId,
  staffOptions,
  canFilterStaff,
  timezone,
  staffLabel,
}: BookingCalendarProps) {
  const t = useTranslations("calendar");
  const uiLocale = useLocale();
  const dateLocale = uiLocale === "es" ? es : enUS;
  const router = useRouter();
  const [view, setView] = useState<CalendarView>(initialView);
  const [currentDate, setCurrentDate] = useState<Date>(() =>
    parseLocalDate(initialDate),
  );
  const [events, setEvents] = useState<CalendarEvent[]>(() =>
    initialEvents.map(toCalendarEvent),
  );
  const [selectedStaffId, setSelectedStaffId] =
    useState<string>(initialStaffId);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const requestRef = useRef(0);

  const replaceQuery = useCallback(
    (nextView: CalendarView, dateKey: string, staffId: string) => {
      if (typeof window === "undefined") return;
      const url = new URL(window.location.href);
      url.searchParams.set("view", nextView);
      url.searchParams.set("date", dateKey);
      if (staffId) url.searchParams.set("staffId", staffId);
      else url.searchParams.delete("staffId");
      window.history.replaceState(
        null,
        "",
        `${url.pathname}?${url.searchParams.toString()}`,
      );
    },
    [],
  );

  const loadEvents = useCallback(async (dateKey: string, staffId: string) => {
    const requestId = ++requestRef.current;
    setIsLoading(true);
    setError(null);
    try {
      const result = await loadCalendarBookings({
        date: dateKey,
        staffId: staffId || undefined,
      });
      if (requestId !== requestRef.current) return;
      if (!result.ok) {
        setError(result.message);
        return;
      }
      setEvents(result.events.map(toCalendarEvent));
    } catch {
      if (requestId !== requestRef.current) return;
      setError(t("loadError"));
    } finally {
      if (requestId === requestRef.current) setIsLoading(false);
    }
  }, [t]);

  function handleViewChange(nextView: ViewType) {
    const normalized = asCalendarView(nextView);
    setView(normalized);
    replaceQuery(normalized, localDateKey(currentDate), selectedStaffId);
  }

  function handleDateChange(nextDate: Date) {
    const dateKey = localDateKey(nextDate);
    setCurrentDate(nextDate);
    replaceQuery(view, dateKey, selectedStaffId);
    void loadEvents(dateKey, selectedStaffId);
  }

  function handleStaffChange(nextStaffId: string) {
    setSelectedStaffId(nextStaffId);
    const dateKey = localDateKey(currentDate);
    replaceQuery(view, dateKey, nextStaffId);
    void loadEvents(dateKey, nextStaffId);
  }

  function handleEventClick(event: CalendarEvent) {
    router.push(`/dashboard/bookings/${encodeURIComponent(event.id)}`);
  }

  return (
    <div className="flex min-w-0 max-w-full flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p
          role="status"
          aria-live="polite"
          className="text-sm text-muted-foreground"
        >
          {isLoading ? t("loadingBookings") : ""}
        </p>
        {canFilterStaff ? (
          <label className="flex min-w-44 flex-col gap-1 text-xs font-medium text-muted-foreground">
            {t("filterBy", { label: staffLabel.toLowerCase() })}
            <select
              aria-label={t("filterAria", { label: staffLabel.toLowerCase() })}
              value={selectedStaffId}
              onChange={(event) => handleStaffChange(event.target.value)}
              className="min-h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring sm:min-h-9 sm:text-sm"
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
      </div>

      {error ? (
        <p
          role="alert"
          className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}

      <div className="h-[calc(100dvh-13rem)] min-h-[32rem] max-h-[52rem] w-full min-w-0 overflow-hidden rounded-xl border bg-background">
        <Scheduler
          events={events}
          view={view}
          onViewChange={handleViewChange}
          date={currentDate}
          onDateChange={handleDateChange}
          onEventClick={handleEventClick}
          timezone={timezone}
          locale={dateLocale}
          language="en"
          translations={uiLocale === "es" ? calendarTranslations : undefined}
          calendars={BOOKING_CALENDARS}
          readOnly
          layout="focus"
          injectStyles={false}
          isLoading={isLoading}
          className="h-full w-full"
        />
      </div>
    </div>
  );
}
