import type { Metadata } from "next";
import Link from "next/link";
import { preload } from "react-dom";

import { PublicHeader } from "../components/public/public-header";
import { PublicFooter } from "../components/public/public-footer";
import { DAY_NAMES, formatMinute } from "../domain/settings";
import { safeImageUrl } from "../lib/media-url";
import { prisma } from "../lib/prisma";
import { siteUrl } from "../lib/site";

export const dynamic = "force-dynamic";

const SCHEMA_DAYS = [
  "Sunday",
  "Monday",
  "Tuesday",
  "Wednesday",
  "Thursday",
  "Friday",
  "Saturday",
] as const;

const galleryImages = [
  { src: "/images/barber/chair-1000.webp", alt: "Sillón de barbero de cuero clásico" },
  { src: "/images/barber/fade-1000.webp", alt: "Degradado de precisión con máquina" },
  { src: "/images/barber/beard-1000.webp", alt: "Afeitado y perfilado de barba con navaja" },
  { src: "/images/barber/tools-1000.webp", alt: "Herramientas de barbería sobre mesa de madera" },
  { src: "/images/barber/cut-1000.webp", alt: "Corte urbano visto desde atrás" },
  { src: "/images/barber/barber-1000.webp", alt: "Barbero trabajando en la barbería" },
];

async function landingData() {
  const [settings, services, hours, staff] = await Promise.all([
    prisma.businessSettings.findUnique({ where: { id: 1 } }),
    prisma.service.findMany({
      where: { active: true },
      orderBy: [{ displayOrder: "asc" }, { name: "asc" }],
      select: {
        id: true,
        name: true,
        description: true,
        priceCents: true,
        durationMinutes: true,
      },
    }),
    prisma.businessHour.findMany({
      orderBy: [{ dayOfWeek: "asc" }, { opensMinute: "asc" }],
    }),
    prisma.staff.findMany({
      where: { active: true, publiclyBookable: true },
      orderBy: [{ displayOrder: "asc" }, { firstName: "asc" }],
      take: 6,
      select: {
        id: true,
        firstName: true,
        lastName: true,
        specialty: true,
        bio: true,
        photoUrl: true,
      },
    }),
  ]);
  return { settings, services, hours, staff };
}

export async function generateMetadata(): Promise<Metadata> {
  const { settings } = await landingData();
  const name = settings?.name ?? "Booking Core";
  const description =
    settings?.shortDescription ||
    "Barbería urbana. Cortes de precisión, afeitado clásico y reserva online.";
  const ogImage = siteUrl("/images/barber/og.jpg");
  return {
    metadataBase: new URL(siteUrl("/")),
    title: {
      absolute: settings?.city ? `${name} · Barbería en ${settings.city}` : name,
    },
    description,
    alternates: { canonical: "/" },
    openGraph: {
      title: name,
      description,
      url: siteUrl("/"),
      siteName: name,
      locale: settings?.locale ?? "es-ES",
      type: "website",
      images: [
        {
          url: ogImage,
          width: 1200,
          height: 630,
          alt: `${name} — barbería urbana`,
        },
      ],
    },
    twitter: {
      card: "summary_large_image",
      title: name,
      description,
      images: [ogImage],
    },
  };
}

function safeExternalUrl(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return /^https?:\/\/[^\s]+$/i.test(trimmed) ? trimmed : null;
}

