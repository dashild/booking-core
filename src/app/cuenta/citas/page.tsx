import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";

import { AccountNav } from "../../../components/account/account-nav";
import { CustomerBookingCard } from "../../../components/account/booking-card";
import { LocaleSelector } from "../../../components/i18n/locale-selector";
import { getCustomerAccount } from "../../../lib/account";
import { prisma } from "../../../lib/prisma";

export const dynamic = "force-dynamic";

export default async function CustomerBookingsPage() {
  const { customer } = await getCustomerAccount("/cuenta/citas");
  if (!customer) redirect("/cuenta/perfil?completar=1");
  const t = await getTranslations("account.bookings");

  const [settings, bookings] = await Promise.all([
    prisma.businessSettings.findUnique({
      where: { id: 1 },
      select: { timezone: true, locale: true, currency: true, onlineBooking: true },
    }),
    prisma.booking.findMany({
      where: { customerId: customer.id },
      orderBy: { startsAt: "desc" },
      include: {
        service: { select: { name: true } },
        staff: { select: { firstName: true, lastName: true } },
      },
    }),
  ]);
  const timezone = settings?.timezone ?? "Europe/Madrid";
  const locale = settings?.locale ?? "es-ES";
  const currency = settings?.currency ?? "EUR";
  const now = new Date();
  const upcoming = bookings
    .filter(
      (booking) =>
        booking.startsAt.getTime() >= now.getTime() &&
        (booking.status === "pending" || booking.status === "confirmed" || booking.status === "in_progress"),
    )
    .reverse();
  const history = bookings.filter((booking) => !upcoming.some((entry) => entry.id === booking.id));

  return (
    <>
      <AccountNav />
      <main id="contenido" className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-8 px-4 py-10 sm:px-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.28em] text-[color:var(--tpl-primary)]">
              {t("eyebrow")}
            </p>
            <h1 className="tpl-display mt-1 text-5xl leading-none text-[color:var(--tpl-text)] sm:text-6xl">
              {t("title")}
            </h1>
          </div>
          <div className="flex flex-wrap items-center gap-3">
            <LocaleSelector />
            {settings?.onlineBooking ? (
              <Link
                href="/reservar"
                className="inline-flex min-h-12 items-center justify-center rounded-full bg-[color:var(--tpl-primary)] px-5 text-sm font-extrabold uppercase tracking-wider text-[color:var(--tpl-on-primary)] transition-colors hover:bg-[color:var(--tpl-accent)] hover:text-[color:var(--tpl-on-accent)]"
              >
                {t("bookNew")}
              </Link>
            ) : null}
          </div>
        </div>

        <section aria-labelledby="upcoming-heading" className="flex flex-col gap-4">
          <h2 id="upcoming-heading" className="tpl-display text-4xl leading-none text-[color:var(--tpl-text)]">
            {t("upcoming")}
          </h2>
          {upcoming.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-[color:var(--tpl-control-border)] bg-[color:var(--tpl-surface)] p-5 text-sm text-[color:var(--tpl-muted)]">
              {t("upcomingEmpty")}
            </p>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {upcoming.map((booking) => (
                <CustomerBookingCard
                  key={booking.id}
                  booking={booking}
                  timezone={timezone}
                  locale={locale}
                  currency={currency}
                />
              ))}
            </div>
          )}
        </section>

        <section aria-labelledby="history-heading" className="flex flex-col gap-4">
          <h2 id="history-heading" className="tpl-display text-4xl leading-none text-[color:var(--tpl-text)]">
            {t("history")}
          </h2>
          {history.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-[color:var(--tpl-control-border)] bg-[color:var(--tpl-surface)] p-5 text-sm text-[color:var(--tpl-muted)]">
              {t("historyEmpty")}
            </p>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {history.map((booking) => (
                <CustomerBookingCard
                  key={booking.id}
                  booking={booking}
                  timezone={timezone}
                  locale={locale}
                  currency={currency}
                  past
                />
              ))}
            </div>
          )}
        </section>
      </main>
    </>
  );
}
