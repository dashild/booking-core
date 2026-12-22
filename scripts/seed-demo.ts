import { Temporal } from "@js-temporal/polyfill";

import { dateInTimeZone, localTimeToInstant } from "../src/domain/availability";
import { prisma } from "../src/lib/prisma";

if (process.env.DEMO_SEED !== "true") {
  throw new Error("Define DEMO_SEED=true para cargar los datos ficticios de demostración.");
}

const timezone = "Europe/Madrid";
const now = new Date();
const today = Temporal.PlainDate.from(dateInTimeZone(now, timezone));

async function main() {
  await prisma.businessSettings.upsert({
    where: { id: 1 },
    update: {},
    create: {
      id: 1,
      name: "Barbería Demo",
      legalName: "Barbería Demo S.L.",
      taxId: "B00000000",
      businessType: "barbershop",
      shortDescription: "Cortes, arreglo de barba y cuidado personal con cita previa.",
      longDescription:
        "Barbería ficticia de demostración de Booking Core. Reserva tu cita online y elige profesional, día y hora.",
      phone: "+34910000001",
      whatsapp: "+34910000001",
      email: "hola@example.test",
      address: "Calle Ejemplo 12",
      postalCode: "28001",
      city: "Madrid",
      province: "Madrid",
      country: "ES",
      social: {
        instagram: "https://www.instagram.com/barberiademo",
        tiktok: "https://www.tiktok.com/@barberiademo",
      },
      timezone,
      locale: "es-ES",
      currency: "EUR",
      onlineBooking: true,
      allowGuests: true,
      publicRegistration: false,
      autoConfirm: false,
      allowStaffSelection: true,
      allowStaffAssignment: true,
      allowCancellation: true,
      allowRescheduling: true,
      cancellationMinutes: 1440,
      reschedulingMinutes: 1440,
      slotMinutes: 15,
      minLeadMinutes: 60,
      maxLeadDays: 30,
      gapMinutes: 0,
      confirmationMessage: "¡Gracias! Tu cita ha quedado registrada en Barbería Demo.",
      labels: {
        staffPlural: "Barberos",
        staffSingular: "Barbero",
        booking: "Cita",
        customer: "Cliente",
        service: "Servicio",
      },
    },
  });

  await prisma.businessHour.deleteMany();
  await prisma.businessHour.createMany({
    data: [2, 3, 4, 5].flatMap((dayOfWeek) => [
      { dayOfWeek, opensMinute: 9 * 60 + 30, closesMinute: 13 * 60 + 30 },
      { dayOfWeek, opensMinute: 16 * 60, closesMinute: 20 * 60 },
    ]).concat([{ dayOfWeek: 6, opensMinute: 10 * 60, closesMinute: 14 * 60 }]),
  });

  const serviceData = [
    ["Corte de cabello", "corte-de-cabello", 30, 1200, "Corte personalizado con lavado y peinado.", 1, "#2563EB"],
    ["Arreglo de barba", "arreglo-de-barba", 15, 700, "Perfilado y cuidado de la barba.", 2, "#16A34A"],
    ["Corte y barba", "corte-y-barba", 45, 1700, "Servicio completo de corte y arreglo de barba.", 3, "#9333EA"],
    ["Corte infantil", "corte-infantil", 25, 1000, "Corte cómodo y rápido para los más pequeños.", 4, "#EA580C"],
    ["Afeitado clásico", "afeitado-clasico", 20, 900, "Afeitado tradicional con toalla caliente.", 5, "#0891B2"],
  ] as const;
  const services = new Map<string, { id: string; durationMinutes: number; priceCents: number; bufferMinutes: number }>();
  for (const [name, slug, durationMinutes, priceCents, description, displayOrder, color] of serviceData) {
    const service = await prisma.service.upsert({
      where: { slug },
      update: {},
      create: {
        name,
        slug,
        description,
        durationMinutes,
        priceCents,
        bufferMinutes: 0,
        color,
        displayOrder,
        active: true,
      },
    });
    services.set(slug, service);
  }

  const staffData = [
    { id: "demo-staff-1", firstName: "Diego", lastName: "Martín", specialty: "Barbero senior", color: "#2563EB", phone: "+34600000001", email: "diego@example.test", slugs: ["corte-de-cabello", "arreglo-de-barba", "corte-y-barba", "corte-infantil", "afeitado-clasico"] },
    { id: "demo-staff-2", firstName: "Marcos", lastName: "Ruiz", specialty: "Barbero y afeitado clásico", color: "#16A34A", phone: "+34600000002", email: "marcos@example.test", slugs: ["corte-de-cabello", "arreglo-de-barba", "afeitado-clasico"] },
    { id: "demo-staff-3", firstName: "Lucía", lastName: "Sanz", specialty: "Especialista en corte infantil", color: "#9333EA", phone: "+34600000003", email: "lucia@example.test", slugs: ["corte-de-cabello", "corte-infantil", "corte-y-barba"] },
  ];
  for (const [index, member] of staffData.entries()) {
    const serviceIds = member.slugs.map((slug) => services.get(slug)!.id);
    await prisma.staff.upsert({
      where: { id: member.id },
      update: {},
      create: {
        id: member.id,
        firstName: member.firstName,
        lastName: member.lastName,
        specialty: member.specialty,
        bio: `Profesional ficticio de demostración.`,
        color: member.color,
        phone: member.phone,
        email: member.email,
        displayOrder: index,
        active: true,
        publiclyBookable: true,
        services: { connect: serviceIds.map((id) => ({ id })) },
      },
    });
  }

  const customerNames = [
    ["Ana", "García"], ["Luis", "Fernández"], ["María", "López"], ["Carlos", "Sánchez"], ["Elena", "Pérez"],
    ["Javier", "Gómez"], ["Sofía", "Martín"], ["Pablo", "Jiménez"], ["Laura", "Ruiz"], ["Sergio", "Hernández"],
    ["Marta", "Díaz"], ["Andrés", "Moreno"], ["Carmen", "Muñoz"], ["Raúl", "Álvarez"], ["Irene", "Romero"],
    ["Óscar", "Alonso"], ["Patricia", "Gutiérrez"], ["Hugo", "Navarro"], ["Silvia", "Torres"], ["Víctor", "Domínguez"],
  ];
  const customers: Array<{ id: string; firstName: string; lastName: string }> = [];
  for (const [index, [firstName, lastName]] of customerNames.entries()) {
    const id = `demo-customer-${index + 1}`;
    const phone = `+346001${String(index + 1).padStart(5, "0")}`;
    const customer = await prisma.customer.upsert({
      where: { id },
      update: {},
      create: {
        id,
        firstName,
        lastName,
        phone,
        email: index % 3 === 0 ? `cliente${index + 1}@example.test` : null,
        internalNotes: index === 0 ? "Cliente ficticio de demostración." : null,
        active: true,
      },
      select: { id: true, firstName: true, lastName: true },
    });
    customers.push(customer);
  }

  await prisma.booking.deleteMany({ where: { reference: { startsWith: "DEMO-BK-" } } });
  await prisma.staffAbsence.deleteMany({ where: { notes: "Vacaciones de demostración" } });
  await prisma.manualBlock.deleteMany({ where: { reason: "Formación de demostración" } });

  const openDays = new Set([2, 3, 4, 5, 6]);
  async function nextOffsetDate(startOffset: number, step: number, count: number) {
    const result: string[] = [];
    let offset = startOffset;
    while (result.length < count && Math.abs(offset) < 60) {
      const date = today.add({ days: offset });
      if (openDays.has(date.dayOfWeek % 7)) result.push(date.toString());
      offset += step;
    }
    return result;
  }
  const futureDays = await nextOffsetDate(2, 1, 5);
  const pastDays = await nextOffsetDate(-2, -1, 4);
  const absenceStart = today.add({ days: 10 });
  await prisma.staffAbsence.create({
    data: {
      staffId: "demo-staff-3",
      kind: "vacation",
      startsAt: localTimeToInstant(absenceStart.toString(), 0, timezone),
      endsAt: localTimeToInstant(absenceStart.add({ days: 2 }).toString(), 0, timezone),
      notes: "Vacaciones de demostración",
    },
  });
  await prisma.manualBlock.create({
    data: {
      staffId: "demo-staff-2",
      startsAt: localTimeToInstant(futureDays[3] ?? today.add({ days: 4 }).toString(), 17 * 60, timezone),
      endsAt: localTimeToInstant(futureDays[3] ?? today.add({ days: 4 }).toString(), 18 * 60, timezone),
      reason: "Formación de demostración",
    },
  });

  const servicePool = ["corte-de-cabello", "arreglo-de-barba", "corte-y-barba", "corte-infantil", "afeitado-clasico"];
  const staffPool = ["demo-staff-1", "demo-staff-2", "demo-staff-3"];
  let bookingNumber = 1;
  const createDemoBooking = async (options: {
    date: string;
    hour: number;
    minute: number;
    status: "pending" | "confirmed" | "completed" | "cancelled" | "no_show";
    source: "manual" | "online" | "phone" | "whatsapp" | "walk_in";
    staffIndex: number;
    serviceSlug: string;
    customerIndex: number;
  }) => {
    const service = services.get(options.serviceSlug)!;
    const startsAt = localTimeToInstant(options.date, options.hour * 60 + options.minute, timezone);
    const endsAt = new Date(startsAt.getTime() + service.durationMinutes * 60_000);
    const occupiedUntil = new Date(endsAt.getTime() + service.bufferMinutes * 60_000);
    await prisma.booking.create({
      data: {
        reference: `DEMO-BK-${String(bookingNumber++).padStart(3, "0")}`,
        customerId: customers[options.customerIndex].id,
        staffId: staffPool[options.staffIndex],
        serviceId: service.id,
        startsAt,
        endsAt,
        occupiedUntil,
        durationMinutes: service.durationMinutes,
        priceCents: service.priceCents,
        bufferMinutes: service.bufferMinutes,
        status: options.status,
        source: options.source,
        customerNotes: options.customerIndex % 4 === 0 ? "Nota ficticia del cliente." : null,
        cancellationReason: options.status === "cancelled" ? "Cancelada por el cliente (demostración)" : null,
        cancelledAt: options.status === "cancelled" ? new Date(startsAt.getTime() - 86_400_000) : null,
      },
    });
  };

  for (const [dayIndex, day] of pastDays.entries()) {
    for (let slot = 0; slot < 2; slot += 1) {
      const status = slot === 0 ? "completed" : dayIndex === 1 ? "cancelled" : "no_show";
      await createDemoBooking({
        date: day,
        hour: 17,
        minute: slot * 30,
        status,
        source: slot === 0 ? "online" : "phone",
        staffIndex: (dayIndex + slot) % 3,
        serviceSlug: servicePool[(dayIndex + slot) % servicePool.length],
        customerIndex: (dayIndex * 2 + slot) % customers.length,
      });
    }
  }
  for (const [dayIndex, day] of futureDays.entries()) {
    for (let slot = 0; slot < 2; slot += 1) {
      const status = (dayIndex + slot) % 2 === 0 ? "confirmed" : "pending";
      await createDemoBooking({
        date: day,
        hour: 11,
        minute: slot * 30,
        status,
        source: slot === 0 ? "online" : dayIndex % 2 === 0 ? "whatsapp" : "phone",
        staffIndex: (dayIndex + slot) % 3,
        serviceSlug: servicePool[(dayIndex * 2 + slot) % servicePool.length],
        customerIndex: (dayIndex * 3 + slot + 5) % customers.length,
      });
    }
  }
  console.info("Datos de demostración cargados.");
}

main()
  .catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : "No se pudieron cargar los datos.");
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
