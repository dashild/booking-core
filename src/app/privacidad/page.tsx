import type { Metadata } from "next";

import { LegalPage, describeBusiness } from "../../components/public/legal-page";
import { prisma } from "../../lib/prisma";

export const metadata: Metadata = {
  title: "Política de privacidad",
  description: "Información sobre el tratamiento de datos personales.",
};

export const dynamic = "force-dynamic";

export default async function PrivacyPage() {
  const settings = await prisma.businessSettings.findUnique({ where: { id: 1 } });
  const business = describeBusiness(settings);

  return (
    <LegalPage
      title="Política de privacidad"
      updated="22 de diciembre de 2026"
      settings={settings}
    >
      <h2>1. Responsable del tratamiento</h2>
      <ul>
        <li><strong>Titular:</strong> {business.controller}</li>
        <li><strong>NIF/CIF:</strong> {business.taxId}</li>
        <li><strong>Domicilio:</strong> {business.address}</li>
        <li><strong>Correo electrónico:</strong> {business.email}</li>
        <li><strong>Teléfono:</strong> {business.phone}</li>
      </ul>

      <h2>2. Datos que tratamos</h2>
      <p>
        Tratamos los datos identificativos y de contacto que facilitas al
        reservar o contactar con el negocio: nombre, apellidos, teléfono,
        correo electrónico, notas de la cita y datos de la reserva (servicio,
        profesional, fecha, hora y estado). Si accedes a un área privada,
        podemos tratar además tus credenciales de acceso y el historial de
        citas.
      </p>
      <p>
        También podemos registrar datos técnicos básicos derivados de la
        navegación y seguridad (dirección IP, fecha y hora de la petición)
        para prevenir abusos y mantener el servicio.
      </p>

      <h2>3. Finalidades y bases jurídicas</h2>
      <ul>
        <li>
          <strong>Gestionar tu reserva y tu relación con el negocio:</strong>{" "}
          ejecución del contrato o aplicación de medidas precontractuales.
        </li>
        <li>
          <strong>Enviarte confirmaciones, cambios o recordatorios de tu cita:</strong>{" "}
          ejecución de la reserva y, cuando corresponda, tu consentimiento.
        </li>
        <li>
          <strong>Atender consultas y solicitudes de derechos:</strong>{" "}
          cumplimiento de obligaciones legales e interés legítimo.
        </li>
        <li>
          <strong>Prevenir el fraude y garantizar la seguridad del sitio:</strong>{" "}
          interés legítimo del responsable.
        </li>
      </ul>

      <h2>4. Conservación</h2>
      <p>
        Conservaremos los datos mientras se mantenga la relación con el negocio
        y durante los plazos necesarios para cumplir obligaciones legales,
        fiscales o de responsabilidad. Cuando dejen de ser necesarios, se
        suprimirán o anonimizarán de forma segura.
      </p>

      <h2>5. Destinatarios y encargados</h2>
      <p>
        Para prestar el servicio utilizamos proveedores tecnológicos que actúan
        como encargados del tratamiento: alojamiento web y funciones (Netlify),
        base de datos gestionada (Neon) y envío de correo transaccional
        (Resend). No vendemos tus datos ni los cedemos a terceros con fines
        publicitarios. Podrán comunicarse datos cuando exista obligación legal.
      </p>
      <p>
        Algunos proveedores pueden tratar datos fuera del Espacio Económico
        Europeo con las garantías contractuales adecuadas.
      </p>

      <h2>6. Tus derechos</h2>
      <p>
        Puedes solicitar el acceso, la rectificación, la supresión, la
        limitación, la portabilidad o la oposición al tratamiento, así como
        retirar tu consentimiento cuando el tratamiento se base en él,
        escribiendo a <a href={`mailto:${business.email}`}>{business.email}</a>.
        Debes indicar el derecho que ejercitas y acompañar un medio que permita
        identificarte.
      </p>
      <p>
        Si consideras que no hemos atendido correctamente tu solicitud, puedes
        presentar una reclamación ante la Agencia Española de Protección de
        Datos (www.aepd.es) o la autoridad de control que corresponda.
      </p>

      <h2>7. Seguridad y cambios</h2>
      <p>
        Aplicamos medidas técnicas y organizativas razonables para proteger la
        información frente a accesos no autorizados, pérdida o alteración.
        Podemos actualizar esta política para reflejar cambios en el servicio o
        en la normativa; publicaremos la versión vigente en esta página.
      </p>
    </LegalPage>
  );
}
