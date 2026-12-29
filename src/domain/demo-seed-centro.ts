import type { BookingSource, Prisma, ResourceKind } from "@prisma/client";
import { Temporal } from "@js-temporal/polyfill";

import { dateInTimeZone, localTimeToInstant } from "./availability";
import type { BookingDisplayStatus } from "./booking-status-view";
import { computeGroupSessionPrice } from "./group-sessions";
import { ensureDefaultConsentDefinitions } from "./customer-extensions";
import {
  DEMO_TIMEZONE,
  nextDateMatching,
  nextOpenDates,
} from "./demo-seed-common";
import {
  createSeedQuoteBookingInTx,
  createSeedResourceOnlyBookingInTx,
  replaceSeedStaffServices,
  upsertSeedCustomerWithPrimaryContacts,
} from "./demo-seed-norte";
import { planSeriesOccurrences } from "./series";

const centroSettingsData = {
  templateSlug: "centro-estetica",
  name: "Centro de Estética Lienzo",
  legalName: "Estética Lienzo Demo S.L.",
  taxId: "B00000002",
  businessType: "beauty_salon",
  shortDescription:
    "Centro de estética ficticio de demostración con cabinas, lámparas compartidas, faciales, manicura, depilación y masajes. Reserva online sin llamadas.",
  longDescription:
    "Lienzo es un centro de estética de demostración con servicios faciales, manicura, depilación y masajes, además de recursos compartidos y cabinas exclusivas. Todos los datos de contacto, ubicación, personal, clientes y redes son ficticios y no corresponden a ningún negocio real.",
  phone: "",
  whatsapp: "",
  email: "hola@centroestetica.test",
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
    "¡Hecho! Tu cita queda registrada en el Centro de Estética Lienzo (demo). Te esperamos en la dirección ficticia de la demostración.",
  labels: {
    staffPlural: "Profesionales",
    staffSingular: "Profesional",
    booking: "Cita",
    customer: "Cliente",
    service: "Servicio",
  },
};

const centroStaffData = [
  {
    id: "demo-staff-centro-1",
    firstName: "Clara",
    lastName: "Méndez",
    specialty: "Esteticista facial y corporal",
    bio: "Especialista en limpiezas faciales y masajes. Perfil ficticio de demostración.",
    color: "#0E7490",
    email: "clara@centroestetica.test",
    serviceSlugs: ["limpieza-facial", "masaje-relajante", "taller-automaquillaje"],
  },
  {
    id: "demo-staff-centro-2",
    firstName: "Lucía",
    lastName: "Ortega",
    specialty: "Manicura y depilación",
    bio: "Manicura cuidadosa y depilación con cera. Perfil ficticio de demostración.",
    color: "#DB2777",
    email: "lucia@centroestetica.test",
    serviceSlugs: ["manicura", "depilacion", "limpieza-facial"],
  },
  {
    id: "demo-staff-centro-3",
    firstName: "Mateo",
    lastName: "Serrano",
    specialty: "Masajes y depilación",
    bio: "Masajes relajantes y depilación. Perfil ficticio de demostración.",
    color: "#4D7C0F",
    email: "mateo@centroestetica.test",
    serviceSlugs: ["masaje-relajante", "depilacion"],
  },
] as const;

const centroCustomerNames = [
  ["Alba", "Núñez"],
  ["Bruno", "Vega"],
  ["Carla", "Molina"],
  ["Diego", "Santos"],
  ["Eva", "Cano"],
  ["Félix", "Reyes"],
  ["Gema", "Prieto"],
  ["Hugo", "Cabrera"],
  ["Inés", "Flores"],
  ["Jorge", "Campos"],
  ["Kim", "Herrera"],
  ["Lara", "Cortés"],
  ["Mario", "Aguilar"],
  ["Nora", "Vidal"],
  ["Omar", "Rubio"],
  ["Paula", "Serrano"],
  ["Quique", "Ibáñez"],
  ["Rosa", "Lozano"],
  ["Sami", "Pardo"],
  ["Teresa", "Gil"],
] as const;

const waitlistIds = [
  "demo-centro-waitlist-1",
  "demo-centro-waitlist-2",
  "demo-centro-waitlist-3",
] as const;

const groupSessionIds = [
  "demo-centro-group-session-1",
  "demo-centro-group-session-2",
] as const;

