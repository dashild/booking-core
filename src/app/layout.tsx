import type { Metadata } from "next";
import "calendarkit-pro/styles.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Booking Core",
  description: "Gestión profesional de citas y reservas.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="es">
      <body>{children}</body>
    </html>
  );
}
