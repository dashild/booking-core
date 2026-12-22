import type { Metadata } from "next";

import { LegalPage, describeBusiness } from "../../components/public/legal-page";
import { prisma } from "../../lib/prisma";

export const metadata: Metadata = {
  title: "Términos y condiciones",
  description: "Condiciones de uso y de reserva del negocio.",
};

export const dynamic = "force-dynamic";

function minutesLabel(minutes: number): string {
  if (minutes <= 0) return "sin antelación mínima";
  if (minutes % 1440 === 0) {
    const days = minutes / 1440;
    return `${days} ${days === 1 ? "día" : "días"}`;
  }
  if (minutes % 60 === 0) {
    const hours = minutes / 60;
    return `${hours} ${hours === 1 ? "hora" : "horas"}`;
  }
  return `${minutes} minutos`;
}

export default async function TermsPage() {
  const settings = await prisma.businessSettings.findUnique({ where: { id: 1 } });
  const business = describeBusiness(settings);
  const allowCancellation = settings?.allowCancellation ?? false;
  const allowRescheduling = settings?.allowRescheduling ?? false;
  const cancellationMinutes = settings?.cancellationMinutes ?? 1440;
  const reschedulingMinutes = settings?.reschedulingMinutes ?? 1440;

  return (
    <LegalPage
      title="Términos y condiciones"
      updated="22 de diciembre de 2026"
      settings={settings}
    >
      <h2>1. Titular del servicio</h2>
      <p>
        Este sitio web y el servicio de reservas pertenecen a {business.controller},
        con NIF/CIF {business.taxId} y domicilio en {business.address}. Puedes
        contactar en <a href={`mailto:${business.email}`}>{business.email}</a> o
        en el teléfono {business.phone}.
      </p>

      <h2>2. Objeto</h2>
      <p>
        La web permite consultar servicios, precios y disponibilidad, así como
        solicitar citas con el negocio. Al utilizar el formulario de reserva
        aceptas estas condiciones y confirmas que los datos facilitados son
        ciertos y actuales.
      </p>

      <h2>3. Reservas y disponibilidad</h2>
      <p>
        La disponibilidad mostrada es orientativa hasta que la reserva se
        registra en el servidor. El negocio puede confirmar la cita, pedir
        aclaraciones o rechazarla motivadamente si no se dan las condiciones
        del servicio. La reserva queda confirmada cuando así se indica en la
        página de confirmación o mediante el correo electrónico correspondiente.
      </p>
      <p>
        Los precios se muestran en la moneda configurada por el negocio e
        incluyen los impuestos aplicables cuando así corresponda. Cualquier
        suplemento por servicio, producto o condición especial se informará
        antes de prestar el servicio.
      </p>

      <h2>4. Cambios y cancelaciones</h2>
      <p>
        Para cambiar o cancelar una cita, contacta con el negocio por los
        canales indicados. En el momento de la reserva, el negocio tiene
        configuradas estas condiciones:
      </p>
      <ul>
        <li>
          <strong>Cancelación:</strong>{" "}
          {allowCancellation
            ? `permitida con al menos ${minutesLabel(cancellationMinutes)} de antelación.`
            : "gestionada directamente con el negocio."}
        </li>
        <li>
          <strong>Reprogramación:</strong>{" "}
          {allowRescheduling
            ? `permitida con al menos ${minutesLabel(reschedulingMinutes)} de antelación, sujeta a disponibilidad.`
            : "gestionada directamente con el negocio."}
        </li>
      </ul>
      <p>
        Si no acudes a la cita o llegas tarde, el negocio podrá aplicar sus
        condiciones de no presentado o adaptar el servicio al tiempo restante.
      </p>

      <h2>5. Obligaciones de la persona usuaria</h2>
      <ul>
        <li>Facilitar información veraz y mantener actualizados los datos de contacto.</li>
        <li>No utilizar el formulario para reservas falsas, abusivas o automatizadas.</li>
        <li>Respetar al personal y las normas del establecimiento.</li>
        <li>No intentar acceder a áreas privadas o datos de otras personas.</li>
      </ul>

      <h2>6. Responsabilidad</h2>
      <p>
        El negocio adopta medidas razonables para mantener la web disponible y
        libre de errores, pero no garantiza la ausencia de interrupciones
        técnicas o de fuerza mayor. No será responsable de los daños derivados
        del uso indebido del sitio o de la falta de veracidad de los datos
        facilitados por la persona usuaria.
      </p>

      <h2>7. Propiedad intelectual y legislación</h2>
      <p>
        Los contenidos, marcas, textos, imágenes y diseño del sitio pertenecen
        a sus respectivos titulares y no pueden reutilizarse sin autorización,
        salvo los derechos legalmente previstos. Estas condiciones se rigen por
        la legislación española. Cualquier controversia se someterá a los
        juzgados y tribunales que correspondan según la normativa vigente.
      </p>
    </LegalPage>
  );
}
