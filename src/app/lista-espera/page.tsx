import type { Metadata } from "next";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";

import { PublicFooter } from "../../components/public/public-footer";
import { PublicHeader } from "../../components/public/public-header";
import { BookingSubmitButton } from "../../components/public/booking-submit-button";
import { catalogText } from "../../domain/catalog-translations";
import { formatCalendarDate, formatTime } from "../../domain/calendar";
import { dateInTimeZone } from "../../domain/availability";
import { linkCustomerForVerifiedUser } from "../../domain/customer-accounts";
import { isCustomerOnlineBlocked } from "../../domain/customer-contacts";
import { resolvePublicBookingCapabilities } from "../../domain/public-booking-extensions";
import { translateDomainMessage } from "../../i18n/translate-domain-error";
import { safeImageUrl } from "../../lib/media-url";
import { prisma } from "../../lib/prisma";
import { getCurrentUser } from "../../lib/session";
import { createPublicWaitlistAction } from "./actions";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("public.waitlist");
  return { title: t("title"), description: t("metaDescription") };
}

const inputClass =
  "min-h-11 w-full min-w-0 rounded-xl border border-[color:var(--tpl-control-border)] bg-[color:var(--tpl-field-bg)] px-3 py-2 text-base text-[color:var(--tpl-text)] focus-visible:border-[color:var(--tpl-primary)] focus-visible:ring-2 focus-visible:ring-[color:var(--tpl-primary)]/40";
const labelClass = "flex flex-col gap-1.5 text-sm font-medium text-[color:var(--tpl-muted)]";

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

