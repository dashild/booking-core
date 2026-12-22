import type { Metadata } from "next";

import { LegalPage } from "../../components/public/legal-page";
import { prisma } from "../../lib/prisma";

export const metadata: Metadata = {
  title: "Política de cookies",
  description: "Uso de cookies y almacenamiento local en este sitio web.",
};

export const dynamic = "force-dynamic";

export default async function CookiesPage() {
  const settings = await prisma.businessSettings.findUnique({ where: { id: 1 } });

  return (
    <LegalPage
      title="Política de cookies"
      updated="22 de diciembre de 2026"
      settings={settings}
    >
      <h2>1. Qué son las cookies</h2>
      <p>
        Las cookies y tecnologías similares son archivos o registros que se
        almacenan en tu navegador cuando visitas un sitio web. Pueden servir
        para hacer funcionar la página, recordar preferencias o medir el uso.
      </p>

      <h2>2. Cookies que utiliza este sitio</h2>
      <p>
        Actualmente este sitio utiliza únicamente cookies técnicas o de
        preferencias necesarias para su funcionamiento:
      </p>
      <ul>
        <li>
          <strong>Preferencia de tema del panel:</strong> la cookie{" "}
          <code>dashild_theme</code> guarda la elección de modo claro, oscuro o
          sistema del panel de administración durante un máximo de un año.
        </li>
        <li>
          <strong>Sesión de autenticación:</strong> las cookies de sesión de
          Better Auth permiten mantener la sesión iniciada del personal y del
          panel. Sin ellas no es posible autenticarse.
        </li>
      </ul>
      <p>
        No utilizamos actualmente cookies publicitarias, de perfilado ni
        herramientas de analítica de terceros. Si en el futuro se añaden,
        actualizaremos esta política y solicitaremos el consentimiento cuando
        sea legalmente necesario.
      </p>

      <h2>3. Cómo gestionar o eliminar cookies</h2>
      <p>
        Puedes bloquear, eliminar o restringir cookies desde la configuración
        de tu navegador. Ten en cuenta que bloquear las cookies técnicas puede
        impedir el inicio de sesión en el panel o el correcto funcionamiento de
        algunas funciones. Las cookies ya instaladas pueden borrarse desde el
        historial o la configuración de tu navegador.
      </p>

      <h2>4. Cambios en esta política</h2>
      <p>
        Podemos actualizar esta política si cambian las cookies utilizadas o la
        normativa aplicable. La fecha de actualización indica la versión vigente.
      </p>
    </LegalPage>
  );
}
