import type { Metadata } from "next";

import { PublicFooter } from "../../components/public/public-footer";
import { PublicHeader } from "../../components/public/public-header";
import { prisma } from "../../lib/prisma";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Área de cliente",
  robots: { index: false, follow: false },
};

export default async function CustomerAreaLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const settings = await prisma.businessSettings.findUnique({ where: { id: 1 } });
  const logo =
    settings?.logoUrl && /^https?:\/\//i.test(settings.logoUrl)
      ? settings.logoUrl
      : null;
  const name = settings?.name ?? "Booking Core";
  return (
    <div className="barber-page flex min-h-svh flex-col bg-[#0b0b0c] text-[#f4efe6]">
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
