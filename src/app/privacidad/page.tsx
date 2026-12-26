import type { Metadata } from "next";
import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";

import { LegalPage, describeBusiness } from "../../components/public/legal-page";
import { prisma } from "../../lib/prisma";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("public.legal.pages.privacy");
  return {
    title: t("metaTitle"),
    description: t("description"),
  };
}

export const dynamic = "force-dynamic";

export default async function PrivacyPage() {
  const settings = await prisma.businessSettings.findUnique({ where: { id: 1 } });
  const t = await getTranslations("public.legal.pages.privacy");
  const legal = await getTranslations("public.legal");
  const business = describeBusiness(settings, legal("business.pending"));
  const strong = (chunks: ReactNode) => <strong>{chunks}</strong>;
  const mailto = (chunks: ReactNode) => (
    <a href={`mailto:${business.email}`}>{chunks}</a>
  );

  return (
    <LegalPage
      title={t("title")}
      updated={t("updated")}
      settings={settings}
    >
      <h2>{t("sections.controller.heading")}</h2>
      <ul>
        <li>{t.rich("sections.controller.items.titular", { strong, controller: business.controller })}</li>
        <li>{t.rich("sections.controller.items.taxId", { strong, taxId: business.taxId })}</li>
        <li>{t.rich("sections.controller.items.address", { strong, address: business.address })}</li>
        <li>{t.rich("sections.controller.items.email", { strong, email: business.email })}</li>
        <li>{t.rich("sections.controller.items.phone", { strong, phone: business.phone })}</li>
      </ul>

      <h2>{t("sections.data.heading")}</h2>
      <p>{t("sections.data.p1")}</p>
      <p>{t("sections.data.p2")}</p>

      <h2>{t("sections.purposes.heading")}</h2>
      <ul>
        <li>{t.rich("sections.purposes.items.service", { strong })}</li>
        <li>{t.rich("sections.purposes.items.notifications", { strong })}</li>
        <li>{t.rich("sections.purposes.items.rights", { strong })}</li>
        <li>{t.rich("sections.purposes.items.security", { strong })}</li>
      </ul>

      <h2>{t("sections.retention.heading")}</h2>
      <p>{t("sections.retention.body")}</p>

      <h2>{t("sections.recipients.heading")}</h2>
      <p>{t("sections.recipients.p1")}</p>
      <p>{t("sections.recipients.p2")}</p>

      <h2>{t("sections.rights.heading")}</h2>
      <p>{t.rich("sections.rights.p1", { mailto, email: business.email })}</p>
      <p>{t("sections.rights.p2")}</p>

      <h2>{t("sections.security.heading")}</h2>
      <p>{t("sections.security.body")}</p>
    </LegalPage>
  );
}
