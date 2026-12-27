import { defineWidget } from "@dashild/core";

import { currentUserCan } from "../../domain/rbac";
import { dashboardMessage, dashboardText } from "./dashboard-messages";
import { loadDashboardMetrics } from "./metrics-context";

function formatCurrency(
  cents: number,
  currency: string,
  formatLocale: string,
): string {
  return new Intl.NumberFormat(formatLocale, {
    style: "currency",
    currency,
    maximumFractionDigits: 2,
  }).format(cents / 100);
}

function formatPercent(rate: number | null, formatLocale: string): string {
  if (rate === null) return "—";
  return new Intl.NumberFormat(formatLocale, {
    style: "percent",
    maximumFractionDigits: 1,
  }).format(rate);
}

function formatHours(minutes: number, formatLocale: string): string {
  return new Intl.NumberFormat(formatLocale, {
    maximumFractionDigits: 1,
  }).format(minutes / 60);
}

function comparisonSuffix(input: {
  locale: string;
  formatLocale: string;
  current: number | null;
  previous: number | null;
  format: "count" | "percent" | "currency";
  currency: string;
}): string | null {
  if (input.current === null) return null;
  const previous = input.previous;
  if (previous === null || previous === undefined || previous === 0) {
    return input.locale
      ? dashboardMessage(input.locale, "comparison.noPrevious")
      : null;
  }
  const delta = (input.current - previous) / previous;
  const formatted =
    input.format === "currency"
      ? formatCurrency(Math.abs(input.current - previous), input.currency, input.formatLocale)
      : input.format === "percent"
        ? formatPercent(Math.abs(delta), input.formatLocale)
        : new Intl.NumberFormat(input.formatLocale, {
            signDisplay: "exceptZero",
            maximumFractionDigits: 0,
          }).format(input.current - previous);
  const signed =
    input.format === "count"
      ? formatted
      : `${delta >= 0 ? "+" : "−"}${formatted}`;
  return dashboardMessage(input.locale, "comparison.delta", { delta: signed });
}

function appendComparison(
  description: string,
  comparison: string | null,
): string {
  return comparison ? `${description} · ${comparison}` : description;
}

