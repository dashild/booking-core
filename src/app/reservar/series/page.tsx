import type { Metadata } from "next";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { Temporal } from "@js-temporal/polyfill";

import { PublicFooter } from "../../../components/public/public-footer";
import { PublicHeader } from "../../../components/public/public-header";
import { BookingSubmitButton } from "../../../components/public/booking-submit-button";
import { catalogText } from "../../../domain/catalog-translations";
import { dateInTimeZone } from "../../../domain/availability";
import { linkCustomerForVerifiedUser } from "../../../domain/customer-accounts";
import { isCustomerOnlineBlocked } from "../../../domain/customer-contacts";
import { listPublicQuoteEligibleStaff } from "../../../domain/public-booking";
import { resolvePublicBookingCapabilities } from "../../../domain/public-booking-extensions";
import { previewSeries } from "../../../domain/series";
import { parseTimeInput } from "../../../domain/settings";
import { translateDomainMessage } from "../../../i18n/translate-domain-error";
import { safeImageUrl } from "../../../lib/media-url";
import { prisma } from "../../../lib/prisma";
import { getCurrentUser } from "../../../lib/session";
import { createPublicSeriesAction } from "./actions";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("public.series");
  return { title: t("title"), description: t("metaDescription") };
}

const inputClass =
  "min-h-11 w-full min-w-0 rounded-xl border border-[color:var(--tpl-control-border)] bg-[color:var(--tpl-field-bg)] px-3 py-2 text-base text-[color:var(--tpl-text)] focus-visible:border-[color:var(--tpl-primary)] focus-visible:ring-2 focus-visible:ring-[color:var(--tpl-primary)]/40";
const labelClass = "flex flex-col gap-1.5 text-sm font-medium text-[color:var(--tpl-muted)]";

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

