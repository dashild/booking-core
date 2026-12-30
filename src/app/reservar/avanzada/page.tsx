import type { Metadata } from "next";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { Temporal } from "@js-temporal/polyfill";

import { PublicFooter } from "../../../components/public/public-footer";
import { PublicHeader } from "../../../components/public/public-header";
import { BookingSubmitButton } from "../../../components/public/booking-submit-button";
import {
  PublicMultiBookingItems,
  type PublicMultiBookingRow,
} from "../../../components/public/public-multi-booking-items";
import { dateInTimeZone } from "../../../domain/availability";
import { buildBookingQuote, type BookingQuote } from "../../../domain/booking-quote";
import { linkCustomerForVerifiedUser } from "../../../domain/customer-accounts";
import { isCustomerOnlineBlocked } from "../../../domain/customer-contacts";
import { catalogText } from "../../../domain/catalog-translations";
import { formatTime } from "../../../domain/calendar";
import {
  getPublicQuoteAvailability,
  listPublicQuoteEligibleStaff,
  type PublicQuoteSelection,
} from "../../../domain/public-booking";
import { resolvePublicBookingCapabilities } from "../../../domain/public-booking-extensions";
import { translateDomainMessage } from "../../../i18n/translate-domain-error";
import { safeImageUrl } from "../../../lib/media-url";
import { prisma } from "../../../lib/prisma";
import { getCurrentUser } from "../../../lib/session";
import { createPublicAdvancedBookingAction } from "./actions";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("public.bookingAdvanced");
  return { title: t("title"), description: t("metaDescription") };
}

const inputClass =
  "min-h-11 w-full min-w-0 rounded-xl border border-[color:var(--tpl-control-border)] bg-[color:var(--tpl-field-bg)] px-3 py-2 text-base text-[color:var(--tpl-text)] focus-visible:border-[color:var(--tpl-primary)] focus-visible:ring-2 focus-visible:ring-[color:var(--tpl-primary)]/40";
const labelClass = "flex flex-col gap-1.5 text-sm font-medium text-[color:var(--tpl-muted)]";

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

function formatDuration(minutes: number, locale: string): string {
  return locale.toLowerCase().startsWith("en") ? `${minutes} min` : `${minutes} min`;
}