export const dashboardOverviewWidget = defineWidget({
  type: "stats",
  id: "overview",
  title: dashboardText("widgets.overview.title"),
  description: dashboardText("widgets.overview.description"),
  width: "full",
  sort: 0,
  canView: ({ user }) => currentUserCan(user, "booking.view"),

  async data(context) {
    const bundle = await loadDashboardMetrics(context);
    if (!bundle) return [];
    const { snapshot } = bundle;
    const { locale, formatLocale } = context;
    const previous = snapshot.comparison;
    const items = [];

    const bookingsComparison = previous
      ? comparisonSuffix({
          locale,
          formatLocale,
          current: snapshot.bookings.total,
          previous: previous.bookings.total,
          format: "count",
          currency: bundle.currency,
        })
      : null;
    items.push({
      label: dashboardText("widgets.overview.bookings"),
      value: snapshot.bookings.total,
      description: appendComparison(
        dashboardMessage(locale, "widgets.overview.bookingsDescription", {
          confirmed: snapshot.bookings.confirmed,
          pending: snapshot.bookings.pending,
        }),
        bookingsComparison,
      ),
      descriptionIcon: "calendar",
      href: "/dashboard/bookings",
    });

    const servicesComparison = previous
      ? comparisonSuffix({
          locale,
          formatLocale,
          current: snapshot.services.performed,
          previous: previous.services.performed,
          format: "count",
          currency: bundle.currency,
        })
      : null;
    items.push({
      label: dashboardText("widgets.overview.services"),
      value: snapshot.services.performed,
      description: appendComparison(
        dashboardMessage(locale, "widgets.overview.servicesDescription"),
        servicesComparison,
      ),
      descriptionIcon: "file-text",
      href: "/dashboard/bookings?status=completed",
    });

    const occupancyComparison = previous
      ? comparisonSuffix({
          locale,
          formatLocale,
          current: snapshot.occupancy.rate,
          previous: previous.occupancy.rate,
          format: "percent",
          currency: bundle.currency,
        })
      : null;
    const occupancyDescription =
      snapshot.occupancy.availableMinutes > 0
        ? dashboardMessage(locale, "widgets.overview.occupancyDescription", {
            booked: formatHours(snapshot.occupancy.bookedMinutes, formatLocale),
            available: formatHours(snapshot.occupancy.availableMinutes, formatLocale),
          })
        : dashboardMessage(locale, "widgets.overview.occupancyNoAvailability");
    items.push({
      label: dashboardText("widgets.overview.occupancy"),
      value: formatPercent(snapshot.occupancy.rate, formatLocale),
      description: appendComparison(occupancyDescription, occupancyComparison),
      descriptionIcon: "calendar",
      color: "info" as const,
    });

    const cancelledComparison = previous
      ? comparisonSuffix({
          locale,
          formatLocale,
          current: snapshot.cancellations.cancelled,
          previous: previous.cancellations.cancelled,
          format: "count",
          currency: bundle.currency,
        })
      : null;
    items.push({
      label: dashboardText("widgets.overview.cancelled"),
      value: snapshot.cancellations.cancelled,
      description: appendComparison(
        dashboardMessage(locale, "widgets.overview.cancelledDescription", {
          rate: formatPercent(snapshot.cancellations.cancellationRate, formatLocale),
        }),
        cancelledComparison,
      ),
      descriptionIcon: "file-text",
      href: "/dashboard/bookings?status=cancelled",
      color: "warning" as const,
    });

    const noShowComparison = previous
      ? comparisonSuffix({
          locale,
          formatLocale,
          current: snapshot.cancellations.noShow,
          previous: previous.cancellations.noShow,
          format: "count",
          currency: bundle.currency,
        })
      : null;
    items.push({
      label: dashboardText("widgets.overview.noShow"),
      value: snapshot.cancellations.noShow,
      description: appendComparison(
        dashboardMessage(locale, "widgets.overview.noShowDescription", {
          rate: formatPercent(snapshot.cancellations.noShowRate, formatLocale),
        }),
        noShowComparison,
      ),
      descriptionIcon: "file-text",
      href: "/dashboard/bookings?status=no_show",
      color: "danger" as const,
    });

    if (bundle.access.canViewFinancial) {
      const forecast = snapshot.amounts.forecastCents;
      const realized = snapshot.amounts.realizedCents;
      const forecastComparison = previous
        ? comparisonSuffix({
            locale,
            formatLocale,
            current: forecast,
            previous: previous.amounts.forecastCents,
            format: "currency",
            currency: bundle.currency,
          })
        : null;
      if (forecast !== null) {
        items.push({
          label: dashboardText("widgets.overview.forecast"),
          value: formatCurrency(forecast, bundle.currency, formatLocale),
          description: appendComparison(
            dashboardMessage(locale, "widgets.overview.forecastDescription"),
            forecastComparison,
          ),
          descriptionIcon: "credit-card",
          color: "info" as const,
        });
      }
      const realizedComparison = previous
        ? comparisonSuffix({
            locale,
            formatLocale,
            current: realized,
            previous: previous.amounts.realizedCents,
            format: "currency",
            currency: bundle.currency,
          })
        : null;
      if (realized !== null) {
        items.push({
          label: dashboardText("widgets.overview.realized"),
          value: formatCurrency(realized, bundle.currency, formatLocale),
          description: appendComparison(
            dashboardMessage(locale, "widgets.overview.realizedDescription"),
            realizedComparison,
          ),
          descriptionIcon: "credit-card",
          color: "success" as const,
        });
      }
    }

    // Cobros siempre no disponible en 1.0: nunca se presenta el previsto como cobrado.
    items.push({
      label: dashboardText("widgets.overview.collected"),
      value: dashboardMessage(locale, "widgets.overview.collectedValue"),
      description: dashboardMessage(locale, "widgets.overview.collectedDescription"),
      descriptionIcon: "credit-card",
      color: "default" as const,
    });

    return items;
  },
});

export { upcomingBookingsWidget } from "./upcoming-bookings-widget";
