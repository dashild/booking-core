import type { Metadata } from "next";
import { getTranslations } from "next-intl/server";

import { PublicFooter } from "../../components/public/public-footer";
import { PublicHeader } from "../../components/public/public-header";
import { safeImageUrl } from "../../lib/media-url";
import { prisma } from "../../lib/prisma";

export const dynamic = "force-dynamic";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("account.nav");
  return {
    title: t("areaLabel"),
    robots: { index: false, follow: false },
  };
}

export default async function CustomerAreaLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const settings = await prisma.businessSettings.findUnique({ where: { id: 1 } });
  const logo = safeImageUrl(settings?.logoUrl);
  const name = settings?.name ?? "Booking Core";
  return (
    <div className="tpl-page flex min-h-svh flex-col bg-[color:var(--tpl-background)] text-[color:var(--tpl-text)]">
      <PublicHeader
        name={name}
        logoUrl={logo}
        onlineBooking={settings?.onlineBooking ?? false}
        phone={settings?.phone}
        homePrefix="/"
      />
      <div className="flex flex-1 flex-col">{children}</div>
      <PublicFooter
        name={name}
        city={settings?.city}
        email={settings?.email}
        phone={settings?.phone}
      />
    </div>
  );
}
