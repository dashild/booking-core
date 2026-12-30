import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";

import { AccountNav } from "../../../components/account/account-nav";
import { AccountNotice } from "../../../components/account/account-ui";
import { formatTime } from "../../../domain/calendar";
import { translateDomainMessage } from "../../../i18n/translate-domain-error";
import { getCustomerAccount } from "../../../lib/account";
import { prisma } from "../../../lib/prisma";
import {
  cancelCustomerWaitlistEntryAction,
  convertCustomerWaitlistOfferAction,
  declineCustomerWaitlistOfferAction,
} from "../advanced-actions";

export const dynamic = "force-dynamic";

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

export default async function CustomerWaitlistPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { customer } = await getCustomerAccount("/cuenta/lista-espera");
  if (!customer) redirect("/cuenta/perfil?completar=1");
  const query = await searchParams;
  const t = await getTranslations("account.waitlist");
  const uiLocale = await getLocale();
  const [settings, entries, services] = await Promise.all([
    prisma.businessSettings.findUnique({ where: { id: 1 } }),
    prisma.waitlistEntry.findMany({
      where: { customerId: customer.id },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
      take: 80,
      include: {
        service: { select: { name: true } },
        resource: { select: { name: true } },
        session: { select: { name: true, startsAt: true } },
        staff: { select: { firstName: true, lastName: true } },
        convertedBooking: { select: { reference: true } },
        offers: {
          orderBy: [{ createdAt: "desc" }, { id: "desc" }],
          take: 5,
        },
      },
    }),
    prisma.service.findMany({
      where: { active: true, archivedAt: null },
      orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
      select: { id: true, name: true },
    }),
  ]);
  const timezone = settings?.timezone ?? "Europe/Madrid";
  const locale = settings?.locale ?? "es-ES";
  const now = new Date();
  const error = first(query.error).trim();
  const dateFormatter = new Intl.DateTimeFormat(locale, {
    timeZone: timezone,
    dateStyle: "short",
  });
  const statusLabels: Record<string, string> = {
    waiting: t("statuses.waiting"),
    offered: t("statuses.offered"),
    converted: t("statuses.converted"),
    expired: t("statuses.expired"),
    cancelled: t("statuses.cancelled"),
    active: t("statuses.active"),
    accepted: t("statuses.accepted"),
    declined: t("statuses.declined"),
  };

  return (
    <>
      <AccountNav />
      <main id="contenido" className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-7 px-4 py-10 sm:px-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.28em] text-[color:var(--tpl-primary)]">
              {t("eyebrow")}
            </p>
            <h1 className="tpl-display mt-1 text-5xl leading-none sm:text-6xl">{t("title")}</h1>
          </div>
          <Link
            href="/lista-espera"
            className="inline-flex min-h-12 items-center justify-center rounded-full border border-[color:var(--tpl-control-border)] px-5 text-sm font-semibold text-[color:var(--tpl-text)]"
          >
            {t("join")}
          </Link>
        </div>
        {first(query.creada) === "1" ? <AccountNotice>{t("notices.created")}</AccountNotice> : null}
        {first(query.convertida) === "1" ? <AccountNotice>{t("notices.converted")}</AccountNotice> : null}
        {first(query.declinada) === "1" ? <AccountNotice>{t("notices.declined")}</AccountNotice> : null}
        {first(query.cancelada) === "1" ? <AccountNotice>{t("notices.cancelled")}</AccountNotice> : null}
        {error ? <AccountNotice tone="error">{translateDomainMessage(uiLocale, error)}</AccountNotice> : null}
        {entries.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-[color:var(--tpl-control-border)] bg-[color:var(--tpl-surface)] p-5 text-sm text-[color:var(--tpl-muted)]">
            {t("empty")}
          </p>
        ) : (
          <ul className="flex flex-col gap-4">
            {entries.map((entry) => {
              const activeOffers = entry.offers.filter(
                (offer) => offer.status === "active" && offer.expiresAt > now,
              );
              const effectiveStatus =
                entry.status === "offered" && activeOffers.length === 0 ? "waiting" : entry.status;
              const target =
                entry.targetType === "service"
                  ? entry.service?.name ?? "—"
                  : entry.targetType === "resource"
                    ? entry.resource?.name ?? "—"
                    : entry.session?.name ?? "—";
              return (
                <li key={entry.id} className="flex flex-col gap-3 rounded-2xl border border-[color:var(--tpl-border)] bg-[color:var(--tpl-surface)] p-5 text-sm">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h2 className="font-semibold">
                        {t("entryLabel")} · {target}
                      </h2>
                      <p className="mt-1 text-[color:var(--tpl-muted)]">
                        {t("party")}: {entry.partySize}
                        {entry.staff ? ` · ${entry.staff.firstName} ${entry.staff.lastName}` : ""}
                        {entry.convertedBooking ? ` · ${entry.convertedBooking.reference}` : ""}
                      </p>
                    </div>
                    <span className="rounded-full border border-[color:var(--tpl-border)] px-3 py-1 text-xs font-medium">
                      {statusLabels[effectiveStatus] ?? effectiveStatus}
                    </span>
                  </div>
                  {entry.offers.length > 0 ? (
                    <ul className="flex flex-col gap-2">
                      {entry.offers.map((offer) => {
                        const expired = offer.status === "expired" || offer.expiresAt <= now;
                        const active = offer.status === "active" && !expired;
                        return (
                          <li key={offer.id} className="flex flex-col gap-2 rounded-xl border border-[color:var(--tpl-border)] p-3">
                            <p>
                              {t("offer")}: {dateFormatter.format(offer.startsAt)} ·{" "}
                              {formatTime(offer.startsAt, timezone, locale)}–{formatTime(offer.endsAt, timezone, locale)} ·{" "}
                              {statusLabels[expired && offer.status === "active" ? "expired" : offer.status] ?? offer.status}
                            </p>
                            {active ? (
                              <div className="flex flex-wrap items-end gap-2">
                                <form action={declineCustomerWaitlistOfferAction}>
                                  <input type="hidden" name="offerId" value={offer.id} />
                                  <button
                                    type="submit"
                                    aria-label={`${t("declineFor", { target, date: dateFormatter.format(offer.startsAt) })}`}
                                    className="inline-flex min-h-11 items-center rounded-full border border-[color:var(--tpl-danger-border)] px-4 text-sm font-semibold text-[color:var(--tpl-danger)]"
                                  >
                                    {t("decline")}
                                  </button>
                                </form>
                                <form action={convertCustomerWaitlistOfferAction} className="flex flex-wrap items-end gap-2">
                                  <input type="hidden" name="offerId" value={offer.id} />
                                  {entry.targetType === "resource" ? (
                                    <label className="flex flex-col gap-1 text-xs font-medium text-[color:var(--tpl-muted)]">
                                      <span>{t("convertService")}</span>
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
                                    aria-label={`${t("convertFor", { target, date: dateFormatter.format(offer.startsAt) })}`}
                                    className="inline-flex min-h-11 items-center rounded-full bg-[color:var(--tpl-primary)] px-4 text-sm font-semibold text-[color:var(--tpl-on-primary)]"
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
                  ) : null}
                  {effectiveStatus !== "converted" && effectiveStatus !== "cancelled" ? (
                    <form action={cancelCustomerWaitlistEntryAction}>
                      <input type="hidden" name="entryId" value={entry.id} />
                      <button
                        type="submit"
                        aria-label={`${t("cancelEntryFor", { target })}`}
                        className="inline-flex min-h-11 items-center rounded-full border border-[color:var(--tpl-danger-border)] px-4 text-sm font-semibold text-[color:var(--tpl-danger)]"
                      >
                        {t("cancelEntry")}
                      </button>
                    </form>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
      </main>
    </>
  );
}
