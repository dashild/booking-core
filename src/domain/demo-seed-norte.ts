import { Temporal } from "@js-temporal/polyfill";
import type { Prisma } from "@prisma/client";

import { dateInTimeZone, localTimeToInstant } from "./availability";
import { DEMO_TIMEZONE } from "./demo-seed-common";

const demoServiceSlugs = [
  "corte-de-cabello",
  "degradado-fade",
  "arreglo-de-barba",
  "corte-y-barba",
  "afeitado-clasico",
  "corte-infantil",
] as const;

const demoStaffIds = ["demo-staff-1", "demo-staff-2", "demo-staff-3"] as const;

const settingsData = {
  templateSlug: "norte-barberia",
  name: "Norte Barbería",
  legalName: "Norte Barbería Demo S.L.",
  taxId: "B00000000",
  businessType: "barbershop",
  shortDescription:
    "Cortes de precisión y arreglo de barba en una barbería ficticia de demostración. Reserva online sin esperas.",
  longDescription:
    "Norte Barbería es un taller de barbería urbana de demostración donde el corte clásico se encuentra con las técnicas de hoy. Todos los datos de contacto, ubicación y redes son ficticios y no corresponden a un negocio real.",
  phone: "",
  whatsapp: "",
  email: "hola@nortebarberia.test",
  address: "Calle de la Demostración 0",
  postalCode: "00000",
  city: "Ciudad Demo",
  province: "Provincia Demo",
  country: "ES",
  social: {},
  timezone: DEMO_TIMEZONE,
  locale: "es-ES",
  currency: "EUR",
  onlineBooking: true,
  allowGuests: true,
  publicRegistration: true,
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
  confirmationMessage:
    "¡Hecho! Tu cita queda registrada en Norte Barbería (demo). Te esperamos en la dirección ficticia de la demo.",
  labels: {
    staffPlural: "Barberos",
    staffSingular: "Barbero",
    booking: "Cita",
    customer: "Cliente",
    service: "Servicio",
  },
} as const;

