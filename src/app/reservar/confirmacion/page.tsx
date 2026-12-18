import Link from "next/link";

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
      <main className="mx-auto flex min-h-svh max-w-xl flex-col justify-center gap-4 px-4 py-8">
        <h1 className="text-2xl font-semibold">Confirmación de reserva</h1>
        <p role="alert" className="text-sm text-destructive">Falta la referencia de la reserva.</p>
        <Link href="/" className="inline-flex min-h-11 items-center underline">Volver al inicio</Link>
      </main>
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

  if (!booking) {
    return (
      <main className="mx-auto flex min-h-svh max-w-xl flex-col justify-center gap-4 px-4 py-8">
        <h1 className="text-2xl font-semibold">Confirmación de reserva</h1>
        <p role="alert" className="text-sm text-destructive">No encontramos ninguna reserva con esa referencia.</p>
        <Link href="/" className="inline-flex min-h-11 items-center underline">Volver al inicio</Link>
      </main>
    );
  }

  const timezone = settings?.timezone ?? "Europe/Madrid";
  const locale = settings?.locale ?? "es-ES";
  const currency = settings?.currency ?? "EUR";
  const day = dateInTimeZone(booking.startsAt, timezone);
  const money = new Intl.NumberFormat(locale, { style: "currency", currency });

  return (
    <main className="mx-auto flex min-h-svh w-full max-w-xl flex-col justify-center gap-5 px-4 py-8">
      <div>
        <p className="text-sm text-muted-foreground">{settings?.name ?? "Booking Core"}</p>
        <h1 className="text-2xl font-semibold tracking-tight">Reserva registrada</h1>
      </div>
      <section className="flex flex-col gap-2 rounded-lg border p-4 text-sm">
        <p>
          <span className="text-muted-foreground">Referencia: </span>
          <strong>{booking.reference}</strong>
        </p>
        <p>
          <span className="text-muted-foreground">Estado: </span>
          {statusLabels[booking.status] ?? booking.status}
        </p>
        <p>
          <span className="text-muted-foreground">Cliente: </span>
          {booking.customer.firstName} {booking.customer.lastName}
        </p>
        <p>
          <span className="text-muted-foreground">Servicio: </span>
          {booking.service.name} ({booking.durationMinutes} min)
        </p>
        <p>
          <span className="text-muted-foreground">Profesional: </span>
          {booking.staff.firstName} {booking.staff.lastName}
        </p>
        <p>
          <span className="text-muted-foreground">Fecha: </span>
          {formatCalendarDate(day, locale, { weekday: "long" })} · {formatTime(booking.startsAt, timezone, locale)}–{formatTime(booking.endsAt, timezone, locale)}
        </p>
        <p>
          <span className="text-muted-foreground">Precio estimado: </span>
          {money.format(booking.priceCents / 100)}
        </p>
      </section>
      {settings?.confirmationMessage ? (
        <p className="rounded-md border border-primary/30 bg-primary/10 p-3 text-sm">{settings.confirmationMessage}</p>
      ) : null}
      <p className="text-sm text-muted-foreground">
        {booking.status === "pending"
          ? "El negocio revisará la reserva y la confirmará."
          : "Guarda tu referencia para identificarte al llegar."}
      </p>
      <div className="flex flex-wrap gap-2">
        <Link href="/" className="inline-flex min-h-11 items-center rounded-md border px-3 text-sm hover:bg-muted">Volver al inicio</Link>
        <Link href="/login" className="inline-flex min-h-11 items-center rounded-md border px-3 text-sm hover:bg-muted">Acceder a mi cuenta</Link>
      </div>
    </main>
  );
}
