import type { Metadata } from "next";
import { ThemeScript } from "@dashild/admin";

import "calendarkit-pro/styles.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Booking Core",
  description: "Gestión profesional de citas y reservas.",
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
