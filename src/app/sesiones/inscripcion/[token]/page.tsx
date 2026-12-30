import type { Metadata } from "next";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";

import { PublicFooter } from "../../../../components/public/public-footer";
import { PublicHeader } from "../../../../components/public/public-header";
import { catalogText } from "../../../../domain/catalog-translations";
import { formatCalendarDate, formatTime } from "../../../../domain/calendar";
import { dateInTimeZone } from "../../../../domain/availability";
import {
  getCustomerGroupSessionActions,
  getGroupSessionEnrollmentByAccessToken,
} from "../../../../domain/group-sessions";
import { translateDomainMessage } from "../../../../i18n/translate-domain-error";
import { safeImageUrl } from "../../../../lib/media-url";
import { prisma } from "../../../../lib/prisma";
import {
  cancelGuestSessionEnrollmentAction,
  confirmGuestSessionEnrollmentAction,
} from "../../actions";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("public.sessions.token");
  return { title: t("title"), robots: { index: false, follow: false } };
}

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

export default async function GuestSessionEnrollmentPage({
  params,
  searchParams,
}: {
  params: Promise<{ token: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { token } = await params;
  const query = await searchParams;
  const t = await getTranslations("public.sessions.token");
  const sessionT = await getTranslations("public.sessions");
  const common = await getTranslations("common.actions");
  const uiLocale = await getLocale();
  const [settings, enrollment] = await Promise.all([
    prisma.businessSettings.findUnique({ where: { id: 1 } }),
    getGroupSessionEnrollmentByAccessToken(token),
  ]);
  const businessName = settings?.name ?? "Booking Core";
  const onlineBooking = settings?.onlineBooking ?? false;
  const timezone = settings?.timezone ?? "Europe/Madrid";
  const locale = settings?.locale ?? "es-ES";
  const error = first(query.error).trim();
  const ok = first(query.ok).trim();

  if (!enrollment) {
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

  const session = enrollment.session;
  const money = new Intl.NumberFormat(locale, {
    style: "currency",
    currency: session.currency || settings?.currency || "EUR",
  });
  const activeSeats = enrollment.seats.filter((seat) =>
    ["held", "booked"].includes(seat.status),
  );
  const actions = await getCustomerGroupSessionActions(session, new Date());
  const statusLabels: Record<string, string> = {
    pending: t("statuses.pending"),
    confirmed: t("statuses.confirmed"),
    cancelled: t("statuses.cancelled"),
  };
  const seatStatusLabels: Record<string, string> = {
    held: t("seatStatuses.held"),
    booked: t("seatStatuses.booked"),
    cancelled: t("seatStatuses.cancelled"),
    attended: t("seatStatuses.attended"),
    no_show: t("seatStatuses.no_show"),
  };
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
      <main id="contenido" className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 py-10 sm:py-14">
        <div>
          <p className="mb-2 text-xs font-bold uppercase tracking-[0.28em] text-[color:var(--tpl-primary)]">
            {businessName}
          </p>
          <h1 className="tpl-display text-5xl leading-none sm:text-6xl">{t("title")}</h1>
          <p className="mt-3 text-sm text-[color:var(--tpl-muted)]">
            {t("reference")}: {enrollment.id.slice(0, 8).toUpperCase()}
          </p>
        </div>
        {ok === "confirmada" ? (
          <p role="status" className="rounded-xl border border-[color:var(--tpl-success-border)] bg-[color:var(--tpl-success-bg)] p-3 text-sm text-[color:var(--tpl-success)]">
            {t("confirmedNotice")}
          </p>
        ) : null}
        {ok === "cancelada" ? (
          <p role="status" className="rounded-xl border border-[color:var(--tpl-success-border)] bg-[color:var(--tpl-success-bg)] p-3 text-sm text-[color:var(--tpl-success)]">
            {t("cancelledNotice")}
          </p>
        ) : null}
        {error ? (
          <p role="alert" className="rounded-xl border border-[color:var(--tpl-danger-border)] bg-[color:var(--tpl-danger-bg)] p-3 text-sm text-[color:var(--tpl-danger)]">
            {translateDomainMessage(uiLocale, error)}
          </p>
        ) : null}

        <section aria-labelledby="enrollment-info-heading" className="rounded-2xl border border-[color:var(--tpl-border)] bg-[color:var(--tpl-surface)] p-5 text-sm">
          <h2 id="enrollment-info-heading" className="sr-only">{t("reference")}</h2>
          <dl className="grid gap-x-6 gap-y-4 sm:grid-cols-2">
            <div>
              <dt className="text-xs uppercase tracking-wider text-[color:var(--tpl-muted)]">{t("session")}</dt>
              <dd className="font-medium">{session.name}</dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wider text-[color:var(--tpl-muted)]">{t("status")}</dt>
              <dd className="font-medium">{statusLabels[enrollment.status] ?? enrollment.status}</dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wider text-[color:var(--tpl-muted)]">{sessionT("date")}</dt>
              <dd className="font-medium">
                {formatCalendarDate(dateInTimeZone(session.startsAt, timezone), locale, { weekday: "long" })} ·{" "}
                {formatTime(session.startsAt, timezone, locale)}–{formatTime(session.endsAt, timezone, locale)}
              </dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wider text-[color:var(--tpl-muted)]">{t("total")}</dt>
              <dd className="font-medium">{money.format(enrollment.totalPriceCents / 100)}</dd>
            </div>
            {serviceName ? (
              <div>
                <dt className="text-xs uppercase tracking-wider text-[color:var(--tpl-muted)]">{sessionT("service")}</dt>
                <dd className="font-medium">{serviceName}</dd>
              </div>
            ) : null}
          </dl>
          <ul className="mt-5 flex flex-col gap-2 border-t border-[color:var(--tpl-border)] pt-4">
            {enrollment.seats.map((seat) => (
              <li key={seat.id} className="flex flex-wrap justify-between gap-2">
                <span>
                  #{seat.seatNumber} {seat.participantName ?? ""}
                </span>
                <span className="text-[color:var(--tpl-muted)]">
                  {seatStatusLabels[seat.status] ?? seat.status}
                </span>
              </li>
            ))}
          </ul>
        </section>

        {enrollment.status === "pending" ? (
          <section className="rounded-2xl border border-[color:var(--tpl-border)] bg-[color:var(--tpl-surface)] p-5">
            <h2 className="tpl-display text-3xl leading-none">{t("confirmTitle")}</h2>
            <p className="mt-2 text-sm text-[color:var(--tpl-muted)]">{t("confirmDescription")}</p>
            <form action={confirmGuestSessionEnrollmentAction} className="mt-4">
              <input type="hidden" name="token" value={token} />
              <button
                type="submit"
                className="inline-flex min-h-11 items-center justify-center rounded-full bg-[color:var(--tpl-primary)] px-5 text-sm font-extrabold uppercase tracking-wider text-[color:var(--tpl-on-primary)]"
              >
                {t("confirmAction")}
              </button>
            </form>
          </section>
        ) : null}

        {enrollment.status !== "cancelled" && activeSeats.length > 0 ? (
          <section className="rounded-2xl border border-[color:var(--tpl-border)] bg-[color:var(--tpl-surface)] p-5">
            <h2 className="tpl-display text-3xl leading-none">{t("cancelTitle")}</h2>
            {actions.canCancel ? (
              <>
                <p className="mt-2 text-sm text-[color:var(--tpl-muted)]">{t("cancelDescription")}</p>
                <form action={cancelGuestSessionEnrollmentAction} className="mt-4 flex flex-col gap-3">
                  <input type="hidden" name="token" value={token} />
                  <fieldset>
                    <legend className="mb-2 text-sm font-medium text-[color:var(--tpl-muted)]">
                      {t("seatsDetail")}
                    </legend>
                    <div className="flex flex-wrap gap-3">
                      {activeSeats.map((seat) => (
                        <label key={seat.id} className="flex min-h-11 items-center gap-2 text-sm">
                          <input type="checkbox" name="seatId" value={seat.id} className="size-5 accent-[color:var(--tpl-primary)]" />
                          <span>#{seat.seatNumber} {seat.participantName ?? ""}</span>
                        </label>
                      ))}
                    </div>
                  </fieldset>
                  <label className="flex flex-col gap-1.5 text-sm font-medium text-[color:var(--tpl-muted)]">
                    <span>{t("seatsCount")}</span>
                    <input
                      name="seatsCount"
                      type="number"
                      min={1}
                      max={activeSeats.length}
                      className="min-h-11 w-28 rounded-xl border border-[color:var(--tpl-control-border)] bg-[color:var(--tpl-field-bg)] px-3 py-2 text-base"
                    />
                  </label>
                  <label className="flex flex-col gap-1.5 text-sm font-medium text-[color:var(--tpl-muted)]">
                    <span>{t("reason")}</span>
                    <textarea name="reason" rows={2} maxLength={500} className="min-h-11 w-full rounded-xl border border-[color:var(--tpl-control-border)] bg-[color:var(--tpl-field-bg)] px-3 py-2 text-base" />
                  </label>
                  <div>
                    <button
                      type="submit"
                      className="inline-flex min-h-11 items-center justify-center rounded-full border border-[color:var(--tpl-danger-border)] px-4 text-sm font-semibold text-[color:var(--tpl-danger)] hover:bg-[color:var(--tpl-danger-bg)]"
                    >
                      {t("cancelAction")}
                    </button>
                  </div>
                </form>
              </>
            ) : (
              <p className="mt-2 text-sm text-[color:var(--tpl-muted)]">
                {translateDomainMessage(uiLocale, actions.cancelBlockedReason ?? t("policyBlocked"))}
              </p>
            )}
          </section>
        ) : null}

        <div className="flex flex-wrap gap-3">
          <Link href="/sesiones" className="inline-flex min-h-11 items-center text-sm font-semibold text-[color:var(--tpl-primary)]">
            {t("bookAgain")}
          </Link>
          <Link href="/" className="inline-flex min-h-11 items-center text-sm font-semibold text-[color:var(--tpl-primary)]">
            {common("backHomeArrow")}
          </Link>
        </div>
      </main>
      <PublicFooter name={businessName} city={settings?.city} email={settings?.email} phone={settings?.phone} />
    </div>
  );
}