export async function seedCentroEsteticaData(
  tx: Prisma.TransactionClient,
): Promise<void> {
  const timezone = DEMO_TIMEZONE;
  const now = new Date();
  const today = Temporal.PlainDate.from(dateInTimeZone(now, timezone));
  const nowDate = new Date(now.getTime());

  await tx.businessSettings.upsert({
    where: { id: 1 },
    update: centroSettingsData,
    create: { id: 1, ...centroSettingsData },
  });

  await tx.businessHour.deleteMany();
  const weeklyBusinessHours = [1, 2, 3, 4, 5]
    .flatMap((dayOfWeek) => [
      { dayOfWeek, opensMinute: 9 * 60 + 30, closesMinute: 14 * 60 },
      { dayOfWeek, opensMinute: 16 * 60, closesMinute: 20 * 60 },
    ])
    .concat([{ dayOfWeek: 6, opensMinute: 10 * 60, closesMinute: 14 * 60 }]);
  await tx.businessHour.createMany({ data: weeklyBusinessHours });

  // Categorías y catálogo.
  const categoryData = [
    {
      id: "demo-centro-cat-faciales",
      slug: "faciales-masajes",
      name: "Faciales y masajes",
      description: "Tratamientos faciales y masajes de demostración.",
      displayOrder: 0,
    },
    {
      id: "demo-centro-cat-manicura",
      slug: "manicura-depilacion",
      name: "Manicura y depilación",
      description: "Servicios de manos y depilación de demostración.",
      displayOrder: 1,
    },
    {
      id: "demo-centro-cat-cabinas",
      slug: "cabinas",
      name: "Cabinas y grupos",
      description: "Alquiler de cabinas, talleres grupales y recursos.",
      displayOrder: 2,
    },
  ] as const;
  const categories = new Map<string, { id: string }>();
  for (const category of categoryData) {
    const saved = await tx.serviceCategory.upsert({
      where: { slug: category.slug },
      update: {
        name: category.name,
        description: category.description,
        displayOrder: category.displayOrder,
        active: true,
        archivedAt: null,
      },
      create: {
        id: category.id,
        slug: category.slug,
        name: category.name,
        description: category.description,
        displayOrder: category.displayOrder,
        active: true,
      },
      select: { id: true },
    });
    categories.set(category.slug, saved);
  }

  const serviceData = [
    {
      id: "demo-centro-service-limpieza-facial",
      slug: "limpieza-facial",
      name: "Limpieza facial",
      description: "Limpieza facial con cabina y lámpara LED. Servicio ficticio de demostración.",
      durationMinutes: 45,
      priceCents: 3200,
      bufferBeforeMinutes: 5,
      bufferAfterMinutes: 10,
      color: "#0E7490",
      displayOrder: 1,
      categorySlug: "faciales-masajes",
    },
    {
      id: "demo-centro-service-manicura",
      slug: "manicura",
      name: "Manicura",
      description: "Manicura clásica o semipermanente. Servicio ficticio de demostración.",
      durationMinutes: 40,
      priceCents: 2200,
      bufferBeforeMinutes: 0,
      bufferAfterMinutes: 5,
      color: "#DB2777",
      displayOrder: 2,
      categorySlug: "manicura-depilacion",
    },
    {
      id: "demo-centro-service-depilacion",
      slug: "depilacion",
      name: "Depilación con cera",
      description: "Depilación con cera en lavabo compartido. Servicio ficticio de demostración.",
      durationMinutes: 30,
      priceCents: 1800,
      bufferBeforeMinutes: 5,
      bufferAfterMinutes: 5,
      color: "#7C3AED",
      displayOrder: 3,
      categorySlug: "manicura-depilacion",
    },
    {
      id: "demo-centro-service-masaje",
      slug: "masaje-relajante",
      name: "Masaje relajante",
      description: "Masaje en camilla exclusiva. Servicio ficticio de demostración.",
      durationMinutes: 50,
      priceCents: 4200,
      bufferBeforeMinutes: 0,
      bufferAfterMinutes: 10,
      color: "#4D7C0F",
      displayOrder: 4,
      categorySlug: "faciales-masajes",
    },
    {
      id: "demo-centro-service-alquiler-cabina",
      slug: "alquiler-cabina",
      name: "Alquiler de cabina",
      description: "Reserva una cabina de estética sin profesional. Servicio de recurso de demostración.",
      durationMinutes: 60,
      priceCents: 1500,
      bufferBeforeMinutes: 0,
      bufferAfterMinutes: 0,
      color: "#64748B",
      displayOrder: 5,
      categorySlug: "cabinas",
    },
    {
      id: "demo-centro-service-taller",
      slug: "taller-automaquillaje",
      name: "Taller de automaquillaje (grupo)",
      description: "Taller grupal de demostración con plazas limitadas.",
      durationMinutes: 120,
      priceCents: 2500,
      bufferBeforeMinutes: 0,
      bufferAfterMinutes: 0,
      color: "#B45309",
      displayOrder: 6,
      categorySlug: "cabinas",
    },
  ] as const;
  const services = new Map<
    string,
    {
      id: string;
      name: string;
      durationMinutes: number;
      priceCents: number;
      bufferBeforeMinutes: number;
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
        bufferBeforeMinutes: service.bufferBeforeMinutes,
        bufferAfterMinutes: service.bufferAfterMinutes,
        color: service.color,
        displayOrder: service.displayOrder,
        active: true,
        bookableOnline: true,
        archivedAt: null,
        categoryId: service.categorySlug
          ? categories.get(service.categorySlug)!.id
          : null,
      },
      create: {
        id: service.id,
        slug: service.slug,
        name: service.name,
        description: service.description,
        durationMinutes: service.durationMinutes,
        priceCents: service.priceCents,
        bufferBeforeMinutes: service.bufferBeforeMinutes,
        bufferAfterMinutes: service.bufferAfterMinutes,
        color: service.color,
        displayOrder: service.displayOrder,
        active: true,
        bookableOnline: true,
        categoryId: service.categorySlug
          ? categories.get(service.categorySlug)!.id
          : null,
      },
      select: {
        id: true,
        name: true,
        durationMinutes: true,
        priceCents: true,
        bufferBeforeMinutes: true,
        bufferAfterMinutes: true,
      },
    });
    services.set(service.slug, {
      id: saved.id,
      name: saved.name,
      durationMinutes: saved.durationMinutes,
      priceCents: saved.priceCents,
      bufferBeforeMinutes: saved.bufferBeforeMinutes,
      bufferAfterMinutes: saved.bufferAfterMinutes,
    });
  }
  const serviceIds = [...services.values()].map((service) => service.id);

  const variantData = [
    {
      id: "demo-centro-variant-facial-basica",
      serviceSlug: "limpieza-facial",
      slug: "basica",
      name: "Básica",
      description: "Limpieza facial de 45 minutos.",
      priceCents: 3200,
      durationMinutes: 45,
      bufferBeforeMinutes: 5,
      bufferAfterMinutes: 10,
      displayOrder: 1,
    },
    {
      id: "demo-centro-variant-facial-profunda",
      serviceSlug: "limpieza-facial",
      slug: "profunda",
      name: "Profunda",
      description: "Limpieza facial de 60 minutos con más margen.",
      priceCents: 4800,
      durationMinutes: 60,
      bufferBeforeMinutes: 5,
      bufferAfterMinutes: 15,
      displayOrder: 2,
    },
    {
      id: "demo-centro-variant-manicura-clasica",
      serviceSlug: "manicura",
      slug: "clasica",
      name: "Clásica",
      description: "Manicura clásica de 40 minutos.",
      priceCents: 2200,
      durationMinutes: 40,
      bufferBeforeMinutes: 0,
      bufferAfterMinutes: 5,
      displayOrder: 1,
    },
    {
      id: "demo-centro-variant-manicura-semi",
      serviceSlug: "manicura",
      slug: "semipermanente",
      name: "Semipermanente",
      description: "Manicura semipermanente de 60 minutos.",
      priceCents: 3000,
      durationMinutes: 60,
      bufferBeforeMinutes: 0,
      bufferAfterMinutes: 10,
      displayOrder: 2,
    },
    {
      id: "demo-centro-variant-depilacion-piernas",
      serviceSlug: "depilacion",
      slug: "piernas",
      name: "Piernas completas",
      description: "Depilación de piernas completas.",
      priceCents: 2800,
      durationMinutes: 45,
      bufferBeforeMinutes: 5,
      bufferAfterMinutes: 10,
      displayOrder: 1,
    },
    {
      id: "demo-centro-variant-depilacion-axilas",
      serviceSlug: "depilacion",
      slug: "axilas",
      name: "Axilas",
      description: "Depilación de axilas.",
      priceCents: 1200,
      durationMinutes: 20,
      bufferBeforeMinutes: 0,
      bufferAfterMinutes: 5,
      displayOrder: 2,
    },
    {
      id: "demo-centro-variant-masaje-50",
      serviceSlug: "masaje-relajante",
      slug: "relajante-50",
      name: "Relajante 50 min",
      description: "Masaje relajante de 50 minutos.",
      priceCents: 4200,
      durationMinutes: 50,
      bufferBeforeMinutes: 0,
      bufferAfterMinutes: 10,
      displayOrder: 1,
    },
    {
      id: "demo-centro-variant-masaje-80",
      serviceSlug: "masaje-relajante",
      slug: "relajante-80",
      name: "Relajante 80 min",
      description: "Masaje relajante de 80 minutos.",
      priceCents: 5600,
      durationMinutes: 80,
      bufferBeforeMinutes: 0,
      bufferAfterMinutes: 15,
      displayOrder: 2,
    },
  ] as const;
  const variants = new Map<
    string,
    {
      id: string;
      serviceSlug: string;
      slug: string;
      name: string;
      priceCents: number;
      durationMinutes: number;
      bufferBeforeMinutes: number;
      bufferAfterMinutes: number;
    }
  >();
  for (const variant of variantData) {
    const service = services.get(variant.serviceSlug)!;
    const saved = await tx.serviceVariant.upsert({
      where: {
        serviceId_slug: { serviceId: service.id, slug: variant.slug },
      },
      update: {
        name: variant.name,
        description: variant.description,
        priceCents: variant.priceCents,
        durationMinutes: variant.durationMinutes,
        bufferBeforeMinutes: variant.bufferBeforeMinutes,
        bufferAfterMinutes: variant.bufferAfterMinutes,
        displayOrder: variant.displayOrder,
        active: true,
        archivedAt: null,
      },
      create: {
        id: variant.id,
        serviceId: service.id,
        slug: variant.slug,
        name: variant.name,
        description: variant.description,
        priceCents: variant.priceCents,
        durationMinutes: variant.durationMinutes,
        bufferBeforeMinutes: variant.bufferBeforeMinutes,
        bufferAfterMinutes: variant.bufferAfterMinutes,
        displayOrder: variant.displayOrder,
        active: true,
      },
      select: { id: true },
    });
    variants.set(`${variant.serviceSlug}:${variant.slug}`, {
      id: saved.id,
      serviceSlug: variant.serviceSlug,
      slug: variant.slug,
      name: variant.name,
      priceCents: variant.priceCents,
      durationMinutes: variant.durationMinutes,
      bufferBeforeMinutes: variant.bufferBeforeMinutes,
      bufferAfterMinutes: variant.bufferAfterMinutes,
    });
  }

  // Recursos: cabinas y camilla exclusivas; lámpara y lavabo compartidos (capacidad 2).
  const resourceData = [
    {
      id: "demo-centro-resource-cabina-1",
      slug: "cabina-facial-1",
      name: "Cabina facial 1",
      description: "Cabina exclusiva para faciales y alquiler por horas.",
      kind: "exclusive" as const,
      capacity: 1,
      displayOrder: 1,
    },
    {
      id: "demo-centro-resource-cabina-2",
      slug: "cabina-facial-2",
      name: "Cabina facial 2",
      description: "Cabina exclusiva para faciales y alquiler por horas.",
      kind: "exclusive" as const,
      capacity: 1,
      displayOrder: 2,
    },
    {
      id: "demo-centro-resource-lampara",
      slug: "lampara-led",
      name: "Lámpara LED",
      description: "Dos lámparas LED compartidas entre cabinas.",
      kind: "shared" as const,
      capacity: 2,
      displayOrder: 3,
    },
    {
      id: "demo-centro-resource-lavabo",
      slug: "lavabo",
      name: "Lavabo",
      description: "Dos puestos de lavabo compartidos para manicura y depilación.",
      kind: "shared" as const,
      capacity: 2,
      displayOrder: 4,
    },
    {
      id: "demo-centro-resource-camilla",
      slug: "camilla-masaje",
      name: "Camilla de masaje",
      description: "Camilla exclusiva para masajes.",
      kind: "exclusive" as const,
      capacity: 1,
      displayOrder: 5,
    },
  ] as const;
  const resources = new Map<
    string,
    { id: string; kind: ResourceKind; capacity: number }
  >();
  for (const resource of resourceData) {
    const saved = await tx.resource.upsert({
      where: { slug: resource.slug },
      update: {
        name: resource.name,
        description: resource.description,
        kind: resource.kind,
        capacity: resource.capacity,
        displayOrder: resource.displayOrder,
        active: true,
        archivedAt: null,
      },
      create: {
        id: resource.id,
        slug: resource.slug,
        name: resource.name,
        description: resource.description,
        kind: resource.kind,
        capacity: resource.capacity,
        displayOrder: resource.displayOrder,
        active: true,
      },
      select: { id: true, kind: true, capacity: true },
    });
    resources.set(resource.slug, saved);
  }
  const resourceIds = [...resources.values()].map((resource) => resource.id);

  const cabinGroup = await tx.resourceGroup.upsert({
    where: { slug: "cabinas-faciales" },
    update: {
      name: "Cabinas faciales",
      description: "Grupo de cabinas exclusivas equivalentes para faciales y alquiler.",
      displayOrder: 1,
      active: true,
      archivedAt: null,
    },
    create: {
      id: "demo-centro-resource-group-cabinas",
      slug: "cabinas-faciales",
      name: "Cabinas faciales",
      description: "Grupo de cabinas exclusivas equivalentes para faciales y alquiler.",
      displayOrder: 1,
      active: true,
    },
    select: { id: true },
  });
  await tx.resourceGroupMember.deleteMany({
    where: { groupId: cabinGroup.id },
  });
  await tx.resourceGroupMember.createMany({
    data: ["cabina-facial-1", "cabina-facial-2"].map((slug) => ({
      groupId: cabinGroup.id,
      resourceId: resources.get(slug)!.id,
    })),
  });

  await tx.serviceResourceRequirement.deleteMany({
    where: { serviceId: { in: serviceIds } },
  });
  const requirementData = [
    { serviceSlug: "limpieza-facial", group: true, resourceSlug: null },
    { serviceSlug: "limpieza-facial", group: false, resourceSlug: "lampara-led" },
    { serviceSlug: "manicura", group: false, resourceSlug: "lavabo" },
    { serviceSlug: "depilacion", group: false, resourceSlug: "lavabo" },
    { serviceSlug: "masaje-relajante", group: false, resourceSlug: "camilla-masaje" },
    { serviceSlug: "alquiler-cabina", group: true, resourceSlug: null },
  ] as const;
  for (const requirement of requirementData) {
    await tx.serviceResourceRequirement.create({
      data: {
        serviceId: services.get(requirement.serviceSlug)!.id,
        resourceId: requirement.resourceSlug
          ? resources.get(requirement.resourceSlug)!.id
          : null,
        groupId: requirement.group ? cabinGroup.id : null,
        quantity: 1,
        createdAt: nowDate,
        updatedAt: nowDate,
      },
    });
  }

  // Personal ficticio con servicios, variantes y horarios propios.
  const staffByIndex: Array<{ id: string; firstName: string; lastName: string }> = [];
  const staffIds = centroStaffData.map((member) => member.id);
  for (const [index, member] of centroStaffData.entries()) {
    const data = {
      firstName: member.firstName,
      lastName: member.lastName,
      specialty: member.specialty,
      bio: member.bio,
      color: member.color,
      phone: null,
      email: member.email,
      photoUrl: null,
      displayOrder: index,
      active: true,
      publiclyBookable: true,
      archivedAt: null,
    };
    const saved = await tx.staff.upsert({
      where: { id: member.id },
      update: data,
      create: { id: member.id, ...data },
      select: { id: true, firstName: true, lastName: true },
    });
    staffByIndex.push(saved);
    // StaffService/StaffServiceVariant explícitos vía upserts canónicos de
    // catalog-admin; sin `staff.services` legacy.
    await replaceSeedStaffServices(tx, {
      staffId: saved.id,
      services: member.serviceSlugs.map((slug) => ({
        serviceId: services.get(slug)!.id,
        variantIds: variantData
          .filter((entry) => entry.serviceSlug === slug)
          .map((entry) => variants.get(`${slug}:${entry.slug}`)!.id),
      })),
    });
  }
  await tx.staffHour.deleteMany({ where: { staffId: { in: staffIds } } });
  await tx.staffHour.createMany({
    data: staffIds.flatMap((staffId) =>
      weeklyBusinessHours.map((hour) => ({ staffId, ...hour })),
    ),
  });

  // Pack fijo prorrateable con variantes.
  const pack = await tx.pack.upsert({
    where: { slug: "pack-facial-manicura" },
    update: {
      name: "Pack facial + manicura",
      description: "Limpieza facial básica y manicura clásica en pack de demostración.",
      pricingMode: "fixed",
      fixedPriceCents: 5200,
      divisible: true,
      active: true,
      archivedAt: null,
      displayOrder: 1,
    },
    create: {
      id: "demo-centro-pack-facial-manicura",
      slug: "pack-facial-manicura",
      name: "Pack facial + manicura",
      description: "Limpieza facial básica y manicura clásica en pack de demostración.",
      pricingMode: "fixed",
      fixedPriceCents: 5200,
      divisible: true,
      displayOrder: 1,
    },
    select: { id: true },
  });
  await tx.packItem.deleteMany({ where: { packId: pack.id } });
  await tx.packItem.createMany({
    data: [
      {
        packId: pack.id,
        serviceId: services.get("limpieza-facial")!.id,
        variantId: variants.get("limpieza-facial:basica")!.id,
        quantity: 1,
        order: 1,
      },
      {
        packId: pack.id,
        serviceId: services.get("manicura")!.id,
        variantId: variants.get("manicura:clasica")!.id,
        quantity: 1,
        order: 2,
      },
    ],
  });

  // Clientes ficticios con contactos primarios (CustomerContact es la única
  // autoridad de contacto; no se escriben columnas phone/email en Customer),
  // consentimientos y preferencias.
  const customers: Array<{ id: string; firstName: string; lastName: string }> = [];
  for (const [index, [firstName, lastName]] of centroCustomerNames.entries()) {
    const id = `demo-customer-centro-${index + 1}`;
    const phone = `+34${String(index + 1).padStart(9, "0")}`;
    const email =
      index % 4 === 3 ? null : `cliente${index + 1}@centroestetica.test`;
    const notes = "Cliente ficticio de demostración (Centro de estética).";
    const customer = await upsertSeedCustomerWithPrimaryContacts(tx, {
      id,
      firstName,
      lastName,
      phone,
      email,
      internalNotes: notes,
      phoneVerifiedAt: index % 2 === 0 ? nowDate : null,
      emailVerifiedAt: index % 3 === 0 ? nowDate : null,
      verificationSource: "panel",
      resetOnlineBlock: true,
    });
    customers.push(customer);
    if (index === 0) {
      await tx.customerContact.upsert({
        where: {
          customerId_type_value: {
            customerId: customer.id,
            type: "phone",
            value: "+34000000999",
          },
        },
        update: {
          isPrimary: false,
          verifiedAt: null,
          verificationSource: null,
        },
        create: {
          customerId: customer.id,
          type: "phone",
          value: "+34000000999",
          isPrimary: false,
        },
      });
    }
  }
  const customerIds = customers.map((customer) => customer.id);

  const consentDefinitions = await ensureDefaultConsentDefinitions(tx);
  const consentBySlug = new Map(
    consentDefinitions.map((definition) => [definition.slug, definition]),
  );
  await tx.customerConsent.deleteMany({
    where: { customerId: { in: customerIds } },
  });
  for (const [index, customer] of customers.entries()) {
    const serviceConsent = consentBySlug.get("service");
    if (serviceConsent) {
      await tx.customerConsent.create({
        data: {
          customerId: customer.id,
          definitionId: serviceConsent.id,
          version: serviceConsent.version,
          granted: true,
          source: "panel",
          evidence: { demo: true },
          acceptedAt: nowDate,
          createdAt: nowDate,
          updatedAt: nowDate,
        },
      });
    }
    if (index % 2 === 0) {
      const marketing = consentBySlug.get("marketing");
      if (marketing) {
        const granted = index % 6 !== 0;
        await tx.customerConsent.create({
          data: {
            customerId: customer.id,
            definitionId: marketing.id,
            version: marketing.version,
            granted,
            source: "panel",
            evidence: { demo: true },
            acceptedAt: nowDate,
            withdrawnAt: granted ? null : nowDate,
            createdAt: nowDate,
            updatedAt: nowDate,
          },
        });
      }
    }
    if (index % 5 === 0) {
      const cookies = consentBySlug.get("cookies");
      if (cookies) {
        await tx.customerConsent.create({
          data: {
            customerId: customer.id,
            definitionId: cookies.id,
            version: cookies.version,
            granted: true,
            source: "panel",
            evidence: { demo: true },
            acceptedAt: nowDate,
            createdAt: nowDate,
            updatedAt: nowDate,
          },
        });
      }
    }
    const preference = {
      locale: index % 5 === 0 ? "en-US" : "es-ES",
      channelEmail: index % 4 !== 3,
      channelInApp: true,
      remindersEnabled: index % 3 !== 0,
      securityAlerts: true,
    };
    await tx.customerPreference.upsert({
      where: { customerId: customer.id },
      update: preference,
      create: { customerId: customer.id, ...preference },
    });
  }

  // Limpieza idempotente de datos demo propios antes de regenerarlos.
  await tx.waitlistEntry.deleteMany({
    where: {
      OR: [
        { id: { in: [...waitlistIds] } },
        { customerId: { in: customerIds } },
        { guestEmail: { endsWith: "@centroestetica.test" } },
      ],
    },
  });
  await tx.groupSession.deleteMany({
    where: { id: { in: [...groupSessionIds] } },
  });
  await tx.booking.deleteMany({
    where: {
      OR: [
        { reference: { startsWith: "DEMO-BK-CT-" } },
        { customerId: { in: customerIds } },
      ],
    },
  });
  await tx.series.deleteMany({ where: { customerId: { in: customerIds } } });
  await tx.resourceBlock.deleteMany({
    where: {
      resourceId: { in: resourceIds },
      reason: "Mantenimiento de demostración",
    },
  });
  await tx.staffAbsence.deleteMany({
    where: { notes: "Vacaciones de demostración (Centro de estética)" },
  });
  await tx.manualBlock.deleteMany({
    where: { reason: "Formación de demostración (Centro de estética)" },
  });

  const openDays = new Set([1, 2, 3, 4, 5, 6]);
  const weekdayOpenDays = new Set([1, 2, 3, 4, 5]);
  const futureDays = nextOpenDates(today, openDays, 2, 1, 5);
  const pastDays = nextOpenDates(today, openDays, -2, -1, 4);
  const staffServiceSlugs: readonly (readonly string[])[] = [
    ["limpieza-facial", "masaje-relajante"],
    ["manicura", "depilacion", "limpieza-facial"],
    ["masaje-relajante", "depilacion"],
  ];
  const variantOptionsByService: Record<string, readonly string[]> = {
    "limpieza-facial": ["basica", "profunda"],
    manicura: ["clasica", "semipermanente"],
    depilacion: ["piernas", "axilas"],
    "masaje-relajante": ["relajante-50", "relajante-80"],
  };
  const pickVariantSlug = (serviceSlug: string, index: number) => {
    const options = variantOptionsByService[serviceSlug] ?? [];
    if (options.length === 0) return null;
    return options[index % options.length] ?? null;
  };

  // Las últimas franjas dejan margen para el servicio más largo (80 min) y
  // sus buffers antes del cierre del bloque (14:00 sábados; 20:00 tardes).
  const futureWeekdayPlans = [
    [10 * 60, 17 * 60],
    [10 * 60 + 30, 17 * 60 + 30],
    [11 * 60, 18 * 60],
    [10 * 60 + 15, 17 * 60 + 15],
    [10 * 60 + 45, 18 * 60],
  ];
  const futureSaturdayPlans = [
    [10 * 60 + 30, 12 * 60],
    [10 * 60 + 15, 11 * 60 + 45],
    [10 * 60 + 45, 12 * 60],
    [10 * 60, 11 * 60 + 30],
    [10 * 60 + 30, 12 * 60],
  ];
  const pastWeekdayPlans = [
    [10 * 60 + 30, 17 * 60 + 30],
    [11 * 60, 18 * 60],
    [10 * 60 + 15, 17 * 60 + 15],
    [10 * 60 + 45, 18 * 60 + 15],
  ];
  const pastSaturdayPlans = [
    [10 * 60 + 30, 12 * 60],
    [10 * 60 + 15, 11 * 60 + 45],
    [10 * 60, 11 * 60 + 30],
    [10 * 60 + 45, 12 * 60],
  ];
  const timesFor = (
    dayIndex: number,
    date: string,
    past: boolean,
  ): number[] => {
    const weekday = Temporal.PlainDate.from(date).dayOfWeek % 7;
    const plans = past
      ? weekday === 6
        ? pastSaturdayPlans
        : pastWeekdayPlans
      : weekday === 6
        ? futureSaturdayPlans
        : futureWeekdayPlans;
    return plans[dayIndex % plans.length]!;
  };

  let bookingCounter = 0;
  const createCentroBooking = async (options: {
    reference?: string;
    date: string;
    minuteOfDay: number;
    status: BookingDisplayStatus;
    source: BookingSource;
    staffIndex: number | null;
    serviceSlug: string;
    variantSlug?: string | null;
    customerIndex: number;
    notes?: string | null;
    seriesId?: string | null;
    occurrenceKey?: string | null;
  }) => {
    const service = services.get(options.serviceSlug)!;
    const variant = options.variantSlug
      ? variants.get(`${options.serviceSlug}:${options.variantSlug}`) ?? null
      : null;
    const sequence = ++bookingCounter;
    const reference =
      options.reference ?? `DEMO-BK-CT-${String(sequence).padStart(3, "0")}`;
    const startsAt = localTimeToInstant(
      options.date,
      options.minuteOfDay,
      timezone,
    );
    if (options.staffIndex === null) {
      // Reserva sin profesional: caso canónico resource-only en transacción.
      await createSeedResourceOnlyBookingInTx(tx, {
        reference,
        customerId: customers[options.customerIndex]!.id,
        serviceId: service.id,
        variantId: variant?.id ?? null,
        startsAt,
        status: options.status,
        source: options.source,
        customerNotes: options.notes ?? null,
        now: nowDate,
      });
      return;
    }
    const staff = staffByIndex[options.staffIndex]!;
    await createSeedQuoteBookingInTx(tx, {
      reference,
      customerId: customers[options.customerIndex]!.id,
      staffId: staff.id,
      startsAt,
      status: options.status,
      source: options.source,
      items: [
        {
          serviceId: service.id,
          variantId: variant?.id ?? null,
        },
      ],
      customerNotes: options.notes ?? null,
      seriesId: options.seriesId ?? null,
      occurrenceKey: options.occurrenceKey ?? null,
      timezone,
      now: nowDate,
    });
  };

  // Reservas pasadas (completadas, canceladas y no-show).
  for (const [dayIndex, day] of pastDays.entries()) {
    const times = timesFor(dayIndex, day, true);
    for (let slot = 0; slot < 2; slot += 1) {
      const status: BookingDisplayStatus =
        slot === 0
          ? "completed"
          : dayIndex === 2
            ? "cancelled"
            : dayIndex === 3
              ? "no_show"
              : "completed";
      const staffIndex = (dayIndex + slot) % staffByIndex.length;
      const staffServices = staffServiceSlugs[staffIndex]!;
      const serviceSlug =
        staffServices[(dayIndex * 2 + slot) % staffServices.length]!;
      await createCentroBooking({
        date: day,
        minuteOfDay: times[slot] ?? times[0]! + slot * 45,
        status,
        source:
          slot === 0
            ? "online"
            : dayIndex % 2 === 0
              ? "phone"
              : "whatsapp",
        staffIndex,
        serviceSlug,
        variantSlug: pickVariantSlug(serviceSlug, dayIndex + slot),
        customerIndex: (dayIndex * 2 + slot) % customers.length,
        notes:
          slot === 0 && dayIndex === 0
            ? "Cliente ficticio: visita completada de demostración."
            : null,
      });
    }
  }

  // Reservas futuras (confirmadas, pendientes y en curso).
  for (const [dayIndex, day] of futureDays.entries()) {
    const times = timesFor(dayIndex, day, false);
    for (let slot = 0; slot < 2; slot += 1) {
      const status: BookingDisplayStatus =
        slot === 0
          ? "confirmed"
          : dayIndex === 0
            ? "in_progress"
            : dayIndex % 2 === 0
              ? "pending"
              : "confirmed";
      const staffIndex = (dayIndex + slot) % staffByIndex.length;
      const staffServices = staffServiceSlugs[staffIndex]!;
      const serviceSlug =
        staffServices[(dayIndex * 3 + slot) % staffServices.length]!;
      await createCentroBooking({
        date: day,
        minuteOfDay: times[slot] ?? times[0]! + slot * 60,
        status,
        source:
          slot === 0
            ? "online"
            : dayIndex % 2 === 0
              ? "whatsapp"
              : "manual",
        staffIndex,
        serviceSlug,
        variantSlug: pickVariantSlug(serviceSlug, dayIndex * 2 + slot),
        customerIndex:
          (dayIndex * 3 + slot + 4) % customers.length,
        notes:
          dayIndex === 0 && slot === 0
            ? "Cliente ficticio: primera visita al centro."
            : null,
      });
    }
  }

  // Reserva resource-only (sin profesional) que ocupa una cabina exclusiva.
  const resourceOnlyDay = nextDateMatching(today, weekdayOpenDays, 9);
  await createCentroBooking({
    date: resourceOnlyDay,
    minuteOfDay: 11 * 60,
    status: "confirmed",
    source: "online",
    staffIndex: null,
    serviceSlug: "alquiler-cabina",
    customerIndex: 8,
    notes: "Reserva de recurso sin profesional (demostración).",
  });

  // Serie recurrente materializada (cada 2 semanas, 3 ocurrencias confirmadas).
  // `createSeries` abre su propia transacción y exige actor con permiso; se
  // usa su planificador canónico `planSeriesOccurrences` y el helper de seed
  // para cada ocurrencia dentro de esta misma transacción.
  const seriesStart = nextDateMatching(today, openDays, 14);
  const seriesPlan = planSeriesOccurrences({
    frequency: "biweekly",
    intervalCount: 1,
    startDate: seriesStart,
    count: 3,
    maxOccurrences: 60,
  });
  const seriesVariant = variants.get("manicura:semipermanente")!;
  const seriesStaff = staffByIndex[1]!;
  const series = await tx.series.create({
    data: {
      id: "demo-centro-series-1",
      name: "Serie quincenal de manicura (demo)",
      customerId: customers[7]!.id,
      serviceId: services.get("manicura")!.id,
      staffId: seriesStaff.id,
      resourceId: null,
      packId: null,
      frequency: "biweekly",
      intervalCount: 1,
      startDate: new Date(`${seriesStart}T00:00:00.000Z`),
      endDate: null,
      count: 3,
      monthMissingPolicy: "omit",
      timeOfDayMinute: 12 * 60,
      durationMinutes: seriesVariant.durationMinutes,
      source: "online",
      customerNotes: "Serie ficticia de demostración.",
      internalNotes: null,
      status: "active",
      maxOccurrences: 60,
      config: {
        items: [
          {
            serviceId: services.get("manicura")!.id,
            variantId: seriesVariant.id,
            quantity: 1,
          },
        ],
        variantId: seriesVariant.id,
        resourceId: null,
        timeOfDayMinute: 12 * 60,
        skippedMonths: [],
      },
      createdAt: nowDate,
      updatedAt: nowDate,
    },
    select: { id: true },
  });
  for (const [index, date] of seriesPlan.dates.entries()) {
    await createCentroBooking({
      reference: `DEMO-BK-CT-S${String(index + 1).padStart(2, "0")}`,
      date,
      minuteOfDay: 12 * 60,
      status: "confirmed",
      source: "online",
      staffIndex: 1,
      serviceSlug: "manicura",
      variantSlug: "semipermanente",
      customerIndex: 7,
      seriesId: series.id,
      occurrenceKey: `${series.id}:${date}`,
      notes:
        index === 0 ? "Serie ficticia de demostración." : null,
    });
  }

  // Reserva multi-item con pack fijo prorrateable y variantes.
  const packBookingDay = nextDateMatching(today, weekdayOpenDays, 12);
  await createSeedQuoteBookingInTx(tx, {
    reference: "DEMO-BK-CT-PACK",
    customerId: customers[9]!.id,
    staffId: staffByIndex[1]!.id,
    startsAt: localTimeToInstant(packBookingDay, 10 * 60, timezone),
    status: "confirmed",
    source: "online",
    packId: pack.id,
    customerNotes: "Pack facial + manicura (demostración).",
    timezone,
    now: nowDate,
  });

  // Sesiones grupales con plazas y estados de inscripción. Los casos públicos
  // (`createGroupSession`/`enrollGroupSession`) abren su propia transacción y
  // exigen un actor con permiso; el seed corre dentro de `tx` y sin usuarios,
  // por lo que se usan helpers transaccionales con las mismas invariantes.
  const session1Day = nextDateMatching(today, weekdayOpenDays, 10);
  const session2Day = nextDateMatching(today, weekdayOpenDays, 17);
  const taller = services.get("taller-automaquillaje")!;
  const session1Id = "demo-centro-group-session-1";
  const session2Id = "demo-centro-group-session-2";
  await tx.groupSession.create({
    data: {
      id: session1Id,
      name: "Taller de automaquillaje (plazas limitadas)",
      description: "Sesión grupal ficticia de demostración con plazas limitadas.",
      serviceId: taller.id,
      staffId: staffByIndex[0]!.id,
      resourceId: null,
      startsAt: localTimeToInstant(session1Day, 18 * 60, timezone),
      endsAt: localTimeToInstant(session1Day, 20 * 60, timezone),
      capacityMin: 3,
      capacityMax: 8,
      priceMode: "per_place",
      priceCents: 2500,
      currency: "EUR",
      visibility: "open",
      active: true,
      createdAt: nowDate,
      updatedAt: nowDate,
    },
  });
  await tx.groupSession.create({
    data: {
      id: session2Id,
      name: "Taller de cuidado facial (sesión completa)",
      description: "Sesión grupal ficticia completa para probar lista de espera.",
      serviceId: taller.id,
      staffId: staffByIndex[0]!.id,
      resourceId: null,
      startsAt: localTimeToInstant(session2Day, 11 * 60, timezone),
      endsAt: localTimeToInstant(session2Day, 13 * 60, timezone),
      capacityMin: 2,
      capacityMax: 3,
      priceMode: "per_place",
      priceCents: 3000,
      currency: "EUR",
      visibility: "open",
      active: true,
      createdAt: nowDate,
      updatedAt: nowDate,
    },
  });
  const createEnrollment = async (input: {
    id: string;
    sessionId: string;
    customerIndex: number;
    status: "confirmed" | "pending";
    seatsCount: number;
    seatStartNumber: number;
    holdExpiresAt?: Date | null;
    notes?: string | null;
    participantNames?: Array<string | null>;
  }) => {
    const sessionPriceCents = input.sessionId === session1Id ? 2500 : 3000;
    const totalPriceCents = computeGroupSessionPrice({
      priceMode: "per_place",
      priceCents: sessionPriceCents,
      seatsCount: input.seatsCount,
    });
    await tx.groupSessionEnrollment.create({
      data: {
        id: input.id,
        sessionId: input.sessionId,
        customerId: customers[input.customerIndex]!.id,
        status: input.status,
        seatsCount: input.seatsCount,
        totalPriceCents,
        holdExpiresAt: input.holdExpiresAt ?? null,
        notes: input.notes ?? null,
        createdAt: nowDate,
        updatedAt: nowDate,
      },
    });
    for (let index = 0; index < input.seatsCount; index += 1) {
      await tx.groupSessionSeat.create({
        data: {
          id: `${input.id}-seat-${index + 1}`,
          sessionId: input.sessionId,
          enrollmentId: input.id,
          seatNumber: input.seatStartNumber + index,
          participantName: input.participantNames?.[index] ?? null,
          status: input.status === "confirmed" ? "booked" : "held",
          createdAt: nowDate,
          updatedAt: nowDate,
        },
      });
    }
  };
  await createEnrollment({
    id: "demo-centro-enrollment-1",
    sessionId: session1Id,
    customerIndex: 0,
    status: "confirmed",
    seatsCount: 1,
    seatStartNumber: 1,
  });
  await createEnrollment({
    id: "demo-centro-enrollment-2",
    sessionId: session1Id,
    customerIndex: 1,
    status: "confirmed",
    seatsCount: 2,
    seatStartNumber: 2,
    participantNames: ["Acompañante ficticia 1", null],
    notes: "Inscripción ficticia de dos plazas.",
  });
  await createEnrollment({
    id: "demo-centro-enrollment-3",
    sessionId: session1Id,
    customerIndex: 2,
    status: "pending",
    seatsCount: 1,
    seatStartNumber: 4,
    holdExpiresAt: new Date(nowDate.getTime() + 30 * 60_000),
    notes: "Plaza retenida pendiente de confirmación (demostración).",
  });
  await createEnrollment({
    id: "demo-centro-enrollment-4",
    sessionId: session2Id,
    customerIndex: 3,
    status: "confirmed",
    seatsCount: 2,
    seatStartNumber: 1,
  });
  await createEnrollment({
    id: "demo-centro-enrollment-5",
    sessionId: session2Id,
    customerIndex: 4,
    status: "confirmed",
    seatsCount: 1,
    seatStartNumber: 3,
  });

  // Lista de espera: servicio con oferta activa, sesión completa y recurso invitado.
  // Helpers transaccionales de seed: los casos públicos de waitlist abren su
  // propia transacción y no verían los datos aún no confirmados de `tx`.
  const createSeedWaitlistEntry = (
    args: { data: Prisma.WaitlistEntryUncheckedCreateInput },
  ) => tx.waitlistEntry.create({ data: args.data });
  const createSeedWaitlistOffer = (
    args: { data: Prisma.WaitlistOfferUncheckedCreateInput },
  ) => tx.waitlistOffer.create({ data: args.data });
  const preferredFrom = new Date(`${futureDays[0] ?? today.toString()}T00:00:00.000Z`);
  const preferredTo = new Date(
    `${futureDays[futureDays.length - 1] ?? today.toString()}T00:00:00.000Z`,
  );
  const offerExpiresAt = new Date(nowDate.getTime() + 30 * 60_000);
  await createSeedWaitlistEntry({
    data: {
      id: "demo-centro-waitlist-1",
      customerId: customers[5]!.id,
      targetType: "group_session",
      sessionId: session2Id,
      preferredDateFrom: new Date(`${session2Day}T00:00:00.000Z`),
      preferredDateTo: new Date(`${session2Day}T00:00:00.000Z`),
      partySize: 2,
      status: "waiting",
      notes: "Lista de espera ficticia para sesión completa.",
      createdAt: nowDate,
      updatedAt: nowDate,
    },
  });
  await createSeedWaitlistEntry({
    data: {
      id: "demo-centro-waitlist-2",
      customerId: customers[6]!.id,
      targetType: "service",
      serviceId: services.get("limpieza-facial")!.id,
      staffId: staffByIndex[0]!.id,
      preferredDateFrom: preferredFrom,
      preferredDateTo: preferredTo,
      preferredTimeFrom: 9 * 60,
      preferredTimeTo: 20 * 60,
      partySize: 1,
      status: "offered",
      offerExpiresAt,
      notes: "Oferta ficticia de lista de espera.",
      createdAt: nowDate,
      updatedAt: nowDate,
    },
  });
  await createSeedWaitlistEntry({
    data: {
      id: "demo-centro-waitlist-3",
      guestName: "Persona Invitada",
      guestPhone: "+34000000099",
      guestEmail: "invitada@centroestetica.test",
      targetType: "resource",
      resourceId: resources.get("cabina-facial-1")!.id,
      preferredDateFrom: preferredFrom,
      preferredDateTo: preferredTo,
      preferredTimeFrom: 9 * 60,
      preferredTimeTo: 14 * 60,
      partySize: 1,
      status: "waiting",
      notes: "Entrada de invitada ficticia en lista de espera.",
      createdAt: nowDate,
      updatedAt: nowDate,
    },
  });
  const offerDate = futureDays[1] ?? futureDays[0] ?? today.toString();
  const offerStartsAt = localTimeToInstant(offerDate, 12 * 60, timezone);
  const offerEndsAt = new Date(offerStartsAt.getTime() + 45 * 60_000);
  await createSeedWaitlistOffer({
    data: {
      id: "demo-centro-waitlist-offer-1",
      entryId: "demo-centro-waitlist-2",
      startsAt: offerStartsAt,
      endsAt: offerEndsAt,
      staffId: staffByIndex[0]!.id,
      resourceId: null,
      sessionId: null,
      expiresAt: offerExpiresAt,
      status: "active",
      createdAt: nowDate,
      updatedAt: nowDate,
    },
  });

  // Ausencia, bloqueo manual y bloqueo de recurso de demostración.
  const absenceStart = today.add({ days: 20 });
  await tx.staffAbsence.create({
    data: {
      staffId: "demo-staff-centro-3",
      kind: "vacation",
      startsAt: localTimeToInstant(absenceStart.toString(), 0, timezone),
      endsAt: localTimeToInstant(
        absenceStart.add({ days: 2 }).toString(),
        0,
        timezone,
      ),
      notes: "Vacaciones de demostración (Centro de estética)",
    },
  });
  const blockDay = futureDays[3] ?? today.add({ days: 4 }).toString();
  await tx.manualBlock.create({
    data: {
      staffId: "demo-staff-centro-2",
      startsAt: localTimeToInstant(blockDay, 13 * 60, timezone),
      endsAt: localTimeToInstant(blockDay, 14 * 60, timezone),
      reason: "Formación de demostración (Centro de estética)",
    },
  });
  const resourceBlockDay = futureDays[4] ?? today.add({ days: 5 }).toString();
  await tx.resourceBlock.create({
    data: {
      resourceId: resources.get("lampara-led")!.id,
      kind: "maintenance",
      startsAt: localTimeToInstant(resourceBlockDay, 15 * 60, timezone),
      endsAt: localTimeToInstant(resourceBlockDay, 16 * 60, timezone),
      reason: "Mantenimiento de demostración",
    },
  });
}
