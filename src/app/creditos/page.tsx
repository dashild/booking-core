import type { Metadata } from "next";

import { LegalPage } from "../../components/public/legal-page";
import { prisma } from "../../lib/prisma";

export const metadata: Metadata = {
  title: "Créditos y licencias",
  description: "Fuentes, fotografías y licencias utilizadas en la plantilla.",
};

export const dynamic = "force-dynamic";

const photos = [
  "hero-1600.webp / hero-800.webp (portada)",
  "barber-1000.webp (equipo y galería)",
  "beard-1000.webp (filosofía)",
  "cut-1000.webp (galería)",
  "fade-1000.webp (galería)",
  "shave-1000.webp (filosofía)",
  "chair-1000.webp (galería)",
  "tools-1000.webp (galería)",
];

export default async function CreditsPage() {
  const settings = await prisma.businessSettings.findUnique({ where: { id: 1 } });
  return (
    <LegalPage
      title="Créditos y licencias"
      updated="22 de diciembre de 2026"
      settings={settings}
    >
      <h2>Tipografías</h2>
      <ul>
        <li>
          <strong>Bebas Neue</strong> — diseñada por Ryoichi Tsunekawa, distribuida
          bajo la <a href="https://openfontlicense.org" target="_blank" rel="noreferrer">SIL Open Font License 1.1</a>.
        </li>
        <li>
          <strong>Manrope</strong> — diseñada por Mikhail Sharanda, distribuida
          bajo la <a href="https://openfontlicense.org" target="_blank" rel="noreferrer">SIL Open Font License 1.1</a>.
        </li>
      </ul>
      <p>
        <strong>Fuentes del panel</strong> — Inter, Roboto, Open Sans, Lato,
        Montserrat, Poppins, Raleway, Nunito, Oswald y Playfair Display, de
        Google Fonts, distribuidas bajo{" "}
        <a href="https://openfontlicense.org" target="_blank" rel="noreferrer">SIL Open Font License 1.1</a>.
      </p>
      <p>
        Las fuentes se incluyen como archivos locales <code>WOFF2</code> en{" "}
        <code>public/fonts/</code> para no depender de peticiones a terceros.
      </p>

      <h2>Fotografías</h2>
      <p>
        Las imágenes de demostración son fotografías de stock de{" "}
        <a href="https://unsplash.com/license" target="_blank" rel="noreferrer">
          Unsplash
        </a>{" "}
        y se usan como recurso visual de ejemplo. La licencia de Unsplash permite
        el uso comercial gratuito, sin atribución obligatoria. No representan al
        personal ni a clientes reales del negocio: sustitúyelas por fotos propias
        antes de publicar la web de un cliente.
      </p>
      <ul>
        {photos.map((photo) => (
          <li key={photo}>
            <code>public/images/barber/{photo}</code>
          </li>
        ))}
      </ul>
      <p>
        La imagen social <code>public/images/barber/og.jpg</code> está compuesta
        a partir de <code>hero-1600.webp</code> y el logotipo de la plantilla.
      </p>

      <h2>Software</h2>
      <ul>
        <li>Next.js, React y Prisma — licencias MIT / Apache 2.0 según su proyecto.</li>
        <li>Dashild — MIT.</li>
        <li>CalendarKit Pro — MIT.</li>
        <li>
          Better Auth — MIT. Resend, Netlify y Neon son servicios externos con
          sus propios planes y condiciones.
        </li>
      </ul>
      <p>
        El logotipo e iconos de la aplicación son originales de esta plantilla.
      </p>
    </LegalPage>
  );
}
