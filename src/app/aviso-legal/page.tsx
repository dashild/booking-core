import type { Metadata } from "next";
import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";

import { LegalPage } from "../../components/public/legal-page";
import { prisma } from "../../lib/prisma";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("public.legal.pages.legalNotice");
  return {
    title: t("metaTitle"),
    description: t("description"),
  };
}

export const dynamic = "force-dynamic";

export default async function LegalNoticePage() {
  const settings = await prisma.businessSettings.findUnique({ where: { id: 1 } });
  const t = await getTranslations("public.legal.pages.legalNotice");
  const legal = await getTranslations("public.legal");
  const pending = legal("business.pendingShort");
  const legalName =
    settings?.legalName?.trim() || settings?.name?.trim() || "Booking Core";
  const taxId = settings?.taxId?.trim() || pending;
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
      .join(", ") || pending;
  const email = settings?.email?.trim() || pending;
  const phone = settings?.phone?.trim() || pending;
  const strong = (chunks: ReactNode) => <strong>{chunks}</strong>;

  return (
    <LegalPage
      title={t("title")}
      updated={t("updated")}
      settings={settings}
    >
      <h2>{t("sections.identification.heading")}</h2>
      <p>{t("sections.identification.intro", { legalName })}</p>
      <ul>
        <li>{t.rich("sections.identification.items.name", { strong, legalName })}</li>
        <li>{t.rich("sections.identification.items.taxId", { strong, taxId })}</li>
        <li>{t.rich("sections.identification.items.address", { strong, address })}</li>
        <li>{t.rich("sections.identification.items.email", { strong, email })}</li>
        <li>{t.rich("sections.identification.items.phone", { strong, phone })}</li>
      </ul>

      <h2>{t("sections.object.heading")}</h2>
      <p>{t("sections.object.body")}</p>

      <h2>{t("sections.ip.heading")}</h2>
      <p>{t("sections.ip.body")}</p>

      <h2>{t("sections.liability.heading")}</h2>
      <p>{t("sections.liability.body")}</p>

      <h2>{t("sections.law.heading")}</h2>
      <p>{t("sections.law.body")}</p>
    </LegalPage>
  );
}
