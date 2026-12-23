import Link from "next/link";

import { DEMO_RESET_LABEL, isDemoMode } from "../../lib/demo";

const legalLinks = [
  { href: "/privacidad", label: "Privacidad" },
  { href: "/terminos", label: "Términos" },
  { href: "/cookies", label: "Cookies" },
  { href: "/aviso-legal", label: "Aviso legal" },
  { href: "/creditos", label: "Créditos" },
];

export function PublicFooter({
  name,
  city,
  email,
  phone,
}: {
  name: string;
  city?: string | null;
  email?: string | null;
  phone?: string | null;
}) {
  const demoMode = isDemoMode();
  return (
    <footer className="border-t border-white/10 bg-[#0b0b0c]">
      <div className="mx-auto flex w-full max-w-6xl flex-col gap-5 px-4 py-10 text-xs text-[#e7e1d6]/65 sm:px-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div className="flex flex-col gap-1.5">
            <span className="barber-display text-2xl leading-none text-[#f4efe6]">
              {name}
            </span>
            <span>© {new Date().getFullYear()} {name}</span>
            {city ? <span>{city}</span> : null}
          </div>
          <div className="flex flex-col gap-2 sm:items-end">
            {phone || email ? (
              <div className="flex flex-wrap gap-x-4 gap-y-1 sm:justify-end">
                {phone ? (
                  <a href={`tel:${phone}`} className="inline-flex min-h-8 items-center hover:text-[#f59e0b]">
                    {phone}
                  </a>
                ) : null}
                {email ? (
                  <a href={`mailto:${email}`} className="inline-flex min-h-8 items-center break-all hover:text-[#f59e0b]">
                    {email}
                  </a>
                ) : null}
              </div>
            ) : null}
            <nav aria-label="Información legal" className="flex flex-wrap gap-x-4 gap-y-1 sm:justify-end">
              {legalLinks.map((link) => (
                <Link key={link.href} href={link.href} className="inline-flex min-h-8 items-center hover:text-[#f59e0b]">
                  {link.label}
                </Link>
              ))}
            </nav>
            {demoMode ? (
              <Link
                href="/login"
                className="inline-flex min-h-8 items-center font-semibold text-[#f59e0b] hover:text-[#fbbf24]"
              >
                Probar el panel · demo ({DEMO_RESET_LABEL})
              </Link>
            ) : null}
            <a
              href="https://unsplash.com"
              target="_blank"
              rel="noreferrer"
              className="inline-flex min-h-8 items-center hover:text-[#f59e0b]"
            >
              Fotografías: Unsplash
            </a>
          </div>
        </div>
      </div>
    </footer>
  );
}
