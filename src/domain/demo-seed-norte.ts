import { Temporal } from "@js-temporal/polyfill";
import type { BookingSource, Prisma } from "@prisma/client";

import { dateInTimeZone, localTimeToInstant } from "./availability";
import {
  applyBookingFoundationStatus,
  bookingStatusesFor,
} from "./booking-foundation";
import { buildBookingQuote } from "./booking-quote";
import type { BookingDisplayStatus } from "./booking-status-view";
import {
  upsertStaffService,
  upsertStaffServiceVariant,
} from "./catalog-admin";
import { syncPrimaryContacts } from "./customer-contacts";
import { DEMO_TIMEZONE } from "./demo-seed-common";
import {
  allocateResourcesForBookingItem,
  createResourceOnlyBookingInTx,
  releaseResourcesForBooking,
} from "./resources";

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

export interface SeedQuoteBookingInput {
  reference: string;
  customerId: string;
  staffId: string;
  startsAt: Date;
  status: BookingDisplayStatus;
  source: BookingSource;
  customerNotes?: string | null;
  internalNotes?: string | null;
  packId?: string | null;
  items?: ReadonlyArray<{
    serviceId: string;
    variantId?: string | null;
    quantity?: number;
  }>;
  seriesId?: string | null;
  occurrenceKey?: string | null;
  timezone: string;
  now: Date;
}

/**
 * Helper transaccional de seed para reservas con profesional.
 *
 * No llama al caso de uso público (`createBooking`/`confirmBookingQuote`)
 * porque el seed se ejecuta dentro de una única transacción (`tx`), necesita
 * referencias deterministas `DEMO-BK-*` para la limpieza acotada y debe
 * representar estados históricos (`completed`, `no_show`, `cancelled`) y
 * fechas pasadas que los flujos públicos rechazan. Sí reutiliza las piezas
 * canónicas de dominio: `buildBookingQuote` (líneas, precios, pack, variantes,
 * política y secuencia), `bookingStatusesFor` (pareja de estados válida),
 * `allocateResourcesForBookingItem`/`releaseResourcesForBooking` y
 * `applyBookingFoundationStatus` para el caso resource-only. Persiste
 * `Booking` + `BookingItem` + `BookingEnvelope` + `StaffAllocation` con
 * snapshots completos y sin columnas legacy.
 */
