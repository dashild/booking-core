"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";

import { signOutCustomerAction } from "../../app/cuenta/actions";

const links = [
  { href: "/cuenta", label: "Inicio", exact: true },
  { href: "/cuenta/citas", label: "Mis citas" },
  { href: "/cuenta/perfil", label: "Mi perfil" },
  { href: "/reservar", label: "Reservar cita" },
];

export function AccountNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Área de cliente" className="border-b border-white/10 bg-[#0f0f10]">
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
              className={`inline-flex min-h-11 items-center rounded-full px-3.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f59e0b] ${
                active
                  ? "bg-[#f59e0b]/15 text-[#fbbf24]"
                  : "text-[#e7e1d6]/75 hover:bg-white/[0.06] hover:text-[#f8f3ea]"
              }`}
            >
              {link.label}
            </Link>
          );
        })}
        <form action={signOutCustomerAction} className="ml-auto">
          <button
            type="submit"
            className="inline-flex min-h-11 items-center rounded-full border border-white/15 px-3.5 text-sm font-medium text-[#e7e1d6]/80 transition-colors hover:border-[#f59e0b] hover:text-[#f59e0b] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#f59e0b]"
          >
            Cerrar sesión
          </button>
        </form>
      </div>
    </nav>
  );
}
