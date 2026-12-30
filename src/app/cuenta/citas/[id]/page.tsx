import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { notFound, redirect } from "next/navigation";
import { Temporal } from "@js-temporal/polyfill";

import { AccountNav } from "../../../../components/account/account-nav";
import {
  AccountNotice,
  BookingStatusPill,
} from "../../../../components/account/account-ui";
import { mapBookingCardData } from "../../../../components/account/booking-view";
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
import { cancelCustomerItemAction } from "../../advanced-actions";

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
        pack: { select: { name: true, divisible: true } },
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
            interruptionReason: true,
            policySnapshot: true,
            service: { select: { name: true, description: true } },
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
        events: { orderBy: [{ createdAt: "desc" }, { id: "desc" }] },
      },
    }),
    listCustomerBookingAudit({ bookingId: id, customerId: customer.id }),
  ]);
  if (!booking) notFound();

  const timezone = settings?.timezone ?? "Europe/Madrid";
  const locale = settings?.locale ?? "es-ES";
  const currency = settings?.currency ?? "EUR";
  const dateTimeFormatter = new Intl.DateTimeFormat(locale, {
    timeZone: timezone,
    day: "numeric",
    month: "long",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
  const now = new Date();
  const view = mapBookingCardData(booking, currency);
  const viewCurrency = view.currency || currency;
  const viewMoney = new Intl.NumberFormat(locale, { style: "currency", currency: viewCurrency });
  const bookingDate = dateInTimeZone(view.startsAt, timezone);
  const dayLabel = `${formatCalendarDate(bookingDate, locale, { weekday: "long" })}`;
  const serviceNames = Array.from(
    new Set(view.items.map((item) => item.serviceName).filter(Boolean)),
  );
  const serviceHeading = serviceNames.length > 0 ? serviceNames.join(" · ") : "—";
  const storedPolicy =
    readBookingPolicySnapshot(booking.policySnapshot) ??
    readBookingPolicySnapshot(booking.items[0]?.policySnapshot);
  const actions = getCustomerBookingActions(
    {
      commercialStatus: booking.commercialStatus,
      fulfillmentStatus: booking.fulfillmentStatus,
      startsAt: view.startsAt,
    },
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
    .filter((slot) => slot.startsAt.getTime() !== view.startsAt.getTime())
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

  const activeStatus = view.status === "pending" || view.status === "confirmed";
  const interruptedItems = booking.items.filter((item) => item.interruptionReason);

  return (
    <>
      <AccountNav />
      <main id="contenido" className="mx-auto flex w-full max-w-4xl flex-1 flex-col gap-7 px-4 py-10 sm:px-6">
        <div className="flex flex-col gap-3">
          <Link
            href="/cuenta/citas"
            className="inline-flex min-h-11 w-fit items-center text-sm font-semibold text-[color:var(--tpl-muted)] underline underline-offset-4 hover:text-[color:var(--tpl-primary)]"
          >
            {t("back")}
          </Link>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <p className="text-xs font-bold uppercase tracking-[0.28em] text-[color:var(--tpl-primary)]">
                {booking.reference}
              </p>
              <h1 className="tpl-display mt-1 text-5xl leading-none text-[color:var(--tpl-text)] sm:text-6xl">
                {serviceHeading}
              </h1>
            </div>
            <BookingStatusPill status={view.status} />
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
        {query.parcial === "1" ? (
          <AccountNotice>{t("partialNotice")}</AccountNotice>
        ) : null}
        {typeof query.error === "string" && query.error ? (
          <AccountNotice tone="error">{translateDomainMessage(uiLocale, query.error)}</AccountNotice>
        ) : null}

        <section aria-labelledby="detail-heading" className="rounded-2xl border border-[color:var(--tpl-border)] bg-[color:var(--tpl-surface)] p-5 sm:p-6">
          <h2 id="detail-heading" className="tpl-display text-4xl leading-none text-[color:var(--tpl-text)]">
            {t("detailsTitle")}
          </h2>
          <dl className="mt-4 grid gap-x-6 gap-y-4 text-sm sm:grid-cols-2">
            {[
              [labelsT("reference"), booking.reference],
              [labelsT("price"), viewMoney.format(view.priceCents / 100)],
            ].map(([label, value]) => (
              <div key={String(label)} className="flex flex-col gap-0.5">
                <dt className="text-xs uppercase tracking-wider text-[color:var(--tpl-muted)]">
                  {label}
                </dt>
                <dd className="font-medium text-[color:var(--tpl-text)]">{value}</dd>
              </div>
            ))}
          </dl>
          {view.items.length > 0 ? (
            <ul className="mt-4 flex flex-col gap-4">
              {view.items.map((item) => {
                const itemDay = dateInTimeZone(item.startsAt, timezone);
                return (
                  <li
                    key={item.id}
                    className="rounded-xl border border-[color:var(--tpl-border)] bg-[color:var(--tpl-card)] p-4 text-sm"
                  >
                    {view.items.length > 1 ? (
                      <p className="mb-2 font-semibold text-[color:var(--tpl-text)]">
                        {item.serviceName}
                      </p>
                    ) : null}
                    <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
                      {[
                        [
                          labelsT("date"),
                          <span key="date" className="capitalize">
                            {formatCalendarDate(itemDay, locale, { weekday: "long" })}
                          </span>,
                        ],
                        [
                          labelsT("time"),
                          `${formatTime(item.startsAt, timezone, locale)}–${formatTime(item.endsAt, timezone, locale)}`,
                        ],
                        [
                          labelsT("professional"),
                          item.staffName ?? cardT("unassigned"),
                        ],
                        ...(item.resourceNames.length > 0
                          ? [[labelsT("resource"), item.resourceNames.join(", ")]] as const
                          : []),
                        [
                          labelsT("duration"),
                          `${item.durationMinutes} min`,
                        ],
                        [
                          labelsT("price"),
                          new Intl.NumberFormat(locale, {
                            style: "currency",
                            currency: item.currency || viewCurrency,
                          }).format(item.priceCents / 100),
                        ],
                      ].map(([label, value]) => (
                        <div key={String(label)} className="flex flex-col gap-0.5">
                          <dt className="text-xs uppercase tracking-wider text-[color:var(--tpl-muted)]">
                            {label}
                          </dt>
                          <dd className="font-medium text-[color:var(--tpl-text)]">
                            {value}
                          </dd>
                        </div>
                      ))}
                    </dl>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="mt-4 rounded-xl border border-dashed border-[color:var(--tpl-control-border)] p-4 text-sm text-[color:var(--tpl-muted)]">
              <span className="capitalize">{dayLabel}</span> ·{" "}
              {formatTime(view.startsAt, timezone, locale)}–
              {formatTime(view.endsAt, timezone, locale)}
            </p>
          )}
          {booking.customerNotes ? (
            <div className="mt-5 border-t border-[color:var(--tpl-border)] pt-4 text-sm">
              <p className="text-xs uppercase tracking-wider text-[color:var(--tpl-muted)]">
                {t("customerNotes")}
              </p>
              <p className="mt-1 whitespace-pre-wrap text-[color:var(--tpl-muted)]">
                {booking.customerNotes}
              </p>
            </div>
          ) : null}
          {view.status === "cancelled" && booking.cancellationReason ? (
            <div className="mt-5 border-t border-[color:var(--tpl-border)] pt-4 text-sm">
              <p className="text-xs uppercase tracking-wider text-[color:var(--tpl-muted)]">
                {t("cancellationReason")}
              </p>
              <p className="mt-1 text-[color:var(--tpl-muted)]">{booking.cancellationReason}</p>
            </div>
          ) : null}
          {interruptedItems.length > 0 ? (
            <div className="mt-5 border-t border-[color:var(--tpl-border)] pt-4 text-sm">
              <p className="text-xs uppercase tracking-wider text-[color:var(--tpl-muted)]">
                {t("interruptionReason")}
              </p>
              {interruptedItems.map((item) => (
                <p key={item.id} className="mt-1 text-[color:var(--tpl-muted)]">
                  {view.items.length > 1
                    ? `${item.serviceNameSnapshot}: `
                    : null}
                  {item.interruptionReason}
                </p>
              ))}
            </div>
          ) : null}
        </section>

        {activeStatus ? (
          <section aria-labelledby="manage-heading" className="flex flex-col gap-4">
            <h2 id="manage-heading" className="tpl-display text-4xl leading-none text-[color:var(--tpl-text)]">
              {t("manageTitle")}
            </h2>
            <div className="grid gap-4 md:grid-cols-2">
              <div className="flex flex-col gap-3 rounded-2xl border border-[color:var(--tpl-border)] bg-[color:var(--tpl-surface)] p-5">
                <h3 className="text-lg font-semibold text-[color:var(--tpl-text)]">{t("cancelTitle")}</h3>
                {actions.canCancel ? (
                  <>
                    <p className="text-sm leading-relaxed text-[color:var(--tpl-muted)]">
                      {t("cancelDescription")}
                    </p>
                    <div>
                      <CancelBookingDialog bookingId={booking.id} />
                    </div>
                  </>
                ) : (
                  <p className="text-sm leading-relaxed text-[color:var(--tpl-muted)]">
                    {translateDomainMessage(uiLocale, actions.cancelBlockedReason ?? "")}
                  </p>
                )}
              </div>
              <div className="flex flex-col gap-3 rounded-2xl border border-[color:var(--tpl-border)] bg-[color:var(--tpl-surface)] p-5">
                <h3 className="text-lg font-semibold text-[color:var(--tpl-text)]">{t("rescheduleTitle")}</h3>
                {actions.canReschedule ? (
                  <>
                    <p className="text-sm leading-relaxed text-[color:var(--tpl-muted)]">
                      {t("rescheduleDescription")}
                    </p>
                    <form
                      method="get"
                      action={`/cuenta/citas/${booking.id}`}
                      aria-label={t("rescheduleFormLabel")}
                      className="flex flex-wrap items-end gap-2"
                    >
                      <label className="flex min-w-40 flex-1 flex-col gap-1 text-sm font-medium text-[color:var(--tpl-muted)]">
                        <span>{labelsT("date")}</span>
                        <input
                          type="date"
                          name="date"
                          defaultValue={chosenDate}
                          min={today}
                          max={maxDate}
                          required
                          className="min-h-11 w-full rounded-xl border border-[color:var(--tpl-control-border)] bg-[color:var(--tpl-field-bg)] px-3 py-2 text-base text-[color:var(--tpl-text)] focus-visible:border-[color:var(--tpl-primary)] focus-visible:ring-2 focus-visible:ring-[color:var(--tpl-primary)]/40"
                        />
                      </label>
                      <button
                        type="submit"
                        className="inline-flex min-h-11 items-center rounded-full border border-[color:var(--tpl-control-border)] px-3 text-sm text-[color:var(--tpl-text)] transition-colors hover:border-[color:var(--tpl-primary)] hover:text-[color:var(--tpl-primary)]"
                      >
                        {t("viewTimes")}
                      </button>
                    </form>
                    <p className="text-xs text-[color:var(--tpl-muted)]">
                      {formatCalendarDate(chosenDate, locale, { weekday: "long" })}
                    </p>
                    <RescheduleBookingForm
                      bookingId={booking.id}
                      date={chosenDate}
                      slots={rescheduleSlots}
                    />
                  </>
                ) : (
                  <p className="text-sm leading-relaxed text-[color:var(--tpl-muted)]">
                    {translateDomainMessage(uiLocale, actions.rescheduleBlockedReason ?? "")}
                  </p>
                )}
              </div>
            </div>
          </section>
        ) : (
          <p className="rounded-2xl border border-dashed border-[color:var(--tpl-control-border)] bg-[color:var(--tpl-surface)] p-5 text-sm text-[color:var(--tpl-muted)]">
            {t("noLongerModifiable")}
          </p>
        )}

        {activeStatus && actions.canCancel ? (
          (() => {
            const activeItems = booking.items.filter((item) => item.fulfillment !== "cancelled");
            if (activeItems.length <= 1) return null;
            const indivisiblePack = booking.pack && !booking.pack.divisible;
            return (
              <section aria-labelledby="partial-heading" className="flex flex-col gap-4 rounded-2xl border border-[color:var(--tpl-border)] bg-[color:var(--tpl-surface)] p-5">
                <h2 id="partial-heading" className="tpl-display text-4xl leading-none">
                  {t("partialTitle")}
                </h2>
                <p className="text-sm text-[color:var(--tpl-muted)]">{t("partialDescription")}</p>
                {indivisiblePack ? (
                  <p className="rounded-xl border border-[color:var(--tpl-border)] p-3 text-sm text-[color:var(--tpl-muted)]">
                    {t("packIndivisible")}
                  </p>
                ) : (
                  <ul className="flex flex-col gap-3">
                    {activeItems.map((item) => (
                      <li key={item.id} className="flex flex-col gap-2 rounded-xl border border-[color:var(--tpl-border)] p-4">
                        <p className="font-medium">
                          #{item.order} {item.serviceNameSnapshot} ·{" "}
                          {formatCalendarDate(dateInTimeZone(item.startsAt, timezone), locale, { weekday: "long" })} ·{" "}
                          {formatTime(item.startsAt, timezone, locale)}–{formatTime(item.endsAt, timezone, locale)} ·{" "}
                          {new Intl.NumberFormat(locale, { style: "currency", currency: item.currency || currency }).format(item.priceCents / 100)}
                        </p>
                        <form action={cancelCustomerItemAction} className="flex flex-wrap items-end gap-2">
                          <input type="hidden" name="bookingId" value={booking.id} />
                          <input type="hidden" name="itemId" value={item.id} />
                          <label className="flex flex-1 flex-col gap-1 text-xs font-medium text-[color:var(--tpl-muted)]">
                            <span>{t("partialReasonLabel")}</span>
                            <input
                              name="reason"
                              maxLength={1000}
                              aria-label={`${t("partialReasonLabel")} #${item.order} ${item.serviceNameSnapshot}`}
                              className="min-h-11 w-full rounded-xl border border-[color:var(--tpl-control-border)] bg-[color:var(--tpl-field-bg)] px-3 py-2 text-base"
                            />
                          </label>
                          <button
                            type="submit"
                            aria-label={`${t("partialItemAction")} #${item.order} ${item.serviceNameSnapshot}`}
                            className="inline-flex min-h-11 items-center rounded-full border border-[color:var(--tpl-danger-border)] px-4 text-sm font-semibold text-[color:var(--tpl-danger)]"
                          >
                            {t("partialItemAction")}
                          </button>
                        </form>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            );
          })()
        ) : null}

        <div className="flex flex-wrap items-center gap-3">
          <a
            href={`/api/ics/booking/${booking.id}`}
            className="inline-flex min-h-11 items-center rounded-full border border-[color:var(--tpl-primary-border)] px-4 text-sm font-semibold text-[color:var(--tpl-accent)] transition-colors hover:bg-[color:var(--tpl-primary-soft)]"
          >
            {t("addToCalendar")}
          </a>
          {booking.seriesId ? (
            <a
              href={`/api/ics/series/${booking.seriesId}`}
              className="inline-flex min-h-11 items-center rounded-full border border-[color:var(--tpl-control-border)] px-4 text-sm font-semibold text-[color:var(--tpl-text)] transition-colors hover:border-[color:var(--tpl-primary)] hover:text-[color:var(--tpl-primary)]"
            >
              {t("downloadSeries")}
            </a>
          ) : null}
        </div>

        <section aria-labelledby="history-heading" className="flex flex-col gap-4">
          <h2 id="history-heading" className="tpl-display text-4xl leading-none text-[color:var(--tpl-text)]">
            {t("historyTitle")}
          </h2>
          {booking.events.length === 0 ? (
            <p className="text-sm text-[color:var(--tpl-muted)]">{t("historyEmpty")}</p>
          ) : (
            <ol className="flex flex-col gap-3">
              {booking.events.map((event) => (
                <li key={event.id} className="rounded-2xl border border-[color:var(--tpl-border)] bg-[color:var(--tpl-surface)] p-4 text-sm">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-base font-semibold text-[color:var(--tpl-text)]">
                      {eventLabels[event.type] ?? event.type}
                    </h3>
                    <p className="text-xs text-[color:var(--tpl-muted)]">
                      {dateTimeFormatter.format(event.createdAt)}
                    </p>
                  </div>
                  <p className="mt-1 text-xs text-[color:var(--tpl-muted)]">
                    {actorLabels[event.actor] ?? event.actor}
                  </p>
                  {event.type === "modified" && event.fromStartsAt && event.toStartsAt ? (
                    <p className="mt-2 text-[color:var(--tpl-muted)]">
                      {dateTimeFormatter.format(event.fromStartsAt)} →{" "}
                      {dateTimeFormatter.format(event.toStartsAt)}
                    </p>
                  ) : null}
                  {event.reason ? (
                    <p className="mt-2 text-[color:var(--tpl-muted)]">{t("reasonLabel", { reason: event.reason })}</p>
                  ) : null}
                </li>
              ))}
            </ol>
          )}
        </section>

        {auditEvents.length > 0 ? (
          <section aria-labelledby="audit-heading" className="flex flex-col gap-4">
            <h2 id="audit-heading" className="tpl-display text-4xl leading-none text-[color:var(--tpl-text)]">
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
                  <li key={event.id} className="rounded-2xl border border-[color:var(--tpl-border)] bg-[color:var(--tpl-surface)] p-4 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h3 className="text-base font-semibold text-[color:var(--tpl-text)]">
                        {AUDIT_EVENT_LABELS[event.eventType] ?? event.eventType}
                      </h3>
                      <p className="text-xs text-[color:var(--tpl-muted)]">
                        {dateTimeFormatter.format(event.createdAt)}
                      </p>
                    </div>
                    <p className="mt-1 text-xs text-[color:var(--tpl-muted)]">
                      {AUDIT_ACTOR_LABELS[event.actorType] ?? event.actorType}
                    </p>
                    {oldStart && newStart && oldStart !== newStart ? (
                      <p className="mt-2 text-[color:var(--tpl-muted)]">
                        {dateTimeFormatter.format(new Date(oldStart))} →{" "}
                        {dateTimeFormatter.format(new Date(newStart))}
                      </p>
                    ) : null}
                    {event.reason ? (
                      <p className="mt-2 text-[color:var(--tpl-muted)]">{t("reasonLabel", { reason: event.reason })}</p>
                    ) : null}
                    {event.redactionCount > 0 ? (
                      <p className="mt-1 text-xs text-[color:var(--tpl-muted)]">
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
