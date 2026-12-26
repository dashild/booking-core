import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";

import type { BookingStatus } from "@prisma/client";

import { PublicFooter } from "../../../components/public/public-footer";
import { PublicHeader } from "../../../components/public/public-header";
import { ScrollToTop } from "../../../components/public/scroll-to-top";
import { dateInTimeZone } from "../../../domain/availability";
import { formatCalendarDate, formatTime } from "../../../domain/calendar";
import { getBookingForGuestToken } from "../../../domain/guest-access";
import { safeImageUrl } from "../../../lib/media-url";
import { prisma } from "../../../lib/prisma";
import { cancelGuestBookingAction } from "./actions";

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
      <div className="barber-page flex min-h-svh flex-col bg-[#0b0b0c] text-[#f4efe6]">
        <PublicHeader
          name={businessName}
          logoUrl={logo}
          onlineBooking={onlineBooking}
          phone={settings?.phone}
          homePrefix="/"
        />
        <main id="contenido" className="mx-auto flex min-h-[70svh] max-w-xl flex-col justify-center gap-4 px-4 py-12">
          <h1 className="barber-display text-5xl leading-none">{t("title")}</h1>
          <p role="alert" className="text-sm text-[#e7e1d6]/70">
            {t("invalidLink")}
          </p>
          <Link href="/" className="inline-flex min-h-11 items-center text-sm font-semibold text-[#f59e0b]">
            {common("backHomeArrow")}
          </Link>
        </main>
      </div>
    );
  }

  const day = dateInTimeZone(booking.startsAt, timezone);
  const money = new Intl.NumberFormat(locale, { style: "currency", currency });
  const active = booking.status === "pending" || booking.status === "confirmed";
  const error = first(query.error);
  const cancelled = query.cancelada === "1";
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
    <div className="barber-page flex min-h-svh flex-col bg-[#0b0b0c] text-[#f4efe6]">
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
          <p className="mb-2 text-xs font-bold uppercase tracking-[0.28em] text-[#f59e0b]">
            {businessName}
          </p>
          <h1 className="barber-display text-5xl leading-none text-[#f8f3ea] sm:text-6xl">{t("title")}</h1>
          <p className="mt-3 text-sm text-[#e7e1d6]/70">
            {t("reference", { reference: booking.reference })}
          </p>
        </div>

        {cancelled ? (
          <p role="status" className="rounded-xl border border-emerald-400/30 bg-emerald-400/10 p-3 text-sm text-emerald-200">
            {t("cancelledNotice")}
          </p>
        ) : null}
        {error === "rate" ? (
          <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
            {t("errors.rate")}
          </p>
        ) : null}
        {error === "motivo" ? (
          <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
            {t("errors.reasonTooLong")}
          </p>
        ) : null}
        {error === "cancel" ? (
          <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
            {t("errors.cancel")}
          </p>
        ) : null}

        <section className="rounded-2xl border border-white/10 bg-[#171717] p-5 text-sm sm:p-6">
          <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
            {[
              [t("labels.customer"), `${booking.customer.firstName} ${booking.customer.lastName}`],
              [t("labels.service"), booking.service.name],
              [
                t("labels.professional"),
                booking.staff
                  ? `${booking.staff.firstName} ${booking.staff.lastName}`
                  : t("labels.unassignedProfessional"),
              ],
              [t("labels.status"), statusLabels[booking.status]],
              [
                t("labels.date"),
                `${formatCalendarDate(day, locale, { weekday: "long" })} · ${formatTime(booking.startsAt, timezone, locale)}–${formatTime(booking.endsAt, timezone, locale)}`,
              ],
              [t("labels.estimatedPrice"), money.format(booking.priceCents / 100)],
            ].map(([label, value]) => (
              <div key={label} className="flex flex-col gap-0.5">
                <dt className="text-xs uppercase tracking-wider text-[#e7e1d6]/65">{label}</dt>
                <dd className="font-medium text-[#f4efe6]">{value}</dd>
              </div>
            ))}
          </dl>
          {booking.customerNotes ? (
            <div className="mt-5 border-t border-white/10 pt-4 text-sm">
              <p className="text-xs uppercase tracking-wider text-[#e7e1d6]/65">{t("labels.notes")}</p>
              <p className="mt-1 whitespace-pre-wrap text-[#e7e1d6]/80">{booking.customerNotes}</p>
            </div>
          ) : null}
        </section>

        {active && settings?.allowCancellation ? (
          <section className="rounded-2xl border border-white/10 bg-[#171717] p-5">
            <h2 className="barber-display text-3xl leading-none text-[#f8f3ea]">{t("cancelTitle")}</h2>
            <p className="mt-2 text-sm text-[#e7e1d6]/70">
              {t("cancelDescription")}
            </p>
            <form action={cancelGuestBookingAction} className="mt-4 flex flex-col gap-3">
              <input type="hidden" name="token" value={token} />
              <label className="flex flex-col gap-1.5 text-sm font-medium text-[#e7e1d6]">
                <span>{t("reasonLabel")}</span>
                <textarea name="reason" rows={2} maxLength={1000} className="min-h-11 w-full rounded-xl border border-white/15 bg-white/[0.04] px-3 py-2 text-base text-[#f4efe6] outline-none focus-visible:border-[#f59e0b]" />
              </label>
              <div>
                <button type="submit" className="inline-flex min-h-11 items-center justify-center rounded-full border border-red-500/40 px-4 text-sm font-semibold text-red-300 hover:bg-red-500/10">
                  {t("cancelSubmit")}
                </button>
              </div>
            </form>
          </section>
        ) : null}

        <div className="flex flex-wrap items-center gap-3">
          <a
            href={`/api/ics/booking/${booking.id}?token=${encodeURIComponent(token)}`}
            className="inline-flex min-h-11 items-center rounded-full border border-[#f59e0b]/50 px-4 text-sm font-semibold text-[#fbbf24] transition-colors hover:bg-[#f59e0b]/10"
          >
            {t("addToCalendar")}
          </a>
        </div>

        <div className="flex flex-wrap gap-3">
          <Link href="/" className="inline-flex min-h-11 items-center text-sm font-semibold text-[#f59e0b]">
            {common("backHomeArrow")}
          </Link>
          <Link href="/reservar" className="inline-flex min-h-11 items-center text-sm font-semibold text-[#f59e0b]">
            {t("bookAgain")}
          </Link>
        </div>
      </main>
      <PublicFooter name={businessName} city={settings?.city} email={settings?.email} phone={settings?.phone} />
    </div>
  );
}
