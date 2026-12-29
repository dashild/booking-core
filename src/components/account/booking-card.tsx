import Link from "next/link";
import { useTranslations } from "next-intl";

import { BookingStatusPill } from "./account-ui";
import type {
  CustomerBookingCardData,
  CustomerBookingCardItem,
} from "./booking-view";

export type { CustomerBookingCardData, CustomerBookingCardItem };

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
  const formatMoney = (amountCents: number, itemCurrency?: string) =>
    new Intl.NumberFormat(locale, {
      style: "currency",
      currency: itemCurrency || booking.currency || currency,
    }).format(amountCents / 100);

  const serviceNames = Array.from(
    new Set(booking.items.map((item) => item.serviceName).filter(Boolean)),
  );
  const heading =
    serviceNames.length > 0 ? serviceNames.join(" · ") : "—";
  const multiItem = booking.items.length > 1;

  return (
    <article className="flex flex-col gap-3 rounded-2xl border border-[color:var(--tpl-border)] bg-[color:var(--tpl-surface)] p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <p className="text-xs uppercase tracking-[0.2em] text-[color:var(--tpl-muted)]">
            {booking.reference}
          </p>
          <h3 className="mt-1 text-lg font-semibold text-[color:var(--tpl-text)]">
            {heading}
          </h3>
        </div>
        <BookingStatusPill status={booking.status} />
      </div>

      {multiItem ? (
        <ul className="flex flex-col gap-2 text-sm">
          {booking.items.map((item) => (
            <li
              key={item.id}
              className="rounded-xl border border-[color:var(--tpl-border)] bg-[color:var(--tpl-card)] p-3"
            >
              <p className="font-semibold text-[color:var(--tpl-text)]">
                {item.serviceName}
              </p>
              <dl className="mt-1 grid gap-1.5 text-[color:var(--tpl-muted)] sm:grid-cols-2">
                <div>
                  <dt className="inline">{t("date")}: </dt>
                  <dd className="inline capitalize">
                    {dateFormatter.format(item.startsAt)}
                  </dd>
                </div>
                <div>
                  <dt className="inline">{t("time")}: </dt>
                  <dd className="inline">
                    {timeFormatter.format(item.startsAt)}–
                    {timeFormatter.format(item.endsAt)}
                  </dd>
                </div>
                <div>
                  <dt className="inline">{t("professional")}: </dt>
                  <dd className="inline">
                    {item.staffName ?? t("unassigned")}
                  </dd>
                </div>
                {item.resourceNames.length > 0 ? (
                  <div>
                    <dt className="inline">{t("resource")}: </dt>
                    <dd className="inline">{item.resourceNames.join(", ")}</dd>
                  </div>
                ) : null}
                <div>
                  <dt className="inline">{t("price")}: </dt>
                  <dd className="inline">
                    {formatMoney(item.priceCents, item.currency)}
                  </dd>
                </div>
              </dl>
            </li>
          ))}
        </ul>
      ) : (
        <dl className="grid gap-1.5 text-sm text-[color:var(--tpl-muted)] sm:grid-cols-2">
          <div>
            <dt className="inline text-[color:var(--tpl-muted)]">
              {t("date")}:{" "}
            </dt>
            <dd className="inline capitalize">
              {dateFormatter.format(booking.startsAt)}
            </dd>
          </div>
          <div>
            <dt className="inline text-[color:var(--tpl-muted)]">
              {t("time")}:{" "}
            </dt>
            <dd className="inline">
              {timeFormatter.format(booking.startsAt)}–
              {timeFormatter.format(booking.endsAt)}
            </dd>
          </div>
          <div>
            <dt className="inline text-[color:var(--tpl-muted)]">
              {t("professional")}:{" "}
            </dt>
            <dd className="inline">
              {booking.items[0]?.staffName ?? t("unassigned")}
            </dd>
          </div>
          {booking.items[0]?.resourceNames.length ? (
            <div>
              <dt className="inline text-[color:var(--tpl-muted)]">
                {t("resource")}:{" "}
              </dt>
              <dd className="inline">
                {booking.items[0].resourceNames.join(", ")}
              </dd>
            </div>
          ) : null}
          <div>
            <dt className="inline text-[color:var(--tpl-muted)]">
              {t("price")}:{" "}
            </dt>
            <dd className="inline">
              {formatMoney(
                booking.items[0]?.priceCents ?? booking.priceCents,
                booking.items[0]?.currency,
              )}
            </dd>
          </div>
        </dl>
      )}

      <div>
        <Link
          href={`/cuenta/citas/${booking.id}`}
          className="inline-flex min-h-11 items-center rounded-full border border-[color:var(--tpl-control-border)] px-4 text-sm font-semibold text-[color:var(--tpl-text)] transition-colors hover:border-[color:var(--tpl-primary)] hover:text-[color:var(--tpl-primary)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[color:var(--tpl-primary)]"
        >
          {past ? t("detail") : t("manage")}
        </Link>
      </div>
    </article>
  );
}