export default async function PublicSeriesPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const t = await getTranslations("public.series");
  const bookingT = await getTranslations("public.booking");
  const uiLocale = await getLocale();
  const error = first(params.error).trim();
  const [settings, services, packs, user] = await Promise.all([
    prisma.businessSettings.findUnique({ where: { id: 1 } }),
    prisma.service.findMany({
      where: { active: true, archivedAt: null },
      orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
      select: {
        id: true,
        name: true,
        translations: true,
        variants: {
          where: { active: true, archivedAt: null },
          orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
          select: { id: true, name: true, translations: true },
        },
      },
    }),
    prisma.pack.findMany({
      where: { active: true, archivedAt: null },
      orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
      select: { id: true, name: true, translations: true },
    }),
    getCurrentUser(),
  ]);
  const timezone = settings?.timezone ?? "Europe/Madrid";
  const locale = settings?.locale ?? "es-ES";
  const businessName = settings?.name ?? "Booking Core";
  const onlineBooking = settings?.onlineBooking ?? false;
  const enabled = Boolean(onlineBooking && settings?.allowPublicSeries);
  const capabilities = resolvePublicBookingCapabilities(settings);
  const allowGuests = capabilities.allowGuests;

  if (user) await linkCustomerForVerifiedUser(user.id);
  const customer =
    user && user.role === "customer"
      ? await prisma.customer.findUnique({
          where: { userId: user.id },
          select: {
            id: true,
            active: true,
            onlineBookingBlocked: true,
            onlineBookingBlockedUntil: true,
          },
        })
      : null;
  const blocked = customer ? isCustomerOnlineBlocked(customer) : false;

  const serviceId = first(params.serviceId).trim();
  const variantId = first(params.variantId).trim();
  const packId = first(params.packId).trim();
  const requestedStaff = first(params.staffId).trim();
  const selectedService = services.find((service) => service.id === serviceId);
  let eligibleStaff: Array<{ id: string; firstName: string; lastName: string }> = [];
  if (enabled && selectedService) {
    try {
      eligibleStaff = await listPublicQuoteEligibleStaff(prisma, {
        ...(packId
          ? { packId }
          : { items: [{ serviceId: selectedService.id, variantId: variantId || null, quantity: 1 }] }),
      });
    } catch {
      eligibleStaff = [];
    }
  } else if (enabled) {
    eligibleStaff = await prisma.staff.findMany({
      where: { active: true, publiclyBookable: true, archivedAt: null },
      orderBy: [{ displayOrder: "asc" }, { firstName: "asc" }],
      select: { id: true, firstName: true, lastName: true },
    });
  }
  const staffId = eligibleStaff.some((member) => member.id === requestedStaff)
    ? requestedStaff
    : "";

  const frequencyRaw = first(params.frequency).trim() || "weekly";
  const frequency = ["daily", "weekly", "biweekly", "monthly"].includes(frequencyRaw)
    ? (frequencyRaw as "daily" | "weekly" | "biweekly" | "monthly")
    : "weekly";
  const monthPolicyRaw = first(params.monthMissingPolicy).trim();
  const monthMissingPolicy: "omit" | "adjust" = monthPolicyRaw === "adjust" ? "adjust" : "omit";
  const startDate = first(params.startDate).trim();
  const endDate = first(params.endDate).trim();
  const countRaw = first(params.count).trim();
  const count = countRaw ? Number(countRaw) : null;
  const intervalRaw = Number(first(params.intervalCount).trim() || "1");
  const intervalCount = Number.isInteger(intervalRaw) && intervalRaw > 0 ? intervalRaw : 1;
  const timeValue = first(params.time).trim() || "10:00";
  const timeMinute = parseTimeInput(timeValue, false);
  const skipDates = first(params.skipDates)
    .split(/[\s,]+/)
    .map((value) => value.trim())
    .filter(Boolean);
  const previewRequested = first(params.preview) === "1";

  let preview: Awaited<ReturnType<typeof previewSeries>> | null = null;
  let previewError: string | null = null;
  const previewCustomerId = customer?.id ?? "public";
  if (
    previewRequested &&
    enabled &&
    (user ? Boolean(customer) && capabilities.allowRegistered : allowGuests) &&
    !blocked &&
    selectedService &&
    staffId &&
    /^\d{4}-\d{2}-\d{2}$/.test(startDate) &&
    timeMinute !== null
  ) {
    try {
      preview = await previewSeries({
        customerId: previewCustomerId,
        serviceId: selectedService.id,
        variantId: variantId || null,
        staffId,
        packId: packId || null,
        frequency,
        intervalCount,
        startDate,
        endDate: endDate || null,
        count: count !== null && Number.isInteger(count) && count > 0 ? count : null,
        monthMissingPolicy,
        timeOfDayMinute: timeMinute,
        skipDates,
      });
    } catch (caught) {
      previewError = caught instanceof Error ? caught.message : t("previewError");
    }
  }
  const today = dateInTimeZone(new Date(), timezone);
  const maxDate = Temporal.PlainDate.from(today).add({ years: 1 });

  return (
    <div className="tpl-page flex min-h-svh flex-col bg-[color:var(--tpl-background)] text-[color:var(--tpl-text)]">
      <PublicHeader
        name={businessName}
        logoUrl={safeImageUrl(settings?.logoUrl)}
        onlineBooking={onlineBooking}
        phone={settings?.phone}
        homePrefix="/"
      />
      <main id="contenido" className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-8 sm:py-12">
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
        {!enabled ? (
          <p className="rounded-2xl border border-dashed border-[color:var(--tpl-control-border)] bg-[color:var(--tpl-surface)] p-5 text-sm text-[color:var(--tpl-muted)]">
            {t("disabled")}
          </p>
        ) : !user && !allowGuests ? (
          <div className="flex flex-col gap-3 rounded-2xl border border-[color:var(--tpl-border)] p-5 text-sm">
            <p>{t("loginRequired")}</p>
            <Link
              href="/cuenta/login?next=%2Freservar%2Fseries"
              className="inline-flex min-h-11 w-fit items-center rounded-full bg-[color:var(--tpl-primary)] px-5 text-sm font-extrabold uppercase tracking-wider text-[color:var(--tpl-on-primary)]"
            >
              {bookingT("loginRequired")}
            </Link>
          </div>
        ) : user && (!customer || user.role !== "customer") ? (
          <p className="rounded-2xl border border-dashed border-[color:var(--tpl-control-border)] p-5 text-sm text-[color:var(--tpl-muted)]">
            {t("profileRequired")}
          </p>
        ) : user && !capabilities.allowRegistered ? (
          <p className="rounded-2xl border border-dashed border-[color:var(--tpl-control-border)] p-5 text-sm text-[color:var(--tpl-muted)]">
            {bookingT("registeredRestricted")}
          </p>
        ) : blocked ? (
          <p role="alert" className="rounded-xl border border-[color:var(--tpl-danger-border)] bg-[color:var(--tpl-danger-bg)] p-3 text-sm text-[color:var(--tpl-danger)]">
            {bookingT("blocked")}
          </p>
        ) : (
          <>
            <form method="get" action="/reservar/series" className="grid gap-3 rounded-2xl border border-[color:var(--tpl-border)] p-4 sm:grid-cols-3">
              <input type="hidden" name="preview" value="1" />
              <label className={labelClass}>
                <span>{t("name")}</span>
                <input name="name" defaultValue={first(params.name)} maxLength={160} className={inputClass} />
              </label>
              <label className={labelClass}>
                <span>{t("service")}</span>
                <select name="serviceId" required defaultValue={serviceId} className={inputClass}>
                  <option value="">{t("select")}</option>
                  {services.map((service) => (
                    <option key={service.id} value={service.id}>
                      {catalogText(service.name, service.translations, locale, "name") ?? service.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className={labelClass}>
                <span>{t("variant")}</span>
                <select name="variantId" defaultValue={variantId} className={inputClass}>
                  <option value="">{t("noVariant")}</option>
                  {services.flatMap((service) =>
                    service.variants.map((variant) => (
                      <option key={variant.id} value={variant.id}>
                        {catalogText(service.name, service.translations, locale, "name") ?? service.name}
                        {" · "}
                        {catalogText(variant.name, variant.translations, locale, "name") ?? variant.name}
                      </option>
                    )),
                  )}
                </select>
              </label>
              <label className={labelClass}>
                <span>{t("pack")}</span>
                <select name="packId" defaultValue={packId} className={inputClass}>
                  <option value="">{t("noPack")}</option>
                  {packs.map((pack) => (
                    <option key={pack.id} value={pack.id}>
                      {catalogText(pack.name, pack.translations, locale, "name") ?? pack.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className={labelClass}>
                <span>{t("staff")}</span>
                <select name="staffId" required defaultValue={staffId} className={inputClass}>
                  <option value="">{eligibleStaff.length === 0 ? t("noStaffEligible") : t("select")}</option>
                  {eligibleStaff.map((member) => (
                    <option key={member.id} value={member.id}>
                      {member.firstName} {member.lastName}
                    </option>
                  ))}
                </select>
              </label>
              <label className={labelClass}>
                <span>{t("frequency")}</span>
                <select name="frequency" defaultValue={frequency} className={inputClass}>
                  <option value="daily">{t("frequencies.daily")}</option>
                  <option value="weekly">{t("frequencies.weekly")}</option>
                  <option value="biweekly">{t("frequencies.biweekly")}</option>
                  <option value="monthly">{t("frequencies.monthly")}</option>
                </select>
              </label>
              <label className={labelClass}>
                <span>{t("interval")}</span>
                <input name="intervalCount" type="number" min={1} max={12} defaultValue={String(intervalCount)} className={inputClass} />
              </label>
              <label className={labelClass}>
                <span>{t("startDate")}</span>
                <input name="startDate" type="date" required min={today} max={maxDate.toString()} defaultValue={startDate} className={inputClass} />
              </label>
              <label className={labelClass}>
                <span>{t("endDate")}</span>
                <input name="endDate" type="date" min={today} max={maxDate.toString()} defaultValue={endDate} className={inputClass} />
              </label>
              <label className={labelClass}>
                <span>{t("count")}</span>
                <input name="count" type="number" min={1} max={60} defaultValue={countRaw} className={inputClass} />
              </label>
              <label className={labelClass}>
                <span>{t("time")}</span>
                <input name="time" type="time" required defaultValue={timeValue} className={inputClass} />
              </label>
              <label className={labelClass}>
                <span>{t("monthPolicy")}</span>
                <select name="monthMissingPolicy" defaultValue={monthMissingPolicy} className={inputClass}>
                  <option value="omit">{t("monthPolicies.omit")}</option>
                  <option value="adjust">{t("monthPolicies.adjust")}</option>
                </select>
              </label>
              <label className={labelClass}>
                <span>{t("skipDates")}</span>
                <input name="skipDates" defaultValue={first(params.skipDates)} placeholder="YYYY-MM-DD, YYYY-MM-DD" className={inputClass} />
              </label>
              <div className="sm:col-span-3">
                <button type="submit" className="inline-flex min-h-11 items-center rounded-full border border-[color:var(--tpl-control-border)] px-4 text-sm hover:border-[color:var(--tpl-primary)]">
                  {t("previewAction")}
                </button>
              </div>
              <p className="text-xs text-[color:var(--tpl-muted)] sm:col-span-3">{t("limitsHint")}</p>
            </form>

            {previewError ? (
              <p role="alert" className="text-sm text-[color:var(--tpl-danger)]">
                {translateDomainMessage(uiLocale, previewError)}
              </p>
            ) : null}
            {preview ? (
              <section className="flex flex-col gap-3 rounded-2xl border border-[color:var(--tpl-border)] bg-[color:var(--tpl-surface)] p-4 text-sm">
                <h2 className="tpl-display text-3xl leading-none">{t("previewHeading")}</h2>
                <p>
                  {t("previewSummary", {
                    available: preview.available,
                    conflicts: preview.conflicts,
                    timezone: preview.timezone,
                  })}
                </p>
                {preview.skippedMonths.length > 0 ? (
                  <p className="text-xs text-[color:var(--tpl-muted)]">
                    {t("skippedMonths", { months: preview.skippedMonths.join(", ") })}
                  </p>
                ) : null}
                <ul
                  tabIndex={0}
                  role="region"
                  aria-label={t("previewListLabel")}
                  className="max-h-64 overflow-auto rounded-lg text-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--tpl-primary)]"
                >
                  {preview.occurrences.map((occurrence) => (
                    <li key={occurrence.date}>
                      {occurrence.date} ·{" "}
                      {occurrence.status === "available"
                        ? t("occurrenceAvailable")
                        : t("occurrenceConflict")}
                      {occurrence.reason
                        ? ` · ${translateDomainMessage(uiLocale, occurrence.reason)}`
                        : ""}
                    </li>
                  ))}
                </ul>
                <form action={createPublicSeriesAction} className="flex flex-col gap-3">
                  <input type="hidden" name="serviceId" value={serviceId} />
                  <input type="hidden" name="variantId" value={variantId} />
                  <input type="hidden" name="packId" value={packId} />
                  <input type="hidden" name="staffId" value={staffId} />
                  <input type="hidden" name="frequency" value={frequency} />
                  <input type="hidden" name="intervalCount" value={String(intervalCount)} />
                  <input type="hidden" name="startDate" value={startDate} />
                  <input type="hidden" name="endDate" value={endDate} />
                  <input type="hidden" name="count" value={countRaw} />
                  <input type="hidden" name="time" value={timeValue} />
                  <input type="hidden" name="monthMissingPolicy" value={monthMissingPolicy} />
                  <input type="hidden" name="skipDates" value={first(params.skipDates)} />
                  <input type="hidden" name="name" value={first(params.name)} />
                  <label className="flex min-h-11 items-center gap-2">
                    <input type="checkbox" name="excludeConflicts" className="size-5 accent-[color:var(--tpl-primary)]" />
                    <span>{t("excludeConflicts")}</span>
                  </label>
                  {!user ? (
                    <div className="grid gap-3 sm:grid-cols-2">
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
                    </div>
                  ) : null}
                  <label className="flex min-h-11 items-center gap-3 text-sm">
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
                  <div>
                    <BookingSubmitButton />
                  </div>
                  <p className="text-xs text-[color:var(--tpl-muted)]">{t("atomicHint")}</p>
                </form>
              </section>
            ) : null}
          </>
        )}
        <div className="flex flex-wrap gap-3 text-sm">
          <Link href="/reservar" className="font-semibold text-[color:var(--tpl-primary)] underline underline-offset-4">
            {bookingT("advancedLink")}
          </Link>
          <Link href="/cuenta/series" className="font-semibold text-[color:var(--tpl-primary)] underline underline-offset-4">
            {t("mySeries")}
          </Link>
        </div>
      </main>
      <PublicFooter name={businessName} city={settings?.city} email={settings?.email} phone={settings?.phone} />
    </div>
  );
}