export default async function Home() {
  const { settings, services, hours, staff } = await landingData();
  const name = settings?.name || "Booking Core";
  const locale = settings?.locale ?? "es-ES";
  const currency = settings?.currency ?? "EUR";
  const money = new Intl.NumberFormat(locale, { style: "currency", currency });
  const onlineBooking = settings?.onlineBooking ?? false;
  const social = (settings?.social ?? {}) as Record<string, unknown>;
  const socialLinks = [
    ["Instagram", safeExternalUrl(social.instagram)],
    ["Facebook", safeExternalUrl(social.facebook)],
    ["TikTok", safeExternalUrl(social.tiktok)],
    ["Google", safeExternalUrl(social.google)],
    ["Web", safeExternalUrl(social.website)],
  ].filter((entry): entry is [string, string] => Boolean(entry[1]));
  const address = [
    settings?.address,
    settings?.postalCode,
    settings?.city,
    settings?.province,
  ]
    .filter((value) => value && String(value).trim() !== "")
    .join(", ");
  const mapUrl = address
    ? `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`
    : null;
  const days = [1, 2, 3, 4, 5, 6, 0];
  const rangesByDay = new Map<number, typeof hours>();
  for (const hour of hours) {
    const list = rangesByDay.get(hour.dayOfWeek) ?? [];
    list.push(hour);
    rangesByDay.set(hour.dayOfWeek, list);
  }
  const logo = safeImageUrl(settings?.logoUrl);
  const shortDescription =
    settings?.shortDescription ||
    "Cortes de precisión, afeitado clásico y cuidado real. Sin prisas. Con carácter.";
  const longDescription =
    settings?.longDescription ||
    "Somos una barbería urbana para gente que cuida su estilo. Trabajamos el detalle, respetamos tu tiempo y te enviamos a la calle con una imagen que habla por ti.";
  const whatsapp = settings?.whatsapp?.replace(/[^\d+]/g, "");
  const socialSameAs = socialLinks.map(([, href]) => href);
  const businessSchema = {
    "@context": "https://schema.org",
    "@type": "HairSalon",
    name,
    description: shortDescription,
    url: siteUrl("/"),
    image: [siteUrl("/images/barber/hero-1600.webp")],
    priceRange: "€€",
    ...(settings?.phone ? { telephone: settings.phone } : {}),
    ...(settings?.email ? { email: settings.email } : {}),
    ...(address
      ? {
          address: {
            "@type": "PostalAddress",
            streetAddress: settings?.address ?? "",
            postalCode: settings?.postalCode ?? "",
            addressLocality: settings?.city ?? "",
            addressRegion: settings?.province ?? "",
            addressCountry: settings?.country ?? "ES",
          },
        }
      : {}),
    ...(typeof settings?.latitude === "number" && typeof settings?.longitude === "number"
      ? {
          geo: {
            "@type": "GeoCoordinates",
            latitude: settings.latitude,
            longitude: settings.longitude,
          },
        }
      : {}),
    openingHoursSpecification: hours.map((range) => ({
      "@type": "OpeningHoursSpecification",
      dayOfWeek: `https://schema.org/${SCHEMA_DAYS[range.dayOfWeek] ?? "Monday"}`,
      opens: formatMinute(range.opensMinute),
      closes: formatMinute(range.closesMinute),
    })),
    ...(socialSameAs.length > 0 ? { sameAs: socialSameAs } : {}),
  };

  preload("/fonts/manrope-latin.woff2", {
    as: "font",
    type: "font/woff2",
    crossOrigin: "anonymous",
  });
  preload("/fonts/bebas-neue-latin.woff2", {
    as: "font",
    type: "font/woff2",
    crossOrigin: "anonymous",
  });
  preload("/images/barber/hero-1600.webp", {
    as: "image",
    imageSrcSet:
      "/images/barber/hero-800.webp 800w, /images/barber/hero-1600.webp 1600w",
    imageSizes: "100vw",
    type: "image/webp",
    fetchPriority: "high",
  });

  return (
    <div className="barber-page min-h-svh bg-[#0b0b0c] text-[#f4efe6] selection:bg-[#f59e0b] selection:text-[#0b0b0c]">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(businessSchema).replaceAll("<", "\\u003c"),
        }}
      />
      <PublicHeader
        name={name}
        logoUrl={logo}
        onlineBooking={onlineBooking}
        phone={settings?.phone}
      />

      <main id="contenido">
        {/* Hero */}
        <section className="relative isolate overflow-hidden border-b border-white/10">
          <picture>
            <source
              srcSet="/images/barber/hero-800.webp 800w, /images/barber/hero-1600.webp 1600w"
              sizes="100vw"
              type="image/webp"
            />
            <img
              src="/images/barber/hero-1600.webp"
              alt=""
              width={1600}
              height={1063}
              fetchPriority="high"
              decoding="async"
              className="absolute inset-0 -z-20 h-full w-full object-cover object-center opacity-55"
            />
          </picture>
          <div
            aria-hidden="true"
            className="absolute inset-0 -z-10 bg-gradient-to-r from-[#0b0b0c] via-[#0b0b0c]/85 to-[#0b0b0c]/25"
          />
          <div
            aria-hidden="true"
            className="absolute inset-x-0 bottom-0 -z-10 h-40 bg-gradient-to-t from-[#0b0b0c] to-transparent"
          />

          <div className="mx-auto flex min-h-[calc(100svh-4.5rem)] w-full max-w-6xl flex-col justify-end px-4 pb-14 pt-24 sm:px-6 sm:pb-20">
            <p className="mb-5 flex items-center gap-3 text-xs font-bold uppercase tracking-[0.28em] text-[#f59e0b]">
              <span className="inline-block h-px w-10 bg-[#f59e0b]" aria-hidden="true" />
              Barbería urbana
            </p>
            <h1 className="barber-display max-w-4xl text-[clamp(3.8rem,13vw,8.8rem)] leading-[0.86] text-[#f8f3ea]">
              Corte clásico.
              <span className="block text-[#f59e0b]">Actitud urbana.</span>
            </h1>
            <p className="mt-6 max-w-xl text-base leading-relaxed text-[#e7e1d6]/85 sm:text-lg">
              {shortDescription}
            </p>

            <div className="mt-8 flex flex-wrap items-center gap-3">
              {onlineBooking ? (
                <Link
                  href="/reservar"
                  className="inline-flex min-h-12 items-center rounded-full bg-[#f59e0b] px-6 text-sm font-extrabold uppercase tracking-wider text-[#0b0b0c] transition-colors hover:bg-[#fbbf24] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f59e0b]"
                >
                  Reservar cita
                </Link>
              ) : (
                <span className="rounded-full border border-white/15 px-4 py-3 text-sm text-[#e7e1d6]/80">
                  Reservas online pausadas
                </span>
              )}
              <Link
                href="#servicios"
                className="inline-flex min-h-12 items-center rounded-full border border-white/20 px-6 text-sm font-semibold text-[#f4efe6] transition-colors hover:border-[#f59e0b] hover:text-[#f59e0b]"
              >
                Ver servicios
              </Link>
              {settings?.phone ? (
                <a
                  href={`tel:${settings.phone}`}
                  className="inline-flex min-h-12 items-center gap-2 px-2 text-sm font-medium text-[#e7e1d6]/80 hover:text-[#f59e0b]"
                >
                  <span aria-hidden="true">☎</span>
                  {settings.phone}
                </a>
              ) : null}
            </div>

            <dl className="mt-12 grid max-w-2xl grid-cols-3 gap-4 border-t border-white/15 pt-5 text-xs uppercase tracking-[0.18em] text-[#e7e1d6]/70 sm:gap-8 sm:text-sm">
              {[
                ["01", "Tradición"],
                ["02", "Precisión"],
                ["03", "Actitud"],
              ].map(([number, label]) => (
                <div key={number} className="flex flex-col gap-1">
                  <dt className="barber-display text-2xl tracking-normal text-[#f59e0b]">
                    {number}
                  </dt>
                  <dd>{label}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        {/* Servicios */}
        <section
          id="servicios"
          aria-labelledby="services-heading"
          className="scroll-mt-20 border-b border-white/10 bg-[#111111] py-20 sm:py-28"
        >
          <div className="mx-auto w-full max-w-6xl px-4 sm:px-6">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
              <div>
                <p className="mb-3 text-xs font-bold uppercase tracking-[0.28em] text-[#f59e0b]">
                  La carta
                </p>
                <h2
                  id="services-heading"
                  className="barber-display text-5xl leading-none text-[#f8f3ea] sm:text-7xl"
                >
                  Servicios y precios
                </h2>
              </div>
              <p className="max-w-md text-sm leading-relaxed text-[#e7e1d6]/65">
                Elige lo que necesitas. Nosotros ponemos el oficio, el producto y
                el tiempo para hacerlo bien.
              </p>
            </div>

            {services.length === 0 ? (
              <p className="mt-10 rounded-2xl border border-dashed border-white/15 p-6 text-sm text-[#e7e1d6]/70">
                Todavía no hay servicios publicados.
              </p>
            ) : (
              <ul className="mt-10 grid gap-4 md:grid-cols-2">
                {services.map((service, index) => (
                  <li
                    key={service.id}
                    className="group relative flex min-w-0 flex-col gap-3 overflow-hidden rounded-2xl border border-white/10 bg-[#171717] p-5 transition-colors hover:border-[#f59e0b]/50 sm:p-6"
                  >
                    <div className="flex items-start justify-between gap-4">
                      <span className="barber-display text-3xl leading-none text-[#f59e0b]/70">
                        {String(index + 1).padStart(2, "0")}
                      </span>
                      <span className="rounded-full border border-white/10 px-3 py-1 text-xs font-medium text-[#e7e1d6]/70">
                        {service.durationMinutes} min
                      </span>
                    </div>
                    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                      <h3 className="barber-display text-4xl leading-none text-[#f8f3ea]">
                        {service.name}
                      </h3>
                      <span className="text-lg font-bold text-[#f59e0b]">
                        {money.format(service.priceCents / 100)}
                      </span>
                    </div>
                    {service.description ? (
                      <p className="text-sm leading-relaxed text-[#e7e1d6]/65">
                        {service.description}
                      </p>
                    ) : null}
                    {onlineBooking ? (
                      <Link
                        href={`/reservar?service=${service.id}`}
                        className="mt-auto inline-flex min-h-11 items-center gap-2 text-sm font-bold uppercase tracking-wider text-[#f4efe6] transition-colors group-hover:text-[#f59e0b]"
                        aria-label={`Reservar ${service.name}`}
                      >
                        Reservar
                        <span aria-hidden="true">→</span>
                      </Link>
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        {/* Filosofía */}
        <section className="border-b border-white/10 bg-[#0b0b0c] py-20 sm:py-28">
          <div className="mx-auto grid w-full max-w-6xl items-center gap-10 px-4 sm:px-6 lg:grid-cols-2 lg:gap-16">
            <div className="grid grid-cols-2 gap-3">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/images/barber/beard-1000.webp"
                alt="Barbero perfilando una barba con navaja"
                width={1000}
                height={1500}
                loading="lazy"
                decoding="async"
                className="h-72 w-full rounded-2xl border border-white/10 object-cover sm:h-96"
              />
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src="/images/barber/shave-1000.webp"
                alt="Cliente recibiendo un afeitado clásico"
                width={1000}
                height={667}
                loading="lazy"
                decoding="async"
                className="mt-10 h-64 w-full rounded-2xl border border-white/10 object-cover sm:h-80"
              />
            </div>
            <div>
              <p className="mb-3 text-xs font-bold uppercase tracking-[0.28em] text-[#f59e0b]">
                Nuestra forma de trabajar
              </p>
              <h2 className="barber-display text-5xl leading-none text-[#f8f3ea] sm:text-6xl">
                No es solo un corte.
              </h2>
              <p className="mt-5 whitespace-pre-line text-base leading-relaxed text-[#e7e1d6]/75">
                {longDescription}
              </p>
              <ul className="mt-7 flex flex-col gap-3 text-sm text-[#e7e1d6]/85">
                {[
                  "Asesoría de estilo según tu pelo y tu rutina.",
                  "Acabados limpios, productos de calidad y cero prisas.",
                  "Reserva online rápida y recordatorio antes de tu cita.",
                ].map((item) => (
                  <li key={item} className="flex items-start gap-3">
                    <span
                      aria-hidden="true"
                      className="mt-1.5 inline-block size-1.5 shrink-0 rounded-full bg-[#f59e0b]"
                    />
                    {item}
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        {/* Equipo */}
        {staff.length > 0 ? (
          <section
            id="equipo"
            aria-labelledby="team-heading"
            className="scroll-mt-20 border-b border-white/10 bg-[#111111] py-20 sm:py-28"
          >
            <div className="mx-auto w-full max-w-6xl px-4 sm:px-6">
              <p className="mb-3 text-xs font-bold uppercase tracking-[0.28em] text-[#f59e0b]">
                Las manos detrás de la silla
              </p>
              <h2
                id="team-heading"
                className="barber-display text-5xl leading-none text-[#f8f3ea] sm:text-7xl"
              >
                El equipo
              </h2>
              <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {staff.map((member) => {
                  const photo = safeImageUrl(member.photoUrl);
                  const initials = `${member.firstName.charAt(0)}${member.lastName.charAt(0)}`.toUpperCase();
                  return (
                    <li
                      key={member.id}
                      className="flex flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#171717]"
                    >
                      {photo ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          src={photo}
                          alt={`${member.firstName} ${member.lastName}`}
                          width={1000}
                          height={667}
                          loading="lazy"
                          decoding="async"
                          className="h-56 w-full object-cover object-center opacity-90 transition-transform duration-500 hover:scale-[1.03]"
                        />
                      ) : (
                        <div
                          aria-hidden="true"
                          className="flex h-40 items-center justify-center border-b border-white/10 bg-[radial-gradient(circle_at_30%_20%,#2b2418,#141414_68%)]"
                        >
                          <span className="barber-display text-7xl leading-none text-[#f59e0b]/85">
                            {initials}
                          </span>
                        </div>
                      )}
                      <div className="flex flex-1 flex-col gap-2 p-5">
                        <h3 className="barber-display text-3xl leading-none text-[#f8f3ea]">
                          {member.firstName} {member.lastName}
                        </h3>
                        <p className="text-sm font-medium text-[#f59e0b]">
                          {member.specialty || "Barbero"}
                        </p>
                        {member.bio ? (
                          <p className="text-sm leading-relaxed text-[#e7e1d6]/65">
                            {member.bio}
                          </p>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
            </div>
          </section>
        ) : (
          <div id="equipo" className="scroll-mt-20" />
        )}

        {/* Galería */}
        <section
          id="galeria"
          aria-labelledby="gallery-heading"
          className="scroll-mt-20 border-b border-white/10 bg-[#0b0b0c] py-20 sm:py-28"
        >
          <div className="mx-auto w-full max-w-6xl px-4 sm:px-6">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
              <div>
                <p className="mb-3 text-xs font-bold uppercase tracking-[0.28em] text-[#f59e0b]">
                  El taller
                </p>
                <h2
                  id="gallery-heading"
                  className="barber-display text-5xl leading-none text-[#f8f3ea] sm:text-7xl"
                >
                  Galería
                </h2>
              </div>
              <p className="max-w-sm text-sm leading-relaxed text-[#e7e1d6]/65">
                Cuero, acero, luz cálida y el sonido de la máquina. Así se
                trabaja aquí.
              </p>
            </div>
            <ul className="mt-10 grid grid-cols-2 gap-3 sm:grid-cols-3">
              {galleryImages.map((image) => (
                <li
                  key={image.src}
                  className="overflow-hidden rounded-2xl border border-white/10 bg-[#171717]"
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={image.src}
                    alt={image.alt}
                    width={1000}
                    height={667}
                    loading="lazy"
                    decoding="async"
                    className="aspect-[4/3] h-full w-full object-cover transition-transform duration-500 hover:scale-[1.04]"
                  />
                </li>
              ))}
            </ul>
          </div>
        </section>

        {/* Ubicación y reserva */}
        <section
          id="ubicacion"
          aria-labelledby="location-heading"
          className="scroll-mt-20 bg-[#111111] py-20 sm:py-28"
        >
          <div className="mx-auto w-full max-w-6xl px-4 sm:px-6">
            <div className="grid gap-10 lg:grid-cols-[1.1fr_0.9fr] lg:gap-16">
              <div>
                <p className="mb-3 text-xs font-bold uppercase tracking-[0.28em] text-[#f59e0b]">
                  Te esperamos
                </p>
                <h2
                  id="location-heading"
                  className="barber-display text-5xl leading-none text-[#f8f3ea] sm:text-7xl"
                >
                  Tu próximo corte
                  <span className="block text-[#f59e0b]">empieza aquí.</span>
                </h2>
                <p className="mt-5 max-w-xl text-base leading-relaxed text-[#e7e1d6]/70">
                  Reserva en menos de un minuto. Si tienes cualquier duda,
                  llámanos o escríbenos por WhatsApp.
                </p>
                <div className="mt-7 flex flex-wrap gap-3">
                  {onlineBooking ? (
                    <Link
                      href="/reservar"
                      className="inline-flex min-h-12 items-center rounded-full bg-[#f59e0b] px-6 text-sm font-extrabold uppercase tracking-wider text-[#0b0b0c] transition-colors hover:bg-[#fbbf24]"
                    >
                      Reservar cita
                    </Link>
                  ) : null}
                  {settings?.phone ? (
                    <a
                      href={`tel:${settings.phone}`}
                      className="inline-flex min-h-12 items-center rounded-full border border-white/20 px-6 text-sm font-semibold text-[#f4efe6] transition-colors hover:border-[#f59e0b] hover:text-[#f59e0b]"
                    >
                      Llamar {settings.phone}
                    </a>
                  ) : null}
                  {whatsapp ? (
                    <a
                      href={`https://wa.me/${whatsapp.replace(/^\+/, "")}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-12 items-center rounded-full border border-white/20 px-6 text-sm font-semibold text-[#f4efe6] transition-colors hover:border-[#f59e0b] hover:text-[#f59e0b]"
                    >
                      WhatsApp
                    </a>
                  ) : null}
                </div>

                <div className="mt-10 grid gap-6 sm:grid-cols-2">
                  <div className="rounded-2xl border border-white/10 bg-[#171717] p-5">
                    <h3 className="barber-display text-2xl text-[#f8f3ea]">
                      Horario
                    </h3>
                    <dl className="mt-3 flex flex-col gap-2 text-sm">
                      {days.map((day) => {
                        const ranges = rangesByDay.get(day) ?? [];
                        return (
                          <div
                            key={day}
                            className="flex flex-wrap justify-between gap-x-3 gap-y-0.5 border-b border-white/5 pb-2 last:border-b-0 last:pb-0"
                          >
                            <dt className="font-medium text-[#e7e1d6]">
                              {DAY_NAMES[day]}
                            </dt>
                            <dd className="text-right text-[#e7e1d6]/65">
                              {ranges.length === 0
                                ? "Cerrado"
                                : ranges
                                    .map(
                                      (range) =>
                                        `${formatMinute(range.opensMinute)}–${formatMinute(range.closesMinute)}`,
                                    )
                                    .join(", ")}
                            </dd>
                          </div>
                        );
                      })}
                    </dl>
                  </div>

                  <div className="rounded-2xl border border-white/10 bg-[#171717] p-5">
                    <h3 className="barber-display text-2xl text-[#f8f3ea]">
                      Dónde estamos
                    </h3>
                    <div className="mt-3 flex flex-col gap-2 text-sm text-[#e7e1d6]/75">
                      {address ? (
                        <p className="leading-relaxed">{address}</p>
                      ) : (
                        <p className="text-[#e7e1d6]/65">
                          Dirección no configurada.
                        </p>
                      )}
                      {mapUrl ? (
                        <a
                          href={mapUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex min-h-11 items-center font-semibold text-[#f59e0b] hover:text-[#fbbf24]"
                        >
                          Ver en Google Maps →
                        </a>
                      ) : null}
                      {settings?.email ? (
                        <a
                          href={`mailto:${settings.email}`}
                          className="inline-flex min-h-11 items-center break-all text-[#e7e1d6]/75 hover:text-[#f59e0b]"
                        >
                          {settings.email}
                        </a>
                      ) : null}
                      {socialLinks.length > 0 ? (
                        <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
                          {socialLinks.map(([label, href]) => (
                            <li key={label}>
                              <a
                                href={href}
                                target="_blank"
                                rel="noreferrer"
                                className="inline-flex min-h-11 items-center text-xs font-semibold uppercase tracking-wider text-[#e7e1d6]/65 hover:text-[#f59e0b]"
                              >
                                {label}
                              </a>
                            </li>
                          ))}
                        </ul>
                      ) : null}
                    </div>
                  </div>
                </div>
              </div>

              <div className="relative overflow-hidden rounded-2xl border border-white/10 bg-[#171717]">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src="/images/barber/hero-800.webp"
                  alt="Interior de la barbería con sillones y espejos"
                  width={800}
                  height={532}
                  loading="lazy"
                  decoding="async"
                  className="h-72 w-full object-cover sm:h-96"
                />
                <div className="grid grid-cols-2 gap-3 p-4">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/images/barber/chair-1000.webp"
                    alt="Sillón de barbero de cuero"
                    width={1000}
                    height={667}
                    loading="lazy"
                    decoding="async"
                    className="h-36 w-full rounded-xl object-cover sm:h-44"
                  />
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src="/images/barber/tools-1000.webp"
                    alt="Herramientas de barbería"
                    width={1000}
                    height={667}
                    loading="lazy"
                    decoding="async"
                    className="h-36 w-full rounded-xl object-cover sm:h-44"
                  />
                </div>
              </div>
            </div>
          </div>
        </section>
      </main>

      <PublicFooter
        name={name}
        city={settings?.city}
        email={settings?.email}
        phone={settings?.phone}
      />
    </div>
  );
}
