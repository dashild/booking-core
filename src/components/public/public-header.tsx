"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

interface PublicHeaderProps {
  name: string;
  logoUrl?: string | null;
  /** Logo por defecto del manifest de la plantilla activa. */
  templateLogoUrl?: string | null;
  onlineBooking: boolean;
  phone?: string | null;
  homePrefix?: string;
}

const navLinkClass =
  "flex min-h-12 items-center rounded-lg px-3 text-base font-medium text-[color:var(--tpl-text)] transition-colors hover:bg-[color:var(--tpl-primary-soft)] hover:text-[color:var(--tpl-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--tpl-primary)] md:inline-flex md:min-h-11 md:rounded-none md:px-1 md:text-sm md:tracking-wide md:text-[color:var(--tpl-text-85)] md:hover:bg-transparent md:focus-visible:outline-offset-4";

export function PublicHeader({
  name,
  logoUrl,
  templateLogoUrl,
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
  const resolvedLogo = logoUrl || templateLogoUrl || null;
  const menuRef = useRef<HTMLElement | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    const menu = menuRef.current;
    if (!menu) return;
    const sync = () => setMenuOpen(menu.matches(":popover-open"));
    sync();
    menu.addEventListener("toggle", sync);
    return () => menu.removeEventListener("toggle", sync);
  }, []);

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
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:inline-flex focus:min-h-11 focus:items-center focus:rounded-full focus:bg-[color:var(--tpl-primary)] focus:px-4 focus:text-sm focus:font-bold focus:text-[color:var(--tpl-on-primary)]"
      >
        {t("skipToContent")}
      </a>
      <header className="tpl-header sticky top-0 z-50 border-b backdrop-blur">
        <div className="mx-auto flex h-[4.5rem] w-full max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <Link
            href="/"
            className="flex min-w-0 items-center gap-2.5 rounded-md focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[color:var(--tpl-primary)]"
          >
            {resolvedLogo ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={resolvedLogo}
                alt={t("logoAlt", { name })}
                className="size-10 rounded-full border border-[color:var(--tpl-border-strong)] object-cover"
              />
            ) : (
              <span
                aria-hidden="true"
                className="flex size-10 shrink-0 items-center justify-center rounded-full border border-[color:var(--tpl-primary-border)] bg-[color:var(--tpl-primary-soft)] text-[color:var(--tpl-primary)]"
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
            <span className="tpl-display truncate text-2xl leading-none text-[color:var(--tpl-text)] sm:text-3xl">
              {name}
            </span>
          </Link>

          <nav
            id="barber-mobile-menu"
            ref={menuRef}
            aria-label={t("navLabel")}
            {...({ popover: "auto" } as Record<string, string>)}
            className="barber-mobile-menu"
          >
            <p className="px-3 pb-2 text-xs font-semibold uppercase tracking-[0.2em] text-[color:var(--tpl-primary)] md:hidden">
              {t("menu")}
            </p>
            {links.map((link) => (
              <Link
                key={link.href}
                href={link.href}
                onClick={closeMobileMenu}
                className={navLinkClass}
              >
                {link.label}
              </Link>
            ))}
            <div className="mt-2 border-t border-[color:var(--tpl-border)] pt-2 md:hidden">
              <Link
                href="/cuenta"
                onClick={closeMobileMenu}
                className="flex min-h-12 items-center rounded-lg px-3 text-base font-medium text-[color:var(--tpl-text)] transition-colors hover:bg-[color:var(--tpl-primary-soft)] hover:text-[color:var(--tpl-primary)]"
              >
                {t("myAccount")}
              </Link>
              {onlineBooking ? (
                <Link
                  href="/reservar"
                  onClick={closeMobileMenu}
                  className="mt-2 flex min-h-12 items-center justify-center rounded-full bg-[color:var(--tpl-primary)] px-4 text-sm font-bold uppercase tracking-wider text-[color:var(--tpl-on-primary)] transition-colors hover:bg-[color:var(--tpl-accent)] hover:text-[color:var(--tpl-on-accent)]"
                >
                  {t("book")}
                </Link>
              ) : phone ? (
                <a
                  href={`tel:${phone}`}
                  onClick={closeMobileMenu}
                  className="mt-2 flex min-h-12 items-center justify-center rounded-full border border-[color:var(--tpl-primary-border)] px-4 text-sm font-semibold text-[color:var(--tpl-primary)]"
                >
                  {t("callPhone", { phone })}
                </a>
              ) : null}
            </div>
          </nav>

          <div className="flex shrink-0 items-center gap-2">
            <Link
              href="/cuenta"
              className="hidden min-h-11 items-center rounded-full border border-[color:var(--tpl-control-border)] px-3.5 text-sm font-medium text-[color:var(--tpl-text)] transition-colors hover:border-[color:var(--tpl-primary)] hover:text-[color:var(--tpl-primary)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[color:var(--tpl-primary)] md:inline-flex"
            >
              {t("myAccount")}
            </Link>
            {onlineBooking ? (
              <Link
                href="/reservar"
                className="inline-flex min-h-11 items-center rounded-full bg-[color:var(--tpl-primary)] px-4 text-sm font-bold uppercase tracking-wider text-[color:var(--tpl-on-primary)] transition-colors hover:bg-[color:var(--tpl-accent)] hover:text-[color:var(--tpl-on-accent)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[color:var(--tpl-primary)]"
              >
                {t("book")}
              </Link>
            ) : phone ? (
              <a
                href={`tel:${phone}`}
                className="inline-flex min-h-11 items-center rounded-full border border-[color:var(--tpl-primary-border)] px-4 text-sm font-semibold text-[color:var(--tpl-primary)]"
              >
                {t("call")}
              </a>
            ) : null}
            <button
              type="button"
              popoverTarget="barber-mobile-menu"
              aria-controls="barber-mobile-menu"
              aria-expanded={menuOpen}
              aria-label={menuOpen ? t("closeMenu") : t("openMenu")}
              className="inline-flex size-11 items-center justify-center rounded-full border border-[color:var(--tpl-control-border)] text-[color:var(--tpl-text)] transition-colors hover:border-[color:var(--tpl-primary)] hover:text-[color:var(--tpl-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--tpl-primary)] md:hidden"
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
      </header>
    </>
  );
}