export async function createSeedQuoteBookingInTx(
  tx: Prisma.TransactionClient,
  input: SeedQuoteBookingInput,
): Promise<{ id: string }> {
  const quote = await buildBookingQuote(tx, {
    customerId: input.customerId,
    staffId: input.staffId,
    ...(input.packId
      ? { packId: input.packId }
      : {
          items: (input.items ?? []).map((item) => ({
            serviceId: item.serviceId,
            variantId: item.variantId ?? null,
            quantity: item.quantity ?? 1,
          })),
        }),
    startsAt: input.startsAt.toISOString(),
    source: input.source,
    customerNotes: input.customerNotes ?? null,
    internalNotes: input.internalNotes ?? null,
  });
  const statuses = bookingStatusesFor(input.status);
  const cancelled = input.status === "cancelled" || input.status === "expired";
  const startsAt = new Date(quote.startsAt);
  const eventCreatedAt = new Date(startsAt.getTime() - 2 * 86_400_000);
  const cancelledAt = cancelled
    ? new Date(startsAt.getTime() - 86_400_000)
    : null;
  const cancellationReason = cancelled
    ? "Cancelada por el cliente (demostración)"
    : null;

  const booking = await tx.booking.create({
    data: {
      reference: input.reference,
      customerId: input.customerId,
      priceCents: cancelled ? 0 : quote.priceCents,
      source: input.source,
      customerNotes: input.customerNotes ?? null,
      internalNotes: input.internalNotes ?? null,
      cancellationReason,
      cancelledAt,
      pendingExpiresAt:
        input.status === "pending"
          ? new Date(input.now.getTime() + 30 * 60_000)
          : null,
      commercialStatus: statuses.commercialStatus,
      fulfillmentStatus: statuses.fulfillmentStatus,
      currency: quote.currency,
      policySnapshot: quote.policy as unknown as Prisma.InputJsonValue,
      packId: quote.packId,
      seriesId: input.seriesId ?? null,
      occurrenceKey: input.occurrenceKey ?? null,
      quoteHash: quote.quoteHash,
      quoteVersion: quote.version,
      version: 1,
      createdAt: input.now,
      updatedAt: input.now,
    },
    select: { id: true },
  });

  const events: Prisma.BookingEventCreateManyInput[] = [
    {
      bookingId: booking.id,
      type: "created",
      actor: input.source === "online" ? "customer" : "admin",
      toStartsAt: startsAt,
      reason: "Reserva de demostración",
      createdAt: eventCreatedAt,
    },
  ];
  if (cancelled) {
    events.push({
      bookingId: booking.id,
      type: "cancelled",
      actor: "customer",
      fromStartsAt: startsAt,
      reason: cancellationReason!,
      createdAt: cancelledAt!,
    });
  } else if (input.status !== "pending") {
    events.push({
      bookingId: booking.id,
      type: "confirmed",
      actor: "admin",
      toStartsAt: startsAt,
      reason: "Confirmación de demostración",
      createdAt: new Date(startsAt.getTime() - 86_400_000),
    });
  }
  await tx.bookingEvent.createMany({ data: events });

  for (const line of quote.lines) {
    const lineStartsAt = new Date(line.startsAt);
    const lineEndsAt = new Date(line.endsAt);
    const item = await tx.bookingItem.create({
      data: {
        bookingId: booking.id,
        serviceId: line.serviceId,
        variantId: line.variantId,
        staffId: quote.staffId,
        order: line.order,
        startsAt: lineStartsAt,
        endsAt: lineEndsAt,
        originalStartsAt: lineStartsAt,
        originalEndsAt: lineEndsAt,
        actualStartedAt:
          !cancelled &&
          (input.status === "completed" || input.status === "in_progress")
            ? lineStartsAt
            : null,
        actualEndedAt:
          !cancelled && input.status === "completed" ? lineEndsAt : null,
        durationMinutes: line.durationMinutes,
        bufferBeforeMinutes: line.bufferBeforeMinutes,
        bufferAfterMinutes: line.bufferAfterMinutes,
        gapMinutes: line.gapMinutes,
        priceCents: line.priceCents,
        currency: line.currency,
        serviceNameSnapshot: line.serviceName,
        staffNameSnapshot: quote.staffName,
        policySnapshot: quote.policy as unknown as Prisma.InputJsonValue,
        fulfillment: cancelled ? "cancelled" : statuses.fulfillmentStatus,
        cancelledAt,
        cancellationReason,
        version: 1,
        createdAt: input.now,
        updatedAt: input.now,
      },
      select: { id: true },
    });

    await tx.staffAllocation.create({
      data: {
        bookingId: booking.id,
        bookingItemId: item.id,
        staffId: quote.staffId,
        occupiedFrom: new Date(line.occupiedFrom),
        occupiedUntil: new Date(line.allocationUntil),
        releasedAt: cancelledAt,
        releaseReason: cancelled ? "Cancelada (demostración)" : null,
        createdAt: input.now,
        updatedAt: input.now,
      },
    });

    await allocateResourcesForBookingItem(tx, {
      bookingId: booking.id,
      bookingItemId: item.id,
      serviceId: line.serviceId,
      variantId: line.variantId,
      occupiedFrom: new Date(line.occupiedFrom),
      occupiedUntil: new Date(line.allocationUntil),
      timezone: input.timezone,
    });
    if (cancelled) {
      await releaseResourcesForBooking(tx, {
        bookingId: booking.id,
        bookingItemId: item.id,
        now: cancelledAt ?? input.now,
        reason: "Cancelada (demostración)",
      });
    }
  }

  await tx.bookingEnvelope.create({
    data: {
      bookingId: booking.id,
      staffId: quote.staffId,
      envelopeFrom: new Date(quote.lines[0]!.occupiedFrom),
      envelopeUntil: new Date(quote.occupiedUntil),
      gapMinutes: quote.gapMinutes,
      createdAt: input.now,
      updatedAt: input.now,
    },
  });

  return { id: booking.id };
}

export interface SeedResourceOnlyBookingInput {
  reference: string;
  customerId: string;
  serviceId: string;
  variantId?: string | null;
  startsAt: Date;
  status: BookingDisplayStatus;
  source: BookingSource;
  customerNotes?: string | null;
  internalNotes?: string | null;
  now: Date;
}

/**
 * Helper de seed para reservas resource-only: delega la creación y la
 * asignación de recursos en `createResourceOnlyBookingInTx` (caso canónico en
 * transacción) y solo ajusta lo que el flujo público no permite: referencia
 * demo determinista y estado final explícito cuando el negocio no tiene
 * `autoConfirm`. Documentado como adaptación de seed, no sustituye el flujo
 * público.
 */
