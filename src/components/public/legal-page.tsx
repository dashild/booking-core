import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";

import { PublicFooter } from "./public-footer";
import { PublicHeader } from "./public-header";

export interface LegalBusinessSettings {
  name?: string | null;
  legalName?: string | null;
  taxId?: string | null;
  email?: string | null;
  phone?: string | null;
  address?: string | null;
  postalCode?: string | null;
  city?: string | null;
  province?: string | null;
  country?: string | null;
  logoUrl?: string | null;
  onlineBooking?: boolean | null;
}

export function describeBusiness(
  settings: LegalBusinessSettings | null,
  pendingLabel = "pendiente de configurar en el panel",
) {
  const name = settings?.name?.trim() || "Booking Core";
  const controller = settings?.legalName?.trim() || name;
  const taxId = settings?.taxId?.trim() || pendingLabel;
  const address =
    [
      settings?.address,
      settings?.postalCode,
      settings?.city,
      settings?.province,
      settings?.country,
    ]
      .map((part) => part?.trim())
      .filter(Boolean)
      .join(", ") || pendingLabel;
  const email = settings?.email?.trim() || pendingLabel;
  const phone = settings?.phone?.trim() || pendingLabel;
  const logo =
    settings?.logoUrl && /^https?:\/\//i.test(settings.logoUrl)
      ? settings.logoUrl
      : null;
  return { name, controller, taxId, address, email, phone, logo };
}

export async function LegalPage({
  title,
  updated,
  settings,
  children,
}: {
  title: string;
  updated: string;
  settings: LegalBusinessSettings | null;
  children: ReactNode;
}) {
  const t = await getTranslations("public.legal");
  const business = describeBusiness(settings, t("business.pending"));
  return (
    <div className="barber-page flex min-h-svh flex-col bg-[#0b0b0c] text-[#f4efe6]">
      <PublicHeader
        name={business.name}
        logoUrl={business.logo}
        onlineBooking={settings?.onlineBooking ?? false}
        phone={settings?.phone}
        homePrefix="/"
      />
      <main id="contenido" className="mx-auto w-full max-w-3xl flex-1 px-4 py-12 sm:px-6 sm:py-16">
        <p className="mb-3 text-xs font-bold uppercase tracking-[0.28em] text-[#f59e0b]">
          {t("eyebrow")}
        </p>
        <h1 className="barber-display text-5xl leading-none text-[#f8f3ea] sm:text-6xl">
          {title}
        </h1>
        <p className="mt-3 text-xs text-[#e7e1d6]/70">
          {t("updated", { date: updated })}
        </p>
        <div className="legal-prose mt-8">{children}</div>
        {/* [BC-I18N-01] Nota de revisión legal: contenido ES/EN pendiente de revisión jurídica profesional antes de publicar. */}
        <p className="mt-10 rounded-2xl border border-white/10 bg-[#171717] p-4 text-xs leading-relaxed text-[#e7e1d6]/65">
          {t("templateNotice")}
        </p>
      </main>
      <PublicFooter
        name={business.name}
        city={settings?.city}
        email={settings?.email}
        phone={settings?.phone}
      />
    </div>
  );
}
