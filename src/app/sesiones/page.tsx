import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";

import { PublicFooter } from "../../components/public/public-footer";
import { PublicHeader } from "../../components/public/public-header";
import { catalogText } from "../../domain/catalog-translations";
import { formatCalendarDate, formatTime } from "../../domain/calendar";
import { dateInTimeZone } from "../../domain/availability";
import { safeImageUrl } from "../../lib/media-url";
import { prisma } from "../../lib/prisma";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("public.sessions");
  return { title: t("title"), description: t("metaDescription") };
}

export default async function PublicSessionsPage() {
  const t = await getTranslations("public.sessions");
  const bookingT = await getTranslations("public.booking");
  const [settings, sessions] = await Promise.all([
    prisma.businessSettings.findUnique({ where: { id: 1 } }),
    prisma.groupSession.findMany({
      where: { active: true, archivedAt: null, visibility: "open", endsAt: { gt: new Date() } },
      orderBy: [{ startsAt: "asc" }, { id: "asc" }],
      take: 60,
      select: {
        id: true,
        name: true,
        description: true,
        startsAt: true,
        endsAt: true,
        priceMode: true,
        priceCents: true,
        currency: true,
        capacityMin: true,
        capacityMax: true,
        service: { select: { name: true, translations: true } },
        staff: { select: { firstName: true, lastName: true } },
        resource: { select: { name: true, visibleToCustomer: true } },
        seats: {
          where: { status: { in: ["held", "booked", "attended", "no_show"] } },
          select: { id: true },
        },
      },
    }),
  ]);
  const timezone = settings?.timezone ?? "Europe/Madrid";
  const locale = settings?.locale ?? "es-ES";
  const businessName = settings?.name ?? "Booking Core";
  const onlineBooking = settings?.onlineBooking ?? false;

  return (
    <div className="tpl-page flex min-h-svh flex-col bg-[color:var(--tpl-background)] text-[color:var(--tpl-text)]">
      <PublicHeader
        name={businessName}
        logoUrl={safeImageUrl(settings?.logoUrl)}
        onlineBooking={onlineBooking}
        phone={settings?.phone}
        homePrefix="/"
      />
      <main id="contenido" className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-6 px-4 py-8 sm:py-12">
        <div>
          <p className="mb-2 text-xs font-bold uppercase tracking-[0.28em] text-[color:var(--tpl-primary)]">
            {t("eyebrow")}
          </p>
          <h1 className="tpl-display text-5xl leading-none sm:text-6xl">{t("title")}</h1>
          <p className="mt-3 text-sm text-[color:var(--tpl-muted)]">{t("intro")}</p>
        </div>
        {!onlineBooking ? (
          <p className="rounded-2xl border border-dashed border-[color:var(--tpl-control-border)] bg-[color:var(--tpl-surface)] p-5 text-sm text-[color:var(--tpl-muted)]">
            {bookingT("onlineDisabled")}
          </p>
        ) : sessions.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-[color:var(--tpl-control-border)] bg-[color:var(--tpl-surface)] p-5 text-sm text-[color:var(--tpl-muted)]">
            {t("empty")}
          </p>
        ) : (
          <ul className="grid gap-4 sm:grid-cols-2">
            {sessions.map((session) => {
              const occupied = session.seats.length;
              const remaining = Math.max(0, session.capacityMax - occupied);
              const serviceName = session.service
                ? catalogText(session.service.name, session.service.translations, locale, "name") ?? session.service.name
                : null;
              const money = new Intl.NumberFormat(locale, { style: "currency", currency: session.currency || settings?.currency || "EUR" });
              return (
                <li key={session.id} className="flex flex-col gap-2 rounded-2xl border border-[color:var(--tpl-border)] bg-[color:var(--tpl-surface)] p-5">
                  <h2 className="tpl-display text-3xl leading-none">{session.name}</h2>
                  <p className="text-sm text-[color:var(--tpl-muted)]">
                    {formatCalendarDate(dateInTimeZone(session.startsAt, timezone), locale, { weekday: "long" })} ·{" "}
                    {formatTime(session.startsAt, timezone, locale)}–{formatTime(session.endsAt, timezone, locale)}
                  </p>
                  {session.description ? <p className="text-sm">{session.description}</p> : null}
                  <p className="text-sm text-[color:var(--tpl-muted)]">
                    {session.priceMode === "fixed"
                      ? t("fixedPrice", { price: money.format(session.priceCents / 100) })
                      : t("perPlacePrice", { price: money.format(session.priceCents / 100) })}
                  </p>
                  {serviceName ? <p className="text-xs text-[color:var(--tpl-muted)]">{serviceName}</p> : null}
                  {session.staff ? (
                    <p className="text-xs text-[color:var(--tpl-muted)]">
                      {session.staff.firstName} {session.staff.lastName}
                    </p>
                  ) : null}
                  {session.resource?.visibleToCustomer ? (
                    <p className="text-xs text-[color:var(--tpl-muted)]">{session.resource.name}</p>
                  ) : null}
                  <p className="text-sm font-medium">
                    {remaining > 0 ? t("placesAvailable", { count: remaining }) : t("full")}
                  </p>
                  <div className="mt-2">
                    <Link
                      href={`/sesiones/${session.id}`}
                      aria-label={t("enrollActionFor", { name: session.name })}
                      className="inline-flex min-h-11 items-center rounded-full bg-[color:var(--tpl-primary)] px-4 text-sm font-extrabold uppercase tracking-wider text-[color:var(--tpl-on-primary)]"
                    >
                      {t("enrollAction")}
                    </Link>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        <div className="flex flex-wrap gap-3 text-sm">
          <Link href="/reservar" className="font-semibold text-[color:var(--tpl-primary)] underline underline-offset-4">
            {t("bookIndividual")}
          </Link>
          <Link href="/lista-espera" className="font-semibold text-[color:var(--tpl-primary)] underline underline-offset-4">
            {t("waitlist")}
          </Link>
        </div>
      </main>
      <PublicFooter name={businessName} city={settings?.city} email={settings?.email} phone={settings?.phone} />
    </div>
  );
}
