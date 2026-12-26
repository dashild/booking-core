import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { notFound, redirect } from "next/navigation";
import { Temporal } from "@js-temporal/polyfill";

import { AccountNav } from "../../../../components/account/account-nav";
import {
  AccountNotice,
  BookingStatusPill,
} from "../../../../components/account/account-ui";
import { CancelBookingDialog } from "../../../../components/account/cancel-booking-dialog";
import { RescheduleBookingForm } from "../../../../components/account/reschedule-booking-form";
import {
  AUDIT_ACTOR_LABELS,
  AUDIT_EVENT_LABELS,
  listCustomerBookingAudit,
} from "../../../../domain/audit";
import { dateInTimeZone } from "../../../../domain/availability";
import {
  readBookingPolicySnapshot,
} from "../../../../domain/booking-policy";
import { formatCalendarDate, formatTime, parseCalendarDate } from "../../../../domain/calendar";
import {
  getCustomerBookingActions,
  getRescheduleSlots,
} from "../../../../domain/customer-bookings";
import { getCustomerAccount } from "../../../../lib/account";
import { translateDomainMessage } from "../../../../i18n/translate-domain-error";
import { prisma } from "../../../../lib/prisma";

export const dynamic = "force-dynamic";

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function CustomerBookingDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const { id } = await params;
  const query = await searchParams;
  const t = await getTranslations("account.bookingDetail");
  const labelsT = await getTranslations("common.labels");
  const cardT = await getTranslations("account.bookings.card");
  const uiLocale = await getLocale();
  const { customer } = await getCustomerAccount(`/cuenta/citas/${id}`);
  if (!customer) redirect("/cuenta/perfil?completar=1");

  const [settings, booking, auditEvents] = await Promise.all([
    prisma.businessSettings.findUnique({ where: { id: 1 } }),
    prisma.booking.findFirst({
      where: { id, customerId: customer.id },
      include: {
        service: { select: { name: true, description: true } },
        staff: { select: { firstName: true, lastName: true } },
        items: {
          where: { order: 1 },
          orderBy: { order: "asc" },
          select: { policySnapshot: true },
          take: 1,
        },
        events: { orderBy: [{ createdAt: "desc" }, { id: "desc" }] },
      },
    }),
    listCustomerBookingAudit({ bookingId: id, customerId: customer.id }),
  ]);
  if (!booking) notFound();

  const timezone = settings?.timezone ?? "Europe/Madrid";
  const locale = settings?.locale ?? "es-ES";
  const currency = settings?.currency ?? "EUR";
  const money = new Intl.NumberFormat(locale, { style: "currency", currency });
  const dateTimeFormatter = new Intl.DateTimeFormat(locale, {
    timeZone: timezone,
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  const now = new Date();
  const bookingDate = dateInTimeZone(booking.startsAt, timezone);
  const dayLabel = `${formatCalendarDate(bookingDate, locale, { weekday: "long" })}`;
  const storedPolicy =
    readBookingPolicySnapshot(booking.policySnapshot) ??
    readBookingPolicySnapshot(booking.items[0]?.policySnapshot);
  const actions = getCustomerBookingActions(
    booking,
    storedPolicy ?? {
      allowCancellation: settings?.allowCancellation ?? false,
      allowRescheduling: settings?.allowRescheduling ?? false,
      cancellationMinutes: settings?.cancellationMinutes ?? 1440,
      reschedulingMinutes: settings?.reschedulingMinutes ?? 1440,
    },
    now,
  );

  const today = dateInTimeZone(now, timezone);
  const maxDate = Temporal.PlainDate.from(today)
    .add({ days: settings?.maxLeadDays ?? 30 })
    .toString();
  const chosenDate = parseCalendarDate(first(query.date), timezone, now);
  const slots = actions.canReschedule
    ? await getRescheduleSlots({
        bookingId: booking.id,
        customerId: customer.id,
        date: chosenDate,
        now,
      })
    : [];
  const rescheduleSlots = slots
    .filter((slot) => slot.startsAt.getTime() !== booking.startsAt.getTime())
    .map((slot) => ({
      value: slot.startsAt.toISOString(),
      label: formatTime(slot.startsAt, timezone, locale),
    }));

  const eventLabels: Record<string, string> = {
    created: t("events.created"),
    confirmed: t("events.confirmed"),
    modified: t("events.modified"),
    cancelled: t("events.cancelled"),
  };
  const actorLabels: Record<string, string> = {
    customer: t("actors.customer"),
    admin: t("actors.admin"),
    staff: t("actors.staff"),
    system: t("actors.system"),
  };

  const activeStatus = booking.status === "pending" || booking.status === "confirmed";

  return (
    <>
      <AccountNav />
      <main id="contenido" className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-7 px-4 py-10 sm:px-6">
        <div className="flex flex-col gap-3">
          <Link
            href="/cuenta/citas"
            className="inline-flex min-h-11 w-fit items-center text-sm font-semibold text-[#e7e1d6]/70 underline underline-offset-4 hover:text-[#f59e0b]"
          >
            {t("back")}
          </Link>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.28em] text-[#f59e0b]">
                {booking.reference}
              </p>
              <h1 className="barber-display mt-1 text-5xl leading-none text-[#f8f3ea] sm:text-6xl">
                {booking.service.name}
              </h1>
            </div>
            <BookingStatusPill status={booking.status} />
          </div>
        </div>

        {query.creada === "1" ? (
          <AccountNotice>{t("createdNotice")}</AccountNotice>
        ) : null}
        {query.cancelada === "1" ? (
          <AccountNotice>{t("cancelledNotice")}</AccountNotice>
        ) : null}
        {query.reprogramada === "1" ? (
          <AccountNotice>{t("rescheduledNotice")}</AccountNotice>
        ) : null}

        <section aria-labelledby="detail-heading" className="rounded-2xl border border-white/10 bg-[#171717] p-5 sm:p-6">
          <h2 id="detail-heading" className="barber-display text-4xl leading-none text-[#f8f3ea]">
            {t("detailsTitle")}
          </h2>
          <dl className="mt-4 grid gap-x-6 gap-y-4 text-sm sm:grid-cols-2">
            {[
              [
                labelsT("date"),
                <span key="date" className="capitalize">
                  {dayLabel}
                </span>,
              ],
              [
                labelsT("time"),
                `${formatTime(booking.startsAt, timezone, locale)}–${formatTime(booking.endsAt, timezone, locale)}`,
              ],
              [
                labelsT("professional"),
                booking.staff
                  ? `${booking.staff.firstName} ${booking.staff.lastName}`
                  : cardT("unassigned"),
              ],
              [
                labelsT("duration"),
                `${booking.durationMinutes} min`,
              ],
              [labelsT("price"), money.format(booking.priceCents / 100)],
              [labelsT("reference"), booking.reference],
            ].map(([label, value]) => (
              <div key={String(label)} className="flex flex-col gap-0.5">
                <dt className="text-xs uppercase tracking-wider text-[#e7e1d6]/65">
                  {label}
                </dt>
                <dd className="font-medium text-[#f4efe6]">{value}</dd>
              </div>
            ))}
          </dl>
          {booking.customerNotes ? (
            <div className="mt-5 border-t border-white/10 pt-4 text-sm">
              <p className="text-xs uppercase tracking-wider text-[#e7e1d6]/65">
                {t("customerNotes")}
              </p>
              <p className="mt-1 whitespace-pre-wrap text-[#e7e1d6]/80">
                {booking.customerNotes}
              </p>
            </div>
          ) : null}
          {booking.status === "cancelled" && booking.cancellationReason ? (
            <div className="mt-5 border-t border-white/10 pt-4 text-sm">
              <p className="text-xs uppercase tracking-wider text-[#e7e1d6]/65">
                {t("cancellationReason")}
              </p>
              <p className="mt-1 text-[#e7e1d6]/80">{booking.cancellationReason}</p>
            </div>
          ) : null}
          {booking.status === "interrupted" && booking.interruptionReason ? (
            <div className="mt-5 border-t border-white/10 pt-4 text-sm">
              <p className="text-xs uppercase tracking-wider text-[#e7e1d6]/65">
                {t("interruptionReason")}
              </p>
              <p className="mt-1 text-[#e7e1d6]/80">{booking.interruptionReason}</p>
            </div>
          ) : null}
        </section>

        {activeStatus ? (
          <section aria-labelledby="manage-heading" className="flex flex-col gap-4">
            <h2 id="manage-heading" className="barber-display text-4xl leading-none text-[#f8f3ea]">
              {t("manageTitle")}
            </h2>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-[#171717] p-5">
                <h3 className="text-lg font-semibold text-[#f8f3ea]">{t("cancelTitle")}</h3>
                {actions.canCancel ? (
                  <>
                    <p className="text-sm leading-relaxed text-[#e7e1d6]/70">
                      {t("cancelDescription")}
                    </p>
                    <div>
                      <CancelBookingDialog bookingId={booking.id} />
                    </div>
                  </>
                ) : (
                  <p className="text-sm leading-relaxed text-[#e7e1d6]/70">
                    {translateDomainMessage(uiLocale, actions.cancelBlockedReason ?? "")}
                  </p>
                )}
              </div>
              <div className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-[#171717] p-5">
                <h3 className="text-lg font-semibold text-[#f8f3ea]">{t("rescheduleTitle")}</h3>
                {actions.canReschedule ? (
                  <>
                    <p className="text-sm leading-relaxed text-[#e7e1d6]/70">
                      {t("rescheduleDescription")}
                    </p>
                    <form
                      method="get"
                      action={`/cuenta/citas/${booking.id}`}
                      aria-label={t("rescheduleFormLabel")}
                      className="flex flex-wrap items-end gap-2"
                    >
                      <label className="flex min-w-40 flex-1 flex-col gap-1 text-sm font-medium text-[#e7e1d6]">
                        <span>{labelsT("date")}</span>
                        <input
                          type="date"
                          name="date"
                          defaultValue={chosenDate}
                          min={today}
                          max={maxDate}
                          required
                          className="min-h-11 w-full rounded-xl border border-white/15 bg-white/[0.04] px-3 py-2 text-base text-[#f4efe6] outline-none focus-visible:border-[#f59e0b] focus-visible:ring-2 focus-visible:ring-[#f59e0b]/40"
                        />
                      </label>
                      <button
                        type="submit"
                        className="inline-flex min-h-11 items-center rounded-full border border-white/15 px-3 text-sm text-[#f4efe6] transition-colors hover:border-[#f59e0b] hover:text-[#f59e0b]"
                      >
                        {t("viewTimes")}
                      </button>
                    </form>
                    <p className="text-xs text-[#e7e1d6]/65">
                      {formatCalendarDate(chosenDate, locale, { weekday: "long" })}
                    </p>
                    <RescheduleBookingForm
                      bookingId={booking.id}
                      date={chosenDate}
                      slots={rescheduleSlots}
                    />
                  </>
                ) : (
                  <p className="text-sm leading-relaxed text-[#e7e1d6]/70">
                    {translateDomainMessage(uiLocale, actions.rescheduleBlockedReason ?? "")}
                  </p>
                )}
              </div>
            </div>
          </section>
        ) : (
          <p className="rounded-2xl border border-dashed border-white/15 bg-[#171717] p-5 text-sm text-[#e7e1d6]/65">
            {t("noLongerModifiable")}
          </p>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <a
            href={`/api/ics/booking/${booking.id}`}
            className="inline-flex min-h-11 items-center rounded-full border border-[#f59e0b]/50 px-4 text-sm font-semibold text-[#fbbf24] transition-colors hover:bg-[#f59e0b]/10"
          >
            {t("addToCalendar")}
          </a>
          {booking.seriesId ? (
            <a
              href={`/api/ics/series/${booking.seriesId}`}
              className="inline-flex min-h-11 items-center rounded-full border border-white/15 px-4 text-sm font-semibold text-[#f4efe6] transition-colors hover:border-[#f59e0b] hover:text-[#f59e0b]"
            >
              {t("downloadSeries")}
            </a>
          ) : null}
        </div>

        <section aria-labelledby="history-heading" className="flex flex-col gap-4">
          <h2 id="history-heading" className="barber-display text-4xl leading-none text-[#f8f3ea]">
            {t("historyTitle")}
          </h2>
          {booking.events.length === 0 ? (
            <p className="text-sm text-[#e7e1d6]/70">{t("historyEmpty")}</p>
          ) : (
            <ol className="flex flex-col gap-3">
              {booking.events.map((event) => (
                <li key={event.id} className="rounded-2xl border border-white/10 bg-[#171717] p-4 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-base font-semibold text-[#f8f3ea]">
                      {eventLabels[event.type] ?? event.type}
                    </h3>
                    <p className="text-xs text-[#e7e1d6]/65">
                      {dateTimeFormatter.format(event.createdAt)}
                    </p>
                  </div>
                  <p className="mt-1 text-xs text-[#e7e1d6]/65">
                    {actorLabels[event.actor] ?? event.actor}
                  </p>
                  {event.type === "modified" && event.fromStartsAt && event.toStartsAt ? (
                    <p className="mt-2 text-[#e7e1d6]/75">
                      {dateTimeFormatter.format(event.fromStartsAt)} →{" "}
                      {dateTimeFormatter.format(event.toStartsAt)}
                    </p>
                  ) : null}
                  {event.reason ? (
                    <p className="mt-2 text-[#e7e1d6]/65">{t("reasonLabel", { reason: event.reason })}</p>
                  ) : null}
                </li>
              ))}
            </ol>
          )}
        </section>

        {auditEvents.length > 0 ? (
          <section aria-labelledby="audit-heading" className="flex flex-col gap-4">
            <h2 id="audit-heading" className="barber-display text-4xl leading-none text-[#f8f3ea]">
              {t("auditTitle")}
            </h2>
            <ol className="flex flex-col gap-3">
              {auditEvents.map((event) => {
                const oldValues =
                  event.oldValues && typeof event.oldValues === "object" && !Array.isArray(event.oldValues)
                    ? (event.oldValues as Record<string, unknown>)
                    : null;
                const newValues =
                  event.newValues && typeof event.newValues === "object" && !Array.isArray(event.newValues)
                    ? (event.newValues as Record<string, unknown>)
                    : null;
                const oldStart =
                  typeof oldValues?.startsAt === "string" ? oldValues.startsAt : null;
                const newStart =
                  typeof newValues?.startsAt === "string" ? newValues.startsAt : null;
                return (
                  <li key={event.id} className="rounded-2xl border border-white/10 bg-[#171717] p-4 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-base font-semibold text-[#f8f3ea]">
                        {AUDIT_EVENT_LABELS[event.eventType] ?? event.eventType}
                      </h3>
                      <p className="text-xs text-[#e7e1d6]/65">
                        {dateTimeFormatter.format(event.createdAt)}
                      </p>
                    </div>
                    <p className="mt-1 text-xs text-[#e7e1d6]/65">
                      {AUDIT_ACTOR_LABELS[event.actorType] ?? event.actorType}
                    </p>
                    {oldStart && newStart && oldStart !== newStart ? (
                      <p className="mt-2 text-[#e7e1d6]/75">
                        {dateTimeFormatter.format(new Date(oldStart))} →{" "}
                        {dateTimeFormatter.format(new Date(newStart))}
                      </p>
                    ) : null}
                    {event.reason ? (
                      <p className="mt-2 text-[#e7e1d6]/65">{t("reasonLabel", { reason: event.reason })}</p>
                    ) : null}
                    {event.redactionCount > 0 ? (
                      <p className="mt-1 text-xs text-[#e7e1d6]/55">
                        {t("auditRedacted")}
                      </p>
                    ) : null}
                  </li>
                );
              })}
            </ol>
          </section>
        ) : null}
      </main>
    </>
  );
}
