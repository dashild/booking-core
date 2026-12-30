import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";

import { PublicFooter } from "../../../components/public/public-footer";
import { PublicHeader } from "../../../components/public/public-header";
import { ScrollToTop } from "../../../components/public/scroll-to-top";
import { loadGuestBookingView } from "../../../components/public/guest-booking-view";
import { dateInTimeZone } from "../../../domain/availability";
import type { BookingDisplayStatus } from "../../../domain/booking-status-view";
import { formatCalendarDate, formatTime } from "../../../domain/calendar";
import { getBookingForGuestToken } from "../../../domain/guest-access";
import { safeImageUrl } from "../../../lib/media-url";
import { prisma } from "../../../lib/prisma";
import {
  cancelGuestBookingAction,
  cancelGuestBookingItemAction,
  cancelGuestSeriesAction,
  rescheduleGuestSeriesAction,
} from "./actions";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("public.guest");
  return {
    title: t("title"),
    robots: { index: false, follow: false },
  };
}

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function GuestBookingAccessPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { token } = await params;
  const query = await searchParams;
  const t = await getTranslations("public.guest");
  const common = await getTranslations("common.actions");
  const [settings, booking] = await Promise.all([
    prisma.businessSettings.findUnique({ where: { id: 1 } }),
    getBookingForGuestToken(token),
  ]);
  const businessName = settings?.name ?? "Booking Core";
  const onlineBooking = settings?.onlineBooking ?? false;
  const logo = safeImageUrl(settings?.logoUrl);
  const timezone = settings?.timezone ?? "Europe/Madrid";
  const locale = settings?.locale ?? "es-ES";
  const currency = settings?.currency ?? "EUR";

  if (!booking) {
    return (
      <div className="tpl-page flex min-h-svh flex-col bg-[color:var(--tpl-background)] text-[color:var(--tpl-text)]">
        <PublicHeader
          name={businessName}
          logoUrl={logo}
          onlineBooking={onlineBooking}
          phone={settings?.phone}
          homePrefix="/"
        />
        <main id="contenido" className="mx-auto flex min-h-[70svh] max-w-xl flex-col justify-center gap-4 px-4 py-12">
          <h1 className="tpl-display text-5xl leading-none">{t("title")}</h1>
          <p role="alert" className="text-sm text-[color:var(--tpl-muted)]">
            {t("invalidLink")}
          </p>
          <Link href="/" className="inline-flex min-h-11 items-center text-sm font-semibold text-[color:var(--tpl-primary)]">
            {common("backHomeArrow")}
          </Link>
        </main>
      </div>
    );
  }

  const view = await loadGuestBookingView(booking);
  const series = booking.seriesId
    ? await prisma.series.findUnique({
        where: { id: booking.seriesId },
        include: {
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
                select: { startsAt: true, fulfillment: true },
              },
            },
          },
        },
      })
    : null;
  const day = dateInTimeZone(view.startsAt, timezone);
  const viewCurrency = view.currency || currency;
  const money = new Intl.NumberFormat(locale, { style: "currency", currency: viewCurrency });
  const active = view.status === "pending" || view.status === "confirmed";
  const error = first(query.error);
  const cancelled = query.cancelada === "1";
  const statusLabels: Record<BookingDisplayStatus, string> = {
    pending: t("statuses.pending"),
    confirmed: t("statuses.confirmed"),
    in_progress: t("statuses.in_progress"),
    completed: t("statuses.completed"),
    cancelled: t("statuses.cancelled"),
    no_show: t("statuses.no_show"),
    interrupted: t("statuses.interrupted"),
    expired: t("statuses.expired"),
  };

  return (
    <div className="tpl-page flex min-h-svh flex-col bg-[color:var(--tpl-background)] text-[color:var(--tpl-text)]">
      <ScrollToTop />
      <PublicHeader
        name={businessName}
        logoUrl={logo}
        onlineBooking={onlineBooking}
        phone={settings?.phone}
        homePrefix="/"
      />
      <main id="contenido" className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 py-10 sm:py-14">
        <div>
          <p className="mb-2 text-xs font-bold uppercase tracking-[0.28em] text-[color:var(--tpl-primary)]">
            {businessName}
          </p>
          <h1 className="tpl-display text-5xl leading-none text-[color:var(--tpl-text)] sm:text-6xl">{t("title")}</h1>
          <p className="mt-3 text-sm text-[color:var(--tpl-muted)]">
            {t("reference", { reference: booking.reference })}
          </p>
        </div>

        {cancelled ? (
          <p role="status" className="rounded-xl border border-[color:var(--tpl-success-border)] bg-[color:var(--tpl-success-bg)] p-3 text-sm text-[color:var(--tpl-success)]">
            {t("cancelledNotice")}
          </p>
        ) : null}
        {error === "rate" ? (
          <p role="alert" className="rounded-xl border border-[color:var(--tpl-danger-border)] bg-[color:var(--tpl-danger-bg)] p-3 text-sm text-[color:var(--tpl-danger)]">
            {t("errors.rate")}
          </p>
        ) : null}
        {error === "motivo" ? (
          <p role="alert" className="rounded-xl border border-[color:var(--tpl-danger-border)] bg-[color:var(--tpl-danger-bg)] p-3 text-sm text-[color:var(--tpl-danger)]">
            {t("errors.reasonTooLong")}
          </p>
        ) : null}
        {error === "cancel" ? (
          <p role="alert" className="rounded-xl border border-[color:var(--tpl-danger-border)] bg-[color:var(--tpl-danger-bg)] p-3 text-sm text-[color:var(--tpl-danger)]">
            {t("errors.cancel")}
          </p>
        ) : null}
        {error === "parcial" ? (
          <p role="alert" className="rounded-xl border border-[color:var(--tpl-danger-border)] bg-[color:var(--tpl-danger-bg)] p-3 text-sm text-[color:var(--tpl-danger)]">
            {t("errors.partial")}
          </p>
        ) : null}
        {query.parcial === "1" ? (
          <p role="status" className="rounded-xl border border-[color:var(--tpl-success-border)] bg-[color:var(--tpl-success-bg)] p-3 text-sm text-[color:var(--tpl-success)]">
            {t("partialNotice")}
          </p>
        ) : null}
        {query.serie_cancelada === "1" ? (
          <p role="status" className="rounded-xl border border-[color:var(--tpl-success-border)] bg-[color:var(--tpl-success-bg)] p-3 text-sm text-[color:var(--tpl-success)]">
            {t("seriesNoticeCancelled")}
          </p>
        ) : null}
        {query.serie_reprogramada === "1" ? (
          <p role="status" className="rounded-xl border border-[color:var(--tpl-success-border)] bg-[color:var(--tpl-success-bg)] p-3 text-sm text-[color:var(--tpl-success)]">
            {t("seriesNoticeRescheduled")}
          </p>
        ) : null}
        {error === "serie_rate" ? (
          <p role="alert" className="rounded-xl border border-[color:var(--tpl-danger-border)] bg-[color:var(--tpl-danger-bg)] p-3 text-sm text-[color:var(--tpl-danger)]">
            {t("errors.rate")}
          </p>
        ) : null}
        {error === "serie" ? (
          <p role="alert" className="rounded-xl border border-[color:var(--tpl-danger-border)] bg-[color:var(--tpl-danger-bg)] p-3 text-sm text-[color:var(--tpl-danger)]">
            {t("seriesError")}
          </p>
        ) : null}

        <section className="rounded-2xl border border-[color:var(--tpl-border)] bg-[color:var(--tpl-surface)] p-5 text-sm sm:p-6">
          <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
            {[
              [t("labels.customer"), `${booking.customer.firstName} ${booking.customer.lastName}`],
              [t("labels.status"), statusLabels[view.status]],
              [t("labels.estimatedPrice"), money.format(view.priceCents / 100)],
            ].map(([label, value]) => (
              <div key={label} className="flex flex-col gap-0.5">
                <dt className="text-xs uppercase tracking-wider text-[color:var(--tpl-muted)]">{label}</dt>
                <dd className="font-medium text-[color:var(--tpl-text)]">{value}</dd>
              </div>
            ))}
          </dl>
          {view.items.length > 0 ? (
            <ul className="mt-5 flex flex-col gap-3 border-t border-[color:var(--tpl-border)] pt-4">
              {view.items.map((item) => {
                const itemDay = dateInTimeZone(item.startsAt, timezone);
                return (
                  <li key={item.id} className="flex flex-col gap-1">
                    <p className="font-medium text-[color:var(--tpl-text)]">
                      {item.serviceName}
                    </p>
                    <dl className="grid gap-x-6 gap-y-2 sm:grid-cols-2">
                      <div className="flex flex-col gap-0.5">
                        <dt className="text-xs uppercase tracking-wider text-[color:var(--tpl-muted)]">
                          {t("labels.professional")}
                        </dt>
                        <dd className="font-medium text-[color:var(--tpl-text)]">
                          {item.staffName ?? t("labels.unassignedProfessional")}
                        </dd>
                      </div>
                      {item.resourceNames.length > 0 ? (
                        <div className="flex flex-col gap-0.5">
                          <dt className="text-xs uppercase tracking-wider text-[color:var(--tpl-muted)]">
                            {t("labels.resource")}
                          </dt>
                          <dd className="font-medium text-[color:var(--tpl-text)]">
                            {item.resourceNames.join(", ")}
                          </dd>
                        </div>
                      ) : null}
                      <div className="flex flex-col gap-0.5">
                        <dt className="text-xs uppercase tracking-wider text-[color:var(--tpl-muted)]">
                          {t("labels.date")}
                        </dt>
                        <dd className="font-medium text-[color:var(--tpl-text)]">
                          {formatCalendarDate(itemDay, locale, { weekday: "long" })} ·{" "}
                          {formatTime(item.startsAt, timezone, locale)}–
                          {formatTime(item.endsAt, timezone, locale)}
                        </dd>
                      </div>
                      <div className="flex flex-col gap-0.5">
                        <dt className="text-xs uppercase tracking-wider text-[color:var(--tpl-muted)]">
                          {t("labels.estimatedPrice")}
                        </dt>
                        <dd className="font-medium text-[color:var(--tpl-text)]">
                          {new Intl.NumberFormat(locale, {
                            style: "currency",
                            currency: item.currency || viewCurrency,
                          }).format(item.priceCents / 100)}
                        </dd>
                      </div>
                    </dl>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mt-5 border-t border-[color:var(--tpl-border)] pt-4 text-[color:var(--tpl-muted)]">
              {formatCalendarDate(day, locale, { weekday: "long" })} ·{" "}
              {formatTime(view.startsAt, timezone, locale)}–
              {formatTime(view.endsAt, timezone, locale)}
            </p>
          )}
          {booking.customerNotes ? (
            <div className="mt-5 border-t border-[color:var(--tpl-border)] pt-4 text-sm">
              <p className="text-xs uppercase tracking-wider text-[color:var(--tpl-muted)]">{t("labels.notes")}</p>
              <p className="mt-1 whitespace-pre-wrap text-[color:var(--tpl-muted)]">{booking.customerNotes}</p>
            </div>
          ) : null}
        </section>

        {active && booking.items.filter((item) => item.fulfillment !== "cancelled").length > 1 ? (
          <section className="rounded-2xl border border-[color:var(--tpl-border)] bg-[color:var(--tpl-surface)] p-5">
            <h2 className="tpl-display text-3xl leading-none text-[color:var(--tpl-text)]">{t("partialTitle")}</h2>
            <p className="mt-2 text-sm text-[color:var(--tpl-muted)]">{t("partialDescription")}</p>
            <ul className="mt-4 flex flex-col gap-3">
              {booking.items
                .filter((item) => item.fulfillment !== "cancelled")
                .map((item) => (
                  <li key={item.id} className="flex flex-col gap-2 rounded-xl border border-[color:var(--tpl-border)] p-3 text-sm">
                    <h3 className="font-medium">
                      {item.serviceNameSnapshot ?? item.service?.name} · {dateInTimeZone(item.startsAt, timezone) && formatCalendarDate(dateInTimeZone(item.startsAt, timezone), locale, { weekday: "long" })} ·{" "}
                      {formatTime(item.startsAt, timezone, locale)}–{formatTime(item.endsAt, timezone, locale)}
                    </h3>
                    <form action={cancelGuestBookingItemAction} className="flex flex-wrap items-end gap-2">
                      <input type="hidden" name="token" value={token} />
                      <input type="hidden" name="itemId" value={item.id} />
                      <label className="flex flex-1 flex-col gap-1 text-xs font-medium text-[color:var(--tpl-muted)]">
                        <span>{t("partialReasonLabel")}</span>
                        <input
                          name="reason"
                          maxLength={1000}
                          aria-label={`${t("partialReasonLabel")} ${item.serviceNameSnapshot ?? item.service?.name}`}
                          className="min-h-11 w-full rounded-xl border border-[color:var(--tpl-control-border)] bg-[color:var(--tpl-field-bg)] px-3 py-2 text-base"
                        />
                      </label>
                      <button
                        type="submit"
                        aria-label={`${t("partialAction")} ${item.serviceNameSnapshot ?? item.service?.name}`}
                        className="inline-flex min-h-11 items-center rounded-full border border-[color:var(--tpl-danger-border)] px-4 text-sm font-semibold text-[color:var(--tpl-danger)]"
                      >
                        {t("partialAction")}
                      </button>
                    </form>
                  </li>
                ))}
            </ul>
          </section>
        ) : null}

        {active && settings?.allowCancellation ? (
          <section className="rounded-2xl border border-[color:var(--tpl-border)] bg-[color:var(--tpl-surface)] p-5">
            <h2 className="tpl-display text-3xl leading-none text-[color:var(--tpl-text)]">{t("cancelTitle")}</h2>
            <p className="mt-2 text-sm text-[color:var(--tpl-muted)]">
              {t("cancelDescription")}
            </p>
            <form action={cancelGuestBookingAction} className="mt-4 flex flex-col gap-3">
              <input type="hidden" name="token" value={token} />
              <label className="flex flex-col gap-1.5 text-sm font-medium text-[color:var(--tpl-muted)]">
                <span>{t("reasonLabel")}</span>
                <textarea name="reason" rows={2} maxLength={1000} className="min-h-11 w-full rounded-xl border border-[color:var(--tpl-control-border)] bg-[color:var(--tpl-field-bg)] px-3 py-2 text-base text-[color:var(--tpl-text)] focus-visible:border-[color:var(--tpl-primary)]" />
              </label>
              <div>
                <button type="submit" className="inline-flex min-h-11 items-center justify-center rounded-full border border-[color:var(--tpl-danger-border)] px-4 text-sm font-semibold text-[color:var(--tpl-danger)] hover:bg-[color:var(--tpl-danger-bg)]">
                  {t("cancelSubmit")}
                </button>
              </div>
            </form>
          </section>
        ) : null}

        {series ? (
          <section className="rounded-2xl border border-[color:var(--tpl-border)] bg-[color:var(--tpl-surface)] p-5 text-sm">
            <h2 className="tpl-display text-3xl leading-none">{t("seriesTitle")}</h2>
            <p className="mt-2 text-[color:var(--tpl-muted)]">{t("seriesDescription")}</p>
            <ul className="mt-4 flex flex-col gap-3">
              {series.bookings.map((occurrence) => {
                const item = occurrence.items[0];
                const active =
                  occurrence.commercialStatus !== "cancelled" &&
                  occurrence.fulfillmentStatus !== "cancelled";
                const future = item ? item.startsAt > new Date() : false;
                const occurrenceDate = occurrence.occurrenceKey?.split(":").slice(-1)[0] ?? "";
                return (
                  <li key={occurrence.id} className="flex flex-col gap-2 rounded-xl border border-[color:var(--tpl-border)] p-3">
                    <h3 className="font-medium">
                      {occurrence.reference} · {occurrenceDate}
                      {item ? ` · ${formatCalendarDate(dateInTimeZone(item.startsAt, timezone), locale, { weekday: "long" })} ${formatTime(item.startsAt, timezone, locale)}` : ""}
                    </h3>
                    {active && future ? (
                      <div className="flex flex-wrap items-end gap-3">
                        <form action={cancelGuestSeriesAction} className="flex flex-wrap items-end gap-2">
                          <input type="hidden" name="token" value={token} />
                          <input type="hidden" name="seriesId" value={series.id} />
                          <input type="hidden" name="bookingId" value={occurrence.id} />
                          <input type="hidden" name="occurrenceDate" value={occurrenceDate} />
                          <input type="hidden" name="mode" value="this" />
                          <label className="flex flex-col gap-1 text-xs font-medium text-[color:var(--tpl-muted)]">
                            <span>{t("seriesReason")}</span>
                            <input
                              name="reason"
                              required
                              maxLength={1000}
                              aria-label={`${t("seriesReason")} ${occurrence.reference}`}
                              className="min-h-11 w-40 rounded-xl border border-[color:var(--tpl-control-border)] bg-[color:var(--tpl-field-bg)] px-3 py-2 text-base"
                            />
                          </label>
                          <button
                            type="submit"
                            aria-label={`${t("seriesCancelThis")} ${occurrence.reference}`}
                            className="inline-flex min-h-11 items-center rounded-full border border-[color:var(--tpl-danger-border)] px-4 text-sm font-semibold text-[color:var(--tpl-danger)]"
                          >
                            {t("seriesCancelThis")}
                          </button>
                        </form>
                        <form action={rescheduleGuestSeriesAction} className="flex flex-wrap items-end gap-2">
                          <input type="hidden" name="token" value={token} />
                          <input type="hidden" name="seriesId" value={series.id} />
                          <input type="hidden" name="bookingId" value={occurrence.id} />
                          <label className="flex flex-col gap-1 text-xs font-medium text-[color:var(--tpl-muted)]">
                            <span>{t("seriesMode")}</span>
                            <select name="mode" className="min-h-11 rounded-xl border border-[color:var(--tpl-control-border)] bg-[color:var(--tpl-field-bg)] px-3 py-2 text-base">
                              <option value="this">{t("seriesModes.this")}</option>
                              <option value="following">{t("seriesModes.following")}</option>
                              <option value="all">{t("seriesModes.all")}</option>
                            </select>
                          </label>
                          <label className="flex flex-col gap-1 text-xs font-medium text-[color:var(--tpl-muted)]">
                            <span>{t("seriesNewDate")}</span>
                            <input name="date" type="date" required className="min-h-11 rounded-xl border border-[color:var(--tpl-control-border)] bg-[color:var(--tpl-field-bg)] px-3 py-2 text-base" />
                          </label>
                          <label className="flex flex-col gap-1 text-xs font-medium text-[color:var(--tpl-muted)]">
                            <span>{t("seriesNewTime")}</span>
                            <input name="time" type="time" required className="min-h-11 rounded-xl border border-[color:var(--tpl-control-border)] bg-[color:var(--tpl-field-bg)] px-3 py-2 text-base" />
                          </label>
                          <button
                            type="submit"
                            aria-label={`${t("seriesReschedule")} ${occurrence.reference}`}
                            className="inline-flex min-h-11 items-center rounded-full border border-[color:var(--tpl-primary-border)] px-4 text-sm font-semibold text-[color:var(--tpl-accent)]"
                          >
                            {t("seriesReschedule")}
                          </button>
                        </form>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}

        <div className="flex flex-wrap items-center gap-3">
          <a
            href={`/api/ics/booking/${booking.id}?token=${encodeURIComponent(token)}`}
            className="inline-flex min-h-11 items-center rounded-full border border-[color:var(--tpl-primary-border)] px-4 text-sm font-semibold text-[color:var(--tpl-accent)] transition-colors hover:bg-[color:var(--tpl-primary-soft)]"
          >
            {t("addToCalendar")}
          </a>
        </div>

        <div className="flex flex-wrap gap-3">
          <Link href="/" className="inline-flex min-h-11 items-center text-sm font-semibold text-[color:var(--tpl-primary)]">
            {common("backHomeArrow")}
          </Link>
          <Link href="/reservar" className="inline-flex min-h-11 items-center text-sm font-semibold text-[color:var(--tpl-primary)]">
            {t("bookAgain")}
          </Link>
        </div>
      </main>
      <PublicFooter name={businessName} city={settings?.city} email={settings?.email} phone={settings?.phone} />
    </div>
  );
}