export async function seedNorteBarberiaData(
  tx: Prisma.TransactionClient,
): Promise<void> {
  const timezone = DEMO_TIMEZONE;
  const now = new Date();
  const today = Temporal.PlainDate.from(dateInTimeZone(now, timezone));

  await tx.businessSettings.upsert({
    where: { id: 1 },
    update: settingsData,
    create: { id: 1, ...settingsData },
  });

  await tx.businessHour.deleteMany();
  await tx.businessHour.createMany({
    data: [2, 3, 4, 5]
      .flatMap((dayOfWeek) => [
        { dayOfWeek, opensMinute: 10 * 60, closesMinute: 14 * 60 },
        { dayOfWeek, opensMinute: 16 * 60 + 30, closesMinute: 20 * 60 + 30 },
      ])
      .concat([{ dayOfWeek: 6, opensMinute: 10 * 60, closesMinute: 14 * 60 }]),
  });

  const serviceData = [
    {
      name: "Corte clásico",
      slug: "corte-de-cabello",
      durationMinutes: 30,
      priceCents: 1800,
      description:
        "Tijera y máquina, lavado y peinado final. Un clásico que siempre funciona.",
      displayOrder: 1,
      color: "#D97706",
    },
    {
      name: "Degradado / Fade",
      slug: "degradado-fade",
      durationMinutes: 35,
      priceCents: 2000,
      description:
        "Degradado limpio y progresivo, con línea y acabado a navaja.",
      displayOrder: 2,
      color: "#B45309",
    },
    {
      name: "Arreglo de barba",
      slug: "arreglo-de-barba",
      durationMinutes: 20,
      priceCents: 1200,
      description:
        "Perfilado, recorte y aceite para una barba con forma.",
      displayOrder: 3,
      color: "#0F766E",
    },
    {
      name: "Corte + barba",
      slug: "corte-y-barba",
      durationMinutes: 50,
      priceCents: 2800,
      description:
        "Corte completo y arreglo de barba. El pack con más carácter.",
      displayOrder: 4,
      color: "#9A3412",
    },
    {
      name: "Afeitado a navaja",
      slug: "afeitado-clasico",
      durationMinutes: 30,
      priceCents: 1800,
      description:
        "Toalla caliente, espuma y navaja para un afeitado tradicional.",
      displayOrder: 5,
      color: "#0369A1",
    },
    {
      name: "Corte infantil",
      slug: "corte-infantil",
      durationMinutes: 25,
      priceCents: 1200,
      description:
        "Corte cómodo y rápido para los más peques de la casa.",
      displayOrder: 6,
      color: "#4D7C0F",
    },
  ] as const;

  const services = new Map<
    string,
    { id: string; durationMinutes: number; priceCents: number; bufferMinutes: number }
  >();
  for (const service of serviceData) {
    const saved = await tx.service.upsert({
      where: { slug: service.slug },
      update: {
        name: service.name,
        description: service.description,
        durationMinutes: service.durationMinutes,
        priceCents: service.priceCents,
        bufferMinutes: 0,
        color: service.color,
        displayOrder: service.displayOrder,
        active: true,
      },
      create: {
        name: service.name,
        slug: service.slug,
        description: service.description,
        durationMinutes: service.durationMinutes,
        priceCents: service.priceCents,
        bufferMinutes: 0,
        color: service.color,
        displayOrder: service.displayOrder,
        active: true,
      },
    });
    services.set(service.slug, saved);
  }

  const staffData = [
    {
      id: "demo-staff-1",
      firstName: "Álvaro",
      lastName: "Ruiz",
      specialty: "Barbero senior · fades y barba",
      bio: "12 años cortando en Madrid. Precisión milimétrica y conversación justa.",
      color: "#D97706",
      phone: null,
      email: "alvaro@nortebarberia.test",
      slugs: [...demoServiceSlugs],
    },
    {
      id: "demo-staff-2",
      firstName: "Nerea",
      lastName: "Campos",
      specialty: "Barbera · cortes texturizados",
      bio: "Especialista en tijera, rizos y cortes con movimiento. Te escucha antes de cortar.",
      color: "#0F766E",
      phone: null,
      email: "nerea@nortebarberia.test",
      slugs: ["corte-de-cabello", "degradado-fade", "arreglo-de-barba", "corte-y-barba"],
    },
    {
      id: "demo-staff-3",
      firstName: "Iván",
      lastName: "Soto",
      specialty: "Afeitado clásico y barba",
      bio: "Navaja, toalla caliente y paciencia. El ritual de siempre, bien hecho.",
      color: "#9A3412",
      phone: null,
      email: "ivan@nortebarberia.test",
      slugs: ["corte-de-cabello", "arreglo-de-barba", "corte-y-barba", "afeitado-clasico"],
    },
  ];
  for (const [index, member] of staffData.entries()) {
    const serviceIds = member.slugs.map((slug) => services.get(slug)!.id);
    const data = {
      firstName: member.firstName,
      lastName: member.lastName,
      specialty: member.specialty,
      bio: member.bio,
      color: member.color,
      phone: member.phone,
      email: member.email,
      photoUrl: null,
      displayOrder: index,
      active: true,
      publiclyBookable: true,
    };
    await tx.staff.upsert({
      where: { id: member.id },
      update: {
        ...data,
        services: { set: serviceIds.map((id) => ({ id })) },
      },
      create: {
        id: member.id,
        ...data,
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
    const phone = `+34${String(index + 1).padStart(9, "0")}`;
    const customer = await tx.customer.upsert({
      where: { id },
      update: {
        firstName,
        lastName,
        phone,
        email: index % 3 === 0 ? `cliente${index + 1}@nortebarberia.test` : null,
        internalNotes:
          index === 0 ? "Cliente ficticio de demostración." : undefined,
        active: true,
      },
      create: {
        id,
        firstName,
        lastName,
        phone,
        email: index % 3 === 0 ? `cliente${index + 1}@nortebarberia.test` : null,
        internalNotes: index === 0 ? "Cliente ficticio de demostración." : null,
        active: true,
      },
      select: { id: true, firstName: true, lastName: true },
    });
    customers.push(customer);
  }

  await tx.booking.deleteMany({ where: { reference: { startsWith: "DEMO-BK-" } } });
  await tx.staffAbsence.deleteMany({ where: { notes: "Vacaciones de demostración" } });
  await tx.manualBlock.deleteMany({ where: { reason: "Formación de demostración" } });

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
  await tx.staffAbsence.create({
    data: {
      staffId: "demo-staff-2",
      kind: "vacation",
      startsAt: localTimeToInstant(absenceStart.toString(), 0, timezone),
      endsAt: localTimeToInstant(absenceStart.add({ days: 2 }).toString(), 0, timezone),
      notes: "Vacaciones de demostración",
    },
  });
  await tx.manualBlock.create({
    data: {
      staffId: "demo-staff-1",
      startsAt: localTimeToInstant(
        futureDays[3] ?? today.add({ days: 4 }).toString(),
        17 * 60,
        timezone,
      ),
      endsAt: localTimeToInstant(
        futureDays[3] ?? today.add({ days: 4 }).toString(),
        18 * 60,
        timezone,
      ),
      reason: "Formación de demostración",
    },
  });

  const staffServices: Record<number, readonly string[]> = {
    0: demoServiceSlugs,
    1: ["corte-de-cabello", "degradado-fade", "arreglo-de-barba", "corte-y-barba"],
    2: ["corte-de-cabello", "arreglo-de-barba", "corte-y-barba", "afeitado-clasico"],
  };
  const weekdaySlotPlans = [
    [10 * 60, 12 * 60 + 15, 17 * 60 + 30],
    [10 * 60 + 30, 12 * 60, 18 * 60],
    [11 * 60, 13 * 60, 18 * 60 + 30],
    [10 * 60 + 15, 12 * 60 + 45, 19 * 60],
    [10 * 60 + 45, 13 * 60, 17 * 60 + 45],
  ];
  const saturdaySlotPlans = [
    [10 * 60, 11 * 60, 12 * 60 + 30],
    [10 * 60 + 30, 11 * 60 + 30, 13 * 60],
    [11 * 60, 12 * 60, 13 * 60],
    [10 * 60 + 15, 11 * 60 + 15, 12 * 60 + 45],
    [10 * 60 + 45, 11 * 60 + 45, 13 * 60],
  ];
  const pastSlotPlans = [
    [10 * 60, 10 * 60 + 30],
    [11 * 60, 11 * 60 + 30],
    [12 * 60, 12 * 60 + 30],
    [17 * 60, 17 * 60 + 30],
  ];
  const saturdayPastPlans = [
    [10 * 60, 10 * 60 + 30],
    [11 * 60, 11 * 60 + 30],
    [12 * 60, 12 * 60 + 30],
  ];
  const futureTimesFor = (dayIndex: number, date: string): number[] => {
    const dayOfWeek = Temporal.PlainDate.from(date).dayOfWeek % 7;
    const plans = dayOfWeek === 6 ? saturdaySlotPlans : weekdaySlotPlans;
    return plans[dayIndex % plans.length];
  };
  const pastTimesFor = (dayIndex: number, date: string): number[] => {
    const dayOfWeek = Temporal.PlainDate.from(date).dayOfWeek % 7;
    const plans = dayOfWeek === 6 ? saturdayPastPlans : pastSlotPlans;
    return plans[dayIndex % plans.length];
  };
  const staffPool = [...demoStaffIds];
  let bookingNumber = 1;
  const createDemoBooking = async (options: {
    date: string;
    minuteOfDay: number;
    status: "pending" | "confirmed" | "in_progress" | "completed" | "cancelled" | "no_show";
    source: "manual" | "online" | "phone" | "whatsapp" | "walk_in";
    staffIndex: number;
    serviceSlug: string;
    customerIndex: number;
    notes?: string | null;
  }) => {
    const service = services.get(options.serviceSlug)!;
    const startsAt = localTimeToInstant(
      options.date,
      options.minuteOfDay,
      timezone,
    );
    const endsAt = new Date(startsAt.getTime() + service.durationMinutes * 60_000);
    const occupiedUntil = new Date(
      endsAt.getTime() + service.bufferMinutes * 60_000,
    );
    await tx.booking.create({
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
        customerNotes: options.notes ?? null,
        cancellationReason:
          options.status === "cancelled"
            ? "Cancelada por el cliente (demostración)"
            : null,
        cancelledAt:
          options.status === "cancelled"
            ? new Date(startsAt.getTime() - 86_400_000)
            : null,
        events: {
          create: {
            type: "created",
            actor: "system",
            toStartsAt: startsAt,
            reason: "Reserva de demostración",
            createdAt: new Date(startsAt.getTime() - 2 * 86_400_000),
          },
        },
      },
    });
  };

  for (const [dayIndex, day] of pastDays.entries()) {
    const times = pastTimesFor(dayIndex, day);
    for (let slot = 0; slot < 2; slot += 1) {
      const status =
        slot === 0
          ? "completed"
          : dayIndex === 2
            ? "cancelled"
            : dayIndex === 3
              ? "no_show"
              : "completed";
      const staffIndex = (dayIndex + slot) % 3;
      const servicesForStaff = staffServices[staffIndex];
      await createDemoBooking({
        date: day,
        minuteOfDay: times[slot] ?? times[0] + slot * 30,
        status,
        source: slot === 0 ? "online" : dayIndex % 2 === 0 ? "phone" : "whatsapp",
        staffIndex,
        serviceSlug:
          servicesForStaff[(dayIndex + slot) % servicesForStaff.length],
        customerIndex: (dayIndex * 2 + slot) % customers.length,
        notes:
          slot === 0 && dayIndex === 0
            ? "Cliente ficticio: degradado bajo y barba corta."
            : null,
      });
    }
  }
  for (const [dayIndex, day] of futureDays.entries()) {
    const times = futureTimesFor(dayIndex, day);
    for (let slot = 0; slot < 3; slot += 1) {
      const status =
        slot === 0
          ? "confirmed"
          : slot === 1
            ? "pending"
            : dayIndex === 0
              ? "in_progress"
              : dayIndex % 2 === 0
                ? "confirmed"
                : "pending";
      const staffIndex = (dayIndex + slot) % 3;
      const servicesForStaff = staffServices[staffIndex];
      await createDemoBooking({
        date: day,
        minuteOfDay: times[slot] ?? times[0] + slot * 45,
        status,
        source:
          slot === 0
            ? "online"
            : slot === 1
              ? dayIndex % 2 === 0
                ? "whatsapp"
                : "phone"
              : dayIndex % 2 === 0
                ? "walk_in"
                : "manual",
        staffIndex,
        serviceSlug:
          servicesForStaff[(dayIndex * 2 + slot) % servicesForStaff.length],
        customerIndex: (dayIndex * 3 + slot + 5) % customers.length,
        notes:
          dayIndex === 0 && slot === 0
            ? "Cliente ficticio: primera visita, corte + barba."
            : null,
      });
    }
  }
}
