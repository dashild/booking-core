import Link from "next/link";
import { redirect } from "next/navigation";

import { AccountNav } from "../../components/account/account-nav";
import { AccountNotice } from "../../components/account/account-ui";
import { CustomerBookingCard } from "../../components/account/booking-card";
import { getCustomerAccount } from "../../lib/account";
import { prisma } from "../../lib/prisma";

export const dynamic = "force-dynamic";

export default async function CustomerHomePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const { user, customer } = await getCustomerAccount("/cuenta");
  if (!customer) redirect("/cuenta/perfil?completar=1");

  const settings = await prisma.businessSettings.findUnique({
    where: { id: 1 },
    select: {
      timezone: true,
      locale: true,
      currency: true,
      onlineBooking: true,
      name: true,
      phone: true,
      email: true,
    },
  });
  const timezone = settings?.timezone ?? "Europe/Madrid";
  const locale = settings?.locale ?? "es-ES";
  const currency = settings?.currency ?? "EUR";
  const now = new Date();
  const upcoming = await prisma.booking.findMany({
    where: {
      customerId: customer.id,
      startsAt: { gte: now },
      status: { in: ["pending", "confirmed", "in_progress"] },
    },
    orderBy: { startsAt: "asc" },
    take: 3,
    include: {
      service: { select: { name: true } },
      staff: { select: { firstName: true, lastName: true } },
    },
  });

  return (
    <>
      <AccountNav />
      <main id="contenido" className="mx-auto flex w-full max-w-5xl flex-1 flex-col gap-8 px-4 py-10 sm:px-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.28em] text-[#f59e0b]">
              Tu cuenta
            </p>
            <h1 className="barber-display mt-1 text-5xl leading-none text-[#f8f3ea] sm:text-6xl">
              Hola, {customer.firstName}
            </h1>
            <p className="mt-3 text-sm text-[#e7e1d6]/65">
              Gestiona tus citas y tus datos en {settings?.name ?? "el negocio"}.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href="/reservar"
              className="inline-flex min-h-12 items-center justify-center rounded-full bg-[#f59e0b] px-5 text-sm font-extrabold uppercase tracking-wider text-[#0b0b0c] transition-colors hover:bg-[#fbbf24]"
            >
              Reservar nueva cita
            </Link>
            <Link
              href="/cuenta/perfil"
              className="inline-flex min-h-12 items-center justify-center rounded-full border border-white/15 px-5 text-sm font-semibold text-[#f4efe6] transition-colors hover:border-[#f59e0b] hover:text-[#f59e0b]"
            >
              Editar perfil
            </Link>
          </div>
        </div>

        {params.verificado === "1" ? (
          <AccountNotice>Tu correo está verificado. Ya puedes gestionar tus citas.</AccountNotice>
        ) : null}

        <section aria-labelledby="upcoming-heading" className="flex flex-col gap-4">
          <div className="flex items-center justify-between gap-3">
            <h2 id="upcoming-heading" className="barber-display text-4xl leading-none text-[#f8f3ea]">
              Próximas citas
            </h2>
            <Link
              href="/cuenta/citas"
              className="inline-flex min-h-11 items-center text-sm font-semibold text-[#f59e0b] underline underline-offset-4 hover:text-[#fbbf24]"
            >
              Ver todas
            </Link>
          </div>
          {upcoming.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-white/15 bg-[#171717] p-6 text-sm text-[#e7e1d6]/70">
              No tienes citas próximas.{" "}
              {settings?.onlineBooking ? (
                <Link href="/reservar" className="font-semibold text-[#f59e0b] underline underline-offset-4">
                  Reserva tu próxima cita
                </Link>
              ) : (
                "Contacta con el negocio para pedir cita."
              )}
            </div>
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {upcoming.map((booking) => (
                <CustomerBookingCard
                  key={booking.id}
                  booking={booking}
                  timezone={timezone}
                  locale={locale}
                  currency={currency}
                />
              ))}
            </div>
          )}
        </section>

        <section className="grid gap-3 sm:grid-cols-2">
          <div className="rounded-2xl border border-white/10 bg-[#171717] p-5">
            <h2 className="barber-display text-3xl leading-none text-[#f8f3ea]">Mis datos</h2>
            <p className="mt-2 text-sm text-[#e7e1d6]/70">
              {customer.firstName} {customer.lastName}
              <br />
              {customer.phone}
              <br />
              {user.email}
            </p>
            <Link
              href="/cuenta/perfil"
              className="mt-4 inline-flex min-h-11 items-center text-sm font-semibold text-[#f59e0b] underline underline-offset-4 hover:text-[#fbbf24]"
            >
              Actualizar perfil
            </Link>
            <Link
              href="/cuenta/reclamar"
              className="ml-4 mt-4 inline-flex min-h-11 items-center text-sm font-semibold text-[#f59e0b] underline underline-offset-4 hover:text-[#fbbf24]"
            >
              Reclamar una reserva anterior
            </Link>
          </div>
          <div className="rounded-2xl border border-white/10 bg-[#171717] p-5">
            <h2 className="barber-display text-3xl leading-none text-[#f8f3ea]">¿Necesitas ayuda?</h2>
            <p className="mt-2 text-sm text-[#e7e1d6]/70">
              Para cambios fuera de plazo o dudas sobre tu cita, contacta con el negocio.
            </p>
            <div className="mt-4 flex flex-col gap-1 text-sm">
              {settings?.phone ? (
                <a href={`tel:${settings.phone}`} className="inline-flex min-h-11 items-center font-semibold text-[#f59e0b]">
                  {settings.phone}
                </a>
              ) : null}
              {settings?.email ? (
                <a href={`mailto:${settings.email}`} className="inline-flex min-h-11 items-center break-all font-semibold text-[#f59e0b]">
                  {settings.email}
                </a>
              ) : null}
            </div>
          </div>
        </section>
      </main>
    </>
  );
}
