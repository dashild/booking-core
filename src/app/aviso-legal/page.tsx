import type { Metadata } from "next";

import { LegalPage } from "../../components/public/legal-page";
import { prisma } from "../../lib/prisma";

export const metadata: Metadata = {
  title: "Aviso legal",
  description: "Datos de identificación y condiciones de uso del sitio web.",
};

export const dynamic = "force-dynamic";

export default async function LegalNoticePage() {
  const settings = await prisma.businessSettings.findUnique({ where: { id: 1 } });

  return (
    <LegalPage
      title="Aviso legal"
      updated="22 de diciembre de 2026"
      settings={settings}
    >
      <h2>1. Datos de identificación</h2>
      <p>
        En cumplimiento del artículo 10 de la Ley 34/2002 de Servicios de la
        Sociedad de la Información y de Comercio Electrónico (LSSI-CE), se
        informa de que este sitio web es titularidad de{" "}
        {settings?.legalName?.trim() || settings?.name?.trim() || "Booking Core"}.
      </p>
      <ul>
        <li>
          <strong>Denominación:</strong>{" "}
          {settings?.legalName?.trim() || settings?.name?.trim() || "Booking Core"}
        </li>
        <li>
          <strong>NIF/CIF:</strong> {settings?.taxId?.trim() || "pendiente de configurar"}
        </li>
        <li>
          <strong>Domicilio:</strong>{" "}
          {[settings?.address, settings?.postalCode, settings?.city, settings?.province, settings?.country]
            .map((part) => part?.trim())
            .filter(Boolean)
            .join(", ") || "pendiente de configurar"}
        </li>
        <li>
          <strong>Correo electrónico:</strong>{" "}
          {settings?.email?.trim() || "pendiente de configurar"}
        </li>
        <li>
          <strong>Teléfono:</strong>{" "}
          {settings?.phone?.trim() || "pendiente de configurar"}
        </li>
      </ul>

      <h2>2. Objeto y uso del sitio</h2>
      <p>
        El sitio tiene carácter informativo y permite solicitar citas y
        gestionar la relación con el negocio. El acceso es gratuito, salvo los
        servicios que puedan contratarse presencialmente. La persona usuaria se
        compromete a usar la web de forma lícita, diligente y respetuosa con
        los derechos de terceros.
      </p>

      <h2>3. Propiedad intelectual e industrial</h2>
      <p>
        Los textos, diseños, logotipos, imágenes, código y demás contenidos
        están protegidos por derechos de propiedad intelectual o industrial.
        Queda prohibida su reproducción, distribución o transformación sin
        autorización, salvo el uso personal y las excepciones legales.
        Las fotografías de demostración proceden de Unsplash y las tipografías
        Bebas Neue y Manrope se distribuyen bajo licencia OFL.
      </p>

      <h2>4. Exclusión de responsabilidad</h2>
      <p>
        El titular no garantiza la disponibilidad ininterrumpida del sitio ni la
        ausencia de errores, aunque aplicará medidas razonables para
        solucionarlos. Tampoco se responsabiliza del contenido de enlaces
        externos ni del uso que las personas usuarias hagan de la información
        publicada.
      </p>

      <h2>5. Legislación aplicable</h2>
      <p>
        Este aviso legal se rige por la legislación española. Para cualquier
        controversia derivada del uso del sitio, las partes se someterán a los
        juzgados y tribunales competentes según la normativa de consumo y
        jurisdicción aplicable.
      </p>
    </LegalPage>
  );
}