export default async function PublicWaitlistPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const query = await searchParams;
  const t = await getTranslations("public.waitlist");
  const bookingT = await getTranslations("public.booking");
  const uiLocale = await getLocale();
  const [settings, services, resources, staff, sessions, user] = await Promise.all([
    prisma.businessSettings.findUnique({ where: { id: 1 } }),
    prisma.service.findMany({
      where: { active: true, archivedAt: null },
      orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
      select: { id: true, name: true, translations: true },
    }),
    prisma.resource.findMany({
      where: { active: true, archivedAt: null },
      orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
      select: { id: true, name: true },
    }),
    prisma.staff.findMany({
      where: { active: true, publiclyBookable: true, archivedAt: null },
      orderBy: [{ displayOrder: "asc" }, { firstName: "asc" }],
      select: { id: true, firstName: true, lastName: true },
    }),
    prisma.groupSession.findMany({
      where: { active: true, archivedAt: null, visibility: "open", endsAt: { gt: new Date() } },
      orderBy: [{ startsAt: "asc" }, { id: "asc" }],
      take: 40,
      select: { id: true, name: true, startsAt: true },
    }),
    getCurrentUser(),
  ]);
  const timezone = settings?.timezone ?? "Europe/Madrid";
  const locale = settings?.locale ?? "es-ES";
  const businessName = settings?.name ?? "Booking Core";
  const onlineBooking = settings?.onlineBooking ?? false;
  const capabilities = resolvePublicBookingCapabilities(settings);
  const allowGuests = capabilities.allowGuests;
  const allowRegistered = capabilities.allowRegistered;
  const error = first(query.error).trim();
  if (user) await linkCustomerForVerifiedUser(user.id);
  const linkedCustomer = user
    ? await prisma.customer.findUnique({
        where: { userId: user.id },
        select: { id: true, onlineBookingBlocked: true, onlineBookingBlockedUntil: true, active: true },
      })
    : null;
  const blocked = linkedCustomer ? isCustomerOnlineBlocked(linkedCustomer) : false;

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
        <div>
          <p className="mb-2 text-xs font-bold uppercase tracking-[0.28em] text-[color:var(--tpl-primary)]">
            {t("eyebrow")}
          </p>
          <h1 className="tpl-display text-5xl leading-none sm:text-6xl">{t("title")}</h1>
          <p className="mt-3 text-sm text-[color:var(--tpl-muted)]">{t("intro")}</p>
        </div>
        {error ? (
          <p role="alert" className="rounded-xl border border-[color:var(--tpl-danger-border)] bg-[color:var(--tpl-danger-bg)] px-3 py-2 text-sm text-[color:var(--tpl-danger)]">
            {translateDomainMessage(uiLocale, error)}
          </p>
        ) : null}
        {!onlineBooking ? (
          <p className="rounded-2xl border border-dashed border-[color:var(--tpl-control-border)] bg-[color:var(--tpl-surface)] p-5 text-sm text-[color:var(--tpl-muted)]">
            {bookingT("onlineDisabled")}
          </p>
        ) : (!user && !allowGuests) || (user && !allowRegistered) ? (
          <p className="rounded-2xl border border-dashed border-[color:var(--tpl-control-border)] p-5 text-sm text-[color:var(--tpl-muted)]">
            {!user ? bookingT("loginRequired") : bookingT("registeredRestricted")}
          </p>
        ) : blocked ? (
          <p role="alert" className="rounded-xl border border-[color:var(--tpl-danger-border)] bg-[color:var(--tpl-danger-bg)] p-3 text-sm text-[color:var(--tpl-danger)]">
            {bookingT("blocked")}
          </p>
        ) : (
          <form action={createPublicWaitlistAction} className="grid gap-3 rounded-2xl border border-[color:var(--tpl-border)] p-4 sm:grid-cols-2">
            <label className={labelClass}>
              <span>{t("targetType")}</span>
              <select name="targetType" className={inputClass} aria-describedby="waitlist-target-hint">
                <option value="service">{t("targets.service")}</option>
                <option value="resource">{t("targets.resource")}</option>
                <option value="group_session">{t("targets.group_session")}</option>
              </select>
              <span id="waitlist-target-hint" className="text-xs font-normal">{t("targetHint")}</span>
            </label>
            <label className={labelClass}>
              <span>{t("service")}</span>
              <select name="serviceId" className={inputClass} aria-describedby="waitlist-service-hint">
                <option value="">{t("none")}</option>
                {services.map((service) => (
                  <option key={service.id} value={service.id}>
                    {catalogText(service.name, service.translations, locale, "name") ?? service.name}
                  </option>
                ))}
              </select>
              <span id="waitlist-service-hint" className="text-xs font-normal">{t("requiredForService")}</span>
            </label>
            <label className={labelClass}>
              <span>{t("resource")}</span>
              <select name="resourceId" className={inputClass} aria-describedby="waitlist-resource-hint">
                <option value="">{t("none")}</option>
                {resources.map((resource) => (
                  <option key={resource.id} value={resource.id}>{resource.name}</option>
                ))}
              </select>
              <span id="waitlist-resource-hint" className="text-xs font-normal">{t("requiredForResource")}</span>
            </label>
            <label className={labelClass}>
              <span>{t("session")}</span>
              <select name="sessionId" className={inputClass} aria-describedby="waitlist-session-hint">
                <option value="">{t("none")}</option>
                {sessions.map((session) => (
                  <option key={session.id} value={session.id}>
                    {session.name} · {formatCalendarDate(dateInTimeZone(session.startsAt, timezone), locale)} {formatTime(session.startsAt, timezone, locale)}
                  </option>
                ))}
              </select>
              <span id="waitlist-session-hint" className="text-xs font-normal">{t("requiredForSession")}</span>
            </label>
            <label className={labelClass}>
              <span>{t("staff")}</span>
              <select name="staffId" className={inputClass}>
                <option value="">{t("anyStaff")}</option>
                {staff.map((member) => (
                  <option key={member.id} value={member.id}>{member.firstName} {member.lastName}</option>
                ))}
              </select>
            </label>
            <label className={labelClass}>
              <span>{t("partySize")}</span>
              <input name="partySize" type="number" min={1} max={50} defaultValue={1} className={inputClass} />
            </label>
            <label className={labelClass}>
              <span>{t("preferredDateFrom")}</span>
              <input name="preferredDateFrom" type="date" className={inputClass} />
            </label>
            <label className={labelClass}>
              <span>{t("preferredDateTo")}</span>
              <input name="preferredDateTo" type="date" className={inputClass} />
            </label>
            <label className={labelClass}>
              <span>{t("preferredTimeFrom")}</span>
              <input name="preferredTimeFrom" type="time" className={inputClass} />
            </label>
            <label className={labelClass}>
              <span>{t("preferredTimeTo")}</span>
              <input name="preferredTimeTo" type="time" className={inputClass} />
            </label>
            {!user ? (
              <>
                <label className={labelClass}>
                  <span>{bookingT("firstName")}</span>
                  <input name="firstName" autoComplete="given-name" required maxLength={120} className={inputClass} />
                </label>
                <label className={labelClass}>
                  <span>{bookingT("lastName")}</span>
                  <input name="lastName" autoComplete="family-name" required maxLength={120} className={inputClass} />
                </label>
                <label className={labelClass}>
                  <span>{bookingT("phone")}</span>
                  <input name="phone" type="tel" inputMode="tel" autoComplete="tel" required maxLength={32} className={inputClass} />
                </label>
                <label className={labelClass}>
                  <span>{bookingT("email")}</span>
                  <input name="email" type="email" autoComplete="email" spellCheck={false} required maxLength={254} className={inputClass} />
                </label>
              </>
            ) : null}
            <label className={`${labelClass} sm:col-span-2`}>
              <span>{t("notes")}</span>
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
            <p className="text-xs text-[color:var(--tpl-muted)] sm:col-span-2">{t("noBlockHint")}</p>
            <div className="sm:col-span-2">
              <BookingSubmitButton />
            </div>
          </form>
        )}
        <div className="flex flex-wrap gap-3 text-sm">
          <Link href="/reservar" className="font-semibold text-[color:var(--tpl-primary)] underline underline-offset-4">
            {bookingT("title")}
          </Link>
          <Link href="/cuenta/lista-espera" className="font-semibold text-[color:var(--tpl-primary)] underline underline-offset-4">
            {t("myWaitlist")}
          </Link>
        </div>
      </main>
      <PublicFooter name={businessName} city={settings?.city} email={settings?.email} phone={settings?.phone} />
    </div>
  );
}
