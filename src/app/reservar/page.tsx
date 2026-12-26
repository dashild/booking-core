import type { Metadata } from "next";
import Link from "next/link";
import { getTranslations } from "next-intl/server";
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
import { isCustomerOnlineBlocked } from "../../domain/customer-contacts";
import { resolvePublicBookingCapabilities } from "../../domain/public-booking-extensions";
import { getPublicAvailability } from "../../domain/public-availability";
import { safeImageUrl } from "../../lib/media-url";
import { prisma } from "../../lib/prisma";
import { getCurrentUser } from "../../lib/session";
import { PublicHeader } from "../../components/public/public-header";
import { PublicFooter } from "../../components/public/public-footer";
import { BookingSubmitButton } from "../../components/public/booking-submit-button";

const inputClass =
  "min-h-11 w-full min-w-0 rounded-xl border border-white/15 bg-white/[0.04] px-3 py-2 text-base text-[#f4efe6] outline-none focus-visible:border-[#f59e0b] focus-visible:ring-2 focus-visible:ring-[#f59e0b]/40";
const labelClass = "flex flex-col gap-1.5 text-sm font-medium text-[#e7e1d6]";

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
  | "registeredRestricted";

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
  const [settings, services, user] = await Promise.all([
    prisma.businessSettings.findUnique({ where: { id: 1 } }),
    prisma.service.findMany({
      where: { active: true },
      orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
      select: { id: true, name: true, description: true, priceCents: true, durationMinutes: true },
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
  const money = new Intl.NumberFormat(locale, { style: "currency", currency });

  const selectedServiceId = first(params.service);
  const selectedService = services.find((service) => service.id === selectedServiceId);

  let staffChoice: string | undefined;
  let eligibleStaff: Array<{ id: string; firstName: string; lastName: string }> = [];
  if (selectedService) {
    eligibleStaff = await prisma.staff.findMany({
      where: {
        active: true,
        publiclyBookable: true,
        services: { some: { id: selectedService.id } },
      },
      orderBy: [{ displayOrder: "asc" }, { firstName: "asc" }],
      select: { id: true, firstName: true, lastName: true },
    });
    if (!allowSelection && allowAssignment) {
      staffChoice = "any";
    } else {
      const raw = first(params.staff);
      if (raw === "any" && allowAssignment) staffChoice = "any";
      else if (raw && eligibleStaff.some((member) => member.id === raw)) staffChoice = raw;
    }
  }

  const today = dateInTimeZone(new Date(), timezone);
  const maxDate = Temporal.PlainDate.from(today).add({ days: settings?.maxLeadDays ?? 200 });

  let chosenDate = first(params.date);
  if (chosenDate && !/^\d{4}-\d{2}-\d{2}$/.test(chosenDate)) chosenDate = undefined;
  const date = chosenDate ? parseCalendarDate(chosenDate, timezone) : today;
  const slots = selectedService && staffChoice
    ? await getPublicAvailability({
        date,
        serviceId: selectedService.id,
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
          phone: true,
          email: true,
          onlineBookingBlocked: true,
          onlineBookingBlockedUntil: true,
        },
      })
    : null;
  const onlineBlocked = linkedCustomer ? isCustomerOnlineBlocked(linkedCustomer) : false;
  const queryFor = (overrides: Record<string, string | undefined>) => {
    const query = new URLSearchParams();
    const values: Record<string, string | undefined> = {
      service: selectedServiceId,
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
  const errorMessage = error ? (errorKey ? t(errorKey) : error) : null;
  const strong = (chunks: React.ReactNode) => <strong>{chunks}</strong>;

  return (
    <div className="barber-page flex min-h-svh flex-col bg-[#0b0b0c] text-[#f4efe6]">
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
            <p className="mb-2 text-xs font-bold uppercase tracking-[0.28em] text-[#f59e0b]">
              {t("eyebrow")}
            </p>
            <h1 className="barber-display text-5xl leading-none sm:text-6xl">{t("title")}</h1>
          </div>
          {user ? (
            <Link href="/cuenta" className="inline-flex min-h-11 items-center rounded-full border border-white/15 px-4 text-sm text-[#f4efe6] transition-colors hover:border-[#f59e0b] hover:text-[#f59e0b]">
              {nav("myAccount")}
            </Link>
          ) : (
            <Link href={`/cuenta/login?next=${encodeURIComponent(currentUrl)}`} className="inline-flex min-h-11 items-center rounded-full border border-white/15 px-4 text-sm text-[#f4efe6] transition-colors hover:border-[#f59e0b] hover:text-[#f59e0b]">
              {nav("login")}
            </Link>
          )}
        </div>

      {!onlineBooking ? (
        <section className="rounded-2xl border border-dashed border-white/15 bg-[#171717] p-5">
          <p className="text-sm">{t("onlineDisabled")}</p>
        </section>
      ) : (
        <>
          {errorMessage ? (
            <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">
              {errorMessage}
            </p>
          ) : null}

          <ol className="flex flex-wrap gap-2 text-xs text-[#e7e1d6]/65" aria-label={t("stepsLabel")}>
            {[t("steps.service"), t("steps.staff"), t("steps.datetime"), t("steps.confirm")].map((label, index) => (
              <li key={label} className="flex items-center gap-1">
                <span className="flex size-6 items-center justify-center rounded-full border border-white/20 text-[#f59e0b]">{index + 1}</span>
                {label}
              </li>
            ))}
          </ol>

          <section aria-labelledby="service-heading" className="flex flex-col gap-3">
            <h2 id="service-heading" className="barber-display text-3xl text-[#f8f3ea]">{t("serviceHeading")}</h2>
            {services.length === 0 ? (
              <p className="text-sm text-[#e7e1d6]/65">{t("servicesEmpty")}</p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {services.map((service) => (
                  <Link
                    key={service.id}
                    href={`/reservar?service=${service.id}`}
                    aria-current={service.id === selectedServiceId ? "step" : undefined}
                    className={`flex min-h-11 flex-col gap-1 rounded-xl border border-white/10 p-3 text-sm ${service.id === selectedServiceId ? "border-[#f59e0b] bg-[#f59e0b]/10 text-[#f8f3ea]" : "hover:bg-white/[0.06]"}`}
                  >
                    <span className="flex flex-wrap justify-between gap-2 font-medium">
                      {service.name}
                      <span>{money.format(service.priceCents / 100)}</span>
                    </span>
                    <span className="text-[#e7e1d6]/65">{t("serviceDuration", { minutes: service.durationMinutes })}</span>
                    {service.description ? <span className="text-[#e7e1d6]/65">{service.description}</span> : null}
                  </Link>
                ))}
              </div>
            )}
          </section>

          {selectedService && (
            <section aria-labelledby="staff-heading" className="flex flex-col gap-3">
              <h2 id="staff-heading" className="barber-display text-3xl text-[#f8f3ea]">{t("staffHeading")}</h2>
              {!allowSelection && allowAssignment ? (
                <p className="text-sm text-[#e7e1d6]/65">{t("autoStaff")}</p>
              ) : eligibleStaff.length === 0 ? (
                <p className="text-sm text-[#e7e1d6]/65">{t("staffEmpty")}</p>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2">
                  {allowAssignment ? (
                    <Link
                      href={`/reservar?service=${selectedService.id}&staff=any`}
                      aria-current={staffChoice === "any" ? "step" : undefined}
                      className={`inline-flex min-h-11 items-center rounded-xl border border-white/10 px-3 text-sm ${staffChoice === "any" ? "border-[#f59e0b] bg-[#f59e0b]/10 text-[#f8f3ea]" : "hover:bg-white/[0.06]"}`}
                    >
                      {t("anyStaff")}
                    </Link>
                  ) : null}
                  {eligibleStaff.map((member) => (
                    <Link
                      key={member.id}
                      href={`/reservar?service=${selectedService.id}&staff=${member.id}`}
                      aria-current={staffChoice === member.id ? "step" : undefined}
                      className={`inline-flex min-h-11 items-center rounded-xl border border-white/10 px-3 text-sm ${staffChoice === member.id ? "border-[#f59e0b] bg-[#f59e0b]/10 text-[#f8f3ea]" : "hover:bg-white/[0.06]"}`}
                    >
                      {member.firstName} {member.lastName}
                    </Link>
                  ))}
                </div>
              )}
              {!allowSelection && !allowAssignment ? (
                <p className="text-sm text-red-300">{t("staffSelectionError")}</p>
              ) : null}
            </section>
          )}

          {selectedService && staffChoice && (
            <section aria-labelledby="date-heading" className="flex flex-col gap-3">
              <h2 id="date-heading" className="barber-display text-3xl text-[#f8f3ea]">{t("dateHeading")}</h2>
              <form method="get" action="/reservar" className="flex flex-wrap items-end gap-2">
                <input type="hidden" name="service" value={selectedService.id} />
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
                <button type="submit" className="inline-flex min-h-11 items-center rounded-full border border-white/15 px-3 text-sm text-[#f4efe6] hover:border-[#f59e0b] hover:text-[#f59e0b]">
                  {t("viewTimes")}
                </button>
              </form>
              <p className="text-xs text-[#e7e1d6]/65">
                {dayName(date, locale, "long")} {formatCalendarDate(date, locale)}
              </p>
              {slots.length === 0 ? (
                <p className="rounded-xl border border-white/10 border-dashed p-4 text-sm text-[#e7e1d6]/65">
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
                        className={`inline-flex min-h-11 flex-col items-center justify-center rounded-xl border border-white/10 px-2 py-1 text-sm ${selectedSlot?.staffId === slot.staffId && slotTime === label ? "border-[#f59e0b] bg-[#f59e0b]/10 text-[#f8f3ea]" : "hover:bg-white/[0.06]"}`}
                      >
                        <span className="font-medium">{label}</span>
                        {staffChoice === "any" ? (
                          <span className="max-w-full truncate text-xs text-[#e7e1d6]/65">
                            {staffNames.get(slot.staffId) ?? t("professionalFallback")}
                          </span>
                        ) : null}
                      </Link>
                    );
                  })}
                </div>
              )}
              {invalidSlot ? (
                <p role="alert" className="text-sm text-red-300">
                  {t("slotUnavailable")}
                </p>
              ) : null}
            </section>
          )}

          {selectedService && staffChoice && selectedSlot && slotTime && (
            <section aria-labelledby="confirm-heading" className="flex flex-col gap-3 rounded-xl border border-white/10 p-4">
              <h2 id="confirm-heading" className="barber-display text-3xl text-[#f8f3ea]">{t("confirmHeading")}</h2>
              <div className="rounded-md bg-white/[0.06] p-3 text-sm">
                <p className="font-medium">{selectedService.name}</p>
                <p>
                  {dayName(date, locale, "long")} {formatCalendarDate(date, locale)} · {slotTime}
                </p>
                <p>{staffNames.get(selectedSlot.staffId)}</p>
                <p>{money.format(selectedService.priceCents / 100)}</p>
              </div>

              {user && linkedCustomer ? (
                <p className="text-sm">
                  {linkedCustomer.phone
                    ? t.rich("bookingAsWithPhone", {
                        name: `${linkedCustomer.firstName} ${linkedCustomer.lastName}`,
                        phone: linkedCustomer.phone,
                        strong,
                      })
                    : t.rich("bookingAs", {
                        name: `${linkedCustomer.firstName} ${linkedCustomer.lastName}`,
                        strong,
                      })}
                </p>
              ) : user ? (
                <p className="text-sm text-[#e7e1d6]/65">
                  {t("signedInAs", { name: user.name })}
                </p>
              ) : null}

              {(!user && !allowGuests) || (user && !allowRegistered) ? (
                <p className="rounded-xl border border-dashed border-white/15 p-3 text-sm text-[#e7e1d6]/65">
                  {!user
                    ? t("loginRequired")
                    : t("registeredRestricted")}
                </p>
              ) : onlineBlocked ? (
                <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
                  {t("blocked")}
                </p>
              ) : (
                <>
                {!user ? (
                  <p className="text-sm text-[#e7e1d6]/65">
                    {t.rich("accountPrompt", {
                      login: (chunks) => (
                        <Link href={`/cuenta/login?next=${encodeURIComponent(currentUrl)}`} className="font-semibold text-[#f59e0b] underline underline-offset-4">
                          {chunks}
                        </Link>
                      ),
                    })}
                  </p>
                ) : null}
                <form action={createPublicBooking} className="grid gap-3 sm:grid-cols-2">
                  <input type="hidden" name="serviceId" value={selectedService.id} />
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
                  <label className={`flex min-h-11 items-start gap-3 text-sm sm:col-span-2`}>
                    <input type="checkbox" name="privacyAccepted" required className="mt-0.5 size-5 shrink-0 accent-[#f59e0b]" />
                    <span>
                      {t.rich("privacyAccepted", {
                        privacy: (chunks) => (
                          <Link href="/privacidad" className="text-[#f59e0b] underline underline-offset-4">
                            {chunks}
                          </Link>
                        ),
                        terms: (chunks) => (
                          <Link href="/terminos" className="text-[#f59e0b] underline underline-offset-4">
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
                <p className="text-xs text-[#e7e1d6]/65">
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