export async function createSeedResourceOnlyBookingInTx(
  tx: Prisma.TransactionClient,
  input: SeedResourceOnlyBookingInput,
): Promise<{ id: string }> {
  const created = await createResourceOnlyBookingInTx(tx, {
    customerId: input.customerId,
    serviceId: input.serviceId,
    variantId: input.variantId ?? null,
    startsAt: input.startsAt,
    source: input.source,
    customerNotes: input.customerNotes ?? null,
    internalNotes: input.internalNotes ?? null,
    now: input.now,
  });
  if (input.status === "pending") {
    await tx.booking.update({
      where: { id: created.id },
      data: { reference: input.reference },
    });
    return { id: created.id };
  }
  const cancelled = input.status === "cancelled" || input.status === "expired";
  await applyBookingFoundationStatus(tx, {
    bookingId: created.id,
    status: input.status,
    now: input.now,
    reason: cancelled ? "Cancelada por el cliente (demostración)" : null,
  });
  await tx.booking.update({
    where: { id: created.id },
    data: {
      reference: input.reference,
      pendingExpiresAt: null,
    },
  });
  if (cancelled) {
    await releaseResourcesForBooking(tx, {
      bookingId: created.id,
      now: input.now,
      reason: "Cancelada (demostración)",
    });
  } else {
    await tx.bookingEvent.create({
      data: {
        bookingId: created.id,
        type: "confirmed",
        actor: "admin",
        toStartsAt: input.startsAt,
        reason: "Confirmación de demostración",
        createdAt: new Date(input.startsAt.getTime() - 86_400_000),
      },
    });
  }
  return { id: created.id };
}

export async function upsertSeedCustomerWithPrimaryContacts(
  tx: Prisma.TransactionClient,
  input: {
    id: string;
    firstName: string;
    lastName: string;
    phone: string;
    email?: string | null;
    internalNotes?: string | null;
    phoneVerifiedAt?: Date | null;
    emailVerifiedAt?: Date | null;
    verificationSource?: string | null;
    resetOnlineBlock?: boolean;
  },
): Promise<{ id: string; firstName: string; lastName: string }> {
  const customer = await tx.customer.upsert({
    where: { id: input.id },
    update: {
      firstName: input.firstName,
      lastName: input.lastName,
      internalNotes: input.internalNotes ?? null,
      active: true,
      ...(input.resetOnlineBlock
        ? {
            onlineBookingBlocked: false,
            onlineBookingBlockedUntil: null,
            onlineBookingBlockReason: null,
            onlineBookingBlockedAt: null,
            onlineBookingBlockedById: null,
          }
        : {}),
    },
    create: {
      id: input.id,
      firstName: input.firstName,
      lastName: input.lastName,
      internalNotes: input.internalNotes ?? null,
      active: true,
    },
    select: { id: true, firstName: true, lastName: true },
  });
  // `CustomerContact` es la única autoridad de contacto: nunca se escriben
  // columnas phone/email en Customer.
  await syncPrimaryContacts(tx, customer.id, {
    phone: input.phone,
    email: input.email ?? null,
  });
  const phoneVerifiedAt = input.phoneVerifiedAt ?? null;
  const emailVerifiedAt = input.emailVerifiedAt ?? null;
  const verificationSource = input.verificationSource ?? "panel";
  await tx.customerContact.updateMany({
    where: { customerId: customer.id, type: "phone", isPrimary: true },
    data: {
      verifiedAt: phoneVerifiedAt,
      verificationSource: phoneVerifiedAt ? verificationSource : null,
    },
  });
  await tx.customerContact.updateMany({
    where: { customerId: customer.id, type: "email", isPrimary: true },
    data: {
      verifiedAt: emailVerifiedAt,
      verificationSource: emailVerifiedAt ? verificationSource : null,
    },
  });
  return customer;
}

/**
 * Reemplaza de forma idempotente las relaciones `StaffService` (y, si se
 * indican, `StaffServiceVariant`) de un profesional demo usando los upserts
 * canónicos de `catalog-admin`, sin `staff.services` legacy.
 */
