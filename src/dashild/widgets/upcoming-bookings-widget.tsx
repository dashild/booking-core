import type { PrismaClient } from "@prisma/client";
import { defineWidget } from "@dashild/core";

import {
  deriveBookingDisplayStatus,
  displayStatusWhere,
} from "../../domain/booking-status-view";
import { currentUserCan } from "../../domain/rbac";
import { dashboardMessage, dashboardText } from "./dashboard-messages";
import { loadDashboardMetrics } from "./metrics-context";

function formatDateTime(
  value: Date,
  timezone: string,
  formatLocale: string,
): string {
  try {
    return new Intl.DateTimeFormat(formatLocale, {
      timeZone: timezone,
      dateStyle: "medium",
      timeStyle: "short",
    }).format(value);
  } catch {
    return value.toISOString();
  }
}

export const upcomingBookingsWidget = defineWidget({
  type: "custom",
  id: "upcoming",
  title: dashboardText("widgets.upcoming.title"),
  description: dashboardText("widgets.upcoming.description"),
  width: "full",
  sort: 20,
  canView: ({ user }) => currentUserCan(user, "booking.view"),

  async render(context) {
    const { locale, formatLocale, filters } = context;
    const bundle = await loadDashboardMetrics(context);
    if (!bundle) {
      return (
        <p className="text-sm text-muted-foreground">
          {dashboardMessage(locale, "widgets.upcoming.empty")}
        </p>
      );
    }
    if (bundle.scope.kind === "staff" && !bundle.scope.staffId) {
      return (
        <p className="text-sm text-muted-foreground">
          {dashboardMessage(locale, "widgets.upcoming.empty")}
        </p>
      );
    }

    const client = context.db as PrismaClient;
    const serviceId =
      typeof filters.serviceId === "string" &&
      filters.serviceId.trim().length > 0
        ? filters.serviceId.trim().slice(0, 64)
        : null;
    const staffScopeFilter =
      bundle.scope.kind === "staff"
        ? bundle.scope.staffId
        : filters.staffId
          ? filters.staffId.trim().slice(0, 64)
          : null;
    const staffFilter = staffScopeFilter
      ? {
          OR: [
            { items: { some: { staffId: staffScopeFilter } } },
            {
              allocations: {
                some: { staffId: staffScopeFilter, releasedAt: null },
              },
            },
            { envelope: { is: { staffId: staffScopeFilter } } },
          ],
        }
      : {};
    const mappedRows = await client.booking.findMany({
      where: {
        AND: [
          { OR: [displayStatusWhere("pending"), displayStatusWhere("confirmed")] },
          {
            items: {
              some: {
                fulfillment: { not: "cancelled" },
                startsAt: { gte: context.now },
              },
            },
          },
          staffFilter,
          ...(serviceId ? [{ items: { some: { serviceId } } }] : []),
        ],
      },
      orderBy: [
        { envelope: { envelopeFrom: "asc" } },
        { createdAt: "asc" },
        { id: "asc" },
      ],
      take: 8,
      select: {
        id: true,
        reference: true,
        commercialStatus: true,
        fulfillmentStatus: true,
        customer: { select: { id: true, firstName: true, lastName: true } },
        envelope: {
          select: {
            envelopeFrom: true,
            staffId: true,
            staff: { select: { id: true, firstName: true, lastName: true } },
          },
        },
        items: {
          orderBy: [{ order: "asc" }, { id: "asc" }],
          select: {
            order: true,
            startsAt: true,
            fulfillment: true,
            serviceNameSnapshot: true,
            staffId: true,
            staffNameSnapshot: true,
            service: { select: { name: true } },
            staff: { select: { id: true, firstName: true, lastName: true } },
          },
        },
        allocations: {
          where: { releasedAt: null },
          orderBy: { createdAt: "asc" },
          select: {
            staffId: true,
            staff: { select: { id: true, firstName: true, lastName: true } },
          },
        },
      },
    });
    const rows = mappedRows
      .map((row) => {
        const activeItems = row.items.filter(
          (item) => item.fulfillment !== "cancelled",
        );
        const items = activeItems.length > 0 ? activeItems : row.items;
        const first = items[0];
        const serviceNames = [
          ...new Set(
            items
              .map((item) =>
                item.serviceNameSnapshot?.trim() || item.service.name,
              )
              .filter(Boolean),
          ),
        ];
        const staffNames = [
          ...new Set(
            items
              .map((item) =>
                item.staffNameSnapshot?.trim()
                  ? item.staffNameSnapshot.trim()
                  : item.staff
                    ? `${item.staff.firstName} ${item.staff.lastName}`.trim()
                    : "",
              )
              .filter(Boolean),
          ),
        ];
        const fallbackStaff =
          row.envelope?.staff ?? row.allocations[0]?.staff ?? null;
        const status = deriveBookingDisplayStatus({
          commercialStatus: row.commercialStatus,
          fulfillmentStatus: row.fulfillmentStatus,
        });
        return {
          id: row.id,
          reference: row.reference,
          customer: row.customer
            ? `${row.customer.firstName} ${row.customer.lastName}`
            : "—",
          service: serviceNames.length > 0 ? serviceNames.join(" + ") : "—",
          staff:
            staffNames.length > 0
              ? staffNames.join(", ")
              : fallbackStaff
                ? `${fallbackStaff.firstName} ${fallbackStaff.lastName}`
                : "—",
          startsAtValue:
            first?.startsAt ?? row.envelope?.envelopeFrom ?? new Date(0),
          status,
        };
      })
      .filter((row) => row.startsAtValue.getTime() >= context.now.getTime())
      .sort((left, right) => left.startsAtValue.getTime() - right.startsAtValue.getTime())
      .slice(0, 8);

    if (rows.length === 0) {
      return (
        <p className="text-sm text-muted-foreground">
          {dashboardMessage(locale, "widgets.upcoming.empty")}
        </p>
      );
    }

    const headers = {
      reference: dashboardMessage(locale, "widgets.upcoming.reference"),
      customer: dashboardMessage(locale, "widgets.upcoming.customer"),
      service: dashboardMessage(locale, "widgets.upcoming.service"),
      staff: dashboardMessage(locale, "widgets.upcoming.staff"),
      startsAt: dashboardMessage(locale, "widgets.upcoming.startsAt"),
      status: dashboardMessage(locale, "widgets.upcoming.status"),
    };
    const statusLabel = (status: string) =>
      dashboardMessage(locale, `widgets.upcoming.statuses.${status}`);
    const items = rows.map((row) => ({
      id: row.id,
      reference: row.reference,
      customer: row.customer,
      service: row.service,
      staff: row.staff,
      startsAt: formatDateTime(row.startsAtValue, bundle.timezone, formatLocale),
      status: statusLabel(row.status),
      rawStatus: row.status,
    }));

    return (
      <div className="min-w-0 max-w-full">
        <ul
          data-slot="widget-cards"
          className="flex min-w-0 flex-col gap-3 md:hidden"
        >
          {items.map((item) => (
            <li
              key={item.id}
              data-slot="resource-card"
              className="min-w-0 rounded-xl border p-3"
            >
              <p className="break-words text-base font-medium">
                {item.reference}
              </p>
              <dl className="mt-2 flex min-w-0 flex-col gap-1.5 text-sm">
                {[
                  [headers.customer, item.customer],
                  [headers.service, item.service],
                  [headers.staff, item.staff],
                  [headers.startsAt, item.startsAt],
                  [headers.status, item.status],
                ].map(([label, value]) => (
                  <div
                    key={label}
                    className="flex min-w-0 flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5"
                  >
                    <dt className="text-xs text-muted-foreground">{label}</dt>
                    <dd className="min-w-0 break-words text-right">{value}</dd>
                  </div>
                ))}
              </dl>
            </li>
          ))}
        </ul>
        <div
          role="region"
          aria-label={dashboardMessage(locale, "widgets.upcoming.title")}
          tabIndex={0}
          className="hidden min-w-0 max-w-full overflow-x-auto rounded-lg border md:block"
        >
          <table className="w-full min-w-max border-collapse text-sm">
            <caption className="sr-only">
              {dashboardMessage(locale, "widgets.upcoming.title")}
            </caption>
            <thead>
              <tr className="border-b bg-muted/40">
                <th scope="col" className="px-3 py-2 text-left font-medium">
                  {headers.reference}
                </th>
                <th scope="col" className="px-3 py-2 text-left font-medium">
                  {headers.customer}
                </th>
                <th scope="col" className="px-3 py-2 text-left font-medium">
                  {headers.service}
                </th>
                <th scope="col" className="px-3 py-2 text-left font-medium">
                  {headers.staff}
                </th>
                <th scope="col" className="px-3 py-2 text-left font-medium">
                  {headers.startsAt}
                </th>
                <th scope="col" className="px-3 py-2 text-left font-medium">
                  {headers.status}
                </th>
              </tr>
            </thead>
            <tbody>
              {items.map((item) => (
                <tr
                  key={item.id}
                  className="border-b last:border-b-0 odd:bg-background even:bg-muted/20"
                >
                  <th
                    scope="row"
                    className="px-3 py-2 text-left font-medium whitespace-nowrap"
                  >
                    {item.reference}
                  </th>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {item.customer}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {item.service}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {item.staff}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap tabular-nums">
                    {item.startsAt}
                  </td>
                  <td className="px-3 py-2 whitespace-nowrap">
                    {item.status}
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
