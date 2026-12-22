import Link from "next/link";

import { PublicHeader } from "../../../components/public/public-header";
import { PublicFooter } from "../../../components/public/public-footer";
import { ScrollToTop } from "../../../components/public/scroll-to-top";
import { formatCalendarDate, formatTime } from "../../../domain/calendar";
import { dateInTimeZone } from "../../../domain/availability";
import { prisma } from "../../../lib/prisma";

export const dynamic = "force-dynamic";

const statusLabels: Record<string, string> = {
  pending: "Pendiente de confirmación",
  confirmed: "Confirmada",
  in_progress: "En curso",
  completed: "Completada",
  cancelled: "Cancelada",
  no_show: "No presentada",
};

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

export default async function ConfirmationPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const reference = first(params.ref)?.trim();
  if (!reference) {
    return (
      <div className="barber-page min-h-svh bg-[#0b0b0c] text-[#f4efe6]">
        <PublicHeader name="Booking Core" onlineBooking={false} homePrefix="/" />
        <main id="contenido" className="mx-auto flex min-h-[70svh] max-w-xl flex-col justify-center gap-4 px-4 py-12">
          <h1 className="barber-display text-5xl leading-none">Confirmación de reserva</h1>
          <p role="alert" className="text-sm text-red-300">
            Falta la referencia de la reserva.
          </p>
          <Link href="/" className="inline-flex min-h-11 items-center text-sm font-semibold text-[#f59e0b]">
            ← Volver al inicio
          </Link>
        </main>
      </div>
    );
  }

  const [settings, booking] = await Promise.all([
    prisma.businessSettings.findUnique({ where: { id: 1 } }),
    prisma.booking.findUnique({
      where: { reference },
      include: {
        customer: { select: { firstName: true, lastName: true } },
        service: { select: { name: true, durationMinutes: true } },
        staff: { select: { firstName: true, lastName: true } },
      },
    }),
  ]);

  const onlineBooking = settings?.onlineBooking ?? false;
  const logo =
    settings?.logoUrl && /^https?:\/\//i.test(settings.logoUrl)
      ? settings.logoUrl
      : null;
  const businessName = settings?.name ?? "Booking Core";

  if (!booking) {
    return (
      <div className="barber-page min-h-svh bg-[#0b0b0c] text-[#f4efe6]">
        <PublicHeader
          name={businessName}
          logoUrl={logo}
          onlineBooking={onlineBooking}
          phone={settings?.phone}
          homePrefix="/"
        />
        <main id="contenido" className="mx-auto flex min-h-[70svh] max-w-xl flex-col justify-center gap-4 px-4 py-12">
          <h1 className="barber-display text-5xl leading-none">Confirmación de reserva</h1>
          <p role="alert" className="text-sm text-red-300">
            No encontramos ninguna reserva con esa referencia.
          </p>
          <Link href="/" className="inline-flex min-h-11 items-center text-sm font-semibold text-[#f59e0b]">
            ← Volver al inicio
          </Link>
        </main>
      </div>
    );
  }

  const timezone = settings?.timezone ?? "Europe/Madrid";
  const locale = settings?.locale ?? "es-ES";
  const currency = settings?.currency ?? "EUR";
  const day = dateInTimeZone(booking.startsAt, timezone);
  const money = new Intl.NumberFormat(locale, { style: "currency", currency });
  const confirmed = booking.status !== "pending" && booking.status !== "cancelled";

  return (
    <div className="barber-page flex min-h-svh flex-col bg-[#0b0b0c] text-[#f4efe6]">
      <ScrollToTop />
      <PublicHeader
        name={businessName}
        logoUrl={logo}
        onlineBooking={onlineBooking}
        phone={settings?.phone}
        homePrefix="/"
      />
      <main id="contenido" className="mx-auto flex w-full max-w-2xl flex-1 flex-col gap-6 px-4 py-10 sm:py-14">
        <div>
          <p className="mb-2 text-xs font-bold uppercase tracking-[0.28em] text-[#f59e0b]">
            {businessName}
          </p>
          <h1 className="barber-display text-5xl leading-none sm:text-6xl">
            Reserva registrada
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-[#e7e1d6]/70">
            {confirmed
              ? "Tu cita está confirmada. Te esperamos en la barbería."
              : "Hemos recibido tu solicitud. Te enviaremos un correo cuando el negocio confirme la cita."}
          </p>
        </div>

        <section className="rounded-2xl border border-white/10 bg-[#171717] p-5 text-sm sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-4">
            <div>
              <p className="text-xs uppercase tracking-[0.2em] text-[#e7e1d6]/65">
                Referencia
              </p>
              <p className="barber-display mt-1 text-3xl leading-none text-[#f59e0b]">
                {booking.reference}
              </p>
            </div>
            <span
              className={`rounded-full border px-3 py-1 text-xs font-semibold ${
                booking.status === "cancelled"
                  ? "border-red-500/40 bg-red-500/10 text-red-300"
                  : confirmed
                    ? "border-[#f59e0b]/50 bg-[#f59e0b]/10 text-[#fbbf24]"
                    : "border-amber-400/40 bg-amber-400/10 text-amber-200"
              }`}
            >
              {statusLabels[booking.status] ?? booking.status}
            </span>
          </div>

          <dl className="mt-4 grid gap-x-6 gap-y-3 sm:grid-cols-2">
            {[
              ["Cliente", `${booking.customer.firstName} ${booking.customer.lastName}`],
              ["Servicio", booking.service.name],
              ["Profesional", `${booking.staff.firstName} ${booking.staff.lastName}`],
              ["Duración", `${booking.durationMinutes} min`],
              [
                "Fecha",
                `${formatCalendarDate(day, locale, { weekday: "long" })} · ${formatTime(booking.startsAt, timezone, locale)}–${formatTime(booking.endsAt, timezone, locale)}`,
              ],
              ["Precio estimado", money.format(booking.priceCents / 100)],
            ].map(([label, value]) => (
              <div key={label} className="flex flex-col gap-0.5">
                <dt className="text-xs uppercase tracking-wider text-[#e7e1d6]/65">
                  {label}
                </dt>
                <dd className="font-medium text-[#f4efe6]">{value}</dd>
              </div>
            ))}
          </dl>
        </section>

        {settings?.confirmationMessage ? (
          <p className="rounded-2xl border border-[#f59e0b]/30 bg-[#f59e0b]/10 p-4 text-sm text-[#f8f3ea]">
            {settings.confirmationMessage}
          </p>
        ) : null}

        <p className="text-sm text-[#e7e1d6]/65">
          {booking.status === "pending"
            ? "El negocio revisará la reserva y la confirmará."
            : "Guarda tu referencia para identificarte al llegar."}
        </p>

        <div className="flex flex-wrap gap-3">
          <Link
            href="/"
            className="inline-flex min-h-12 items-center rounded-full border border-white/15 px-5 text-sm font-semibold text-[#f4efe6] transition-colors hover:border-[#f59e0b] hover:text-[#f59e0b]"
          >
            Volver al inicio
          </Link>
          <Link
            href="/reservar"
            className="inline-flex min-h-12 items-center rounded-full bg-[#f59e0b] px-5 text-sm font-extrabold uppercase tracking-wider text-[#0b0b0c] transition-colors hover:bg-[#fbbf24]"
          >
            Reservar otra cita
          </Link>
          <Link
            href="/cuenta"
            className="inline-flex min-h-12 items-center rounded-full border border-white/15 px-5 text-sm font-semibold text-[#f4efe6] transition-colors hover:border-[#f59e0b] hover:text-[#f59e0b]"
          >
            Acceder a mi cuenta
          </Link>
        </div>
      </main>
      <PublicFooter
        name={businessName}
        city={settings?.city}
        email={settings?.email}
        phone={settings?.phone}
      />
    </div>
  );
}
