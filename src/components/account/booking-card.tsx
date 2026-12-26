import Link from "next/link";
import { useTranslations } from "next-intl";
import type { BookingStatus } from "@prisma/client";

import { BookingStatusPill } from "./account-ui";

export interface CustomerBookingCardData {
  id: string;
  reference: string;
  status: BookingStatus;
  startsAt: Date;
  endsAt: Date;
  priceCents: number;
  service: { name: string };
  staff: { firstName: string; lastName: string } | null;
}

export function CustomerBookingCard({
  booking,
  timezone,
  locale,
  currency,
  past = false,
}: {
  booking: CustomerBookingCardData;
  timezone: string;
  locale: string;
  currency: string;
  past?: boolean;
}) {
  const t = useTranslations("account.bookings.card");
  const dateFormatter = new Intl.DateTimeFormat(locale, {
    timeZone: timezone,
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  const timeFormatter = new Intl.DateTimeFormat(locale, {
    timeZone: timezone,
    hour: "2-digit",
    minute: "2-digit",
  });
  const money = new Intl.NumberFormat(locale, { style: "currency", currency });
  return (
    <article className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-[#171717] p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-xs uppercase tracking-[0.2em] text-[#e7e1d6]/65">
            {booking.reference}
          </p>
          <h3 className="mt-1 text-lg font-semibold text-[#f8f3ea]">
            {booking.service.name}
          </h3>
        </div>
        <BookingStatusPill status={booking.status} />
      </div>
      <dl className="grid gap-1.5 text-sm text-[#e7e1d6]/80 sm:grid-cols-2">
        <div>
          <dt className="inline text-[#e7e1d6]/65">{t("date")}: </dt>
          <dd className="inline capitalize">{dateFormatter.format(booking.startsAt)}</dd>
        </div>
        <div>
          <dt className="inline text-[#e7e1d6]/65">{t("time")}: </dt>
          <dd className="inline">
            {timeFormatter.format(booking.startsAt)}–{timeFormatter.format(booking.endsAt)}
          </dd>
        </div>
        <div>
          <dt className="inline text-[#e7e1d6]/65">{t("professional")}: </dt>
          <dd className="inline">
            {booking.staff
              ? `${booking.staff.firstName} ${booking.staff.lastName}`
              : t("unassigned")}
          </dd>
        </div>
        <div>
          <dt className="inline text-[#e7e1d6]/65">{t("price")}: </dt>
          <dd className="inline">{money.format(booking.priceCents / 100)}</dd>
        </div>
      </dl>
      <div>
        <Link
          href={`/cuenta/citas/${booking.id}`}
          className="inline-flex min-h-11 items-center rounded-full border border-white/15 px-4 text-sm font-semibold text-[#f4efe6] transition-colors hover:border-[#f59e0b] hover:text-[#f59e0b] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f59e0b]"
        >
          {past ? t("detail") : t("manage")}
        </Link>
      </div>
    </article>
  );
}
