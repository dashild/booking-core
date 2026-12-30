import type { Metadata } from "next";
import Link from "next/link";
import { getLocale, getTranslations } from "next-intl/server";
import { Temporal } from "@js-temporal/polyfill";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("public.booking");
  return {
    title: t("title"),
    description: t("metaDescription"),
  };
}

import { createPublicBooking } from "./actions";
import { dateInTimeZone } from "../../domain/availability";
import { dayName, formatCalendarDate, formatTime, parseCalendarDate } from "../../domain/calendar";
import { linkCustomerForVerifiedUser } from "../../domain/customer-accounts";
import {
  getPrimaryCustomerPhone,
  isCustomerOnlineBlocked,
} from "../../domain/customer-contacts";
import { resolvePublicBookingCapabilities } from "../../domain/public-booking-extensions";
import { catalogText } from "../../domain/catalog-translations";
import {
  getPublicAvailability,
  getPublicResourceOnlyAvailability,
} from "../../domain/public-availability";
import { safeImageUrl } from "../../lib/media-url";
import { prisma } from "../../lib/prisma";
import { getCurrentUser } from "../../lib/session";
import { PublicHeader } from "../../components/public/public-header";
import { PublicFooter } from "../../components/public/public-footer";
import { BookingSubmitButton } from "../../components/public/booking-submit-button";
import { translateDomainMessage } from "../../i18n/translate-domain-error";

const inputClass =
  "min-h-11 w-full min-w-0 rounded-xl border border-[color:var(--tpl-control-border)] bg-[color:var(--tpl-field-bg)] px-3 py-2 text-base text-[color:var(--tpl-text)] focus-visible:border-[color:var(--tpl-primary)] focus-visible:ring-2 focus-visible:ring-[color:var(--tpl-primary)]/40";
const labelClass = "flex flex-col gap-1.5 text-sm font-medium text-[color:var(--tpl-muted)]";

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

type BookingErrorKey =
  | "errors.validation"
  | "errors.privacyRequired"
  | "errors.rateLimited"
  | "errors.slotUnavailable"
  | "errors.slotTaken"
  | "errors.serviceUnavailable"
  | "errors.serviceOnlineUnavailable"
  | "errors.professionalMissing"
  | "errors.professionalUnavailable"
  | "errors.professionalServiceUnavailable"
  | "errors.professionalDoesNotService"
  | "errors.customerInactive"
  | "errors.bookingNotFound"
  | "registeredRestricted"
  | "errors.thirdPartyDisabled"
  | "errors.beneficiaryEmail";

function bookingErrorKey(message: string): BookingErrorKey | null {
  switch (message.trim()) {
    case "Revisa los datos de la reserva.":
      return "errors.validation";
    case "Debes aceptar la política de privacidad para continuar.":
      return "errors.privacyRequired";
    case "Demasiados intentos. Espera unos minutos antes de volver a intentarlo.":
      return "errors.rateLimited";
    case "La franja seleccionada ya no está disponible.":
      return "errors.slotUnavailable";
    case "La franja acaba de ocuparse. Elige otra hora.":
      return "errors.slotTaken";
    case "El servicio no está disponible.":
      return "errors.serviceUnavailable";
    case "El servicio no está disponible para reservas online.":
      return "errors.serviceOnlineUnavailable";
    case "El profesional no existe.":
      return "errors.professionalMissing";
    case "El profesional no está disponible.":
      return "errors.professionalUnavailable";
    case "El profesional no está disponible para ese servicio.":
      return "errors.professionalServiceUnavailable";
    case "El profesional no realiza ese servicio.":
      return "errors.professionalDoesNotService";
    case "El cliente no está activo.":
      return "errors.customerInactive";
    case "La reserva no existe.":
      return "errors.bookingNotFound";
    case "Las reservas públicas no están disponibles para cuentas registradas en este momento.":
      return "registeredRestricted";
    case "Las reservas para terceros están desactivadas en este negocio.":
      return "errors.thirdPartyDisabled";
    case "Indica el correo electrónico del beneficiario.":
      return "errors.beneficiaryEmail";
    default:
      return null;
  }
}