export async function replaceSeedStaffServices(
  tx: Prisma.TransactionClient,
  input: {
    staffId: string;
    services: ReadonlyArray<{
      serviceId: string;
      variantIds?: readonly string[];
    }>;
  },
): Promise<void> {
  await tx.staffService.deleteMany({ where: { staffId: input.staffId } });
  for (const service of input.services) {
    const staffService = await upsertStaffService(tx, {
      staffId: input.staffId,
      serviceId: service.serviceId,
      enabled: true,
    });
    for (const variantId of service.variantIds ?? []) {
      await upsertStaffServiceVariant(tx, {
        staffServiceId: staffService.id,
        variantId,
        enabled: true,
      });
    }
  }
}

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
    {
      id: string;
      durationMinutes: number;
      priceCents: number;
      bufferAfterMinutes: number;
    }
  >();
  for (const service of serviceData) {
    const saved = await tx.service.upsert({
      where: { slug: service.slug },
      update: {
        name: service.name,
        description: service.description,
        durationMinutes: service.durationMinutes,
        priceCents: service.priceCents,
        bufferBeforeMinutes: 0,
        bufferAfterMinutes: 0,
        color: service.color,
        displayOrder: service.displayOrder,
        active: true,
        archivedAt: null,
      },
      create: {
        name: service.name,
        slug: service.slug,
        description: service.description,
        durationMinutes: service.durationMinutes,
        priceCents: service.priceCents,
        bufferBeforeMinutes: 0,
        bufferAfterMinutes: 0,
        color: service.color,
        displayOrder: service.displayOrder,
        active: true,
      },
      select: {
        id: true,
        durationMinutes: true,
        priceCents: true,
        bufferAfterMinutes: true,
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
      archivedAt: null,
    };
    await tx.staff.upsert({
      where: { id: member.id },
      update: data,
      create: { id: member.id, ...data },
    });
    await replaceSeedStaffServices(tx, {
      staffId: member.id,
      services: member.slugs.map((slug) => ({
        serviceId: services.get(slug)!.id,
      })),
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
    const customer = await upsertSeedCustomerWithPrimaryContacts(tx, {
      id,
      firstName,
      lastName,
      phone,
      email: index % 3 === 0 ? `cliente${index + 1}@nortebarberia.test` : null,
      internalNotes: index === 0 ? "Cliente ficticio de demostración." : null,
    });
    customers.push(customer);
  }
  const northCustomerIds = customers.map((customer) => customer.id);

  await tx.booking.deleteMany({
    where: {
      OR: [
        { customerId: { in: northCustomerIds } },
        {
          AND: [
            { reference: { startsWith: "DEMO-BK-" } },
            { NOT: { reference: { startsWith: "DEMO-BK-CT-" } } },
          ],
        },
      ],
    },
  });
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

  const staffServiceSlugs: Record<number, readonly string[]> = {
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
    status: BookingDisplayStatus;
    source: BookingSource;
    staffIndex: number;
    serviceSlug: string;
    customerIndex: number;
    notes?: string | null;
  }) => {
    const service = services.get(options.serviceSlug)!;
    await createSeedQuoteBookingInTx(tx, {
      reference: `DEMO-BK-${String(bookingNumber++).padStart(3, "0")}`,
      customerId: customers[options.customerIndex]!.id,
      staffId: staffPool[options.staffIndex]!,
      startsAt: localTimeToInstant(options.date, options.minuteOfDay, timezone),
      status: options.status,
      source: options.source,
      items: [{ serviceId: service.id }],
      customerNotes: options.notes ?? null,
      timezone,
      now,
    });
  };

  for (const [dayIndex, day] of pastDays.entries()) {
    const times = pastTimesFor(dayIndex, day);
    for (let slot = 0; slot < 2; slot += 1) {
      const status: BookingDisplayStatus =
        slot === 0
          ? "completed"
          : dayIndex === 2
            ? "cancelled"
            : dayIndex === 3
              ? "no_show"
              : "completed";
      const staffIndex = (dayIndex + slot) % 3;
      const servicesForStaff = staffServiceSlugs[staffIndex]!;
      await createDemoBooking({
        date: day,
        minuteOfDay: times[slot] ?? times[0]! + slot * 30,
        status,
        source: slot === 0 ? "online" : dayIndex % 2 === 0 ? "phone" : "whatsapp",
        staffIndex,
        serviceSlug:
          servicesForStaff[(dayIndex + slot) % servicesForStaff.length]!,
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
      const status: BookingDisplayStatus =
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
      const servicesForStaff = staffServiceSlugs[staffIndex]!;
      await createDemoBooking({
        date: day,
        minuteOfDay: times[slot] ?? times[0]! + slot * 45,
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
          servicesForStaff[(dayIndex * 2 + slot) % servicesForStaff.length]!,
        customerIndex: (dayIndex * 3 + slot + 5) % customers.length,
        notes:
          dayIndex === 0 && slot === 0
            ? "Cliente ficticio: primera visita, corte + barba."
            : null,
      });
    }
  }
}
