import Link from "next/link";
import { Temporal } from "@js-temporal/polyfill";

import { createPublicBooking } from "./actions";
import { dateInTimeZone } from "../../domain/availability";
import { dayName, formatCalendarDate, formatTime, parseCalendarDate } from "../../domain/calendar";
import { getPublicAvailability } from "../../domain/public-availability";
import { prisma } from "../../lib/prisma";
import { getCurrentUser } from "../../lib/session";

const inputClass =
  "min-h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring";
const labelClass = "flex flex-col gap-1.5 text-sm font-medium";
const primaryButton =
  "inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90";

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

  const linkedCustomer = user
    ? await prisma.customer.findUnique({
        where: { userId: user.id },
        select: { firstName: true, lastName: true, phone: true, email: true },
      })
    : null;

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

  return (
    <main className="mx-auto flex min-h-svh w-full max-w-3xl flex-col gap-6 px-4 py-6 sm:py-10">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <Link href="/" className="text-sm text-muted-foreground underline-offset-4 hover:underline">
            {settings?.name ?? "Booking Core"}
          </Link>
          <h1 className="text-2xl font-semibold tracking-tight">Reservar cita</h1>
        </div>
        <Link href={user ? "/" : `/login?next=${encodeURIComponent(currentUrl)}`} className="inline-flex min-h-11 items-center rounded-md border px-3 text-sm hover:bg-muted">
          {user ? "Inicio" : "Iniciar sesión"}
        </Link>
      </header>

      {!onlineBooking ? (
        <section className="rounded-lg border border-dashed p-5">
          <p className="text-sm">Las reservas online no están activadas. Puedes contactar con el negocio por teléfono.</p>
        </section>
      ) : (
        <>
          {error ? (
            <p role="alert" className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {error}
            </p>
          ) : null}

          <ol className="flex flex-wrap gap-2 text-xs text-muted-foreground" aria-label="Pasos de la reserva">
            {["Servicio", "Profesional", "Fecha y hora", "Confirmar"].map((label, index) => (
              <li key={label} className="flex items-center gap-1">
                <span className="flex size-6 items-center justify-center rounded-full border">{index + 1}</span>
                {label}
              </li>
            ))}
          </ol>

          <section aria-labelledby="service-heading" className="flex flex-col gap-3">
            <h2 id="service-heading" className="text-lg font-medium">1. Elige un servicio</h2>
            {services.length === 0 ? (
              <p className="text-sm text-muted-foreground">No hay servicios disponibles para reservar.</p>
            ) : (
              <div className="grid gap-2 sm:grid-cols-2">
                {services.map((service) => (
                  <Link
                    key={service.id}
                    href={`/reservar?service=${service.id}`}
                    aria-current={service.id === selectedServiceId ? "step" : undefined}
                    className={`flex min-h-11 flex-col gap-1 rounded-lg border p-3 text-sm ${service.id === selectedServiceId ? "border-primary bg-primary/5" : "hover:bg-muted/50"}`}
                  >
                    <span className="flex flex-wrap justify-between gap-2 font-medium">
                      {service.name}
                      <span>{money.format(service.priceCents / 100)}</span>
                    </span>
                    <span className="text-muted-foreground">{service.durationMinutes} min</span>
                    {service.description ? <span className="text-muted-foreground">{service.description}</span> : null}
                  </Link>
                ))}
              </div>
            )}
          </section>

          {selectedService && (
            <section aria-labelledby="staff-heading" className="flex flex-col gap-3">
              <h2 id="staff-heading" className="text-lg font-medium">2. Elige profesional</h2>
              {!allowSelection && allowAssignment ? (
                <p className="text-sm text-muted-foreground">Asignaremos automáticamente un profesional disponible.</p>
              ) : eligibleStaff.length === 0 ? (
                <p className="text-sm text-muted-foreground">No hay profesionales disponibles para este servicio.</p>
              ) : (
                <div className="grid gap-2 sm:grid-cols-2">
                  {allowAssignment ? (
                    <Link
                      href={`/reservar?service=${selectedService.id}&staff=any`}
                      aria-current={staffChoice === "any" ? "step" : undefined}
                      className={`inline-flex min-h-11 items-center rounded-lg border px-3 text-sm ${staffChoice === "any" ? "border-primary bg-primary/5" : "hover:bg-muted/50"}`}
                    >
                      Cualquier profesional disponible
                    </Link>
                  ) : null}
                  {eligibleStaff.map((member) => (
                    <Link
                      key={member.id}
                      href={`/reservar?service=${selectedService.id}&staff=${member.id}`}
                      aria-current={staffChoice === member.id ? "step" : undefined}
                      className={`inline-flex min-h-11 items-center rounded-lg border px-3 text-sm ${staffChoice === member.id ? "border-primary bg-primary/5" : "hover:bg-muted/50"}`}
                    >
                      {member.firstName} {member.lastName}
                    </Link>
                  ))}
                </div>
              )}
              {!allowSelection && !allowAssignment ? (
                <p className="text-sm text-destructive">La selección de profesional no está configurada correctamente.</p>
              ) : null}
            </section>
          )}

          {selectedService && staffChoice && (
            <section aria-labelledby="date-heading" className="flex flex-col gap-3">
              <h2 id="date-heading" className="text-lg font-medium">3. Elige fecha y hora</h2>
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
                <button type="submit" className="inline-flex min-h-11 items-center rounded-md border px-3 text-sm hover:bg-muted">
                  Ver horas
                </button>
              </form>
              <p className="text-xs text-muted-foreground">
                {dayName(date, locale, "long")} {formatCalendarDate(date, locale)}
              </p>
              {slots.length === 0 ? (
                <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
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
                        className={`inline-flex min-h-11 flex-col items-center justify-center rounded-lg border px-2 py-1 text-sm ${selectedSlot?.staffId === slot.staffId && slotTime === label ? "border-primary bg-primary/5" : "hover:bg-muted/50"}`}
                      >
                        <span className="font-medium">{label}</span>
                        {staffChoice === "any" ? (
                          <span className="max-w-full truncate text-xs text-muted-foreground">
                            {staffNames.get(slot.staffId) ?? "Profesional"}
                          </span>
                        ) : null}
                      </Link>
                    );
                  })}
                </div>
              )}
              {invalidSlot ? (
                <p role="alert" className="text-sm text-destructive">
                  La franja seleccionada ya no está disponible. Elige otra hora.
                </p>
              ) : null}
            </section>
          )}

          {selectedService && staffChoice && selectedSlot && slotTime && (
            <section aria-labelledby="confirm-heading" className="flex flex-col gap-3 rounded-lg border p-4">
              <h2 id="confirm-heading" className="text-lg font-medium">4. Identifícate y confirma</h2>
              <div className="rounded-md bg-muted/50 p-3 text-sm">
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
                <p className="text-sm text-muted-foreground">
                  Sesión iniciada como {user.name}. Completa tu teléfono para crear tu perfil de cliente.
                </p>
              ) : (
                <div className="flex flex-wrap gap-2 text-sm">
                  <Link href={`/login?next=${encodeURIComponent(currentUrl)}`} className="inline-flex min-h-11 items-center rounded-md border px-3 hover:bg-muted">
                    Ya tengo cuenta
                  </Link>
                </div>
              )}

              {!user && !allowGuests ? (
                <p className="rounded-md border border-dashed p-3 text-sm text-muted-foreground">
                  Para reservar necesitas iniciar sesión con una cuenta existente.
                </p>
              ) : (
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
                        <span>Correo electrónico (opcional)</span>
                        <input name="email" type="email" autoComplete="email" spellCheck={false} maxLength={254} defaultValue={user?.email ?? ""} className={inputClass} />
                      </label>
                    </>
                  ) : null}
                  <label className={`${labelClass} sm:col-span-2`}>
                    <span>Notas para el negocio (opcional)</span>
                    <textarea name="customerNotes" rows={2} maxLength={2000} className={inputClass} />
                  </label>
                  <label className={`flex min-h-11 items-start gap-3 text-sm sm:col-span-2`}>
                    <input type="checkbox" name="privacyAccepted" required className="mt-0.5 size-5 shrink-0 accent-primary" />
                    <span>Acepto la política de privacidad y las condiciones de reserva del negocio.</span>
                  </label>
                  <div className="sm:col-span-2">
                    <button type="submit" className={`${primaryButton} w-full sm:w-auto`}>
                      Confirmar reserva
                    </button>
                  </div>
                </form>
              )}
              <p className="text-xs text-muted-foreground">
                La disponibilidad se comprueba de nuevo en el servidor al confirmar.
              </p>
            </section>
          )}
        </>
      )}
    </main>
  );
}
