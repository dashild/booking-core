import Link from "next/link";
import { useTranslations } from "next-intl";

import { LocaleSelector } from "../i18n/locale-selector";
import { DEMO_RESET_LABEL, isDemoMode } from "../../lib/demo";

const legalLinks = [
  { href: "/privacidad", key: "privacy" },
  { href: "/terminos", key: "terms" },
  { href: "/cookies", key: "cookies" },
  { href: "/aviso-legal", key: "legalNotice" },
  { href: "/creditos", key: "credits" },
] as const;

export interface PublicFooterProps {
  name: string;
  city?: string | null;
  email?: string | null;
  phone?: string | null;
  /** Crédito de assets de la plantilla activa; si se omite se usa Unsplash. */
  credit?: { href: string; label: string } | null;
}

export function PublicFooter({
  name,
  city,
  email,
  phone,
  credit,
}: PublicFooterProps) {
  const t = useTranslations("public.footer");
  const demoMode = isDemoMode();
  const resolvedCredit =
    credit === undefined
      ? { href: "https://unsplash.com", label: t("photos") }
      : credit;
  const creditIsExternal = resolvedCredit
    ? /^https?:\/\//i.test(resolvedCredit.href)
    : false;
  return (
    <footer className="border-t border-[color:var(--tpl-border)] bg-[color:var(--tpl-background)]">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-10 text-xs text-[color:var(--tpl-text-65)] sm:px-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex flex-col gap-1.5">
            <span className="tpl-display text-2xl leading-none text-[color:var(--tpl-text)]">
              {name}
            </span>
            <span>© {new Date().getFullYear()} {name}</span>
            {city ? <span>{city}</span> : null}
          </div>
          <div className="flex flex-col gap-2 sm:items-end">
            {phone || email ? (
              <div className="flex flex-wrap gap-x-4 gap-y-1 sm:justify-end">
                {phone ? (
                  <a href={`tel:${phone}`} className="inline-flex min-h-8 items-center hover:text-[color:var(--tpl-primary)]">
                    {phone}
                  </a>
                ) : null}
                {email ? (
                  <a href={`mailto:${email}`} className="inline-flex min-h-8 items-center break-all hover:text-[color:var(--tpl-primary)]">
                    {email}
                  </a>
                ) : null}
              </div>
            ) : null}
            <nav aria-label={t("legalNav")} className="flex flex-wrap gap-x-4 gap-y-1 sm:justify-end">
              {legalLinks.map((link) => (
                <Link key={link.href} href={link.href} className="inline-flex min-h-8 items-center hover:text-[color:var(--tpl-primary)]">
                  {t(`legal.${link.key}`)}
                </Link>
              ))}
            </nav>
            {demoMode ? (
              <Link
                href="/login"
                className="inline-flex min-h-8 items-center font-semibold text-[color:var(--tpl-primary)] hover:text-[color:var(--tpl-accent)]"
              >
                {t("demoLink", { code: DEMO_RESET_LABEL })}
              </Link>
            ) : null}
            {resolvedCredit ? (
              <a
                href={resolvedCredit.href}
                {...(creditIsExternal ? { target: "_blank", rel: "noreferrer" } : {})}
                className="inline-flex min-h-8 items-center hover:text-[color:var(--tpl-primary)]"
              >
                {resolvedCredit.label}
              </a>
            ) : null}
          </div>
        </div>
        <LocaleSelector className="sm:justify-end" />
      </div>
    </footer>
  );
}
