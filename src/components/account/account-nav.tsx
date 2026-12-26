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
    <nav aria-label={t("areaLabel")} className="border-b border-white/10 bg-[#0f0f10]">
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
              className={`inline-flex min-h-11 items-center gap-2 rounded-full px-3.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f59e0b] ${
                active
                  ? "bg-[#f59e0b]/15 text-[#fbbf24]"
                  : "text-[#e7e1d6]/75 hover:bg-white/[0.06] hover:text-[#f8f3ea]"
              }`}
            >
              {link.label}
              {link.badge !== undefined ? (
                <span
                  aria-label={`${link.badge} sin leer`}
                  className="inline-flex min-w-5 items-center justify-center rounded-full bg-[#f59e0b] px-1.5 text-xs font-bold text-[#0b0b0c]"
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
            className="inline-flex min-h-11 items-center rounded-full border border-white/15 px-3.5 text-sm font-medium text-[#e7e1d6]/80 transition-colors hover:border-[#f59e0b] hover:text-[#f59e0b] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f59e0b]"
          >
            {t("logout")}
          </button>
        </form>
      </div>
    </nav>
  );
}