export default async function PublicAdvancedBookingPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const t = await getTranslations("public.bookingAdvanced");
  const bookingT = await getTranslations("public.booking");
  const nav = await getTranslations("common.nav");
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
        priceCents: true,
        durationMinutes: true,
        translations: true,
        variants: {
          where: { active: true, archivedAt: null },
          orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
          select: { id: true, name: true, translations: true, priceCents: true, durationMinutes: true },
        },
      },
    }),
    prisma.pack.findMany({
      where: { active: true, archivedAt: null },
      orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
      select: {
        id: true,
        name: true,
        description: true,
        translations: true,
        pricingMode: true,
        fixedPriceCents: true,
        items: { select: { id: true } },
      },
    }),
    getCurrentUser(),
  ]);
  const timezone = settings?.timezone ?? "Europe/Madrid";
  const locale = settings?.locale ?? "es-ES";
  const currency = settings?.currency ?? "EUR";
  const onlineBooking = settings?.onlineBooking ?? false;
  const capabilities = resolvePublicBookingCapabilities(settings);
  const allowGuests = capabilities.allowGuests;
  const allowRegistered = capabilities.allowRegistered;
  const allowSelection = settings?.allowStaffSelection ?? true;
  const allowAssignment = settings?.allowStaffAssignment ?? true;
  const allowThirdParty = settings?.allowThirdPartyBookings ?? false;
  const money = new Intl.NumberFormat(locale, { style: "currency", currency });

  const localizedServices = services.map((service) => ({
    ...service,
    displayName:
      catalogText(service.name, service.translations, locale, "name") ?? service.name,
    variants: service.variants.map((variant) => ({
      ...variant,
      displayName:
        catalogText(variant.name, variant.translations, locale, "name") ?? variant.name,
    })),
  }));

  const packId = first(params.packId).trim();
  let itemMaxRow = -1;
  for (let index = 0; index < 20; index += 1) {
    if (
      params[`item${index}ServiceId`] !== undefined ||
      params[`item${index}VariantId`] !== undefined ||
      params[`item${index}Quantity`] !== undefined
    ) {
      itemMaxRow = index;
    }
  }
  const initialRows: PublicMultiBookingRow[] = Array.from(
    { length: Math.max(0, itemMaxRow + 1) },
    (_value, index) => ({
      serviceId: first(params[`item${index}ServiceId`]).trim(),
      variantId: first(params[`item${index}VariantId`]).trim(),
      quantity: first(params[`item${index}Quantity`]).trim() || "1",
    }),
  );
  const items: Array<{ serviceId: string; variantId: string | null; quantity: number }> = [];
  for (let index = 0; index < 20; index += 1) {
    const serviceId = first(params[`item${index}ServiceId`]).trim();
    if (!serviceId) continue;
    const quantityRaw = Number(first(params[`item${index}Quantity`]) || "1");
    items.push({
      serviceId,
      variantId: first(params[`item${index}VariantId`]).trim() || null,
      quantity: Number.isInteger(quantityRaw) && quantityRaw > 0 ? quantityRaw : 1,
    });
  }
  const selection: PublicQuoteSelection | null = packId
    ? { packId }
    : items.length > 0
      ? { items }
      : null;

  const selectionEntries: Array<[string, string]> = [];
  if (packId) selectionEntries.push(["packId", packId]);
  for (let index = 0; index < 20; index += 1) {
    const serviceId = first(params[`item${index}ServiceId`]).trim();
    if (!serviceId) continue;
    selectionEntries.push([`item${index}ServiceId`, serviceId]);
    const variantId = first(params[`item${index}VariantId`]).trim();
    if (variantId) selectionEntries.push([`item${index}VariantId`, variantId]);
    selectionEntries.push([
      `item${index}Quantity`,
      first(params[`item${index}Quantity`]).trim() || "1",
    ]);
  }

  let eligibleStaff: Array<{ id: string; firstName: string; lastName: string }> = [];
  let selectionError: string | null = null;
  if (onlineBooking && selection) {
    try {
      eligibleStaff = await listPublicQuoteEligibleStaff(prisma, selection);
    } catch (caught) {
      selectionError = caught instanceof Error ? caught.message : t("selectionInvalid");
    }
  }
  let staffChoice: string | undefined;
  if (selection && eligibleStaff.length > 0) {
    if (!allowSelection && allowAssignment) {
      staffChoice = "any";
    } else {
      const raw = first(params.staff).trim();
      if (raw === "any" && allowAssignment) staffChoice = "any";
      else if (raw && eligibleStaff.some((member) => member.id === raw)) staffChoice = raw;
    }
  }
  const today = dateInTimeZone(new Date(), timezone);
  const maxDate = Temporal.PlainDate.from(today).add({ days: settings?.maxLeadDays ?? 30 });
  let chosenDate = first(params.date).trim();
  if (chosenDate && !/^\d{4}-\d{2}-\d{2}$/.test(chosenDate)) chosenDate = "";
  const date = chosenDate || today;
  const staffIds =
    staffChoice === "any"
      ? eligibleStaff.map((member) => member.id)
      : staffChoice
        ? [staffChoice]
        : [];
  const slots =
    selection && staffChoice && staffIds.length > 0
      ? await getPublicQuoteAvailability({ date, staffIds, selection })
      : [];
  const slotTime = first(params.time).trim();
  const slotStaff = first(params.slotStaff).trim();
  const selectedSlot =
    slotTime && slotStaff
      ? slots.find(
          (slot) =>
            slot.staffId === slotStaff &&
            formatTime(slot.startsAt, timezone, locale) === slotTime,
        )
      : undefined;
  const staffNames = new Map(
    eligibleStaff.map((member) => [member.id, `${member.firstName} ${member.lastName}`]),
  );
  const staffChoiceName =
    staffChoice === "any" ? bookingT("anyStaff") : staffNames.get(staffChoice ?? "") ?? "";

  let quote: BookingQuote | null = null;
  let quoteError: string | null = null;
  if (selection && selectedSlot) {
    try {
      quote = await buildBookingQuote(prisma, {
        customerId: "public",
        staffId: selectedSlot.staffId,
        startsAt: selectedSlot.startsAt.toISOString(),
        source: "online",
        ...(selection.packId ? { packId: selection.packId } : { items: [...items] }),
      });
    } catch (caught) {
      quoteError = caught instanceof Error ? caught.message : t("quoteError");
    }
  }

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

  const selectionQuery = (overrides: Record<string, string | undefined>) => {
    const query = new URLSearchParams();
    for (const [key, value] of selectionEntries) query.set(key, value);
    const merged: Record<string, string | undefined> = {
      staff: staffChoice,
      date: chosenDate || undefined,
      ...overrides,
    };
    for (const [key, value] of Object.entries(merged)) {
      if (value) query.set(key, value);
      else query.delete(key);
    }
    const text = query.toString();
    return text ? `/reservar/avanzada?${text}` : "/reservar/avanzada";
  };

  const logo = safeImageUrl(settings?.logoUrl);
  const errorMessage = error ? translateDomainMessage(uiLocale, error) : null;
  const selectionErrorText = selectionError
    ? translateDomainMessage(uiLocale, selectionError)
    : null;
  const quoteErrorText = quoteError ? translateDomainMessage(uiLocale, quoteError) : null;
  const selectedPack = packs.find((pack) => pack.id === packId);

  return (
    <div className="tpl-page flex min-h-svh flex-col bg-[color:var(--tpl-background)] text-[color:var(--tpl-text)]">
      <PublicHeader
        name={settings?.name ?? "Booking Core"}
        logoUrl={logo}
        onlineBooking={onlineBooking}
        phone={settings?.phone}
        homePrefix="/"
      />
      <main id="contenido" className="mx-auto flex w-full max-w-3xl flex-1 flex-col gap-6 px-4 py-8 sm:py-12">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="mb-2 text-xs font-bold uppercase tracking-[0.28em] text-[color:var(--tpl-primary)]">
              {t("eyebrow")}
            </p>
            <h1 className="tpl-display text-5xl leading-none sm:text-6xl">{t("title")}</h1>
          </div>
          {user ? (
            <Link href="/cuenta" className="inline-flex min-h-11 items-center rounded-full border border-[color:var(--tpl-control-border)] px-4 text-sm">
              {nav("myAccount")}
            </Link>
          ) : (
            <Link href="/cuenta/login?next=%2Freservar%2Favanzada" className="inline-flex min-h-11 items-center rounded-full border border-[color:var(--tpl-control-border)] px-4 text-sm">
              {nav("login")}
            </Link>
          )}
        </div>

        {!onlineBooking ? (
          <section className="rounded-2xl border border-dashed border-[color:var(--tpl-control-border)] bg-[color:var(--tpl-surface)] p-5">
            <p className="text-sm">{bookingT("onlineDisabled")}</p>
          </section>
        ) : (
          <>
            {errorMessage || selectionErrorText || quoteErrorText ? (
              <p role="alert" className="rounded-xl border border-[color:var(--tpl-danger-border)] bg-[color:var(--tpl-danger-bg)] px-3 py-2 text-sm text-[color:var(--tpl-danger)]">
                {errorMessage ?? selectionErrorText ?? quoteErrorText}
              </p>
            ) : null}

            <section aria-labelledby="advanced-selection-heading" className="flex flex-col gap-3">
              <h2 id="advanced-selection-heading" className="tpl-display text-3xl">
                {t("selectionHeading")}
              </h2>
              <p className="text-sm text-[color:var(--tpl-muted)]">{t("selectionHint")}</p>
              <form method="get" action="/reservar/avanzada" className="grid gap-3 rounded-2xl border border-[color:var(--tpl-border)] p-4 sm:grid-cols-2">
                <label className={`${labelClass} sm:col-span-2`}>
                  <span>{t("packLabel")}</span>
                  <select name="packId" defaultValue={packId} className={inputClass}>
                    <option value="">{t("noPack")}</option>
                    {packs.map((pack) => (
                      <option key={pack.id} value={pack.id}>
                        {catalogText(pack.name, pack.translations, locale, "name") ?? pack.name}
                        {" · "}
                        {pack.pricingMode === "fixed"
                          ? money.format((pack.fixedPriceCents ?? 0) / 100)
                          : t("packSum")}
                      </option>
                    ))}
                  </select>
                </label>
                <PublicMultiBookingItems
                  key={initialRows.map((row) => `${row.serviceId}:${row.variantId}:${row.quantity}`).join("|")}
                  services={localizedServices.map((service) => ({
                    id: service.id,
                    name: service.displayName,
                    variants: service.variants.map((variant) => ({ id: variant.id, name: variant.displayName })),
                  }))}
                  initialRows={initialRows}
                  inputClass={inputClass}
                  labels={{
                    heading: t("itemsHeading"),
                    service: t("itemService"),
                    variant: t("itemVariant"),
                    noVariant: t("itemNoVariant"),
                    quantity: t("itemQuantity"),
                    add: t("addItem"),
                    remove: t("removeItem"),
                  }}
                />
                <div className="sm:col-span-2">
                  <button type="submit" className="inline-flex min-h-11 items-center rounded-full border border-[color:var(--tpl-control-border)] px-4 text-sm hover:border-[color:var(--tpl-primary)]">
                    {t("continue")}
                  </button>
                </div>
              </form>
              {selectedPack ? (
                <p className="text-xs text-[color:var(--tpl-muted)]">
                  {t("packSelected", {
                    name: catalogText(selectedPack.name, selectedPack.translations, locale, "name") ?? selectedPack.name,
                    count: selectedPack.items.length,
                  })}
                </p>
              ) : null}
            </section>

            {selection && eligibleStaff.length === 0 && !selectionError ? (
              <p className="rounded-xl border border-dashed border-[color:var(--tpl-control-border)] p-4 text-sm text-[color:var(--tpl-muted)]">
                {t("staffEmpty")}
              </p>
            ) : null}

            {selection && eligibleStaff.length > 0 ? (
              <section aria-labelledby="advanced-staff-heading" className="flex flex-col gap-3">
                <h2 id="advanced-staff-heading" className="tpl-display text-3xl">
                  {bookingT("staffHeading")}
                </h2>
                {!allowSelection && allowAssignment ? (
                  <p className="text-sm text-[color:var(--tpl-muted)]">{bookingT("autoStaff")}</p>
                ) : (
                  <div className="grid gap-2 sm:grid-cols-2">
                    {allowAssignment ? (
                      <Link
                        href={selectionQuery({ staff: "any" })}
                        aria-current={staffChoice === "any" ? "step" : undefined}
                        className={`inline-flex min-h-11 items-center rounded-xl border px-3 text-sm ${staffChoice === "any" ? "border-[color:var(--tpl-primary)] bg-[color:var(--tpl-primary-soft)]" : "border-[color:var(--tpl-control-border)] hover:bg-[color:var(--tpl-card-strong)]"}`}
                      >
                        {bookingT("anyStaff")}
                      </Link>
                    ) : null}
                    {eligibleStaff.map((member) => (
                      <Link
                        key={member.id}
                        href={selectionQuery({ staff: member.id })}
                        aria-current={staffChoice === member.id ? "step" : undefined}
                        className={`inline-flex min-h-11 items-center rounded-xl border px-3 text-sm ${staffChoice === member.id ? "border-[color:var(--tpl-primary)] bg-[color:var(--tpl-primary-soft)]" : "border-[color:var(--tpl-control-border)] hover:bg-[color:var(--tpl-card-strong)]"}`}
                      >
                        {member.firstName} {member.lastName}
                      </Link>
                    ))}
                  </div>
                )}
              </section>
            ) : null}

            {selection && staffChoice ? (
              <section aria-labelledby="advanced-date-heading" className="flex flex-col gap-3">
                <h2 id="advanced-date-heading" className="tpl-display text-3xl">
                  {bookingT("dateHeading")}
                </h2>
                <form method="get" action="/reservar/avanzada" className="flex flex-wrap items-end gap-2">
                  {selectionEntries.map(([name, value]) => (
                    <input key={name} type="hidden" name={name} value={value} />
                  ))}
                  <input type="hidden" name="staff" value={staffChoice} />
                  <label className={labelClass}>
                    <span>{bookingT("date")}</span>
                    <input
                      type="date"
                      name="date"
                      defaultValue={date}
                      min={today}
                      max={maxDate.toString()}
                      required
                      className={`${inputClass} sm:w-48`}
                    />
                  </label>
                  <button type="submit" className="inline-flex min-h-11 items-center rounded-full border border-[color:var(--tpl-control-border)] px-3 text-sm hover:border-[color:var(--tpl-primary)]">
                    {bookingT("viewTimes")}
                  </button>
                </form>
                <p className="text-xs text-[color:var(--tpl-muted)]">
                  {staffChoice === "any" ? bookingT("anyStaff") : staffChoiceName} · {date}
                </p>
                {slots.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-[color:var(--tpl-control-border)] p-4 text-sm text-[color:var(--tpl-muted)]">
                    {bookingT("slotsEmpty")}
                  </p>
                ) : (
                  <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                    {slots.map((slot) => {
                      const label = formatTime(slot.startsAt, timezone, locale);
                      const active = selectedSlot?.staffId === slot.staffId && slotTime === label;
                      return (
                        <Link
                          key={`${slot.staffId}-${slot.startsAt.toISOString()}`}
                          href={selectionQuery({ time: label, slotStaff: slot.staffId })}
                          aria-current={active ? "step" : undefined}
                          className={`inline-flex min-h-11 flex-col items-center justify-center rounded-xl border px-2 py-1 text-sm ${active ? "border-[color:var(--tpl-primary)] bg-[color:var(--tpl-primary-soft)]" : "border-[color:var(--tpl-control-border)] hover:bg-[color:var(--tpl-card-strong)]"}`}
                        >
                          <span className="font-medium">{label}</span>
                          {staffChoice === "any" ? (
                            <span className="max-w-full truncate text-xs text-[color:var(--tpl-muted)]">
                              {staffNames.get(slot.staffId) ?? bookingT("professionalFallback")}
                            </span>
                          ) : null}
                        </Link>
                      );
                    })}
                  </div>
                )}
              </section>
            ) : null}

            {selection && quote && selectedSlot && selectedSlot.staffId && slotTime ? (
              <section aria-labelledby="advanced-confirm-heading" className="flex flex-col gap-3 rounded-xl border border-[color:var(--tpl-border)] p-4">
                <h2 id="advanced-confirm-heading" className="tpl-display text-3xl">
                  {bookingT("confirmHeading")}
                </h2>
                <ul className="flex flex-col gap-2 rounded-md bg-[color:var(--tpl-card)] p-3 text-sm">
                  {quote.lines.map((line) => (
                    <li key={`${line.order}-${line.serviceId}`} className="flex flex-wrap justify-between gap-2">
                      <span>
                        {line.serviceName} · {formatTime(new Date(line.startsAt), timezone, locale)}–{formatTime(new Date(line.endsAt), timezone, locale)}
                      </span>
                      <span>{money.format(line.priceCents / 100)}</span>
                    </li>
                  ))}
                </ul>
                <p className="text-sm">
                  {t("quoteSummary", {
                    duration: formatDuration(quote.durationMinutes, locale),
                    price: money.format(quote.priceCents / 100),
                  })}
                </p>
                {selectedPack ? (
                  <p className="text-xs text-[color:var(--tpl-muted)]">
                    {t("packSelected", {
                      name: catalogText(selectedPack.name, selectedPack.translations, locale, "name") ?? selectedPack.name,
                      count: selectedPack.items.length,
                    })}
                  </p>
                ) : null}
                <p className="text-xs text-[color:var(--tpl-muted)]">
                  {t("policy", {
                    cancellation: quote.policy.allowCancellation
                      ? t("policyCancel", { minutes: quote.policy.cancellationMinutes })
                      : t("policyNoCancel"),
                    rescheduling: quote.policy.allowRescheduling
                      ? t("policyReschedule", { minutes: quote.policy.reschedulingMinutes })
                      : t("policyNoReschedule"),
                  })}
                </p>
                <p className="text-xs text-[color:var(--tpl-muted)]">
                  {t("slotSummary", {
                    date,
                    time: slotTime,
                    staff: staffNames.get(selectedSlot.staffId) ?? bookingT("professionalFallback"),
                  })}
                </p>

                {(!user && !allowGuests) || (user && !allowRegistered) ? (
                  <p className="rounded-xl border border-dashed border-[color:var(--tpl-control-border)] p-3 text-sm text-[color:var(--tpl-muted)]">
                    {!user ? bookingT("loginRequired") : bookingT("registeredRestricted")}
                  </p>
                ) : onlineBlocked ? (
                  <p role="alert" className="rounded-xl border border-[color:var(--tpl-danger-border)] bg-[color:var(--tpl-danger-bg)] p-3 text-sm text-[color:var(--tpl-danger)]">
                    {bookingT("blocked")}
                  </p>
                ) : (
                  <form action={createPublicAdvancedBookingAction} className="grid gap-3 sm:grid-cols-2">
                    {selection.packId ? (
                      <input type="hidden" name="packId" value={selection.packId} />
                    ) : (
                      items.map((item, index) => (
                        <span key={`${index}-${item.serviceId}`}>
                          <input type="hidden" name={`item${index}ServiceId`} value={item.serviceId} />
                          <input type="hidden" name={`item${index}VariantId`} value={item.variantId ?? ""} />
                          <input type="hidden" name={`item${index}Quantity`} value={String(item.quantity)} />
                        </span>
                      ))
                    )}
                    <input type="hidden" name="staffId" value={selectedSlot.staffId} />
                    <input type="hidden" name="date" value={date} />
                    <input type="hidden" name="time" value={slotTime} />
                    {user ? (
                      <p className="text-sm sm:col-span-2">
                        {linkedCustomer
                          ? bookingT.rich("bookingAs", {
                              name: `${linkedCustomer.firstName} ${linkedCustomer.lastName}`,
                              strong: (chunks) => <strong>{chunks}</strong>,
                            })
                          : bookingT("signedInAs", { name: user.name })}
                      </p>
                    ) : null}
                    {!user || !linkedCustomer ? (
                      <>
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
                          </>
                        ) : null}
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
                    <label className={`${labelClass} sm:col-span-2`}>
                      <span>{bookingT("notes")}</span>
                      <textarea name="customerNotes" rows={2} maxLength={2000} className={inputClass} />
                    </label>
                    {allowThirdParty ? (
                      <details className="rounded-xl border border-[color:var(--tpl-border)] p-3 text-sm sm:col-span-2">
                        <summary className="flex min-h-11 cursor-pointer items-center font-medium">{t("thirdParty")}</summary>
                        <p className="mt-1 text-xs text-[color:var(--tpl-muted)]">{t("thirdPartyHint")}</p>
                        <label className="mt-2 flex min-h-11 items-center gap-2">
                          <input type="checkbox" name="thirdParty" className="size-5 accent-[color:var(--tpl-primary)]" />
                          <span>{t("thirdPartyToggle")}</span>
                        </label>
                        <div className="mt-2 grid gap-2 sm:grid-cols-2">
                          <label className={labelClass}>
                            <span>{t("beneficiaryFirstName")}</span>
                            <input name="beneficiaryFirstName" maxLength={120} className={inputClass} />
                          </label>
                          <label className={labelClass}>
                            <span>{t("beneficiaryLastName")}</span>
                            <input name="beneficiaryLastName" maxLength={120} className={inputClass} />
                          </label>
                          <label className={labelClass}>
                            <span>{t("beneficiaryEmail")}</span>
                            <input name="beneficiaryEmail" type="email" maxLength={254} className={inputClass} />
                          </label>
                          <label className={labelClass}>
                            <span>{t("beneficiaryPhone")}</span>
                            <input name="beneficiaryPhone" type="tel" maxLength={32} className={inputClass} />
                          </label>
                        </div>
                      </details>
                    ) : null}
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
            ) : null}
          </>
        )}

        <div className="flex flex-wrap gap-3 text-sm">
          <Link href="/reservar" className="inline-flex min-h-11 items-center font-semibold text-[color:var(--tpl-primary)]">
            {t("backToBooking")}
          </Link>
          <Link href="/sesiones" className="inline-flex min-h-11 items-center font-semibold text-[color:var(--tpl-primary)]">
            {t("sessionsLink")}
          </Link>
          <Link href="/lista-espera" className="inline-flex min-h-11 items-center font-semibold text-[color:var(--tpl-primary)]">
            {t("waitlistLink")}
          </Link>
        </div>
      </main>
      <PublicFooter
        name={settings?.name ?? "Booking Core"}
        city={settings?.city}
        email={settings?.email}
        phone={settings?.phone}
      />
    </div>
  );
}
