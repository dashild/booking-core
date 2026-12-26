"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";

interface PublicHeaderProps {
  name: string;
  logoUrl?: string | null;
  onlineBooking: boolean;
  phone?: string | null;
  homePrefix?: string;
}

const navLinkClass =
  "inline-flex min-h-11 items-center px-1 text-sm font-medium tracking-wide text-[#e7e1d6]/80 transition-colors hover:text-[#f59e0b] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f59e0b]";

export function PublicHeader({
  name,
  logoUrl,
  onlineBooking,
  phone,
  homePrefix = "",
}: PublicHeaderProps) {
  const t = useTranslations("public.header");
  const links = [
    { href: `${homePrefix}#servicios`, label: t("nav.services") },
    { href: `${homePrefix}#equipo`, label: t("nav.team") },
    { href: `${homePrefix}#galeria`, label: t("nav.gallery") },
    { href: `${homePrefix}#ubicacion`, label: t("nav.location") },
  ];

  function closeMobileMenu() {
    const menu = document.getElementById("barber-mobile-menu") as
      | (HTMLElement & { hidePopover?: () => void })
      | null;
    menu?.hidePopover?.();
  }

  return (
    <>
      <a
        href="#contenido"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:inline-flex focus:min-h-11 focus:items-center focus:rounded-full focus:bg-[#f59e0b] focus:px-4 focus:text-sm focus:font-bold focus:text-[#0b0b0c]"
      >
        {t("skipToContent")}
      </a>
      <header className="sticky top-0 z-50 border-b border-white/10 bg-[#0b0b0c]/90 backdrop-blur supports-[backdrop-filter]:bg-[#0b0b0c]/75">
      <div className="mx-auto flex h-[4.5rem] w-full max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
        <Link
          href="/"
          className="flex min-w-0 items-center gap-2.5 rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f59e0b]"
        >
          {logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={logoUrl}
              alt={t("logoAlt", { name })}
              className="size-10 rounded-full border border-white/15 object-cover"
            />
          ) : (
            <span
              aria-hidden="true"
              className="flex size-10 shrink-0 items-center justify-center rounded-full border border-[#f59e0b]/50 bg-[#f59e0b]/10 text-[#f59e0b]"
            >
              <svg
                viewBox="0 0 24 24"
                className="size-5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
              >
                <circle cx="6" cy="6" r="3" />
                <circle cx="6" cy="18" r="3" />
                <path d="M8.5 8.5 20 20M8.5 15.5 20 4" />
              </svg>
            </span>
          )}
          <span className="barber-display truncate text-2xl leading-none text-[#f4efe6] sm:text-3xl">
            {name}
          </span>
        </Link>

        <nav
          aria-label={t("navLabel")}
          className="hidden items-center gap-7 md:flex"
        >
          {links.map((link) => (
            <Link key={link.href} href={link.href} className={navLinkClass}>
              {link.label}
            </Link>
          ))}
        </nav>

        <div className="flex shrink-0 items-center gap-2">
          <Link
            href="/cuenta"
            className="hidden min-h-11 items-center rounded-full border border-white/15 px-3.5 text-sm font-medium text-[#f4efe6] transition-colors hover:border-[#f59e0b] hover:text-[#f59e0b] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f59e0b] md:inline-flex"
          >
            {t("myAccount")}
          </Link>
          {onlineBooking ? (
            <Link
              href="/reservar"
              className="inline-flex min-h-11 items-center rounded-full bg-[#f59e0b] px-4 text-sm font-bold uppercase tracking-wider text-[#0b0b0c] transition-colors hover:bg-[#fbbf24] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f59e0b]"
            >
              {t("book")}
            </Link>
          ) : phone ? (
            <a
              href={`tel:${phone}`}
              className="inline-flex min-h-11 items-center rounded-full border border-[#f59e0b]/60 px-4 text-sm font-semibold text-[#f59e0b]"
            >
              {t("call")}
            </a>
          ) : null}
          <button
            type="button"
            popoverTarget="barber-mobile-menu"
            className="inline-flex size-11 items-center justify-center rounded-full border border-white/15 text-[#f4efe6] transition-colors hover:border-[#f59e0b] hover:text-[#f59e0b] md:hidden"
            aria-label={t("openMenu")}
          >
            <svg
              viewBox="0 0 24 24"
              className="size-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              aria-hidden="true"
            >
              <path d="M4 7h16M4 12h16M4 17h16" />
            </svg>
          </button>
        </div>
      </div>

      <div
        id="barber-mobile-menu"
        {...({ popover: "auto" } as Record<string, string>)}
        className="barber-mobile-menu"
      >
        <p className="px-3 pb-2 text-xs font-semibold uppercase tracking-[0.2em] text-[#f59e0b]">
          {t("menu")}
        </p>
        {links.map((link) => (
          <Link
            key={link.href}
            href={link.href}
            onClick={closeMobileMenu}
            className="flex min-h-12 items-center rounded-lg px-3 text-base font-medium text-[#f4efe6] transition-colors hover:bg-white/5 hover:text-[#f59e0b]"
          >
            {link.label}
          </Link>
        ))}
        <div className="mt-2 border-t border-white/10 pt-2">
          <Link
            href="/cuenta"
            onClick={closeMobileMenu}
            className="flex min-h-12 items-center rounded-lg px-3 text-base font-medium text-[#f4efe6] transition-colors hover:bg-white/5 hover:text-[#f59e0b]"
          >
            {t("myAccount")}
          </Link>
          {onlineBooking ? (
            <Link
              href="/reservar"
              onClick={closeMobileMenu}
              className="mt-2 flex min-h-12 items-center justify-center rounded-full bg-[#f59e0b] px-4 text-sm font-bold uppercase tracking-wider text-[#0b0b0c]"
            >
              {t("book")}
            </Link>
          ) : phone ? (
            <a
              href={`tel:${phone}`}
              onClick={closeMobileMenu}
              className="mt-2 flex min-h-12 items-center justify-center rounded-full border border-[#f59e0b]/60 px-4 text-sm font-semibold text-[#f59e0b]"
            >
              {t("callPhone", { phone })}
            </a>
          ) : null}
        </div>
      </div>
      </header>
    </>
  );
}
