import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";

import { AccountNav } from "../../../components/account/account-nav";
import { AccountNotice } from "../../../components/account/account-ui";
import { catalogText } from "../../../domain/catalog-translations";
import { formatCalendarDate, formatTime } from "../../../domain/calendar";
import { dateInTimeZone } from "../../../domain/availability";
import { getCustomerGroupSessionActions } from "../../../domain/group-sessions";
import { translateDomainMessage } from "../../../i18n/translate-domain-error";
import { getCustomerAccount } from "../../../lib/account";
import { prisma } from "../../../lib/prisma";
import {
  cancelCustomerEnrollmentAction,
  confirmCustomerEnrollmentAction,
} from "../advanced-actions";

export const dynamic = "force-dynamic";

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

export default async function CustomerSessionsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { customer } = await getCustomerAccount("/cuenta/sesiones");
  if (!customer) redirect("/cuenta/perfil?completar=1");
  const query = await searchParams;
  const t = await getTranslations("account.sessions");
  const uiLocale = await getLocale();
  const [settings, enrollments] = await Promise.all([
    prisma.businessSettings.findUnique({ where: { id: 1 } }),
    prisma.groupSessionEnrollment.findMany({
      where: { customerId: customer.id },
      orderBy: [{ session: { startsAt: "desc" } }, { createdAt: "desc" }],
      take: 80,
      include: {
        seats: { orderBy: [{ seatNumber: "asc" }, { id: "asc" }] },
        session: {
          include: {
            service: { select: { name: true, translations: true } },
            staff: { select: { firstName: true, lastName: true } },
            resource: { select: { name: true, visibleToCustomer: true } },
          },
        },
      },
    }),
  ]);
  const timezone = settings?.timezone ?? "Europe/Madrid";
  const locale = settings?.locale ?? "es-ES";
  const now = new Date();
  const error = first(query.error).trim();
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
            href="/sesiones"
            className="inline-flex min-h-12 items-center justify-center rounded-full border border-[color:var(--tpl-control-border)] px-5 text-sm font-semibold text-[color:var(--tpl-text)]"
          >
            {t("browse")}
          </Link>
        </div>
        {first(query.creada) === "1" ? <AccountNotice>{t("notices.created")}</AccountNotice> : null}
        {first(query.confirmada) === "1" ? <AccountNotice>{t("notices.confirmed")}</AccountNotice> : null}
        {first(query.cancelada) === "1" ? <AccountNotice>{t("notices.cancelled")}</AccountNotice> : null}
        {error ? <AccountNotice tone="error">{translateDomainMessage(uiLocale, error)}</AccountNotice> : null}
        {enrollments.length === 0 ? (
          <p className="rounded-2xl border border-dashed border-[color:var(--tpl-control-border)] bg-[color:var(--tpl-surface)] p-5 text-sm text-[color:var(--tpl-muted)]">
            {t("empty")}
          </p>
        ) : (
          <ul className="flex flex-col gap-4">
            {enrollments.map((enrollment) => {
              const session = enrollment.session;
              const activeSeats = enrollment.seats.filter((seat) =>
                ["held", "booked"].includes(seat.status),
              );
              const money = new Intl.NumberFormat(locale, {
                style: "currency",
                currency: session.currency || settings?.currency || "EUR",
              });
              const serviceName = session.service
                ? catalogText(session.service.name, session.service.translations, locale, "name") ?? session.service.name
                : null;
              return (
                <li key={enrollment.id} className="flex flex-col gap-3 rounded-2xl border border-[color:var(--tpl-border)] bg-[color:var(--tpl-surface)] p-5 text-sm">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <h2 className="tpl-display text-3xl leading-none">{session.name}</h2>
                      <p className="mt-1 text-[color:var(--tpl-muted)]">
                        {formatCalendarDate(dateInTimeZone(session.startsAt, timezone), locale, { weekday: "long" })} ·{" "}
                        {formatTime(session.startsAt, timezone, locale)}–{formatTime(session.endsAt, timezone, locale)}
                      </p>
                    </div>
                    <span className="rounded-full border border-[color:var(--tpl-border)] px-3 py-1 text-xs font-medium">
                      {statusLabels[enrollment.status] ?? enrollment.status}
                    </span>
                  </div>
                  <p className="text-[color:var(--tpl-muted)]">
                    {t("total")}: <strong>{money.format(enrollment.totalPriceCents / 100)}</strong>
                    {serviceName ? ` · ${serviceName}` : ""}
                    {session.staff ? ` · ${session.staff.firstName} ${session.staff.lastName}` : ""}
                    {session.resource?.visibleToCustomer ? ` · ${session.resource.name}` : ""}
                  </p>
                  <ul className="flex flex-wrap gap-2">
                    {enrollment.seats.map((seat) => (
                      <li key={seat.id} className="rounded-full border border-[color:var(--tpl-border)] px-3 py-1 text-xs">
                        #{seat.seatNumber} {seat.participantName ?? ""} · {seatStatusLabels[seat.status] ?? seat.status}
                      </li>
                    ))}
                  </ul>
                  {enrollment.status === "pending" ? (
                    <form action={confirmCustomerEnrollmentAction}>
                      <input type="hidden" name="enrollmentId" value={enrollment.id} />
                      <button
                        type="submit"
                        aria-label={`${t("confirmActionFor", { name: session.name })}`}
                        className="inline-flex min-h-11 items-center rounded-full bg-[color:var(--tpl-primary)] px-4 text-sm font-semibold text-[color:var(--tpl-on-primary)]"
                      >
                        {t("confirmAction")}
                      </button>
                    </form>
                  ) : null}
                  {enrollment.status !== "cancelled" && activeSeats.length > 0 ? (
                    <EnrollmentCancelForm
                      sessionName={session.name}
                      enrollmentId={enrollment.id}
                      activeSeats={activeSeats.map((seat) => ({
                        id: seat.id,
                        number: seat.seatNumber,
                        name: seat.participantName,
                      }))}
                      session={session}
                      now={now}
                      t={(key: string) => t(key as never)}
                      locale={uiLocale}
                    />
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

async function EnrollmentCancelForm({
  sessionName,
  enrollmentId,
  activeSeats,
  session,
  now,
  t,
  locale,
}: {
  sessionName: string;
  enrollmentId: string;
  activeSeats: Array<{ id: string; number: number; name: string | null }>;
  session: { startsAt: Date; serviceId?: string | null; staffId?: string | null };
  now: Date;
  t: (key: string) => string;
  locale: string;
}) {
  const actions = await getCustomerGroupSessionActions(session, now);
  if (!actions.canCancel) {
    return (
      <p className="text-sm text-[color:var(--tpl-muted)]">
        {translateDomainMessage(locale, actions.cancelBlockedReason ?? t("cancelBlocked"))}
      </p>
    );
  }
  return (
    <form
      action={cancelCustomerEnrollmentAction}
      aria-label={`${t("cancelTitle")} ${sessionName}`}
      className="flex flex-col gap-3 rounded-xl border border-[color:var(--tpl-border)] p-4"
    >
      <input type="hidden" name="enrollmentId" value={enrollmentId} />
      <p className="text-xs text-[color:var(--tpl-muted)]">{t("cancelDescription")}</p>
      <fieldset>
        <legend className="mb-2 text-sm font-medium text-[color:var(--tpl-muted)]">
          {t("cancelSeats")}
        </legend>
        <div className="flex flex-wrap gap-3">
          {activeSeats.map((seat) => (
            <label key={seat.id} className="flex min-h-11 items-center gap-2 text-sm">
              <input type="checkbox" name="seatId" value={seat.id} className="size-5 accent-[color:var(--tpl-primary)]" />
              <span>#{seat.number} {seat.name ?? ""}</span>
            </label>
          ))}
        </div>
      </fieldset>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-xs font-medium text-[color:var(--tpl-muted)]">
          <span>{t("seatsCount")}</span>
          <input
            name="seatsCount"
            type="number"
            min={1}
            max={activeSeats.length}
            className="min-h-11 w-28 rounded-xl border border-[color:var(--tpl-control-border)] bg-[color:var(--tpl-field-bg)] px-3 py-2 text-base"
          />
        </label>
        <label className="flex flex-1 flex-col gap-1 text-xs font-medium text-[color:var(--tpl-muted)]">
          <span>{t("reason")}</span>
          <input
            name="reason"
            maxLength={500}
            className="min-h-11 w-full rounded-xl border border-[color:var(--tpl-control-border)] bg-[color:var(--tpl-field-bg)] px-3 py-2 text-base"
          />
        </label>
        <button
          type="submit"
          aria-label={`${t("cancelAction")} ${sessionName}`}
          className="inline-flex min-h-11 items-center rounded-full border border-[color:var(--tpl-danger-border)] px-4 text-sm font-semibold text-[color:var(--tpl-danger)]"
        >
          {t("cancelAction")}
        </button>
      </div>
    </form>
  );
}
