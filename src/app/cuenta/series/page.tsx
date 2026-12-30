import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";

import { AccountNav } from "../../../components/account/account-nav";
import { AccountNotice } from "../../../components/account/account-ui";
import { formatCalendarDate, formatTime } from "../../../domain/calendar";
import { dateInTimeZone } from "../../../domain/availability";
import { deriveBookingDisplayStatus } from "../../../domain/booking-status-view";
import { translateDomainMessage } from "../../../i18n/translate-domain-error";
import { getCustomerAccount } from "../../../lib/account";
import { prisma } from "../../../lib/prisma";
import {
  cancelCustomerSeriesAction,
  rescheduleCustomerSeriesAction,
} from "../advanced-actions";

export const dynamic = "force-dynamic";

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

export default async function CustomerSeriesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { customer } = await getCustomerAccount("/cuenta/series");
  if (!customer) redirect("/cuenta/perfil?completar=1");
  const query = await searchParams;
  const t = await getTranslations("account.series");
  const statusT = await getTranslations("common.bookingStatus");
  const uiLocale = await getLocale();
  const [settings, allSeries] = await Promise.all([
    prisma.businessSettings.findUnique({ where: { id: 1 } }),
    prisma.series.findMany({
      where: { customerId: customer.id },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      take: 50,
      include: {
        service: { select: { name: true } },
        staff: { select: { firstName: true, lastName: true } },
        resource: { select: { name: true } },
        bookings: {
          orderBy: [{ occurrenceKey: "asc" }, { id: "asc" }],
          select: {
            id: true,
            reference: true,
            occurrenceKey: true,
            commercialStatus: true,
            fulfillmentStatus: true,
            items: {
              orderBy: [{ order: "asc" }, { id: "asc" }],
              take: 1,
              select: { startsAt: true, fulfillment: true, serviceNameSnapshot: true },
            },
          },
        },
      },
    }),
  ]);
  const timezone = settings?.timezone ?? "Europe/Madrid";
  const locale = settings?.locale ?? "es-ES";
  const now = new Date();
  const seriesList = allSeries.filter((series) => {
    const config = (series.config ?? {}) as Record<string, unknown>;
    return config.kind !== "session";
  });
  const error = first(query.error).trim();
  const statusLabels: Record<string, string> = {
    active: t("seriesStatuses.active"),
    cancelled: t("seriesStatuses.cancelled"),
    completed: t("seriesStatuses.completed"),
  };
  const frequencyLabels: Record<string, string> = {
    daily: t("frequencies.daily"),
    weekly: t("frequencies.weekly"),
    biweekly: t("frequencies.biweekly"),
    monthly: t("frequencies.monthly"),
  };
  const bookingStatusLabels: Record<string, string> = {
    pending: statusT("pending"),
    confirmed: statusT("confirmed"),
    in_progress: statusT("in_progress"),
    completed: statusT("completed"),
    cancelled: statusT("cancelled"),
    no_show: statusT("no_show"),
    interrupted: statusT("interrupted"),
    expired: statusT("expired"),
  };

  return (
    <>
      <AccountNav />
      <main id="contenido" className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-7 px-4 py-10 sm:px-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.28em] text-[color:var(--tpl-primary)]">
              {t("eyebrow")}
            </p>
            <h1 className="tpl-display mt-1 text-5xl leading-none sm:text-6xl">{t("title")}</h1>
          </div>
          {settings?.onlineBooking && settings.allowPublicSeries ? (
            <Link
              href="/reservar/series"
              className="inline-flex min-h-12 items-center justify-center rounded-full border border-[color:var(--tpl-control-border)] px-5 text-sm font-semibold text-[color:var(--tpl-text)]"
            >
              {t("create")}
            </Link>
          ) : null}
        </div>
        {first(query.creada) === "1" ? <AccountNotice>{t("notices.created")}</AccountNotice> : null}
        {first(query.cancelada) === "1" ? <AccountNotice>{t("notices.cancelled")}</AccountNotice> : null}
        {first(query.reprogramada) === "1" ? <AccountNotice>{t("notices.rescheduled")}</AccountNotice> : null}
        {error ? <AccountNotice tone="error">{translateDomainMessage(uiLocale, error)}</AccountNotice> : null}
        {seriesList.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-[color:var(--tpl-control-border)] bg-[color:var(--tpl-surface)] p-5 text-sm text-[color:var(--tpl-muted)]">
            {t("empty")}
          </p>
        ) : (
          <ul className="flex flex-col gap-4">
            {seriesList.map((series) => (
              <li key={series.id} className="flex flex-col gap-3 rounded-2xl border border-[color:var(--tpl-border)] bg-[color:var(--tpl-surface)] p-5 text-sm">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <h2 className="tpl-display text-3xl leading-none">
                      {series.name ?? `${t("series")} ${series.id.slice(0, 8)}`}
                    </h2>
                    <p className="mt-1 text-[color:var(--tpl-muted)]">
                      {series.service.name}
                      {series.staff ? ` · ${series.staff.firstName} ${series.staff.lastName}` : ""}
                      {series.resource ? ` · ${series.resource.name}` : ""} ·{" "}
                      {frequencyLabels[series.frequency] ?? series.frequency}
                    </p>
                  </div>
                  <span className="rounded-full border border-[color:var(--tpl-border)] px-3 py-1 text-xs font-medium">
                    {statusLabels[series.status] ?? series.status}
                  </span>
                </div>
                <ul className="flex flex-col gap-3">
                  {series.bookings.map((booking) => {
                    const item = booking.items[0];
                    const derived = deriveBookingDisplayStatus({
                      commercialStatus: booking.commercialStatus,
                      fulfillmentStatus: booking.fulfillmentStatus,
                    });
                    const active = derived !== "cancelled" && derived !== "expired";
                    const future = item ? item.startsAt > now : false;
                    const occurrenceDate = booking.occurrenceKey?.split(":").slice(-1)[0] ?? "";
                    const startsAt = item?.startsAt ?? now;
                    return (
                      <li key={booking.id} className="flex flex-col gap-2 rounded-xl border border-[color:var(--tpl-border)] p-3">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span>
                            {booking.reference}
                            {item ? ` · ${formatCalendarDate(dateInTimeZone(startsAt, timezone), locale, { weekday: "long" })} ${formatTime(startsAt, timezone, locale)}` : ""}
                            {" · "}
                            {bookingStatusLabels[derived] ?? derived}
                          </span>
                        </div>
                        {active && future ? (
                          <div className="flex flex-wrap items-end gap-3">
                            <form action={cancelCustomerSeriesAction} className="flex flex-wrap items-end gap-2">
                              <input type="hidden" name="seriesId" value={series.id} />
                              <input type="hidden" name="bookingId" value={booking.id} />
                              <input type="hidden" name="occurrenceDate" value={occurrenceDate} />
                              <input type="hidden" name="mode" value="this" />
                              <label className="flex flex-col gap-1 text-xs font-medium text-[color:var(--tpl-muted)]">
                                <span>{t("cancelReason")}</span>
                                <input
                                  name="reason"
                                  required
                                  maxLength={1000}
                                  aria-label={`${t("cancelReason")} ${booking.reference}`}
                                  className="min-h-11 w-44 rounded-xl border border-[color:var(--tpl-control-border)] bg-[color:var(--tpl-field-bg)] px-3 py-2 text-base"
                                />
                              </label>
                              <button
                                type="submit"
                                aria-label={`${t("cancelThis")} ${booking.reference}`}
                                className="inline-flex min-h-11 items-center rounded-full border border-[color:var(--tpl-danger-border)] px-4 text-sm font-semibold text-[color:var(--tpl-danger)]"
                              >
                                {t("cancelThis")}
                              </button>
                            </form>
                            <form action={rescheduleCustomerSeriesAction} className="flex flex-wrap items-end gap-2">
                              <input type="hidden" name="seriesId" value={series.id} />
                              <input type="hidden" name="bookingId" value={booking.id} />
                              <label className="flex flex-col gap-1 text-xs font-medium text-[color:var(--tpl-muted)]">
                                <span>{t("modeLabel")}</span>
                                <select
                                  name="mode"
                                  className="min-h-11 rounded-xl border border-[color:var(--tpl-control-border)] bg-[color:var(--tpl-field-bg)] px-3 py-2 text-base"
                                >
                                  <option value="this">{t("modes.this")}</option>
                                  <option value="following">{t("modes.following")}</option>
                                  <option value="all">{t("modes.all")}</option>
                                </select>
                              </label>
                              <label className="flex flex-col gap-1 text-xs font-medium text-[color:var(--tpl-muted)]">
                                <span>{t("newDate")}</span>
                                <input
                                  name="date"
                                  type="date"
                                  required
                                  className="min-h-11 rounded-xl border border-[color:var(--tpl-control-border)] bg-[color:var(--tpl-field-bg)] px-3 py-2 text-base"
                                />
                              </label>
                              <label className="flex flex-col gap-1 text-xs font-medium text-[color:var(--tpl-muted)]">
                                <span>{t("newTime")}</span>
                                <input
                                  name="time"
                                  type="time"
                                  required
                                  className="min-h-11 rounded-xl border border-[color:var(--tpl-control-border)] bg-[color:var(--tpl-field-bg)] px-3 py-2 text-base"
                                />
                              </label>
                              <button
                                type="submit"
                                aria-label={`${t("reschedule")} ${booking.reference}`}
                                className="inline-flex min-h-11 items-center rounded-full border border-[color:var(--tpl-primary-border)] px-4 text-sm font-semibold text-[color:var(--tpl-accent)]"
                              >
                                {t("reschedule")}
                              </button>
                            </form>
                          </div>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
                {series.status === "active" ? (
                  <form action={cancelCustomerSeriesAction} className="flex flex-wrap items-end gap-2">
                    <input type="hidden" name="seriesId" value={series.id} />
                    <input type="hidden" name="mode" value="all" />
                    <span className="text-xs font-medium text-[color:var(--tpl-muted)]">{t("modes.all")}</span>
                    <label className="flex flex-col gap-1 text-xs font-medium text-[color:var(--tpl-muted)]">
                      <span>{t("cancelReason")}</span>
                      <input
                        name="reason"
                        required
                        maxLength={1000}
                        aria-label={`${t("cancelReason")} ${series.name ?? t("series")}`}
                        className="min-h-11 w-56 rounded-xl border border-[color:var(--tpl-control-border)] bg-[color:var(--tpl-field-bg)] px-3 py-2 text-base"
                      />
                    </label>
                    <button
                      type="submit"
                      aria-label={`${t("cancelSeries")} ${series.name ?? t("series")}`}
                      className="inline-flex min-h-11 items-center rounded-full border border-[color:var(--tpl-danger-border)] px-4 text-sm font-semibold text-[color:var(--tpl-danger)]"
                    >
                      {t("cancelSeries")}
                    </button>
                  </form>
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </main>
    </>
  );
}
