import Link from "next/link";
import { getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";

import { AccountNav } from "../../components/account/account-nav";
import { AccountNotice } from "../../components/account/account-ui";
import { CustomerBookingCard } from "../../components/account/booking-card";
import { mapBookingCardData } from "../../components/account/booking-view";
import {
  ACTIVE_BOOKING_DISPLAY_STATUSES,
  displayStatusWhere,
} from "../../domain/booking-status-view";
import { getPrimaryCustomerPhone } from "../../domain/customer-contacts";
import { getCustomerAccount } from "../../lib/account";
import { prisma } from "../../lib/prisma";

export const dynamic = "force-dynamic";

export default async function CustomerHomePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const t = await getTranslations("account.home");
  const { user, customer } = await getCustomerAccount("/cuenta");
  if (!customer) redirect("/cuenta/perfil?completar=1");

  const settings = await prisma.businessSettings.findUnique({
    where: { id: 1 },
    select: {
      timezone: true,
      locale: true,
      currency: true,
      onlineBooking: true,
      name: true,
      phone: true,
      email: true,
    },
  });
  const timezone = settings?.timezone ?? "Europe/Madrid";
  const locale = settings?.locale ?? "es-ES";
  const currency = settings?.currency ?? "EUR";
  const now = new Date();
  const [primaryContacts, activeBookings] = await Promise.all([
    prisma.customerContact.findMany({
      where: { customerId: customer.id, isPrimary: true },
      select: { type: true, value: true, isPrimary: true },
    }),
    prisma.booking.findMany({
      where: {
        customerId: customer.id,
        OR: ACTIVE_BOOKING_DISPLAY_STATUSES.map(displayStatusWhere),
      },
      select: {
        id: true,
        reference: true,
        commercialStatus: true,
        fulfillmentStatus: true,
        priceCents: true,
        currency: true,
        envelope: { select: { envelopeFrom: true, envelopeUntil: true } },
        items: {
          orderBy: { order: "asc" },
          select: {
            id: true,
            order: true,
            startsAt: true,
            endsAt: true,
            durationMinutes: true,
            priceCents: true,
            currency: true,
            serviceNameSnapshot: true,
            staffNameSnapshot: true,
            fulfillment: true,
            service: { select: { name: true } },
            staff: { select: { firstName: true, lastName: true } },
          resourceExclusiveAllocations: {
            where: { releasedAt: null },
            select: {
              releasedAt: true,
              resource: { select: { name: true, visibleToCustomer: true } },
            },
          },
          resourceSharedUsages: {
            where: { releasedAt: null },
            select: {
              releasedAt: true,
              resource: { select: { name: true, visibleToCustomer: true } },
            },
          },
          },
        },
      },
    }),
  ]);
  const primaryPhone = getPrimaryCustomerPhone(primaryContacts);
  const upcoming = activeBookings
    .map((booking) => mapBookingCardData(booking, currency))
    .filter((booking) => booking.startsAt.getTime() >= now.getTime())
    .sort((left, right) => left.startsAt.getTime() - right.startsAt.getTime())
    .slice(0, 3);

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
              {t("greeting", { name: customer.firstName })}
            </h1>
            <p className="mt-3 text-sm text-[color:var(--tpl-muted)]">
              {t("subtitle", { business: settings?.name ?? "el negocio" })}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/reservar"
              className="inline-flex min-h-12 items-center justify-center rounded-full bg-[color:var(--tpl-primary)] px-5 text-sm font-extrabold uppercase tracking-wider text-[color:var(--tpl-on-primary)] transition-colors hover:bg-[color:var(--tpl-accent)] hover:text-[color:var(--tpl-on-accent)]"
            >
              {t("bookNew")}
            </Link>
            <Link
              href="/cuenta/perfil"
              className="inline-flex min-h-12 items-center justify-center rounded-full border border-[color:var(--tpl-control-border)] px-5 text-sm font-semibold text-[color:var(--tpl-text)] transition-colors hover:border-[color:var(--tpl-primary)] hover:text-[color:var(--tpl-primary)]"
            >
              {t("editProfile")}
            </Link>
          </div>
        </div>

        {params.verificado === "1" ? (
          <AccountNotice>{t("verified")}</AccountNotice>
        ) : null}

        <section aria-labelledby="upcoming-heading" className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-3">
            <h2 id="upcoming-heading" className="tpl-display text-4xl leading-none text-[color:var(--tpl-text)]">
              {t("upcomingTitle")}
            </h2>
            <Link
              href="/cuenta/citas"
              className="inline-flex min-h-11 items-center text-sm font-semibold text-[color:var(--tpl-primary)] underline underline-offset-4 hover:text-[color:var(--tpl-accent)]"
            >
              {t("viewAll")}
            </Link>
          </div>
          {upcoming.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[color:var(--tpl-control-border)] bg-[color:var(--tpl-surface)] p-6 text-sm text-[color:var(--tpl-muted)]">
              {t("upcomingEmpty")}{" "}
              {settings?.onlineBooking ? (
                <Link href="/reservar" className="font-semibold text-[color:var(--tpl-primary)] underline underline-offset-4">
                  {t("bookNext")}
                </Link>
              ) : (
                t("contactToBook")
              )}
            </div>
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

        <section className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-2xl border border-[color:var(--tpl-border)] bg-[color:var(--tpl-surface)] p-5">
            <h2 className="tpl-display text-3xl leading-none text-[color:var(--tpl-text)]">{t("dataTitle")}</h2>
            <p className="mt-2 text-sm text-[color:var(--tpl-muted)]">
              {customer.firstName} {customer.lastName}
              <br />
              {primaryPhone}
              <br />
              {user.email}
            </p>
            <Link
              href="/cuenta/perfil"
              className="mt-4 inline-flex min-h-11 items-center text-sm font-semibold text-[color:var(--tpl-primary)] underline underline-offset-4 hover:text-[color:var(--tpl-accent)]"
            >
              {t("updateProfile")}
            </Link>
            <Link
              href="/cuenta/reclamar"
              className="ml-4 mt-4 inline-flex min-h-11 items-center text-sm font-semibold text-[color:var(--tpl-primary)] underline underline-offset-4 hover:text-[color:var(--tpl-accent)]"
            >
              {t("claimLegacy")}
            </Link>
          </div>
          <div className="rounded-2xl border border-[color:var(--tpl-border)] bg-[color:var(--tpl-surface)] p-5">
            <h2 className="tpl-display text-3xl leading-none text-[color:var(--tpl-text)]">{t("helpTitle")}</h2>
            <p className="mt-2 text-sm text-[color:var(--tpl-muted)]">
              {t("helpBody")}
            </p>
            <div className="mt-4 flex flex-col gap-1 text-sm">
              {settings?.phone ? (
                <a href={`tel:${settings.phone}`} className="inline-flex min-h-11 items-center font-semibold text-[color:var(--tpl-primary)]">
                  {settings.phone}
                </a>
              ) : null}
              {settings?.email ? (
                <a href={`mailto:${settings.email}`} className="inline-flex min-h-11 items-center break-all font-semibold text-[color:var(--tpl-primary)]">
                  {settings.email}
                </a>
              ) : null}
            </div>
          </div>
        </section>
      </main>
    </>
  );
}
