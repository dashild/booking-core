import type { Metadata } from "next";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { notFound } from "next/navigation";

import { PublicFooter } from "../../../components/public/public-footer";
import { PublicHeader } from "../../../components/public/public-header";
import { BookingSubmitButton } from "../../../components/public/booking-submit-button";
import { catalogText } from "../../../domain/catalog-translations";
import { formatCalendarDate, formatTime } from "../../../domain/calendar";
import { dateInTimeZone } from "../../../domain/availability";
import { linkCustomerForVerifiedUser } from "../../../domain/customer-accounts";
import { isCustomerOnlineBlocked } from "../../../domain/customer-contacts";
import { resolvePublicBookingCapabilities } from "../../../domain/public-booking-extensions";
import { translateDomainMessage } from "../../../i18n/translate-domain-error";
import { safeImageUrl } from "../../../lib/media-url";
import { prisma } from "../../../lib/prisma";
import { getCurrentUser } from "../../../lib/session";
import { enrollSessionPublicAction } from "../actions";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("public.sessions");
  return { title: t("title"), description: t("metaDescription") };
}

const inputClass =
  "min-h-11 w-full min-w-0 rounded-xl border border-[color:var(--tpl-control-border)] bg-[color:var(--tpl-field-bg)] px-3 py-2 text-base text-[color:var(--tpl-text)] focus-visible:border-[color:var(--tpl-primary)] focus-visible:ring-2 focus-visible:ring-[color:var(--tpl-primary)]/40";
const labelClass = "flex flex-col gap-1.5 text-sm font-medium text-[color:var(--tpl-muted)]";

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

