import type { Metadata } from "next";
import Link from "next/link";
import { preload } from "react-dom";

import { PublicHeader } from "../components/public/public-header";
import { PublicFooter } from "../components/public/public-footer";
import { formatMinute } from "../domain/settings";
import { safeImageUrl } from "../lib/media-url";
import { getTemplateTranslations } from "../lib/template-copy";
import { templateThemeStyle } from "../lib/template";
import { prisma } from "../lib/prisma";
import { siteUrl } from "../lib/site";
import { getActiveTemplate } from "../templates/registry";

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

const DAY_KEYS = [
  "sunday",
  "monday",
  "tuesday",
  "wednesday",
  "thursday",
  "friday",
  "saturday",
] as const;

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
  const template = await getActiveTemplate();
  const t = await getTemplateTranslations(template);
  const { settings } = await landingData();
  const name = settings?.name ?? "Booking Core";
  const description =
    settings?.shortDescription || t("meta.defaultDescription");
  const ogImage = siteUrl(template.assets.og.src);
  return {
    metadataBase: new URL(siteUrl("/")),
    title: {
      absolute: settings?.city
        ? t("meta.titleWithCity", { name, city: settings.city })
        : name,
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
          width: template.assets.og.width,
          height: template.assets.og.height,
          alt: t("meta.ogAlt", { name }),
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
  const template = await getActiveTemplate();
  const t = await getTemplateTranslations(template);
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
  const shortDescription = settings?.shortDescription || t("description.short");
  const longDescription = settings?.longDescription || t("description.long");
  const whatsapp = settings?.whatsapp?.replace(/[^\d+]/g, "");
  const socialSameAs = socialLinks.map(([, href]) => href);
  const hero = template.assets.hero;
  const galleryImages = template.assets.gallery;
  const philosophyImages = template.assets.philosophy.slice(0, 2);
  const [locationMain, ...locationThumbs] = template.assets.location;
  const themeStyle = templateThemeStyle(template);
  const isEditorial = template.publicLayout === "editorial";
  const isCollage = template.galleryVariant === "collage";
  const radiusClass = isEditorial ? "rounded-3xl" : "rounded-2xl";
  const credit = template.assets.credit
    ? {
        href: template.assets.credit.href,
        label: t(template.assets.credit.labelKey),
      }
    : null;
  const businessSchema = {
    "@context": "https://schema.org",
    "@type": template.seoType,
    name,
    description: shortDescription,
    url: siteUrl("/"),
    image: [siteUrl(hero.src)],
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
  if (!isEditorial) {
    preload("/fonts/bebas-neue-latin.woff2", {
      as: "font",
      type: "font/woff2",
      crossOrigin: "anonymous",
    });
  }
  preload(hero.src, {
    as: "image",
    ...(hero.srcSet
      ? { imageSrcSet: hero.srcSet, imageSizes: hero.sizes ?? "100vw" }
      : {}),
    type: hero.type,
    fetchPriority: "high",
  });

  const heroActions = (
    <div className="mt-8 flex flex-wrap items-center gap-3">
      {onlineBooking ? (
        <Link
          href="/reservar"
          className="inline-flex min-h-12 items-center rounded-full bg-[color:var(--tpl-primary)] px-6 text-sm font-extrabold uppercase tracking-wider text-[color:var(--tpl-on-primary)] transition-colors hover:bg-[color:var(--tpl-accent)] hover:text-[color:var(--tpl-on-accent)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[color:var(--tpl-primary)]"
        >
          {t("hero.book")}
        </Link>
      ) : (
        <span className="rounded-full border border-[color:var(--tpl-border)] px-4 py-3 text-sm text-[color:var(--tpl-text-75)]">
          {t("hero.bookingPaused")}
        </span>
      )}
      <Link
        href="#servicios"
        className="inline-flex min-h-12 items-center rounded-full border border-[color:var(--tpl-border-strong)] px-6 text-sm font-semibold text-[color:var(--tpl-text)] transition-colors hover:border-[color:var(--tpl-primary)] hover:text-[color:var(--tpl-primary)]"
      >
        {t("hero.viewServices")}
      </Link>
      {settings?.phone ? (
        <a
          href={`tel:${settings.phone}`}
          className="inline-flex min-h-12 items-center gap-2 px-2 text-sm font-medium text-[color:var(--tpl-text-85)] hover:text-[color:var(--tpl-primary)]"
        >
          <span aria-hidden="true">☎</span>
          {settings.phone}
        </a>
      ) : null}
    </div>
  );

  const heroValues = (
    <dl className="mt-12 grid max-w-2xl grid-cols-3 gap-4 border-t border-[color:var(--tpl-border-strong)] pt-5 text-xs uppercase tracking-[0.18em] text-[color:var(--tpl-text-70)] sm:gap-8 sm:text-sm">
      {[
        ["01", t("hero.values.tradition")],
        ["02", t("hero.values.precision")],
        ["03", t("hero.values.attitude")],
      ].map(([number, label]) => (
        <div key={number} className="flex flex-col gap-1">
          <dt className="tpl-display text-2xl tracking-normal text-[color:var(--tpl-primary)]">
            {number}
          </dt>
          <dd>{label}</dd>
        </div>
      ))}
    </dl>
  );

  return (
    <div
      data-template={template.slug}
      data-layout={template.publicLayout}
      style={themeStyle}
      className="tpl-page min-h-svh bg-[color:var(--tpl-background)] text-[color:var(--tpl-text)] selection:bg-[color:var(--tpl-primary)] selection:text-[color:var(--tpl-on-primary)]"
    >
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: JSON.stringify(businessSchema).replaceAll("<", "\\u003c"),
        }}
      />
      <PublicHeader
        name={name}
        logoUrl={logo}
        templateLogoUrl={template.assets.logo.src}
        onlineBooking={onlineBooking}
        phone={settings?.phone}
      />

      <main id="contenido">
        {template.heroVariant === "split" ? (
          /* Hero editorial en dos columnas */
          <section className="relative isolate overflow-hidden border-b border-[color:var(--tpl-border)]">
            <div aria-hidden="true" className="tpl-hero-split-bg absolute inset-0 -z-10" />
            <div className="mx-auto grid w-full max-w-6xl items-center gap-10 px-4 py-16 sm:px-6 lg:grid-cols-[1.05fr_0.95fr] lg:gap-14 lg:py-20">
              <div>
                <p className="mb-5 flex items-center gap-3 text-xs font-bold uppercase tracking-[0.28em] text-[color:var(--tpl-primary)]">
                  <span aria-hidden="true" className="inline-block h-px w-10 bg-[color:var(--tpl-primary)]" />
                  {t("hero.eyebrow")}
                </p>
                <h1 className="tpl-display max-w-2xl text-[clamp(3rem,9vw,5.8rem)] leading-[0.94] text-[color:var(--tpl-text)]">
                  {t("hero.titleLine1")}
                  <span className="block text-[color:var(--tpl-primary)]">
                    {t("hero.titleAccent")}
                  </span>
                </h1>
                <p className="mt-6 max-w-xl text-base leading-relaxed text-[color:var(--tpl-text-75)] sm:text-lg">
                  {shortDescription}
                </p>
                {heroActions}
                {heroValues}
              </div>
              <div className="relative">
                <div
                  aria-hidden="true"
                  className="absolute -right-4 -top-5 -z-10 size-28 rounded-full bg-[color:var(--tpl-accent-soft)] sm:size-36"
                />
                <div className={`overflow-hidden ${radiusClass} border border-[color:var(--tpl-border)] bg-[color:var(--tpl-surface)] shadow-[0_24px_70px_rgba(29,43,42,0.14)]`}>
                  <picture>
                    {hero.srcSet ? (
                      <source
                        srcSet={hero.srcSet}
                        sizes={hero.sizes}
                        type={hero.type}
                      />
                    ) : null}
                    <img
                      src={hero.src}
                      alt=""
                      width={hero.width}
                      height={hero.height}
                      fetchPriority="high"
                      decoding="async"
                      className="aspect-[4/5] w-full object-cover sm:aspect-[16/11]"
                    />
                  </picture>
                </div>
              </div>
            </div>
          </section>
        ) : (
          /* Hero clásico a sangre */
          <section className="relative isolate overflow-hidden border-b border-[color:var(--tpl-border)]">
            <picture>
              {hero.srcSet ? (
                <source srcSet={hero.srcSet} sizes={hero.sizes} type={hero.type} />
              ) : null}
              <img
                src={hero.src}
                alt=""
                width={hero.width}
                height={hero.height}
                fetchPriority="high"
                decoding="async"
                className="absolute inset-0 -z-20 h-full w-full object-cover object-center opacity-55"
              />
            </picture>
            <div aria-hidden="true" className="tpl-hero-overlay absolute inset-0 -z-10" />
            <div
              aria-hidden="true"
              className="tpl-hero-fade absolute inset-x-0 bottom-0 -z-10 h-40"
            />

            <div className="mx-auto flex min-h-[calc(100svh-4.5rem)] w-full max-w-6xl flex-col justify-end px-4 pb-14 pt-24 sm:px-6 sm:pb-20">
              <p className="mb-5 flex items-center gap-3 text-xs font-bold uppercase tracking-[0.28em] text-[color:var(--tpl-primary)]">
                <span
                  aria-hidden="true"
                  className="inline-block h-px w-10 bg-[color:var(--tpl-primary)]"
                />
                {t("hero.eyebrow")}
              </p>
              <h1 className="tpl-display max-w-4xl text-[clamp(3.8rem,13vw,8.8rem)] leading-[0.86] text-[color:var(--tpl-text)]">
                {t("hero.titleLine1")}
                <span className="block text-[color:var(--tpl-primary)]">
                  {t("hero.titleAccent")}
                </span>
              </h1>
              <p className="mt-6 max-w-xl text-base leading-relaxed text-[color:var(--tpl-text-85)] sm:text-lg">
                {shortDescription}
              </p>
              {heroActions}
              {heroValues}
            </div>
          </section>
        )}

        {/* Servicios */}
        <section
          id="servicios"
          aria-labelledby="services-heading"
          className="scroll-mt-20 border-b border-[color:var(--tpl-border)] bg-[color:var(--tpl-surface)] py-20 sm:py-28"
        >
          <div className="mx-auto w-full max-w-6xl px-4 sm:px-6">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
              <div>
                <p className="mb-3 text-xs font-bold uppercase tracking-[0.28em] text-[color:var(--tpl-primary)]">
                  {t("services.eyebrow")}
                </p>
                <h2
                  id="services-heading"
                  className="tpl-display text-5xl leading-none text-[color:var(--tpl-text)] sm:text-7xl"
                >
                  {t("services.title")}
                </h2>
              </div>
              <p className="max-w-md text-sm leading-relaxed text-[color:var(--tpl-text-65)]">
                {t("services.description")}
              </p>
            </div>

            {services.length === 0 ? (
              <p className="mt-10 rounded-2xl border border-dashed border-[color:var(--tpl-border-strong)] p-6 text-sm text-[color:var(--tpl-text-70)]">
                {t("services.empty")}
              </p>
            ) : (
              <ul className="mt-10 grid gap-4 md:grid-cols-2">
                {services.map((service, index) => (
                  <li
                    key={service.id}
                    className={`group relative flex min-w-0 flex-col gap-3 overflow-hidden ${radiusClass} border border-[color:var(--tpl-border)] bg-[color:var(--tpl-card)] p-5 transition-colors hover:border-[color:var(--tpl-primary-border)] sm:p-6`}
                  >
                    <div className="flex items-start justify-between gap-4">
                      <span className="tpl-display text-3xl leading-none text-[color:var(--tpl-primary-70)]">
                        {String(index + 1).padStart(2, "0")}
                      </span>
                      <span className="rounded-full border border-[color:var(--tpl-border)] px-3 py-1 text-xs font-medium text-[color:var(--tpl-text-70)]">
                        {t("services.duration", { minutes: service.durationMinutes })}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                      <h3 className="tpl-display text-4xl leading-none text-[color:var(--tpl-text)]">
                        {service.name}
                      </h3>
                      <span className="text-lg font-bold text-[color:var(--tpl-primary)]">
                        {money.format(service.priceCents / 100)}
                      </span>
                    </div>
                    {service.description ? (
                      <p className="text-sm leading-relaxed text-[color:var(--tpl-text-65)]">
                        {service.description}
                      </p>
                    ) : null}
                    {onlineBooking ? (
                      <Link
                        href={`/reservar?service=${service.id}`}
                        className="mt-auto inline-flex min-h-11 items-center gap-2 text-sm font-bold uppercase tracking-wider text-[color:var(--tpl-text)] transition-colors group-hover:text-[color:var(--tpl-primary)]"
                        aria-label={t("services.bookAria", { service: service.name })}
                      >
                        {t("services.book")}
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
        <section className="border-b border-[color:var(--tpl-border)] bg-[color:var(--tpl-background)] py-20 sm:py-28">
          <div className="mx-auto grid w-full max-w-6xl items-center gap-10 px-4 sm:px-6 lg:grid-cols-2 lg:gap-16">
            <div className="grid grid-cols-2 gap-3">
              {philosophyImages.map((image, index) => (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  key={image.src}
                  src={image.src}
                  alt={t(`philosophy.images.${image.altKey}`)}
                  width={image.width}
                  height={image.height}
                  loading="lazy"
                  decoding="async"
                  className={
                    index === 0
                      ? `h-72 w-full ${radiusClass} border border-[color:var(--tpl-border)] object-cover sm:h-96`
                      : `mt-10 h-64 w-full ${radiusClass} border border-[color:var(--tpl-border)] object-cover sm:h-80`
                  }
                />
              ))}
            </div>
            <div>
              <p className="mb-3 text-xs font-bold uppercase tracking-[0.28em] text-[color:var(--tpl-primary)]">
                {t("philosophy.eyebrow")}
              </p>
              <h2 className="tpl-display text-5xl leading-none text-[color:var(--tpl-text)] sm:text-6xl">
                {t("philosophy.title")}
              </h2>
              <p className="mt-5 whitespace-pre-line text-base leading-relaxed text-[color:var(--tpl-text-75)]">
                {longDescription}
              </p>
              <ul className="mt-7 flex flex-col gap-3 text-sm text-[color:var(--tpl-text-85)]">
                {[
                  t("philosophy.bullets.style"),
                  t("philosophy.bullets.finish"),
                  t("philosophy.bullets.booking"),
                ].map((item) => (
                  <li key={item} className="flex items-start gap-3">
                    <span
                      aria-hidden="true"
                      className="mt-1.5 inline-block size-1.5 shrink-0 rounded-full bg-[color:var(--tpl-primary)]"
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
            className="scroll-mt-20 border-b border-[color:var(--tpl-border)] bg-[color:var(--tpl-surface)] py-20 sm:py-28"
          >
            <div className="mx-auto w-full max-w-6xl px-4 sm:px-6">
              <p className="mb-3 text-xs font-bold uppercase tracking-[0.28em] text-[color:var(--tpl-primary)]">
                {t("team.eyebrow")}
              </p>
              <h2
                id="team-heading"
                className="tpl-display text-5xl leading-none text-[color:var(--tpl-text)] sm:text-7xl"
              >
                {t("team.title")}
              </h2>
              <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                {staff.map((member) => {
                  const photo = safeImageUrl(member.photoUrl);
                  const initials = `${member.firstName.charAt(0)}${member.lastName.charAt(0)}`.toUpperCase();
                  return (
                    <li
                      key={member.id}
                      className={`flex flex-col overflow-hidden ${radiusClass} border border-[color:var(--tpl-border)] bg-[color:var(--tpl-card)]`}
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
                          className="tpl-avatar-fallback flex h-40 items-center justify-center border-b border-[color:var(--tpl-border)]"
                        >
                          <span className="tpl-display text-7xl leading-none text-[color:var(--tpl-primary-85)]">
                            {initials}
                          </span>
                        </div>
                      )}
                      <div className="flex flex-1 flex-col gap-2 p-5">
                        <h3 className="tpl-display text-3xl leading-none text-[color:var(--tpl-text)]">
                          {member.firstName} {member.lastName}
                        </h3>
                        <p className="text-sm font-medium text-[color:var(--tpl-primary)]">
                          {member.specialty || t("team.fallbackRole")}
                        </p>
                        {member.bio ? (
                          <p className="text-sm leading-relaxed text-[color:var(--tpl-text-65)]">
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
          className="scroll-mt-20 border-b border-[color:var(--tpl-border)] bg-[color:var(--tpl-background)] py-20 sm:py-28"
        >
          <div className="mx-auto w-full max-w-6xl px-4 sm:px-6">
            <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
              <div>
                <p className="mb-3 text-xs font-bold uppercase tracking-[0.28em] text-[color:var(--tpl-primary)]">
                  {t("gallery.eyebrow")}
                </p>
                <h2
                  id="gallery-heading"
                  className="tpl-display text-5xl leading-none text-[color:var(--tpl-text)] sm:text-7xl"
                >
                  {t("gallery.title")}
                </h2>
              </div>
              <p className="max-w-sm text-sm leading-relaxed text-[color:var(--tpl-text-65)]">
                {t("gallery.description")}
              </p>
            </div>
            <ul
              className={
                isCollage
                  ? "mt-10 grid grid-cols-2 gap-3 sm:grid-cols-4"
                  : "mt-10 grid grid-cols-2 gap-3 sm:grid-cols-3"
              }
            >
              {galleryImages.map((image, index) => (
                <li
                  key={image.src}
                  className={`overflow-hidden ${radiusClass} border border-[color:var(--tpl-border)] bg-[color:var(--tpl-card)] ${
                    isCollage && index === 0 ? "col-span-2 row-span-2" : ""
                  }`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={image.src}
                    alt={t(`gallery.images.${image.altKey}`)}
                    width={image.width}
                    height={image.height}
                    loading="lazy"
                    decoding="async"
                    className={`h-full w-full object-cover transition-transform duration-500 hover:scale-[1.04] ${
                      isCollage && index === 0 ? "aspect-[4/3] sm:aspect-square" : "aspect-[4/3]"
                    }`}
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
          className="scroll-mt-20 bg-[color:var(--tpl-surface)] py-20 sm:py-28"
        >
          <div className="mx-auto w-full max-w-6xl px-4 sm:px-6">
            <div className="grid gap-10 lg:grid-cols-[1.1fr_0.9fr] lg:gap-16">
              <div>
                <p className="mb-3 text-xs font-bold uppercase tracking-[0.28em] text-[color:var(--tpl-primary)]">
                  {t("location.eyebrow")}
                </p>
                <h2
                  id="location-heading"
                  className="tpl-display text-5xl leading-none text-[color:var(--tpl-text)] sm:text-7xl"
                >
                  {t("location.titleLine1")}
                  <span className="block text-[color:var(--tpl-primary)]">
                    {t("location.titleAccent")}
                  </span>
                </h2>
                <p className="mt-5 max-w-xl text-base leading-relaxed text-[color:var(--tpl-text-70)]">
                  {t("location.description")}
                </p>
                <div className="mt-7 flex flex-wrap gap-3">
                  {onlineBooking ? (
                    <Link
                      href="/reservar"
                      className="inline-flex min-h-12 items-center rounded-full bg-[color:var(--tpl-primary)] px-6 text-sm font-extrabold uppercase tracking-wider text-[color:var(--tpl-on-primary)] transition-colors hover:bg-[color:var(--tpl-accent)] hover:text-[color:var(--tpl-on-accent)]"
                    >
                      {t("location.book")}
                    </Link>
                  ) : null}
                  {settings?.phone ? (
                    <a
                      href={`tel:${settings.phone}`}
                      className="inline-flex min-h-12 items-center rounded-full border border-[color:var(--tpl-border-strong)] px-6 text-sm font-semibold text-[color:var(--tpl-text)] transition-colors hover:border-[color:var(--tpl-primary)] hover:text-[color:var(--tpl-primary)]"
                    >
                      {t("location.call", { phone: settings.phone })}
                    </a>
                  ) : null}
                  {whatsapp ? (
                    <a
                      href={`https://wa.me/${whatsapp.replace(/^\+/, "")}`}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex min-h-12 items-center rounded-full border border-[color:var(--tpl-border-strong)] px-6 text-sm font-semibold text-[color:var(--tpl-text)] transition-colors hover:border-[color:var(--tpl-primary)] hover:text-[color:var(--tpl-primary)]"
                    >
                      {t("location.whatsapp")}
                    </a>
                  ) : null}
                </div>

                <div className="mt-10 grid gap-6 sm:grid-cols-2">
                  <div className={`${radiusClass} border border-[color:var(--tpl-border)] bg-[color:var(--tpl-card)] p-5`}>
                    <h3 className="tpl-display text-2xl text-[color:var(--tpl-text)]">
                      {t("location.hoursTitle")}
                    </h3>
                    <dl className="mt-3 flex flex-col gap-2 text-sm">
                      {days.map((day) => {
                        const ranges = rangesByDay.get(day) ?? [];
                        return (
                          <div
                            key={day}
                            className="flex flex-wrap justify-between gap-x-3 gap-y-0.5 border-b border-[color:var(--tpl-border)] pb-2 last:border-b-0 last:pb-0"
                          >
                            <dt className="font-medium text-[color:var(--tpl-text)]">
                              {t(`days.${DAY_KEYS[day]}`)}
                            </dt>
                            <dd className="text-right text-[color:var(--tpl-text-65)]">
                              {ranges.length === 0
                                ? t("location.closed")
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

                  <div className={`${radiusClass} border border-[color:var(--tpl-border)] bg-[color:var(--tpl-card)] p-5`}>
                    <h3 className="tpl-display text-2xl text-[color:var(--tpl-text)]">
                      {t("location.whereTitle")}
                    </h3>
                    <div className="mt-3 flex flex-col gap-2 text-sm text-[color:var(--tpl-text-75)]">
                      {address ? (
                        <p className="leading-relaxed">{address}</p>
                      ) : (
                        <p className="text-[color:var(--tpl-text-65)]">
                          {t("location.addressMissing")}
                        </p>
                      )}
                      {mapUrl ? (
                        <a
                          href={mapUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex min-h-11 items-center font-semibold text-[color:var(--tpl-primary)] hover:text-[color:var(--tpl-accent)]"
                        >
                          {t("location.openMaps")}
                        </a>
                      ) : null}
                      {settings?.email ? (
                        <a
                          href={`mailto:${settings.email}`}
                          className="inline-flex min-h-11 items-center break-all text-[color:var(--tpl-text-75)] hover:text-[color:var(--tpl-primary)]"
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
                                className="inline-flex min-h-11 items-center text-xs font-semibold uppercase tracking-wider text-[color:var(--tpl-text-65)] hover:text-[color:var(--tpl-primary)]"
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

              <div className={`relative overflow-hidden ${radiusClass} border border-[color:var(--tpl-border)] bg-[color:var(--tpl-card)]`}>
                {locationMain ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={locationMain.src}
                    alt={t(`location.images.${locationMain.altKey}`)}
                    width={locationMain.width}
                    height={locationMain.height}
                    loading="lazy"
                    decoding="async"
                    className="h-72 w-full object-cover sm:h-96"
                  />
                ) : null}
                {locationThumbs.length > 0 ? (
                  <div className="grid grid-cols-2 gap-3 p-4">
                    {locationThumbs.slice(0, 2).map((image) => (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        key={image.src}
                        src={image.src}
                        alt={t(`location.images.${image.altKey}`)}
                        width={image.width}
                        height={image.height}
                        loading="lazy"
                        decoding="async"
                        className="h-36 w-full rounded-xl object-cover sm:h-44"
                      />
                    ))}
                  </div>
                ) : null}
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
        credit={credit}
      />
    </div>
  );
}
