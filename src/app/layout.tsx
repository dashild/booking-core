import type { Metadata } from "next";
import "calendarkit-pro/styles.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Booking Core",
  description: "Gestión profesional de citas y reservas.",
};

const themeScript = `(function(){try{var m=document.cookie.match(/(?:^|; )dashild_theme=([^;]+)/);var t=m?decodeURIComponent(m[1]):"system";var d=t==="dark"||(t==="system"&&window.matchMedia("(prefers-color-scheme: dark)").matches);document.documentElement.classList.toggle("dark",d);document.documentElement.style.colorScheme=d?"dark":"light";}catch(e){}})();`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="es" data-scroll-behavior="smooth" suppressHydrationWarning>
      <head>
        <meta name="color-scheme" content="light dark" />
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>{children}</body>
    </html>
  );
}
