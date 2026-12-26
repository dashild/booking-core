import type { Metadata, Viewport } from "next";
import { NextIntlClientProvider } from "next-intl";
import { getLocale, getMessages, getTranslations } from "next-intl/server";
import { ThemeScript } from "@dashild/admin";

import { DemoBanner } from "../components/public/demo-banner";
import { assertDemoDatabaseIsolation, isDemoMode } from "../lib/demo";
import { siteUrl } from "../lib/site";
import "calendarkit-pro/styles.css";
import "./globals.css";
import "./panel-fonts.css";

export async function generateMetadata(): Promise<Metadata> {
  const t = await getTranslations("public.meta");
  const locale = await getLocale();
  const demo = isDemoMode();
  return {
    metadataBase: new URL(siteUrl("/")),
    title: {
      default: "Booking Core",
      template: "%s · Booking Core",
    },
    description: t("rootDescription"),
    applicationName: "Booking Core",
    manifest: "/manifest.webmanifest",
    appleWebApp: {
      capable: true,
      statusBarStyle: "black-translucent",
      title: "Norte Barbería",
    },
    formatDetection: { telephone: false },
    openGraph: {
      type: "website",
      locale: locale === "en" ? "en_US" : "es_ES",
      siteName: "Booking Core",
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

export const viewport: Viewport = {
  themeColor: "#0b0b0c",
  colorScheme: "light dark",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const demo = isDemoMode();
  if (demo) assertDemoDatabaseIsolation();
  const locale = await getLocale();
  const messages = await getMessages();
  return (
    <html lang={locale} data-scroll-behavior="smooth" suppressHydrationWarning>
      <head>
        <meta name="color-scheme" content="light dark" />
        {/* Keep the same default as panel.theme.defaultMode ("system"). */}
        <ThemeScript defaultMode="system" />
      </head>
      <body className={demo ? "pb-24 sm:pb-16" : undefined}>
        <NextIntlClientProvider locale={locale} messages={messages}>
          {demo ? <DemoBanner /> : null}
          {children}
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
