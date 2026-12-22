import { prisma } from "../src/lib/prisma";

if (process.env.DEMO_CLEANUP !== "true") {
  throw new Error("Define DEMO_CLEANUP=true para eliminar los datos ficticios de demostración.");
}

const demoServiceSlugs = [
  "corte-de-cabello",
  "degradado-fade",
  "arreglo-de-barba",
  "corte-y-barba",
  "afeitado-clasico",
  "corte-infantil",
];
const demoStaffIds = ["demo-staff-1", "demo-staff-2", "demo-staff-3"];

async function main() {
  const result = await prisma.$transaction(async (tx) => {
    const bookings = await tx.booking.deleteMany({
      where: {
        OR: [
          { reference: { startsWith: "DEMO-BK-" } },
          { customerId: { startsWith: "demo-customer-" } },
        ],
      },
    });
    const absences = await tx.staffAbsence.deleteMany({
      where: { notes: "Vacaciones de demostración" },
    });
    const blocks = await tx.manualBlock.deleteMany({
      where: { reason: "Formación de demostración" },
    });
    const customers = await tx.customer.deleteMany({
      where: { id: { startsWith: "demo-customer-" } },
    });
    const staff = await tx.staff.deleteMany({
      where: { id: { in: demoStaffIds }, bookings: { none: {} } },
    });
    const services = await tx.service.deleteMany({
      where: { slug: { in: demoServiceSlugs }, bookings: { none: {} } },
    });
    return {
      bookings: bookings.count,
      customers: customers.count,
      staff: staff.count,
      services: services.count,
      absences: absences.count,
      blocks: blocks.count,
    };
  });

  console.info("Datos de demostración eliminados:", result);
  if (result.staff < demoStaffIds.length || result.services < demoServiceSlugs.length) {
    console.info(
      "Se conservaron profesionales o servicios con reservas reales asociadas.",
    );
  }
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "No se pudo limpiar la demo.");
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
