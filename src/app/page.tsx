import type { Metadata } from "next";
import Link from "next/link";

import { DAY_NAMES, formatMinute } from "../domain/settings";
import { prisma } from "../lib/prisma";

export const dynamic = "force-dynamic";

async function landingData() {
  const [settings, services, hours] = await Promise.all([
    prisma.businessSettings.findUnique({ where: { id: 1 } }),
    prisma.service.findMany({
      where: { active: true },
      orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
      select: { id: true, name: true, description: true, priceCents: true, durationMinutes: true },
    }),
    prisma.businessHour.findMany({
      orderBy: [{ dayOfWeek: "asc" }, { opensMinute: "asc" }],
    }),
  ]);
  return { settings, services, hours };
}

export async function generateMetadata(): Promise<Metadata> {
  const { settings } = await landingData();
  const name = settings?.name ?? "Booking Core";
  const description = settings?.shortDescription || "Reserva tu próxima cita online.";
  return {
    title: name,
    description,
    openGraph: { title: name, description },
  };
}

function safeExternalUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return /^https?:\/\/[^\s]+$/i.test(trimmed) ? trimmed : null;
}

export default async function Home() {
  const { settings, services, hours } = await landingData();
  const name = settings?.name || "Booking Core";
  const timezone = settings?.timezone ?? "Europe/Madrid";
  const locale = settings?.locale ?? "es-ES";
  const currency = settings?.currency ?? "EUR";
  const money = new Intl.NumberFormat(locale, { style: "currency", currency });
  void timezone;
  const onlineBooking = settings?.onlineBooking ?? false;
  const social = (settings?.social ?? {}) as Record<string, unknown>;
  const socialLinks = [
    ["Instagram", safeExternalUrl(social.instagram)],
    ["Facebook", safeExternalUrl(social.facebook)],
    ["TikTok", safeExternalUrl(social.tiktok)],
    ["YouTube", safeExternalUrl(social.youtube)],
    ["Google", safeExternalUrl(social.google)],
    ["Web", safeExternalUrl(social.website)],
  ].filter((entry): entry is [string, string] => Boolean(entry[1]));
  const address = [settings?.address, settings?.postalCode, settings?.city, settings?.province, settings?.country]
    .filter((value) => value && String(value).trim() !== "")
    .join(", ");
  const days = [1, 2, 3, 4, 5, 6, 0];
  const rangesByDay = new Map<number, typeof hours>();
  for (const hour of hours) {
    const list = rangesByDay.get(hour.dayOfWeek) ?? [];
    list.push(hour);
    rangesByDay.set(hour.dayOfWeek, list);
  }
  const logo = safeExternalUrl(settings?.logoUrl);

  return (
    <main className="mx-auto flex min-h-svh w-full max-w-4xl flex-col gap-10 px-4 py-6 sm:py-10">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          {logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={logo} alt="" className="size-11 rounded-lg border object-contain" />
          ) : (
            <span aria-hidden="true" className="flex size-11 shrink-0 items-center justify-center rounded-lg bg-primary text-lg font-semibold text-primary-foreground">
              {name.slice(0, 1).toUpperCase()}
            </span>
          )}
          <span className="break-words text-lg font-semibold">{name}</span>
        </div>
        <nav aria-label="Cuenta y reservas" className="flex flex-wrap items-center gap-2">
          <Link href="/login" className="inline-flex min-h-11 items-center rounded-md border px-3 text-sm hover:bg-muted">
            Mi cuenta
          </Link>
          {onlineBooking ? (
            <Link href="/reservar" className="inline-flex min-h-11 items-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90">
              Reservar cita
            </Link>
          ) : null}
        </nav>
      </header>

      <section className="flex flex-col gap-4 rounded-xl border bg-muted/20 p-5 sm:p-7">
        <h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">{name}</h1>
        {settings?.shortDescription ? (
          <p className="text-base text-muted-foreground">{settings.shortDescription}</p>
        ) : (
          <p className="text-base text-muted-foreground">Gestión de citas y reservas.</p>
        )}
        {settings?.longDescription ? (
          <p className="whitespace-pre-line text-sm leading-relaxed text-muted-foreground">{settings.longDescription}</p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          {onlineBooking ? (
            <Link href="/reservar" className="inline-flex min-h-12 items-center rounded-md bg-primary px-5 text-sm font-medium text-primary-foreground hover:bg-primary/90">
              Reservar cita
            </Link>
          ) : (
            <p className="rounded-md border border-dashed px-3 py-2 text-sm text-muted-foreground">
              Las reservas online no están activadas ahora mismo.
            </p>
          )}
          {settings?.phone ? (
            <a href={`tel:${settings.phone}`} className="inline-flex min-h-12 items-center rounded-md border px-4 text-sm hover:bg-muted">
              Llamar {settings.phone}
            </a>
          ) : null}
        </div>
      </section>

      <section aria-labelledby="services-heading" className="flex flex-col gap-3">
        <h2 id="services-heading" className="text-xl font-semibold">Servicios y precios</h2>
        {services.length === 0 ? (
          <p className="text-sm text-muted-foreground">Todavía no hay servicios publicados.</p>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {services.map((service) => (
              <li key={service.id} className="flex min-w-0 flex-col gap-1 rounded-lg border p-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="font-medium">{service.name}</h3>
                  <span className="font-semibold">{money.format(service.priceCents / 100)}</span>
                </div>
                <span className="text-sm text-muted-foreground">{service.durationMinutes} min</span>
                {service.description ? <p className="text-sm text-muted-foreground">{service.description}</p> : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <div className="grid gap-6 sm:grid-cols-2">
        <section aria-labelledby="hours-heading" className="flex flex-col gap-3">
          <h2 id="hours-heading" className="text-xl font-semibold">Horarios</h2>
          <dl className="flex flex-col gap-1.5 rounded-lg border p-4 text-sm">
            {days.map((day) => {
              const ranges = rangesByDay.get(day) ?? [];
              return (
                <div key={day} className="flex flex-wrap justify-between gap-x-3 gap-y-0.5">
                  <dt className="font-medium">{DAY_NAMES[day]}</dt>
                  <dd className="text-right text-muted-foreground">
                    {ranges.length === 0
                      ? "Cerrado"
                      : ranges.map((range) => `${formatMinute(range.opensMinute)}–${formatMinute(range.closesMinute)}`).join(", ")}
                  </dd>
                </div>
              );
            })}
          </dl>
        </section>

        <section aria-labelledby="contact-heading" className="flex flex-col gap-3">
          <h2 id="contact-heading" className="text-xl font-semibold">Contacto y ubicación</h2>
          <div className="flex flex-col gap-2 rounded-lg border p-4 text-sm">
            {address ? <p>{address}</p> : <p className="text-muted-foreground">Dirección no configurada.</p>}
            {settings?.phone ? (
              <a href={`tel:${settings.phone}`} className="inline-flex min-h-11 items-center underline underline-offset-4">
                {settings.phone}
              </a>
            ) : null}
            {settings?.email ? (
              <a href={`mailto:${settings.email}`} className="inline-flex min-h-11 items-center break-all underline underline-offset-4">
                {settings.email}
              </a>
            ) : null}
            {socialLinks.length > 0 ? (
              <ul className="flex flex-wrap gap-2">
                {socialLinks.map(([label, href]) => (
                  <li key={label}>
                    <a href={href} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center rounded-md border px-3 hover:bg-muted">
                      {label}
                    </a>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        </section>
      </div>

      <footer className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t pt-4 text-sm text-muted-foreground">
        <span>{name}</span>
        <span>{settings?.city ? `${settings.city}, ${settings.country ?? ""}` : null}</span>
      </footer>
    </main>
  );
}
