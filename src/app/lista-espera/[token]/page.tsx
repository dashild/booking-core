import type { Metadata } from "next";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";

import { PublicFooter } from "../../../components/public/public-footer";
import { PublicHeader } from "../../../components/public/public-header";
import { formatTime } from "../../../domain/calendar";
import { getWaitlistEntryByAccessToken } from "../../../domain/waitlist";
import { translateDomainMessage } from "../../../i18n/translate-domain-error";
import { safeImageUrl } from "../../../lib/media-url";
import { prisma } from "../../../lib/prisma";
import {
  cancelGuestWaitlistEntryAction,
  convertGuestWaitlistOfferAction,
  declineGuestWaitlistOfferAction,
} from "../actions";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("public.waitlist.token");
  return { title: t("title"), robots: { index: false, follow: false } };
}

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

function minuteLabel(minutes: number | null): string {
  if (minutes === null) return "";
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  return `${String(hours).padStart(2, "0")}:${String(rest).padStart(2, "0")}`;
}

export default async function GuestWaitlistPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { token } = await params;
  const query = await searchParams;
  const t = await getTranslations("public.waitlist.token");
  const publicT = await getTranslations("public.waitlist");
  const bookingT = await getTranslations("public.booking");
  const common = await getTranslations("common.actions");
  const uiLocale = await getLocale();
  const [settings, entry, services] = await Promise.all([
    prisma.businessSettings.findUnique({ where: { id: 1 } }),
    getWaitlistEntryByAccessToken(token),
    prisma.service.findMany({
      where: { active: true, archivedAt: null },
      orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
      select: { id: true, name: true },
    }),
  ]);
  const businessName = settings?.name ?? "Booking Core";
  const onlineBooking = settings?.onlineBooking ?? false;
  const timezone = settings?.timezone ?? "Europe/Madrid";
  const locale = settings?.locale ?? "es-ES";
  const error = first(query.error).trim();
  const ok = first(query.ok).trim();

  if (!entry) {
    return (
      <div className="tpl-page flex min-h-svh flex-col bg-[color:var(--tpl-background)] text-[color:var(--tpl-text)]">
        <PublicHeader
          name={businessName}
          logoUrl={safeImageUrl(settings?.logoUrl)}
          onlineBooking={onlineBooking}
          phone={settings?.phone}
          homePrefix="/"
        />
        <main id="contenido" className="mx-auto flex min-h-[70svh] max-w-xl flex-col justify-center gap-4 px-4 py-12">
          <h1 className="tpl-display text-5xl leading-none">{t("title")}</h1>
          <p role="alert" className="text-sm text-[color:var(--tpl-muted)]">{t("invalid")}</p>
          <Link href="/" className="inline-flex min-h-11 items-center text-sm font-semibold text-[color:var(--tpl-primary)]">
            {common("backHomeArrow")}
          </Link>
        </main>
      </div>
    );
  }

  const now = new Date();
  const activeOffers = entry.offers.filter(
    (offer) => offer.status === "active" && offer.expiresAt > now,
  );
  const effectiveStatus =
    entry.status === "offered" && activeOffers.length === 0 ? "waiting" : entry.status;
  const statusLabel = (status: string) => {
    const map: Record<string, string> = {
      waiting: t("statuses.waiting"),
      offered: t("statuses.offered"),
      converted: t("statuses.converted"),
      expired: t("statuses.expired"),
      cancelled: t("statuses.cancelled"),
      active: t("statuses.active"),
      accepted: t("statuses.accepted"),
      declined: t("statuses.declined"),
    };
    return map[status] ?? status;
  };
  const targetLabel =
    entry.targetType === "service"
      ? `${publicT("service")}: ${entry.service?.name ?? "—"}`
      : entry.targetType === "resource"
        ? `${publicT("resource")}: ${entry.resource?.name ?? "—"}`
        : `${publicT("session")}: ${entry.session?.name ?? "—"}`;
  const dateFormatter = new Intl.DateTimeFormat(locale, {
    timeZone: timezone,
    dateStyle: "short",
  });

  return (
    <div className="tpl-page flex min-h-svh flex-col bg-[color:var(--tpl-background)] text-[color:var(--tpl-text)]">
      <PublicHeader
        name={businessName}
        logoUrl={safeImageUrl(settings?.logoUrl)}
        onlineBooking={onlineBooking}
        phone={settings?.phone}
        homePrefix="/"
      />
      <main id="contenido" className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 py-10 sm:py-14">
        <div>
          <p className="mb-2 text-xs font-bold uppercase tracking-[0.28em] text-[color:var(--tpl-primary)]">
            {businessName}
          </p>
          <h1 className="tpl-display text-5xl leading-none sm:text-6xl">{t("title")}</h1>
          <p className="mt-3 text-sm text-[color:var(--tpl-muted)]">
            {t("reference")}: {entry.id.slice(0, 8).toUpperCase()}
          </p>
        </div>
        {ok === "offer_declined" ? (
          <p role="status" className="rounded-xl border border-[color:var(--tpl-success-border)] bg-[color:var(--tpl-success-bg)] p-3 text-sm text-[color:var(--tpl-success)]">
            {t("notices.offer_declined")}
          </p>
        ) : null}
        {ok === "entry_cancelled" ? (
          <p role="status" className="rounded-xl border border-[color:var(--tpl-success-border)] bg-[color:var(--tpl-success-bg)] p-3 text-sm text-[color:var(--tpl-success)]">
            {t("notices.entry_cancelled")}
          </p>
        ) : null}
        {ok === "converted" ? (
          <p role="status" className="rounded-xl border border-[color:var(--tpl-success-border)] bg-[color:var(--tpl-success-bg)] p-3 text-sm text-[color:var(--tpl-success)]">
            {t("notices.converted")}
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="rounded-xl border border-[color:var(--tpl-danger-border)] bg-[color:var(--tpl-danger-bg)] p-3 text-sm text-[color:var(--tpl-danger)]">
            {translateDomainMessage(uiLocale, error)}
          </p>
        ) : null}

        <section aria-labelledby="waitlist-info-heading" className="rounded-2xl border border-[color:var(--tpl-border)] bg-[color:var(--tpl-surface)] p-5 text-sm">
          <h2 id="waitlist-info-heading" className="sr-only">{t("reference")}</h2>
          <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
            <div>
              <dt className="text-xs uppercase tracking-wider text-[color:var(--tpl-muted)]">{t("status")}</dt>
              <dd className="font-medium">{statusLabel(effectiveStatus)}</dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wider text-[color:var(--tpl-muted)]">{t("target")}</dt>
              <dd className="font-medium">{targetLabel}</dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wider text-[color:var(--tpl-muted)]">{t("party")}</dt>
              <dd className="font-medium">{entry.partySize}</dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wider text-[color:var(--tpl-muted)]">{t("preferences")}</dt>
              <dd className="font-medium">
                {entry.preferredDateFrom ? dateFormatter.format(entry.preferredDateFrom) : "—"}
                {entry.preferredDateTo ? ` → ${dateFormatter.format(entry.preferredDateTo)}` : ""}
                {entry.preferredTimeFrom !== null
                  ? ` · ${minuteLabel(entry.preferredTimeFrom)}–${minuteLabel(entry.preferredTimeTo)}`
                  : ""}
              </dd>
            </div>
          </dl>
          {entry.convertedBooking ? (
            <p className="mt-4 border-t border-[color:var(--tpl-border)] pt-3 text-xs text-[color:var(--tpl-muted)]">
              {bookingT("title")} · {entry.convertedBooking.reference}
            </p>
          ) : null}
        </section>

        <section className="flex flex-col gap-3">
          <h2 className="tpl-display text-3xl leading-none">{t("offersTitle")}</h2>
          <p className="text-xs text-[color:var(--tpl-muted)]">{t("convertHint")}</p>
          {entry.offers.length === 0 ? (
            <p className="rounded-2xl border border-dashed border-[color:var(--tpl-control-border)] p-4 text-sm text-[color:var(--tpl-muted)]">
              {t("offersEmpty")}
            </p>
          ) : (
            <ul className="flex flex-col gap-3">
              {entry.offers.map((offer) => {
                const expired = offer.status === "expired" || offer.expiresAt <= now;
                const active = offer.status === "active" && !expired;
                return (
                  <li key={offer.id} className="flex flex-col gap-2 rounded-2xl border border-[color:var(--tpl-border)] bg-[color:var(--tpl-surface)] p-4 text-sm">
                    <p className="font-medium">
                      {t("offer")} · {statusLabel(expired && offer.status === "active" ? "expired" : offer.status)}
                    </p>
                    <p>
                      {dateFormatter.format(offer.startsAt)} ·{" "}
                      {formatTime(offer.startsAt, timezone, locale)}–{formatTime(offer.endsAt, timezone, locale)}
                    </p>
                    <p className="text-xs text-[color:var(--tpl-muted)]">
                      {t("expires", { date: `${dateFormatter.format(offer.expiresAt)} ${formatTime(offer.expiresAt, timezone, locale)}` })}
                    </p>
                    {active ? (
                      <div className="flex flex-wrap items-end gap-2">
                        <form action={declineGuestWaitlistOfferAction}>
                          <input type="hidden" name="token" value={token} />
                          <input type="hidden" name="offerId" value={offer.id} />
                          <button
                            type="submit"
                            aria-label={`${t("decline")} ${dateFormatter.format(offer.startsAt)}`}
                            className="inline-flex min-h-11 items-center rounded-full border border-[color:var(--tpl-danger-border)] px-4 text-sm font-semibold text-[color:var(--tpl-danger)]"
                          >
                            {t("decline")}
                          </button>
                        </form>
                        <form action={convertGuestWaitlistOfferAction} className="flex flex-wrap items-end gap-2">
                          <input type="hidden" name="token" value={token} />
                          <input type="hidden" name="offerId" value={offer.id} />
                          {entry.targetType === "resource" ? (
                            <label className="flex flex-col gap-1 text-xs font-medium text-[color:var(--tpl-muted)]">
                              <span>{t("convertResourceService")}</span>
                              <select
                                name="serviceId"
                                required
                                className="min-h-11 rounded-xl border border-[color:var(--tpl-control-border)] bg-[color:var(--tpl-field-bg)] px-3 py-2 text-base"
                              >
                                <option value="">—</option>
                                {services.map((service) => (
                                  <option key={service.id} value={service.id}>{service.name}</option>
                                ))}
                              </select>
                            </label>
                          ) : null}
                          <button
                            type="submit"
                            aria-label={`${t("convert")} ${dateFormatter.format(offer.startsAt)}`}
                            className="inline-flex min-h-11 items-center rounded-full bg-[color:var(--tpl-primary)] px-4 text-sm font-extrabold uppercase tracking-wider text-[color:var(--tpl-on-primary)]"
                          >
                            {t("convert")}
                          </button>
                        </form>
                      </div>
                    ) : null}
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {effectiveStatus !== "converted" && effectiveStatus !== "cancelled" ? (
          <form action={cancelGuestWaitlistEntryAction}>
            <input type="hidden" name="token" value={token} />
            <button
              type="submit"
              className="inline-flex min-h-11 items-center rounded-full border border-[color:var(--tpl-danger-border)] px-4 text-sm font-semibold text-[color:var(--tpl-danger)]"
            >
              {t("cancelEntry")}
            </button>
          </form>
        ) : null}

        <div className="flex flex-wrap gap-3 text-sm">
          <Link href="/lista-espera" className="inline-flex min-h-11 items-center font-semibold text-[color:var(--tpl-primary)]">
            {t("back")}
          </Link>
          <Link href="/" className="inline-flex min-h-11 items-center font-semibold text-[color:var(--tpl-primary)]">
            {common("backHomeArrow")}
          </Link>
        </div>
      </main>
      <PublicFooter name={businessName} city={settings?.city} email={settings?.email} phone={settings?.phone} />
    </div>
  );
}
