import type { Metadata } from "next";
import Link from "next/link";
import { Temporal } from "@js-temporal/polyfill";

export const metadata: Metadata = {
  title: "Reservar cita",
  description: "Elige servicio, profesional, día y hora y reserva tu cita online.",
};

import { createPublicBooking } from "./actions";
import { dateInTimeZone } from "../../domain/availability";
import { dayName, formatCalendarDate, formatTime, parseCalendarDate } from "../../domain/calendar";
import { linkCustomerForVerifiedUser } from "../../domain/customer-accounts";
import { isCustomerOnlineBlocked } from "../../domain/customer-contacts";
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

export const dynamic = "force-dynamic";

export default async function PublicBookingPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const error = first(params.error);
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
  const allowGuests = settings?.allowGuests ?? true;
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
              Reserva online
            </p>
            <h1 className="barber-display text-5xl leading-none sm:text-6xl">Reservar cita</h1>
          </div>
          {user ? (
            <Link href="/cuenta" className="inline-flex min-h-11 items-center rounded-full border border-white/15 px-4 text-sm text-[#f4efe6] transition-colors hover:border-[#f59e0b] hover:text-[#f59e0b]">
              Mi cuenta
            </Link>
          ) : (
            <Link href={`/cuenta/login?next=${encodeURIComponent(currentUrl)}`} className="inline-flex min-h-11 items-center rounded-full border border-white/15 px-4 text-sm text-[#f4efe6] transition-colors hover:border-[#f59e0b] hover:text-[#f59e0b]">
              Iniciar sesión
            </Link>
          )}
        </div>

      {!onlineBooking ? (
        <section className="rounded-2xl border border-dashed border-white/15 bg-[#171717] p-5">
          <p className="text-sm">Las reservas online no están activadas. Puedes contactar con el negocio por teléfono.</p>
        </section>
      ) : (
        <>
          {error ? (
            <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-300">
              {error}
            </p>
          ) : null}

          <ol className="flex flex-wrap gap-2 text-xs text-[#e7e1d6]/65" aria-label="Pasos de la reserva">
            {["Servicio", "Profesional", "Fecha y hora", "Confirmar"].map((label, index) => (
              <li key={label} className="flex items-center gap-1">
                <span className="flex size-6 items-center justify-center rounded-full border border-white/20 text-[#f59e0b]">{index + 1}</span>
                {label}
              </li>
            ))}
          </ol>

          <section aria-labelledby="service-heading" className="flex flex-col gap-3">
            <h2 id="service-heading" className="barber-display text-3xl text-[#f8f3ea]">1. Elige un servicio</h2>
            {services.length === 0 ? (
              <p className="text-sm text-[#e7e1d6]/65">No hay servicios disponibles para reservar.</p>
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
                    <span className="text-[#e7e1d6]/65">{service.durationMinutes} min</span>
                    {service.description ? <span className="text-[#e7e1d6]/65">{service.description}</span> : null}
                  </Link>
                ))}
              </div>
            )}
          </section>

          {selectedService && (
            <section aria-labelledby="staff-heading" className="flex flex-col gap-3">
              <h2 id="staff-heading" className="barber-display text-3xl text-[#f8f3ea]">2. Elige profesional</h2>
              {!allowSelection && allowAssignment ? (
                <p className="text-sm text-[#e7e1d6]/65">Asignaremos automáticamente un profesional disponible.</p>
              ) : eligibleStaff.length === 0 ? (
                <p className="text-sm text-[#e7e1d6]/65">No hay profesionales disponibles para este servicio.</p>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2">
                  {allowAssignment ? (
                    <Link
                      href={`/reservar?service=${selectedService.id}&staff=any`}
                      aria-current={staffChoice === "any" ? "step" : undefined}
                      className={`inline-flex min-h-11 items-center rounded-xl border border-white/10 px-3 text-sm ${staffChoice === "any" ? "border-[#f59e0b] bg-[#f59e0b]/10 text-[#f8f3ea]" : "hover:bg-white/[0.06]"}`}
                    >
                      Cualquier profesional disponible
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
                <p className="text-sm text-red-300">La selección de profesional no está configurada correctamente.</p>
              ) : null}
            </section>
          )}

          {selectedService && staffChoice && (
            <section aria-labelledby="date-heading" className="flex flex-col gap-3">
              <h2 id="date-heading" className="barber-display text-3xl text-[#f8f3ea]">3. Elige fecha y hora</h2>
              <form method="get" action="/reservar" className="flex flex-wrap items-end gap-2">
                <input type="hidden" name="service" value={selectedService.id} />
                <input type="hidden" name="staff" value={staffChoice} />
                <label className={labelClass}>
                  <span>Fecha</span>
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
                  Ver horas
                </button>
              </form>
              <p className="text-xs text-[#e7e1d6]/65">
                {dayName(date, locale, "long")} {formatCalendarDate(date, locale)}
              </p>
              {slots.length === 0 ? (
                <p className="rounded-xl border border-white/10 border-dashed p-4 text-sm text-[#e7e1d6]/65">
                  No hay horarios disponibles para esta fecha. Prueba otro día.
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
                            {staffNames.get(slot.staffId) ?? "Profesional"}
                          </span>
                        ) : null}
                      </Link>
                    );
                  })}
                </div>
              )}
              {invalidSlot ? (
                <p role="alert" className="text-sm text-red-300">
                  La franja seleccionada ya no está disponible. Elige otra hora.
                </p>
              ) : null}
            </section>
          )}

          {selectedService && staffChoice && selectedSlot && slotTime && (
            <section aria-labelledby="confirm-heading" className="flex flex-col gap-3 rounded-xl border border-white/10 p-4">
              <h2 id="confirm-heading" className="barber-display text-3xl text-[#f8f3ea]">4. Identifícate y confirma</h2>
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
                  Reservando como <strong>{linkedCustomer.firstName} {linkedCustomer.lastName}</strong>
                  {linkedCustomer.phone ? ` · ${linkedCustomer.phone}` : ""}
                </p>
              ) : user ? (
                <p className="text-sm text-[#e7e1d6]/65">
                  Sesión iniciada como {user.name}. Completa tu teléfono para crear tu perfil de cliente.
                </p>
              ) : null}

              {!user && !allowGuests ? (
                <p className="rounded-xl border border-dashed border-white/15 p-3 text-sm text-[#e7e1d6]/65">
                  Para reservar necesitas iniciar sesión con una cuenta existente.
                </p>
              ) : onlineBlocked ? (
                <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300">
                  No se pueden realizar nuevas reservas online con este perfil. Contacta con el
                  negocio.
                </p>
              ) : (
                <>
                {!user ? (
                  <p className="text-sm text-[#e7e1d6]/65">
                    ¿Ya tienes cuenta?{" "}
                    <Link href={`/cuenta/login?next=${encodeURIComponent(currentUrl)}`} className="font-semibold text-[#f59e0b] underline underline-offset-4">
                      Inicia sesión
                    </Link>{" "}
                    para gestionar tus citas.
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
                            <span>Nombre</span>
                            <input name="firstName" autoComplete="given-name" required maxLength={120} className={inputClass} />
                          </label>
                          <label className={labelClass}>
                            <span>Apellidos</span>
                            <input name="lastName" autoComplete="family-name" required maxLength={120} className={inputClass} />
                          </label>
                        </>
                      ) : null}
                      <label className={labelClass}>
                        <span>Teléfono</span>
                        <input name="phone" type="tel" inputMode="tel" autoComplete="tel" required maxLength={32} className={inputClass} />
                      </label>
                      <label className={labelClass}>
                        <span>Correo electrónico</span>
                        <input name="email" type="email" autoComplete="email" spellCheck={false} required maxLength={254} defaultValue={user?.email ?? ""} className={inputClass} />
                      </label>
                    </>
                  ) : null}
                  <label className={`${labelClass} sm:col-span-2`}>
                    <span>Notas para el negocio (opcional)</span>
                    <textarea name="customerNotes" rows={2} maxLength={2000} className={inputClass} />
                  </label>
                  <label className={`flex min-h-11 items-start gap-3 text-sm sm:col-span-2`}>
                    <input type="checkbox" name="privacyAccepted" required className="mt-0.5 size-5 shrink-0 accent-[#f59e0b]" />
                    <span>
                      Acepto la{" "}
                      <Link href="/privacidad" className="text-[#f59e0b] underline underline-offset-4">
                        política de privacidad
                      </Link>{" "}
                      y las{" "}
                      <Link href="/terminos" className="text-[#f59e0b] underline underline-offset-4">
                        condiciones de reserva
                      </Link>{" "}
                      del negocio.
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
                  La disponibilidad se comprueba de nuevo en el servidor al confirmar.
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