export default async function PublicSessionDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const t = await getTranslations("public.sessions");
  const bookingT = await getTranslations("public.booking");
  const uiLocale = await getLocale();
  const [settings, session, user] = await Promise.all([
    prisma.businessSettings.findUnique({ where: { id: 1 } }),
    prisma.groupSession.findFirst({
      where: { id, active: true, archivedAt: null, visibility: "open", endsAt: { gt: new Date() } },
      include: {
        service: { select: { name: true, translations: true } },
        staff: { select: { firstName: true, lastName: true } },
        resource: { select: { name: true, visibleToCustomer: true } },
        seats: {
          where: { status: { in: ["held", "booked", "attended", "no_show"] } },
          select: { id: true },
        },
      },
    }),
    getCurrentUser(),
  ]);
  if (!session) notFound();
  const timezone = settings?.timezone ?? "Europe/Madrid";
  const locale = settings?.locale ?? "es-ES";
  const businessName = settings?.name ?? "Booking Core";
  const onlineBooking = settings?.onlineBooking ?? false;
  const capabilities = resolvePublicBookingCapabilities(settings);
  const allowGuests = capabilities.allowGuests;
  const allowRegistered = capabilities.allowRegistered;
  const money = new Intl.NumberFormat(locale, {
    style: "currency",
    currency: session.currency || settings?.currency || "EUR",
  });
  const occupied = session.seats.length;
  const remaining = Math.max(0, session.capacityMax - occupied);
  if (user) await linkCustomerForVerifiedUser(user.id);
  const linkedCustomer = user
    ? await prisma.customer.findUnique({
        where: { userId: user.id },
        select: {
          firstName: true,
          lastName: true,
          onlineBookingBlocked: true,
          onlineBookingBlockedUntil: true,
        },
      })
    : null;
  const onlineBlocked = linkedCustomer ? isCustomerOnlineBlocked(linkedCustomer) : false;
  const error = first(query.error).trim();
  const serviceName = session.service
    ? catalogText(session.service.name, session.service.translations, locale, "name") ?? session.service.name
    : null;

  return (
    <div className="tpl-page flex min-h-svh flex-col bg-[color:var(--tpl-background)] text-[color:var(--tpl-text)]">
      <PublicHeader
        name={businessName}
        logoUrl={safeImageUrl(settings?.logoUrl)}
        onlineBooking={onlineBooking}
        phone={settings?.phone}
        homePrefix="/"
      />
      <main id="contenido" className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 py-8 sm:py-12">
        <Link href="/sesiones" className="inline-flex min-h-11 w-fit items-center text-sm font-semibold text-[color:var(--tpl-muted)] underline underline-offset-4">
          {t("detailBack")}
        </Link>
        <div>
          <p className="mb-2 text-xs font-bold uppercase tracking-[0.28em] text-[color:var(--tpl-primary)]">
            {t("eyebrow")}
          </p>
          <h1 className="tpl-display text-5xl leading-none sm:text-6xl">{session.name}</h1>
        </div>
        {error ? (
          <p role="alert" className="rounded-xl border border-[color:var(--tpl-danger-border)] bg-[color:var(--tpl-danger-bg)] px-3 py-2 text-sm text-[color:var(--tpl-danger)]">
            {translateDomainMessage(uiLocale, error)}
          </p>
        ) : null}
        <section aria-labelledby="session-info-heading" className="flex flex-col gap-3 rounded-2xl border border-[color:var(--tpl-border)] bg-[color:var(--tpl-surface)] p-5 text-sm">
          <h2 id="session-info-heading" className="sr-only">{t("sessionInfo")}</h2>
          <dl className="grid gap-3 sm:grid-cols-2">
            <div>
              <dt className="text-xs uppercase tracking-wider text-[color:var(--tpl-muted)]">{t("date")}</dt>
              <dd className="font-medium">
                {formatCalendarDate(dateInTimeZone(session.startsAt, timezone), locale, { weekday: "long" })} ·{" "}
                {formatTime(session.startsAt, timezone, locale)}–{formatTime(session.endsAt, timezone, locale)}
              </dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wider text-[color:var(--tpl-muted)]">{t("price")}</dt>
              <dd className="font-medium">
                {session.priceMode === "fixed"
                  ? t("fixedPrice", { price: money.format(session.priceCents / 100) })
                  : t("perPlacePrice", { price: money.format(session.priceCents / 100) })}
              </dd>
            </div>
            {serviceName ? (
              <div>
                <dt className="text-xs uppercase tracking-wider text-[color:var(--tpl-muted)]">{t("service")}</dt>
                <dd className="font-medium">{serviceName}</dd>
              </div>
            ) : null}
            {session.staff ? (
              <div>
                <dt className="text-xs uppercase tracking-wider text-[color:var(--tpl-muted)]">{t("professional")}</dt>
                <dd className="font-medium">{session.staff.firstName} {session.staff.lastName}</dd>
              </div>
            ) : null}
            {session.resource?.visibleToCustomer ? (
              <div>
                <dt className="text-xs uppercase tracking-wider text-[color:var(--tpl-muted)]">{t("resource")}</dt>
                <dd className="font-medium">{session.resource.name}</dd>
              </div>
            ) : null}
            <div>
              <dt className="text-xs uppercase tracking-wider text-[color:var(--tpl-muted)]">{t("seatsLabel")}</dt>
              <dd className="font-medium">
                {remaining > 0 ? t("placesAvailable", { count: remaining }) : t("full")}
              </dd>
            </div>
          </dl>
          {session.description ? (
            <div>
              <p className="text-xs uppercase tracking-wider text-[color:var(--tpl-muted)]">{t("description")}</p>
              <p className="mt-1 whitespace-pre-wrap">{session.description}</p>
            </div>
          ) : null}
        </section>

        <section aria-labelledby="enroll-heading" className="flex flex-col gap-3 rounded-2xl border border-[color:var(--tpl-border)] p-5">
          <h2 id="enroll-heading" className="tpl-display text-3xl leading-none">{t("enrollHeading")}</h2>
          {!onlineBooking ? (
            <p className="rounded-xl border border-dashed border-[color:var(--tpl-control-border)] p-3 text-sm text-[color:var(--tpl-muted)]">
              {bookingT("onlineDisabled")}
            </p>
          ) : (!user && !allowGuests) || (user && !allowRegistered) ? (
            <p className="rounded-xl border border-dashed border-[color:var(--tpl-control-border)] p-3 text-sm text-[color:var(--tpl-muted)]">
              {!user ? t("loginRequired") : t("registeredRestricted")}
            </p>
          ) : onlineBlocked ? (
            <p role="alert" className="rounded-xl border border-[color:var(--tpl-danger-border)] bg-[color:var(--tpl-danger-bg)] p-3 text-sm text-[color:var(--tpl-danger)]">
              {t("blocked")}
            </p>
          ) : remaining <= 0 ? (
            <p className="text-sm text-[color:var(--tpl-muted)]">
              {t("fullNotice")}{" "}
              <Link href="/lista-espera" className="font-semibold text-[color:var(--tpl-primary)] underline underline-offset-4">
                {t("waitlist")}
              </Link>
            </p>
          ) : (
            <form action={enrollSessionPublicAction} className="grid gap-3 sm:grid-cols-2">
              <input type="hidden" name="sessionId" value={session.id} />
              {user && linkedCustomer ? (
                <p className="text-sm sm:col-span-2">
                  {bookingT.rich("bookingAs", {
                    name: `${linkedCustomer.firstName} ${linkedCustomer.lastName}`,
                    strong: (chunks) => <strong>{chunks}</strong>,
                  })}
                </p>
              ) : !user ? (
                <>
                  <label className={labelClass}>
                    <span>{bookingT("firstName")}</span>
                    <input name="firstName" autoComplete="given-name" required maxLength={120} className={inputClass} />
                  </label>
                  <label className={labelClass}>
                    <span>{bookingT("lastName")}</span>
                    <input name="lastName" autoComplete="family-name" required maxLength={120} className={inputClass} />
                  </label>
                </>
              ) : null}
              {!user || !linkedCustomer ? (
                <>
                  <label className={labelClass}>
                    <span>{bookingT("phone")}</span>
                    <input name="phone" type="tel" inputMode="tel" autoComplete="tel" required maxLength={32} className={inputClass} />
                  </label>
                  <label className={labelClass}>
                    <span>{bookingT("email")}</span>
                    <input name="email" type="email" autoComplete="email" spellCheck={false} required maxLength={254} defaultValue={user?.email ?? ""} className={inputClass} />
                  </label>
                </>
              ) : null}
              <label className={labelClass}>
                <span>{t("seatsLabel")}</span>
                <input name="seatsCount" type="number" min={1} max={remaining} defaultValue={1} required className={inputClass} />
              </label>
              <label className={labelClass}>
                <span>{t("participantsLabel")}</span>
                <textarea name="participantNames" rows={2} className={inputClass} />
              </label>
              <label className={`${labelClass} sm:col-span-2`}>
                <span>{t("notesLabel")}</span>
                <textarea name="notes" rows={2} maxLength={1000} className={inputClass} />
              </label>
              <label className="flex min-h-11 items-start gap-3 text-sm sm:col-span-2">
                <input type="checkbox" name="privacyAccepted" required className="mt-0.5 size-5 shrink-0 accent-[color:var(--tpl-primary)]" />
                <span>
                  {bookingT.rich("privacyAccepted", {
                    privacy: (chunks) => (
                      <Link href="/privacidad" className="underline underline-offset-4">{chunks}</Link>
                    ),
                    terms: (chunks) => (
                      <Link href="/terminos" className="underline underline-offset-4">{chunks}</Link>
                    ),
                  })}
                </span>
              </label>
              <div className="sm:col-span-2">
                <BookingSubmitButton />
              </div>
            </form>
          )}
        </section>
      </main>
      <PublicFooter name={businessName} city={settings?.city} email={settings?.email} phone={settings?.phone} />
    </div>
  );
}