export const dynamic = "force-dynamic";

export default async function PublicBookingPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const error = first(params.error);
  const t = await getTranslations("public.booking");
  const nav = await getTranslations("common.nav");
  const uiLocale = await getLocale();
  const [settings, services, user] = await Promise.all([
    prisma.businessSettings.findUnique({ where: { id: 1 } }),
    prisma.service.findMany({
      where: { active: true, archivedAt: null },
      orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
      select: {
        id: true,
        name: true,
        description: true,
        priceCents: true,
        durationMinutes: true,
        translations: true,
        resourceRequirements: { select: { id: true }, take: 1 },
        variants: {
          where: { active: true, archivedAt: null },
          orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
          select: {
            id: true,
            name: true,
            priceCents: true,
            durationMinutes: true,
            translations: true,
          },
        },
      },
    }),
    getCurrentUser(),
  ]);
  const timezone = settings?.timezone ?? "Europe/Madrid";
  const locale = settings?.locale ?? "es-ES";
  const currency = settings?.currency ?? "EUR";
  const onlineBooking = settings?.onlineBooking ?? false;
  const publicCapabilities = resolvePublicBookingCapabilities(settings);
  const allowGuests = publicCapabilities.allowGuests;
  const allowRegistered = publicCapabilities.allowRegistered;
  const allowSelection = settings?.allowStaffSelection ?? true;
  const allowAssignment = settings?.allowStaffAssignment ?? true;
  const allowResourceOnly = settings?.allowResourceOnlyPublicBooking ?? false;
  const allowThirdParty = settings?.allowThirdPartyBookings ?? false;
  const allowPublicSeries = settings?.allowPublicSeries ?? false;
  const money = new Intl.NumberFormat(locale, { style: "currency", currency });

  const selectedServiceId = first(params.service);
  const selectedService = services.find((service) => service.id === selectedServiceId);
  const selectedVariantId = first(params.variant);
  const selectedVariant = selectedService?.variants.find(
    (variant) => variant.id === selectedVariantId,
  );
  const requiresVariant = Boolean(selectedService && selectedService.variants.length > 0);
  const variantReady = !requiresVariant || Boolean(selectedVariant);
  const resourceOnlyAvailable = Boolean(
    allowResourceOnly &&
      selectedService &&
      selectedService.resourceRequirements.length > 0,
  );

  let staffChoice: string | undefined;
  let eligibleStaff: Array<{ id: string; firstName: string; lastName: string }> = [];
  if (selectedService && variantReady) {
    eligibleStaff = await prisma.staff.findMany({
      where: {
        active: true,
        publiclyBookable: true,
        archivedAt: null,
        staffServices: {
          some: {
            serviceId: selectedService.id,
            enabled: true,
            archivedAt: null,
          },
        },
      },
      orderBy: [{ displayOrder: "asc" }, { firstName: "asc" }],
      select: { id: true, firstName: true, lastName: true },
    });
    if (!allowSelection && allowAssignment) {
      staffChoice = "any";
    } else {
      const raw = first(params.staff);
      if (raw === "resource" && resourceOnlyAvailable) staffChoice = "resource";
      else if (raw === "any" && allowAssignment) staffChoice = "any";
      else if (raw && eligibleStaff.some((member) => member.id === raw)) staffChoice = raw;
    }
  }

  const today = dateInTimeZone(new Date(), timezone);
  const maxDate = Temporal.PlainDate.from(today).add({ days: settings?.maxLeadDays ?? 200 });

  let chosenDate = first(params.date);
  if (chosenDate && !/^\d{4}-\d{2}-\d{2}$/.test(chosenDate)) chosenDate = undefined;
  const date = chosenDate ? parseCalendarDate(chosenDate, timezone) : today;
  const slots = selectedService && variantReady && staffChoice
    ? staffChoice === "resource"
      ? await getPublicResourceOnlyAvailability({
          date,
          serviceId: selectedService.id,
          variantId: selectedVariant?.id ?? null,
        })
      : await getPublicAvailability({
          date,
          serviceId: selectedService.id,
          variantId: selectedVariant?.id ?? null,
          staffId: staffChoice === "any" ? null : staffChoice,
        })
    : [];
  const staffNames = new Map(eligibleStaff.map((member) => [member.id, `${member.firstName} ${member.lastName}`]));

  const slotTime = first(params.time);
  const slotStaff = first(params.slotStaff);
  const selectedSlot = slotTime && slotStaff
    ? slots.find(
        (slot) =>
          slot.staffId === slotStaff &&
          formatTime(slot.startsAt, timezone, locale) === slotTime,
      )
    : undefined;
  const invalidSlot = Boolean(slotTime && slotStaff && !selectedSlot);

  if (user) {
    await linkCustomerForVerifiedUser(user.id);
  }
  const linkedCustomer = user
    ? await prisma.customer.findUnique({
        where: { userId: user.id },
        select: {
          firstName: true,
          lastName: true,
          onlineBookingBlocked: true,
          onlineBookingBlockedUntil: true,
          contacts: {
            where: { isPrimary: true },
            select: { type: true, value: true, isPrimary: true },
          },
        },
      })
    : null;
  const onlineBlocked = linkedCustomer ? isCustomerOnlineBlocked(linkedCustomer) : false;
  const linkedPhone = linkedCustomer
    ? getPrimaryCustomerPhone(linkedCustomer.contacts)
    : null;
  const queryFor = (overrides: Record<string, string | undefined>) => {
    const query = new URLSearchParams();
    const values: Record<string, string | undefined> = {
      service: selectedServiceId,
      variant: selectedVariant?.id,
      staff: staffChoice,
      date: chosenDate,
      ...overrides,
    };
    for (const [key, value] of Object.entries(values)) {
      if (value) query.set(key, value);
    }
    const text = query.toString();
    return text ? `/reservar?${text}` : "/reservar";
  };
  const currentUrl = queryFor({
    time: selectedSlot ? slotTime : undefined,
    slotStaff: selectedSlot ? slotStaff : undefined,
  });
  const logo = safeImageUrl(settings?.logoUrl);
  const errorKey = error ? bookingErrorKey(error) : null;
  const errorMessage = error
    ? errorKey
      ? t(errorKey)
      : translateDomainMessage(uiLocale, error)
    : null;
  const strong = (chunks: React.ReactNode) => <strong>{chunks}</strong>;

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
            <Link href="/cuenta" className="inline-flex min-h-11 items-center rounded-full border border-[color:var(--tpl-control-border)] px-4 text-sm text-[color:var(--tpl-text)] transition-colors hover:border-[color:var(--tpl-primary)] hover:text-[color:var(--tpl-primary)]">
              {nav("myAccount")}
            </Link>
          ) : (
            <Link href={`/cuenta/login?next=${encodeURIComponent(currentUrl)}`} className="inline-flex min-h-11 items-center rounded-full border border-[color:var(--tpl-control-border)] px-4 text-sm text-[color:var(--tpl-text)] transition-colors hover:border-[color:var(--tpl-primary)] hover:text-[color:var(--tpl-primary)]">
              {nav("login")}
            </Link>
          )}
        </div>

      {!onlineBooking ? (
        <section className="rounded-2xl border border-dashed border-[color:var(--tpl-control-border)] bg-[color:var(--tpl-surface)] p-5">
          <p className="text-sm">{t("onlineDisabled")}</p>
        </section>
      ) : (
        <>
          {errorMessage ? (
            <p role="alert" className="rounded-xl border border-[color:var(--tpl-danger-border)] bg-[color:var(--tpl-danger-bg)] px-3 py-2 text-sm text-[color:var(--tpl-danger)]">
              {errorMessage}
            </p>
          ) : null}

          <ol className="flex flex-wrap gap-2 text-xs text-[color:var(--tpl-muted)]" aria-label={t("stepsLabel")}>
            {[t("steps.service"), t("steps.staff"), t("steps.datetime"), t("steps.confirm")].map((label, index) => (
              <li key={label} className="flex items-center gap-1">
                <span className="flex size-6 items-center justify-center rounded-full border border-[color:var(--tpl-control-border)] text-[color:var(--tpl-primary)]">{index + 1}</span>
                {label}
              </li>
            ))}
          </ol>

          <div className="flex flex-wrap gap-3 text-sm">
            <Link href="/reservar/avanzada" className="inline-flex min-h-11 items-center font-semibold text-[color:var(--tpl-primary)] underline underline-offset-4">
              {t("advancedLink")}
            </Link>
            <Link href="/sesiones" className="inline-flex min-h-11 items-center font-semibold text-[color:var(--tpl-primary)] underline underline-offset-4">
              {t("sessionsLink")}
            </Link>
            <Link href="/lista-espera" className="inline-flex min-h-11 items-center font-semibold text-[color:var(--tpl-primary)] underline underline-offset-4">
              {t("waitlistLink")}
            </Link>
            {allowPublicSeries ? (
              <Link href="/reservar/series" className="inline-flex min-h-11 items-center font-semibold text-[color:var(--tpl-primary)] underline underline-offset-4">
                {t("seriesLink")}
              </Link>
            ) : null}
          </div>

          <section aria-labelledby="service-heading" className="flex flex-col gap-3">
            <h2 id="service-heading" className="tpl-display text-3xl text-[color:var(--tpl-text)]">{t("serviceHeading")}</h2>
            {services.length === 0 ? (
              <p className="text-sm text-[color:var(--tpl-muted)]">{t("servicesEmpty")}</p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {services.map((service) => {
                  const serviceName =
                    catalogText(service.name, service.translations, locale, "name") ??
                    service.name;
                  const serviceDescription = catalogText(
                    service.description,
                    service.translations,
                    locale,
                    "description",
                  );
                  return (
                    <Link
                      key={service.id}
                      href={`/reservar?service=${service.id}`}
                      aria-current={service.id === selectedServiceId ? "step" : undefined}
                      className={`flex min-h-11 flex-col gap-1 rounded-xl border border-[color:var(--tpl-control-border)] p-3 text-sm ${service.id === selectedServiceId ? "border-[color:var(--tpl-primary)] bg-[color:var(--tpl-primary-soft)] text-[color:var(--tpl-text)]" : "hover:bg-[color:var(--tpl-card-strong)]"}`}
                    >
                      <span className="flex flex-wrap justify-between gap-2 font-medium">
                        {serviceName}
                        <span>{money.format(service.priceCents / 100)}</span>
                      </span>
                      <span className="text-[color:var(--tpl-muted)]">{t("serviceDuration", { minutes: service.durationMinutes })}</span>
                      {serviceDescription ? <span className="text-[color:var(--tpl-muted)]">{serviceDescription}</span> : null}
                    </Link>
                  );
                })}
              </div>
            )}
          </section>

          {selectedService && requiresVariant && (
            <section aria-labelledby="variant-heading" className="flex flex-col gap-3">
              <h2 id="variant-heading" className="tpl-display text-3xl text-[color:var(--tpl-text)]">
                {t("variantHeading")}
              </h2>
              <div className="grid gap-2 sm:grid-cols-2">
                {selectedService.variants.map((variant) => {
                  const variantName =
                    catalogText(variant.name, variant.translations, locale, "name") ??
                    variant.name;
                  return (
                    <Link
                      key={variant.id}
                      href={`/reservar?service=${selectedService.id}&variant=${variant.id}`}
                      aria-current={variant.id === selectedVariant?.id ? "step" : undefined}
                      className={`flex min-h-11 flex-col gap-1 rounded-xl border border-[color:var(--tpl-control-border)] p-3 text-sm ${variant.id === selectedVariant?.id ? "border-[color:var(--tpl-primary)] bg-[color:var(--tpl-primary-soft)] text-[color:var(--tpl-text)]" : "hover:bg-[color:var(--tpl-card-strong)]"}`}
                    >
                      <span className="flex flex-wrap justify-between gap-2 font-medium">
                        {variantName}
                        <span>{money.format((variant.priceCents ?? selectedService.priceCents) / 100)}</span>
                      </span>
                      <span className="text-[color:var(--tpl-muted)]">
                        {t("serviceDuration", {
                          minutes: variant.durationMinutes ?? selectedService.durationMinutes,
                        })}
                      </span>
                    </Link>
                  );
                })}
              </div>
            </section>
          )}

          {selectedService && variantReady && (
            <section aria-labelledby="staff-heading" className="flex flex-col gap-3">
              <h2 id="staff-heading" className="tpl-display text-3xl text-[color:var(--tpl-text)]">{t("staffHeading")}</h2>
              {!allowSelection && allowAssignment ? (
                <p className="text-sm text-[color:var(--tpl-muted)]">{t("autoStaff")}</p>
              ) : eligibleStaff.length === 0 && !resourceOnlyAvailable ? (
                <p className="text-sm text-[color:var(--tpl-muted)]">{t("staffEmpty")}</p>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2">
                  {resourceOnlyAvailable ? (
                    <Link
                      href={`/reservar?service=${selectedService.id}${selectedVariant ? `&variant=${selectedVariant.id}` : ""}&staff=resource`}
                      aria-current={staffChoice === "resource" ? "step" : undefined}
                      className={`inline-flex min-h-11 items-center rounded-xl border border-[color:var(--tpl-control-border)] px-3 text-sm ${staffChoice === "resource" ? "border-[color:var(--tpl-primary)] bg-[color:var(--tpl-primary-soft)] text-[color:var(--tpl-text)]" : "hover:bg-[color:var(--tpl-card-strong)]"}`}
                    >
                      {t("resourceOnly")}
                    </Link>
                  ) : null}
                  {allowAssignment ? (
                    <Link
                      href={`/reservar?service=${selectedService.id}${selectedVariant ? `&variant=${selectedVariant.id}` : ""}&staff=any`}
                      aria-current={staffChoice === "any" ? "step" : undefined}
                      className={`inline-flex min-h-11 items-center rounded-xl border border-[color:var(--tpl-control-border)] px-3 text-sm ${staffChoice === "any" ? "border-[color:var(--tpl-primary)] bg-[color:var(--tpl-primary-soft)] text-[color:var(--tpl-text)]" : "hover:bg-[color:var(--tpl-card-strong)]"}`}
                    >
                      {t("anyStaff")}
                    </Link>
                  ) : null}
                  {eligibleStaff.map((member) => (
                    <Link
                      key={member.id}
                      href={`/reservar?service=${selectedService.id}${selectedVariant ? `&variant=${selectedVariant.id}` : ""}&staff=${member.id}`}
                      aria-current={staffChoice === member.id ? "step" : undefined}
                      className={`inline-flex min-h-11 items-center rounded-xl border border-[color:var(--tpl-control-border)] px-3 text-sm ${staffChoice === member.id ? "border-[color:var(--tpl-primary)] bg-[color:var(--tpl-primary-soft)] text-[color:var(--tpl-text)]" : "hover:bg-[color:var(--tpl-card-strong)]"}`}
                    >
                      {member.firstName} {member.lastName}
                    </Link>
                  ))}
                </div>
              )}
              {!allowSelection && !allowAssignment && !resourceOnlyAvailable ? (
                <p className="text-sm text-[color:var(--tpl-danger)]">{t("staffSelectionError")}</p>
              ) : null}
            </section>
          )}

          {selectedService && variantReady && staffChoice && (
            <section aria-labelledby="date-heading" className="flex flex-col gap-3">
              <h2 id="date-heading" className="tpl-display text-3xl text-[color:var(--tpl-text)]">{t("dateHeading")}</h2>
              <form method="get" action="/reservar" className="flex flex-wrap items-end gap-2">
                <input type="hidden" name="service" value={selectedService.id} />
                {selectedVariant ? <input type="hidden" name="variant" value={selectedVariant.id} /> : null}
                <input type="hidden" name="staff" value={staffChoice} />
                <label className={labelClass}>
                  <span>{t("date")}</span>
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
                <button type="submit" className="inline-flex min-h-11 items-center rounded-full border border-[color:var(--tpl-control-border)] px-3 text-sm text-[color:var(--tpl-text)] hover:border-[color:var(--tpl-primary)] hover:text-[color:var(--tpl-primary)]">
                  {t("viewTimes")}
                </button>
              </form>
              <p className="text-xs text-[color:var(--tpl-muted)]">
                {dayName(date, locale, "long")} {formatCalendarDate(date, locale)}
              </p>
              {slots.length === 0 ? (
                <p className="rounded-xl border border-[color:var(--tpl-border)] border-dashed p-4 text-sm text-[color:var(--tpl-muted)]">
                  {t("slotsEmpty")}
                </p>
              ) : (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                  {slots.map((slot) => {
                    const label = formatTime(slot.startsAt, timezone, locale);
                    return (
                      <Link
                        key={`${slot.staffId}-${slot.startsAt.toISOString()}`}
                        href={queryFor({ time: label, slotStaff: slot.staffId })}
                        aria-current={selectedSlot?.staffId === slot.staffId && slotTime === label ? "step" : undefined}
                        className={`inline-flex min-h-11 flex-col items-center justify-center rounded-xl border border-[color:var(--tpl-control-border)] px-2 py-1 text-sm ${selectedSlot?.staffId === slot.staffId && slotTime === label ? "border-[color:var(--tpl-primary)] bg-[color:var(--tpl-primary-soft)] text-[color:var(--tpl-text)]" : "hover:bg-[color:var(--tpl-card-strong)]"}`}
                      >
                        <span className="font-medium">{label}</span>
                        {staffChoice === "any" || staffChoice === "resource" ? (
                          <span className="max-w-full truncate text-xs text-[color:var(--tpl-muted)]">
                            {staffChoice === "resource"
                              ? t("resourceOnly")
                              : staffNames.get(slot.staffId) ?? t("professionalFallback")}
                          </span>
                        ) : null}
                      </Link>
                    );
                  })}
                </div>
              )}
              {invalidSlot ? (
                <p role="alert" className="text-sm text-[color:var(--tpl-danger)]">
                  {t("slotUnavailable")}
                </p>
              ) : null}
            </section>
          )}

          {selectedService && variantReady && staffChoice && selectedSlot && slotTime && (
            <section aria-labelledby="confirm-heading" className="flex flex-col gap-3 rounded-xl border border-[color:var(--tpl-border)] p-4">
              <h2 id="confirm-heading" className="tpl-display text-3xl text-[color:var(--tpl-text)]">{t("confirmHeading")}</h2>
              <div className="rounded-md bg-[color:var(--tpl-card)] p-3 text-sm">
                <p className="font-medium">
                  {catalogText(
                    selectedService.name,
                    selectedService.translations,
                    locale,
                    "name",
                  ) ?? selectedService.name}
                  {selectedVariant
                    ? ` · ${
                        catalogText(
                          selectedVariant.name,
                          selectedVariant.translations,
                          locale,
                          "name",
                        ) ?? selectedVariant.name
                      }`
                    : ""}
                </p>
                <p>
                  {dayName(date, locale, "long")} {formatCalendarDate(date, locale)} · {slotTime}
                </p>
                <p>
                  {selectedSlot.staffId === "resource"
                    ? t("resourceOnly")
                    : staffNames.get(selectedSlot.staffId)}
                </p>
                <p>
                  {money.format(
                    (selectedVariant?.priceCents ?? selectedService.priceCents) / 100,
                  )}
                </p>
              </div>

              {user && linkedCustomer ? (
                <p className="text-sm">
                  {linkedPhone
                    ? t.rich("bookingAsWithPhone", {
                        name: `${linkedCustomer.firstName} ${linkedCustomer.lastName}`,
                        phone: linkedPhone,
                        strong,
                      })
                    : t.rich("bookingAs", {
                        name: `${linkedCustomer.firstName} ${linkedCustomer.lastName}`,
                        strong,
                      })}
                </p>
              ) : user ? (
                <p className="text-sm text-[color:var(--tpl-muted)]">
                  {t("signedInAs", { name: user.name })}
                </p>
              ) : null}

              {(!user && !allowGuests) || (user && !allowRegistered) ? (
                <p className="rounded-xl border border-dashed border-[color:var(--tpl-control-border)] p-3 text-sm text-[color:var(--tpl-muted)]">
                  {!user
                    ? t("loginRequired")
                    : t("registeredRestricted")}
                </p>
              ) : onlineBlocked ? (
                <p role="alert" className="rounded-xl border border-[color:var(--tpl-danger-border)] bg-[color:var(--tpl-danger-bg)] p-3 text-sm text-[color:var(--tpl-danger)]">
                  {t("blocked")}
                </p>
              ) : (
                <>
                {!user ? (
                  <p className="text-sm text-[color:var(--tpl-muted)]">
                    {t.rich("accountPrompt", {
                      login: (chunks) => (
                        <Link href={`/cuenta/login?next=${encodeURIComponent(currentUrl)}`} className="font-semibold text-[color:var(--tpl-primary)] underline underline-offset-4">
                          {chunks}
                        </Link>
                      ),
                    })}
                  </p>
                ) : null}
                <form action={createPublicBooking} className="grid gap-3 sm:grid-cols-2">
                  <input type="hidden" name="serviceId" value={selectedService.id} />
                  <input type="hidden" name="variantId" value={selectedVariant?.id ?? ""} />
                  <input type="hidden" name="staffId" value={selectedSlot.staffId} />
                  <input type="hidden" name="date" value={date} />
                  <input type="hidden" name="time" value={slotTime} />
                  {!user || !linkedCustomer ? (
                    <>
                      {!user ? (
                        <>
                          <label className={labelClass}>
                            <span>{t("firstName")}</span>
                            <input name="firstName" autoComplete="given-name" required maxLength={120} className={inputClass} />
                          </label>
                          <label className={labelClass}>
                            <span>{t("lastName")}</span>
                            <input name="lastName" autoComplete="family-name" required maxLength={120} className={inputClass} />
                          </label>
                        </>
                      ) : null}
                      <label className={labelClass}>
                        <span>{t("phone")}</span>
                        <input name="phone" type="tel" inputMode="tel" autoComplete="tel" required maxLength={32} className={inputClass} />
                      </label>
                      <label className={labelClass}>
                        <span>{t("email")}</span>
                        <input name="email" type="email" autoComplete="email" spellCheck={false} required maxLength={254} defaultValue={user?.email ?? ""} className={inputClass} />
                      </label>
                    </>
                  ) : null}
                  <label className={`${labelClass} sm:col-span-2`}>
                    <span>{t("notes")}</span>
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
                  <label className={`flex min-h-11 items-start gap-3 text-sm sm:col-span-2`}>
                    <input type="checkbox" name="privacyAccepted" required className="mt-0.5 size-5 shrink-0 accent-[color:var(--tpl-primary)]" />
                    <span>
                      {t.rich("privacyAccepted", {
                        privacy: (chunks) => (
                          <Link href="/privacidad" className="text-[color:var(--tpl-primary)] underline underline-offset-4">
                            {chunks}
                          </Link>
                        ),
                        terms: (chunks) => (
                          <Link href="/terminos" className="text-[color:var(--tpl-primary)] underline underline-offset-4">
                            {chunks}
                          </Link>
                        ),
                      })}
                    </span>
                  </label>
                  <div className="sm:col-span-2">
                    <BookingSubmitButton />
                  </div>
                </form>
                </>
              )}
              {onlineBlocked ? null : (
                <p className="text-xs text-[color:var(--tpl-muted)]">
                  {t("availabilityNotice")}
                </p>
              )}
            </section>
          )}
        </>
      )}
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
