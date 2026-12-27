import Link from "next/link";
import { getTranslations } from "next-intl/server";

import { PublicHeader } from "../../../components/public/public-header";
import { PublicFooter } from "../../../components/public/public-footer";
import { ScrollToTop } from "../../../components/public/scroll-to-top";
import { formatCalendarDate, formatTime } from "../../../domain/calendar";
import { dateInTimeZone } from "../../../domain/availability";
import { getBookingForGuestToken } from "../../../domain/guest-access";
import { safeImageUrl } from "../../../lib/media-url";
import { prisma } from "../../../lib/prisma";
import type { BookingStatus } from "@prisma/client";

export const dynamic = "force-dynamic";

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function ConfirmationPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const token = first(params.token)?.trim();
  const t = await getTranslations("public.confirmation");
  const common = await getTranslations("common.actions");

  const [settings, booking] = await Promise.all([
    prisma.businessSettings.findUnique({ where: { id: 1 } }),
    token ? getBookingForGuestToken(token) : Promise.resolve(null),
  ]);

  const onlineBooking = settings?.onlineBooking ?? false;
  const logo = safeImageUrl(settings?.logoUrl);
  const businessName = settings?.name ?? "Booking Core";

  if (!booking) {
    return (
      <div className="tpl-page min-h-svh bg-[color:var(--tpl-background)] text-[color:var(--tpl-text)]">
        <PublicHeader
          name={businessName}
          logoUrl={logo}
          onlineBooking={onlineBooking}
          phone={settings?.phone}
          homePrefix="/"
        />
        <main id="contenido" className="mx-auto flex min-h-[70svh] max-w-xl flex-col justify-center gap-4 px-4 py-12">
          <h1 className="tpl-display text-5xl leading-none">{t("invalidTitle")}</h1>
          <p role="alert" className="text-sm text-[color:var(--tpl-muted)]">
            {t("invalidDescription")}
          </p>
          <Link href="/" className="inline-flex min-h-11 items-center text-sm font-semibold text-[color:var(--tpl-primary)]">
            {common("backHomeArrow")}
          </Link>
        </main>
      </div>
    );
  }

  const timezone = settings?.timezone ?? "Europe/Madrid";
  const locale = settings?.locale ?? "es-ES";
  const currency = settings?.currency ?? "EUR";
  const day = dateInTimeZone(booking.startsAt, timezone);
  const money = new Intl.NumberFormat(locale, { style: "currency", currency });
  const confirmed =
    booking.status !== "pending" &&
    booking.status !== "cancelled" &&
    booking.status !== "expired";
  const statusLabels: Record<BookingStatus, string> = {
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
          <h1 className="tpl-display text-5xl leading-none sm:text-6xl">
            {t("registeredTitle")}
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-[color:var(--tpl-muted)]">
            {confirmed ? t("confirmedIntro") : t("pendingIntro")}
          </p>
        </div>

        <section className="rounded-2xl border border-[color:var(--tpl-border)] bg-[color:var(--tpl-surface)] p-5 text-sm sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[color:var(--tpl-border)] pb-4">
            <div>
              <p className="text-xs uppercase tracking-[0.2em] text-[color:var(--tpl-muted)]">
                {t("reference")}
              </p>
              <p className="tpl-display mt-1 text-3xl leading-none text-[color:var(--tpl-primary)]">
                {booking.reference}
              </p>
            </div>
            <span
              className={`rounded-full border px-3 py-1 text-xs font-semibold ${
                booking.status === "cancelled"
                  ? "border-[color:var(--tpl-danger-border)] bg-[color:var(--tpl-danger-bg)] text-[color:var(--tpl-danger)]"
                  : confirmed
                    ? "border-[color:var(--tpl-primary-border)] bg-[color:var(--tpl-primary-soft)] text-[color:var(--tpl-accent)]"
                    : "border-[color:var(--tpl-warning-border)] bg-[color:var(--tpl-warning-bg)] text-[color:var(--tpl-warning)]"
              }`}
            >
              {statusLabels[booking.status] ?? booking.status}
            </span>
          </div>

          <dl className="mt-4 grid gap-x-6 gap-y-3 sm:grid-cols-2">
            {[
              [t("customer"), `${booking.customer.firstName} ${booking.customer.lastName}`],
              [t("service"), booking.service.name],
              [
                t("professional"),
                booking.staff
                  ? `${booking.staff.firstName} ${booking.staff.lastName}`
                  : t("unassignedProfessional"),
              ],
              [t("duration"), t("durationMinutes", { minutes: booking.durationMinutes })],
              [
                t("date"),
                `${formatCalendarDate(day, locale, { weekday: "long" })} · ${formatTime(booking.startsAt, timezone, locale)}–${formatTime(booking.endsAt, timezone, locale)}`,
              ],
              [t("estimatedPrice"), money.format(booking.priceCents / 100)],
            ].map(([label, value]) => (
              <div key={label} className="flex flex-col gap-0.5">
                <dt className="text-xs uppercase tracking-wider text-[color:var(--tpl-muted)]">
                  {label}
                </dt>
                <dd className="font-medium text-[color:var(--tpl-text)]">{value}</dd>
              </div>
            ))}
          </dl>
        </section>

        {settings?.confirmationMessage ? (
          <p className="rounded-2xl border border-[color:var(--tpl-primary-border)] bg-[color:var(--tpl-primary-soft)] p-4 text-sm text-[color:var(--tpl-text)]">
            {settings.confirmationMessage}
          </p>
        ) : null}

        <p className="text-sm text-[color:var(--tpl-muted)]">
          {booking.status === "pending" &&
          booking.guestVerificationRequired &&
          !booking.guestEmailVerifiedAt
            ? t("verifyEmailHint")
            : booking.status === "pending"
              ? t("pendingReviewHint")
              : t("saveReferenceHint")}
        </p>

        <div className="flex flex-wrap gap-3">
          <Link
            href="/"
            className="inline-flex min-h-12 items-center rounded-full border border-[color:var(--tpl-control-border)] px-5 text-sm font-semibold text-[color:var(--tpl-text)] transition-colors hover:border-[color:var(--tpl-primary)] hover:text-[color:var(--tpl-primary)]"
          >
            {t("backHomePlain")}
          </Link>
          <Link
            href="/reservar"
            className="inline-flex min-h-12 items-center rounded-full bg-[color:var(--tpl-primary)] px-5 text-sm font-extrabold uppercase tracking-wider text-[color:var(--tpl-on-primary)] transition-colors hover:bg-[color:var(--tpl-accent)] hover:text-[color:var(--tpl-on-accent)]"
          >
            {t("bookAnother")}
          </Link>
          <Link
            href="/cuenta"
            className="inline-flex min-h-12 items-center rounded-full border border-[color:var(--tpl-control-border)] px-5 text-sm font-semibold text-[color:var(--tpl-text)] transition-colors hover:border-[color:var(--tpl-primary)] hover:text-[color:var(--tpl-primary)]"
          >
            {t("accessAccount")}
          </Link>
        </div>
      </main>
      <PublicFooter
        name={businessName}
        city={settings?.city}
        email={settings?.email}
        phone={settings?.phone}
      />
    </div>
  );
}
