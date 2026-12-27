import type { Metadata, Viewport } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getMessages, getTranslations } from "next-intl/server";
import { ThemeScript } from "@dashild/admin";

import { DemoBanner } from "../components/public/demo-banner";
import { assertDemoDatabaseIsolation, isDemoMode } from "../lib/demo";
import { siteUrl } from "../lib/site";
import { getTemplateTranslations } from "../lib/template-copy";
import { templateThemeStyle } from "../lib/template";
import { getActiveTemplate } from "../templates/registry";
import "calendarkit-pro/styles.css";
import "./globals.css";
import "./panel-fonts.css";

async function readBusinessName(): Promise<string | null> {
  try {
    const { prisma } = await import("../lib/prisma");
    const settings = await prisma.businessSettings.findUnique({
      where: { id: 1 },
      select: { name: true },
    });
    const name = settings?.name?.trim();
    return name || null;
  } catch {
    return null;
  }
}

export async function generateMetadata(): Promise<Metadata> {
  const template = await getActiveTemplate();
  const [t, templateT, locale, businessName] = await Promise.all([
    getTranslations("public.meta"),
    getTemplateTranslations(template),
    getLocale(),
    readBusinessName(),
  ]);
  const demo = isDemoMode();
  const brand = businessName || templateT("meta.siteName");
  const description = templateT("meta.rootDescription") || t("rootDescription");
  return {
    metadataBase: new URL(siteUrl("/")),
    title: {
      default: brand,
      template: `%s · ${brand}`,
    },
    description,
    applicationName: brand,
    manifest: "/manifest.webmanifest",
    appleWebApp: {
      capable: true,
      statusBarStyle: "black-translucent",
      title: brand,
    },
    formatDetection: { telephone: false },
    openGraph: {
      type: "website",
      locale: locale === "en" ? "en_US" : "es_ES",
      siteName: brand,
      description,
    },
    ...(demo
      ? {
          robots: {
            index: false,
            follow: false,
            googleBot: { index: false, follow: false },
          },
        }
      : {}),
  };
}

export async function generateViewport(): Promise<Viewport> {
  const template = await getActiveTemplate();
  return {
    themeColor: template.theme.background,
    colorScheme: "light dark",
  };
}

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const demo = isDemoMode();
  if (demo) assertDemoDatabaseIsolation();
  const template = await getActiveTemplate();
  const locale = await getLocale();
  const messages = await getMessages();
  return (
    <html
      lang={locale}
      data-template={template.slug}
      data-layout={template.publicLayout}
      data-scroll-behavior="smooth"
      style={templateThemeStyle(template)}
      suppressHydrationWarning
    >
      <head>
        <meta name="color-scheme" content="light dark" />
        {/* Keep the same default as panel.theme.defaultMode ("system"). */}
        <ThemeScript defaultMode="system" />
      </head>
      <body className={demo ? "pb-24 sm:pb-16" : undefined}>
        <NextIntlClientProvider locale={locale} messages={messages}>
          {children}
          {demo ? <DemoBanner /> : null}
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
