import { defineWidget } from "@dashild/core";

import { currentUserCan } from "../../domain/rbac";
import { dashboardMessage, dashboardText } from "./dashboard-messages";
import { loadDashboardMetrics } from "./metrics-context";

function formatPercent(rate: number | null, formatLocale: string): string {
  if (rate === null) return "—";
  return new Intl.NumberFormat(formatLocale, {
    style: "percent",
    maximumFractionDigits: 1,
  }).format(rate);
}

function formatNumber(value: number, formatLocale: string): string {
  return new Intl.NumberFormat(formatLocale).format(value);
}

function formatDayLabel(
  date: string,
  formatLocale: string,
): string {
  return new Intl.DateTimeFormat(formatLocale, {
    day: "2-digit",
    month: "short",
    timeZone: "UTC",
  }).format(new Date(`${date}T12:00:00.000Z`));
}

function canViewMetrics(user: unknown): boolean {
  return (
    currentUserCan(user, "booking.view") ||
    currentUserCan(user, "report.view") ||
    currentUserCan(user, "calendar.view")
  );
}

export const bookingsOccupancyChartWidget = defineWidget({
  type: "custom",
  id: "bookings-occupancy-chart",
  title: dashboardText("widgets.chart.title"),
  description: dashboardText("widgets.chart.description"),
  width: "full",
  sort: 30,
  canView: ({ user }) => canViewMetrics(user),

  async render(context) {
    const bundle = await loadDashboardMetrics(context);
    if (!bundle) {
      return (
        <p className="text-sm text-muted-foreground">
          {dashboardMessage(context.locale, "widgets.chart.empty")}
        </p>
      );
    }
    const { locale, formatLocale } = context;
    const { snapshot } = bundle;
    const daily = snapshot.occupancy.daily;
    if (daily.length === 0) {
      return (
        <p className="text-sm text-muted-foreground">
          {dashboardMessage(locale, "widgets.chart.empty")}
        </p>
      );
    }
    const previousDaily = snapshot.comparison?.occupancy.daily ?? null;
    const dayLabel = dashboardMessage(locale, "widgets.chart.day");
    const bookingsLabel = dashboardMessage(locale, "widgets.chart.bookings");
    const occupancyLabel = dashboardMessage(locale, "widgets.chart.occupancy");
    const previousBookingsLabel = dashboardMessage(
      locale,
      "widgets.chart.previousBookings",
    );
    const previousOccupancyLabel = dashboardMessage(
      locale,
      "widgets.chart.previousOccupancy",
    );
    const totalBookings = daily.reduce(
      (sum, entry) => sum + entry.bookings,
      0,
    );
    const summary = dashboardMessage(locale, "widgets.chart.summary", {
      bookings: formatNumber(totalBookings, formatLocale),
      occupancy: formatPercent(snapshot.occupancy.rate, formatLocale),
    });
    const rows = daily.map((entry, index) => ({
      date: formatDayLabel(entry.date, formatLocale),
      bookings: formatNumber(entry.bookings, formatLocale),
      occupancy: formatPercent(entry.occupancyRate, formatLocale),
      previousBookings: previousDaily
        ? formatNumber(previousDaily[index]?.bookings ?? 0, formatLocale)
        : null,
      previousOccupancy: previousDaily
        ? formatPercent(
            previousDaily[index]?.occupancyRate ?? null,
            formatLocale,
          )
        : null,
    }));

    return (
      <div className="flex min-w-0 max-w-full flex-col gap-3">
        <p className="text-sm text-muted-foreground">{summary}</p>
        <div
          role="region"
          aria-label={dashboardMessage(locale, "widgets.chart.title")}
          tabIndex={0}
          className="min-w-0 max-w-full overflow-x-auto rounded-lg border"
        >
          <table className="w-full min-w-max border-collapse text-sm">
            <caption className="sr-only">
              {dashboardMessage(locale, "widgets.chart.title")}
            </caption>
            <thead>
              <tr className="border-b bg-muted/40">
                <th scope="col" className="px-3 py-2 text-left font-medium">
                  {dayLabel}
                </th>
                <th scope="col" className="px-3 py-2 text-right font-medium">
                  {bookingsLabel}
                </th>
                <th scope="col" className="px-3 py-2 text-right font-medium">
                  {occupancyLabel}
                </th>
                {previousDaily ? (
                  <>
                    <th
                      scope="col"
                      className="px-3 py-2 text-right font-medium"
                    >
                      {previousBookingsLabel}
                    </th>
                    <th
                      scope="col"
                      className="px-3 py-2 text-right font-medium"
                    >
                      {previousOccupancyLabel}
                    </th>
                  </>
                ) : null}
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => (
                <tr
                  key={`${row.date}-${index}`}
                  className="border-b last:border-b-0 odd:bg-background even:bg-muted/20"
                >
                  <th
                    scope="row"
                    className="px-3 py-2 text-left font-medium whitespace-nowrap"
                  >
                    {row.date}
                  </th>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {row.bookings}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {row.occupancy}
                  </td>
                  {previousDaily ? (
                    <>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {row.previousBookings}
                      </td>
                      <td className="px-3 py-2 text-right tabular-nums">
                        {row.previousOccupancy}
                      </td>
                    </>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  },
});

export const topServicesWidget = defineWidget({
  type: "custom",
  id: "top",
  title: dashboardText("widgets.top.title"),
  description: dashboardText("widgets.top.description"),
  width: "full",
  sort: 40,
  canView: ({ user }) => canViewMetrics(user),

  async render(context) {
    const bundle = await loadDashboardMetrics(context);
    if (!bundle) {
      return (
        <p className="text-sm text-muted-foreground">
          {dashboardMessage(context.locale, "widgets.top.empty")}
        </p>
      );
    }
    const { locale, formatLocale } = context;
    const { snapshot } = bundle;
    const rows: Array<{
      id: string;
      kind: string;
      name: string;
      booked: string;
      completed: string;
    }> = [];
    for (const row of snapshot.top.services.slice(0, 5)) {
      rows.push({
        id: `service:${row.id}`,
        kind: dashboardMessage(locale, "widgets.top.service"),
        name: row.name,
        booked: formatNumber(row.booked, formatLocale),
        completed: formatNumber(row.completed, formatLocale),
      });
    }
    for (const row of snapshot.top.variants.slice(0, 5)) {
      rows.push({
        id: `variant:${row.id}`,
        kind: dashboardMessage(locale, "widgets.top.variant"),
        name: row.name,
        booked: formatNumber(row.booked, formatLocale),
        completed: formatNumber(row.completed, formatLocale),
      });
    }
    for (const row of snapshot.top.packs.slice(0, 5)) {
      rows.push({
        id: `pack:${row.id}`,
        kind: dashboardMessage(locale, "widgets.top.pack"),
        name: row.name,
        booked: formatNumber(row.sales, formatLocale),
        completed: formatNumber(row.completed, formatLocale),
      });
    }
    if (rows.length === 0) {
      return (
        <p className="text-sm text-muted-foreground">
          {dashboardMessage(locale, "widgets.top.empty")}
        </p>
      );
    }
    const headers = {
      kind: dashboardMessage(locale, "widgets.top.kind"),
      name: dashboardMessage(locale, "widgets.top.name"),
      booked: dashboardMessage(locale, "widgets.top.booked"),
      completed: dashboardMessage(locale, "widgets.top.completed"),
    };

    return (
      <div className="min-w-0 max-w-full">
        <ul
          data-slot="widget-cards"
          className="flex min-w-0 flex-col gap-3 md:hidden"
        >
          {rows.map((row) => (
            <li
              key={row.id}
              data-slot="resource-card"
              className="min-w-0 rounded-xl border p-3"
            >
              <p className="break-words text-base font-medium">{row.name}</p>
              <dl className="mt-2 flex min-w-0 flex-col gap-1.5 text-sm">
                {[
                  [headers.kind, row.kind],
                  [headers.booked, row.booked],
                  [headers.completed, row.completed],
                ].map(([label, value]) => (
                  <div
                    key={label}
                    className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5"
                  >
                    <dt className="text-xs text-muted-foreground">{label}</dt>
                    <dd className="min-w-0 break-words text-right tabular-nums">
                      {value}
                    </dd>
                  </div>
                ))}
              </dl>
            </li>
          ))}
        </ul>
        <div
          role="region"
          aria-label={dashboardMessage(locale, "widgets.top.title")}
          tabIndex={0}
          className="hidden min-w-0 max-w-full overflow-x-auto rounded-lg border md:block"
        >
          <table className="w-full min-w-max border-collapse text-sm">
            <caption className="sr-only">
              {dashboardMessage(locale, "widgets.top.title")}
            </caption>
            <thead>
              <tr className="border-b bg-muted/40">
                <th scope="col" className="px-3 py-2 text-left font-medium">
                  {headers.kind}
                </th>
                <th scope="col" className="px-3 py-2 text-left font-medium">
                  {headers.name}
                </th>
                <th scope="col" className="px-3 py-2 text-right font-medium">
                  {headers.booked}
                </th>
                <th scope="col" className="px-3 py-2 text-right font-medium">
                  {headers.completed}
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={row.id}
                  className="border-b last:border-b-0 odd:bg-background even:bg-muted/20"
                >
                  <td className="px-3 py-2 whitespace-nowrap">{row.kind}</td>
                  <th
                    scope="row"
                    className="px-3 py-2 text-left font-medium whitespace-nowrap"
                  >
                    {row.name}
                  </th>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {row.booked}
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    {row.completed}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    );
  },
});

export const sessionsCapacityWidget = defineWidget({
  type: "stats",
  id: "sessions-capacity",
  title: dashboardText("widgets.sessions.title"),
  description: dashboardText("widgets.sessions.description"),
  width: "half",
  sort: 50,
  canView: ({ user }) => canViewMetrics(user),

  async data(context) {
    const bundle = await loadDashboardMetrics(context);
    if (!bundle) return [];
    const { snapshot } = bundle;
    const { locale, formatLocale } = context;
    const groups = snapshot.groupSessions;
    const shared = snapshot.capacity.shared;
    const exclusive = snapshot.capacity.exclusive;
    const peakResource = shared.reduce<(typeof shared)[number] | null>(
      (best, current) =>
        !best || current.peakConcurrent > best.peakConcurrent ? current : best,
      null,
    );
    const conflictCount =
      shared.filter((resource) => resource.overCapacity).length +
      exclusive.filter((resource) => resource.conflict).length;

    return [
      {
        label: dashboardText("widgets.sessions.sessions"),
        value: groups.count,
        descriptionIcon: "calendar",
      },
      {
        label: dashboardText("widgets.sessions.seats"),
        value: `${formatNumber(groups.seatsOccupied, formatLocale)} / ${formatNumber(groups.capacityMax, formatLocale)}`,
        description: dashboardMessage(locale, "widgets.sessions.seatsDescription", {
          occupied: formatNumber(groups.seatsOccupied, formatLocale),
          capacity: formatNumber(groups.capacityMax, formatLocale),
        }),
        descriptionIcon: "users",
      },
      {
        label: dashboardText("widgets.sessions.fillRate"),
        value: formatPercent(groups.occupancyRate, formatLocale),
        description: dashboardMessage(locale, "widgets.sessions.fillRateDescription", {
          weighted: formatPercent(groups.weightedOccupancyRate, formatLocale),
        }),
        descriptionIcon: "chart",
        color: "info" as const,
      },
      {
        label: dashboardText("widgets.sessions.belowMinimum"),
        value: groups.belowMinimumCount,
        description: dashboardMessage(
          locale,
          "widgets.sessions.belowMinimumDescription",
          { count: groups.belowMinimumCount },
        ),
        descriptionIcon: "file-text",
        color: groups.belowMinimumCount > 0 ? ("warning" as const) : ("default" as const),
      },
      {
        label: dashboardText("widgets.sessions.sharedPeak"),
        value: peakResource ? peakResource.peakConcurrent : "—",
        description: peakResource
          ? dashboardMessage(locale, "widgets.sessions.sharedPeakDescription", {
              peak: peakResource.peakConcurrent,
              capacity: peakResource.capacity,
            })
          : dashboardMessage(locale, "widgets.sessions.sharedPeakDescription", {
              peak: 0,
              capacity: 0,
            }),
        descriptionIcon: "layers",
        color: peakResource?.overCapacity ? ("danger" as const) : ("default" as const),
      },
      {
        label: dashboardText("widgets.sessions.exclusivePeak"),
        value: exclusive.length,
        description: dashboardMessage(
          locale,
          "widgets.sessions.exclusivePeakDescription",
          { count: exclusive.length },
        ),
        descriptionIcon: "package",
      },
      {
        label: dashboardText("widgets.sessions.resourceConflicts"),
        value: conflictCount,
        description: dashboardMessage(
          locale,
          "widgets.sessions.resourceConflictsDescription",
          { count: conflictCount },
        ),
        descriptionIcon: "alert",
        color: conflictCount > 0 ? ("danger" as const) : ("success" as const),
      },
    ];
  },
});

export const customersWidget = defineWidget({
  type: "stats",
  id: "customers",
  title: dashboardText("widgets.customers.title"),
  description: dashboardText("widgets.customers.description"),
  width: "half",
  sort: 60,
  canView: ({ user }) => canViewMetrics(user),

  async data(context) {
    const bundle = await loadDashboardMetrics(context);
    if (!bundle) return [];
    const { snapshot } = bundle;
    const { locale } = context;
    const customers = snapshot.customers;
    return [
      {
        label: dashboardText("widgets.customers.newCustomers"),
        value: customers.newCount,
        description: dashboardMessage(locale, "widgets.customers.newDescription"),
        descriptionIcon: "user-plus",
        color: "success" as const,
      },
      {
        label: dashboardText("widgets.customers.recurring"),
        value: customers.recurringCount,
        description: dashboardMessage(locale, "widgets.customers.recurringDescription"),
        descriptionIcon: "users",
        color: "info" as const,
      },
      {
        label: dashboardText("widgets.customers.total"),
        value: customers.total,
        description: dashboardMessage(locale, "widgets.customers.totalDescription", {
          excluded: customers.excludedMerged,
        }),
        descriptionIcon: "users",
      },
    ];
  },
});
