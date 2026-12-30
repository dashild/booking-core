"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { usePathname } from "next/navigation";

import { signOutCustomerAction } from "../../app/cuenta/actions";

export function AccountNav({
  notificationUnreadCount = 0,
}: {
  notificationUnreadCount?: number;
}) {
  const t = useTranslations("account.nav");
  const pathname = usePathname();
  const links: Array<{
    href: string;
    label: string;
    exact?: boolean;
    badge?: number;
  }> = [
    { href: "/cuenta", label: t("home"), exact: true },
    { href: "/cuenta/citas", label: t("bookings") },
    { href: "/cuenta/sesiones", label: t("sessions") },
    { href: "/cuenta/series", label: t("series") },
    { href: "/cuenta/lista-espera", label: t("waitlist") },
    {
      href: "/cuenta/notificaciones",
      label: t("notifications"),
      badge: notificationUnreadCount > 0 ? notificationUnreadCount : undefined,
    },
    { href: "/cuenta/privacidad", label: t("privacy") },
    { href: "/cuenta/perfil", label: t("profile") },
    { href: "/reservar", label: t("book") },
  ];
  return (
    <nav aria-label={t("areaLabel")} className="border-b border-[color:var(--tpl-border)] bg-[color:var(--tpl-surface)]">
      <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center gap-1 px-4 py-3 sm:px-6">
        {links.map((link) => {
          const active = link.exact
            ? pathname === link.href
            : pathname === link.href || pathname.startsWith(`${link.href}/`);
          return (
            <Link
              key={link.href}
              href={link.href}
              aria-current={active ? "page" : undefined}
              className={`inline-flex min-h-11 items-center gap-2 rounded-full px-3.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--tpl-primary)] ${
                active
                  ? "bg-[color:var(--tpl-primary-soft)] text-[color:var(--tpl-accent)]"
                  : "text-[color:var(--tpl-muted)] hover:bg-[color:var(--tpl-card-strong)] hover:text-[color:var(--tpl-text)]"
              }`}
            >
              {link.label}
              {link.badge !== undefined ? (
                <span
                  aria-label={t("unreadBadge", { count: link.badge })}
                  className="inline-flex min-w-5 items-center justify-center rounded-full bg-[color:var(--tpl-primary)] px-1.5 text-xs font-bold text-[color:var(--tpl-on-primary)]"
                >
                  {link.badge}
                </span>
              ) : null}
            </Link>
          );
        })}
        <form action={signOutCustomerAction} className="ml-auto">
          <button
            type="submit"
            className="inline-flex min-h-11 items-center rounded-full border border-[color:var(--tpl-control-border)] px-3.5 text-sm font-medium text-[color:var(--tpl-muted)] transition-colors hover:border-[color:var(--tpl-primary)] hover:text-[color:var(--tpl-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--tpl-primary)]"
          >
            {t("logout")}
          </button>
        </form>
      </div>
    </nav>
  );
}
