import type { Metadata, Viewport } from "next";
import { ThemeScript } from "@dashild/admin";

import { siteUrl } from "../lib/site";
import "calendarkit-pro/styles.css";
import "./globals.css";
import "./panel-fonts.css";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl("/")),
  title: {
    default: "Booking Core",
    template: "%s · Booking Core",
  },
  description: "Gestión profesional de citas y reservas.",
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
    locale: "es_ES",
    siteName: "Booking Core",
  },
};

export const viewport: Viewport = {
  themeColor: "#0b0b0c",
  colorScheme: "light dark",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="es" data-scroll-behavior="smooth" suppressHydrationWarning>
      <head>
        <meta name="color-scheme" content="light dark" />
        {/* Keep the same default as panel.theme.defaultMode ("system"). */}
        <ThemeScript defaultMode="system" />
      </head>
      <body>{children}</body>
    </html>
  );
}
