import type { Metadata } from "next";
import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";

import { LegalPage } from "../../components/public/legal-page";
import { prisma } from "../../lib/prisma";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("public.legal.pages.cookies");
  return {
    title: t("metaTitle"),
    description: t("description"),
  };
}

export const dynamic = "force-dynamic";

export default async function CookiesPage() {
  const settings = await prisma.businessSettings.findUnique({ where: { id: 1 } });
  const t = await getTranslations("public.legal.pages.cookies");
  const strong = (chunks: ReactNode) => <strong>{chunks}</strong>;
  const code = (chunks: ReactNode) => <code>{chunks}</code>;

  return (
    <LegalPage
      title={t("title")}
      updated={t("updated")}
      settings={settings}
    >
      <h2>{t("sections.what.heading")}</h2>
      <p>{t("sections.what.body")}</p>

      <h2>{t("sections.used.heading")}</h2>
      <p>{t("sections.used.intro")}</p>
      <ul>
        <li>{t.rich("sections.used.items.theme", { strong, code })}</li>
        <li>{t.rich("sections.used.items.session", { strong })}</li>
      </ul>
      <p>{t("sections.used.after")}</p>

      <h2>{t("sections.manage.heading")}</h2>
      <p>{t("sections.manage.body")}</p>

      <h2>{t("sections.changes.heading")}</h2>
      <p>{t("sections.changes.body")}</p>
    </LegalPage>
  );
}
