import type { Metadata } from "next";
import type { ReactNode } from "react";
import { getTranslations } from "next-intl/server";

import { LegalPage } from "../../components/public/legal-page";
import { prisma } from "../../lib/prisma";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("public.legal.pages.credits");
  return {
    title: t("metaTitle"),
    description: t("description"),
  };
}

export const dynamic = "force-dynamic";

const photoKeys = [
  "hero",
  "barber",
  "beard",
  "cut",
  "fade",
  "shave",
  "chair",
  "tools",
] as const;

export default async function CreditsPage() {
  const settings = await prisma.businessSettings.findUnique({ where: { id: 1 } });
  const t = await getTranslations("public.legal.pages.credits");
  const strong = (chunks: ReactNode) => <strong>{chunks}</strong>;
  const code = (chunks: ReactNode) => <code>{chunks}</code>;
  const license = (chunks: ReactNode) => (
    <a href="https://openfontlicense.org" target="_blank" rel="noreferrer">
      {chunks}
    </a>
  );
  const unsplash = (chunks: ReactNode) => (
    <a href="https://unsplash.com/license" target="_blank" rel="noreferrer">
      {chunks}
    </a>
  );

  return (
    <LegalPage
      title={t("title")}
      updated={t("updated")}
      settings={settings}
    >
      <h2>{t("sections.fonts.heading")}</h2>
      <ul>
        <li>{t.rich("sections.fonts.items.bebas", { strong, license })}</li>
        <li>{t.rich("sections.fonts.items.manrope", { strong, license })}</li>
      </ul>
      <p>{t.rich("sections.fonts.panel", { strong, license })}</p>
      <p>{t.rich("sections.fonts.local", { code })}</p>

      <h2>{t("sections.photos.heading")}</h2>
      <p>{t.rich("sections.photos.intro", { unsplash })}</p>
      <ul>
        {photoKeys.map((photoKey) => (
          <li key={photoKey}>
            <code>public/images/barber/{t(`sections.photos.items.${photoKey}`)}</code>
          </li>
        ))}
      </ul>
      <p>{t.rich("sections.photos.outro", { code })}</p>

      <h2>{t("sections.software.heading")}</h2>
      <ul>
        <li>{t("sections.software.items.stack")}</li>
        <li>{t("sections.software.items.dashild")}</li>
        <li>{t("sections.software.items.calendarkit")}</li>
        <li>{t("sections.software.items.services")}</li>
      </ul>
      <p>{t("sections.software.closing")}</p>
    </LegalPage>
  );
}
