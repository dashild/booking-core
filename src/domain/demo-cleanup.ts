import type { Prisma } from "@prisma/client";

import {
  DEMO_TEMPLATE_SLUGS,
  resolveDemoTemplateSlug,
  type DemoTemplateSlug,
} from "../lib/demo";

interface DemoServiceSignature {
  slug: string;
  name: string;
  priceCents: number;
  durationMinutes: number;
}

interface DemoCleanupConfig {
  templateSlug: DemoTemplateSlug;
  demoMarkers: {
    name: string;
    email: string;
    address: string;
    taxId: string;
  };
  customerIds: readonly string[];
  staffIds: readonly string[];
  serviceIds: readonly string[];
  serviceSignatures: readonly DemoServiceSignature[];
  bookingReferencePrefix: string;
  bookingReferenceExcludePrefix?: string;
  categoryIds: readonly string[];
  packIds: readonly string[];
  resourceGroupIds: readonly string[];
  resourceIds: readonly string[];
  groupSessionIds: readonly string[];
  seriesIds: readonly string[];
  waitlistEntryIds: readonly string[];
  absenceNotes: readonly string[];
  manualBlockReasons: readonly string[];
  resourceBlockReasons: readonly string[];
}

const DEMO_ADDRESS = "Calle de la Demostración 0";

function numberedIds(prefix: string, count: number): string[] {
  return Array.from({ length: count }, (_, index) => `${prefix}${index + 1}`);
}

const DEMO_CLEANUP_CONFIGS: Record<DemoTemplateSlug, DemoCleanupConfig> = {
  "norte-barberia": {
    templateSlug: "norte-barberia",
    demoMarkers: {
      name: "Norte Barbería",
      email: "hola@nortebarberia.test",
      address: DEMO_ADDRESS,
      taxId: "B00000000",
    },
    customerIds: numberedIds("demo-customer-", 20),
    staffIds: ["demo-staff-1", "demo-staff-2", "demo-staff-3"],
    serviceIds: [],
    serviceSignatures: [
      {
        slug: "corte-de-cabello",
        name: "Corte clásico",
        priceCents: 1800,
        durationMinutes: 30,
      },
      {
        slug: "degradado-fade",
        name: "Degradado / Fade",
        priceCents: 2000,
        durationMinutes: 35,
      },
      {
        slug: "arreglo-de-barba",
        name: "Arreglo de barba",
        priceCents: 1200,
        durationMinutes: 20,
      },
      {
        slug: "corte-y-barba",
        name: "Corte + barba",
        priceCents: 2800,
        durationMinutes: 50,
      },
      {
        slug: "afeitado-clasico",
        name: "Afeitado a navaja",
        priceCents: 1800,
        durationMinutes: 30,
      },
      {
        slug: "corte-infantil",
        name: "Corte infantil",
        priceCents: 1200,
        durationMinutes: 25,
      },
    ],
    bookingReferencePrefix: "DEMO-BK-",
    bookingReferenceExcludePrefix: "DEMO-BK-CT-",
    categoryIds: [],
    packIds: [],
    resourceGroupIds: [],
    resourceIds: [],
    groupSessionIds: [],
    seriesIds: [],
    waitlistEntryIds: [],
    absenceNotes: ["Vacaciones de demostración"],
    manualBlockReasons: ["Formación de demostración"],
    resourceBlockReasons: [],
  },
  "centro-estetica": {
    templateSlug: "centro-estetica",
    demoMarkers: {
      name: "Centro de Estética Lienzo",
      email: "hola@centroestetica.test",
      address: DEMO_ADDRESS,
      taxId: "B00000002",
    },
    customerIds: numberedIds("demo-customer-centro-", 20),
    staffIds: [
      "demo-staff-centro-1",
      "demo-staff-centro-2",
      "demo-staff-centro-3",
    ],
    serviceIds: [
      "demo-centro-service-limpieza-facial",
      "demo-centro-service-manicura",
      "demo-centro-service-depilacion",
      "demo-centro-service-masaje",
      "demo-centro-service-alquiler-cabina",
      "demo-centro-service-taller",
    ],
    serviceSignatures: [],
    bookingReferencePrefix: "DEMO-BK-CT-",
    categoryIds: [
      "demo-centro-cat-faciales",
      "demo-centro-cat-manicura",
      "demo-centro-cat-cabinas",
    ],
    packIds: ["demo-centro-pack-facial-manicura"],
    resourceGroupIds: ["demo-centro-resource-group-cabinas"],
    resourceIds: [
      "demo-centro-resource-cabina-1",
      "demo-centro-resource-cabina-2",
      "demo-centro-resource-lampara",
      "demo-centro-resource-lavabo",
      "demo-centro-resource-camilla",
    ],
    groupSessionIds: [
      "demo-centro-group-session-1",
      "demo-centro-group-session-2",
    ],
    seriesIds: ["demo-centro-series-1"],
    waitlistEntryIds: [
      "demo-centro-waitlist-1",
      "demo-centro-waitlist-2",
      "demo-centro-waitlist-3",
    ],
    absenceNotes: ["Vacaciones de demostración (Centro de estética)"],
    manualBlockReasons: ["Formación de demostración (Centro de estética)"],
    resourceBlockReasons: ["Mantenimiento de demostración"],
  },
};

export interface DemoCleanupResult {
  templates: DemoTemplateSlug[];
  skipped: DemoTemplateSlug[];
  bookings: number;
  customers: number;
  staff: number;
  services: number;
  absences: number;
  blocks: number;
  resources: number;
  resourceGroups: number;
  resourceBlocks: number;
  packs: number;
  categories: number;
  series: number;
  groupSessions: number;
  waitlistEntries: number;
}

export interface DemoCleanupSettingsSnapshot {
  templateSlug?: string | null;
  name?: string | null;
  email?: string | null;
  address?: string | null;
  taxId?: string | null;
}

/**
 * La limpieza por slug solo se permite si BusinessSettings identifica la demo:
 * templateSlug correcto y al menos 2 marcadores ficticios del seed. Así una
 * base real con el slug por defecto o un servicio real con slug genérico no
 * puede coincidir por accidente.
 */
export function matchesDemoCleanupSettings(
  settings: DemoCleanupSettingsSnapshot | null | undefined,
  templateSlug: DemoTemplateSlug,
): boolean {
  const config = DEMO_CLEANUP_CONFIGS[templateSlug];
  if (!settings || settings.templateSlug !== config.templateSlug) return false;
  let markers = 0;
  if (settings.name === config.demoMarkers.name) markers += 1;
  if (settings.email === config.demoMarkers.email) markers += 1;
  if (settings.address === config.demoMarkers.address) markers += 1;
  if (settings.taxId === config.demoMarkers.taxId) markers += 1;
  return markers >= 2;
}

function parseSelectionValue(value: string, source: string): DemoTemplateSlug[] {
  const normalized = value.trim().toLowerCase();
  if (normalized === "all" || normalized === "both") {
    return [...DEMO_TEMPLATE_SLUGS];
  }
  try {
    return [resolveDemoTemplateSlug(normalized)];
  } catch {
    throw new Error(
      `${source} no válido: «${value}». Valores permitidos: ${DEMO_TEMPLATE_SLUGS.join(", ")}, all.`,
    );
  }
}

export function parseDemoCleanupTemplateArg(
  argv: readonly string[] = [],
): string | null {
  let template: string | null = null;
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index]!;
    if (arg === "--template") {
      const value = argv[index + 1];
      if (!value || value.startsWith("--")) {
        throw new Error(
          "Falta el valor de --template: usa norte-barberia, centro-estetica o all.",
        );
      }
      template = value;
      index += 1;
      continue;
    }
    if (arg.startsWith("--template=")) {
      const value = arg.slice("--template=".length);
      if (!value.trim()) {
        throw new Error(
          "Falta el valor de --template: usa norte-barberia, centro-estetica o all.",
        );
      }
      template = value;
      continue;
    }
    throw new Error(
      `Argumento no reconocido: «${arg}». Uso: pnpm demo:cleanup -- --template norte-barberia|centro-estetica|all`,
    );
  }
  return template;
}

/**
 * Plantilla a limpiar:
 * 1. `--template <slug|all>` si se pasa por CLI;
 * 2. si no, `DEMO_TEMPLATE_SLUG` (slug o `all`);
 * 3. si ninguno está definido, limpia ambas plantillas ficticias de forma segura.
 */
export function resolveDemoCleanupTargets(input: {
  argv?: readonly string[];
  envTemplate?: string | null;
} = {}): DemoTemplateSlug[] {
  const cliTemplate = parseDemoCleanupTemplateArg(input.argv ?? []);
  if (cliTemplate !== null) {
    return parseSelectionValue(cliTemplate, "--template");
  }
  const envTemplate = (input.envTemplate ?? "").trim();
  if (envTemplate) {
    return parseSelectionValue(envTemplate, "DEMO_TEMPLATE_SLUG");
  }
  return [...DEMO_TEMPLATE_SLUGS];
}

export function demoCleanupExpected(
  targets: readonly DemoTemplateSlug[],
): {
  staff: number;
  services: number;
  resources: number;
  packs: number;
  resourceGroups: number;
  categories: number;
} {
  const unique = [...new Set(targets)];
  return unique.reduce(
    (totals, target) => {
      const config = DEMO_CLEANUP_CONFIGS[target];
      return {
        staff: totals.staff + config.staffIds.length,
        services:
          totals.services +
          config.serviceIds.length +
          config.serviceSignatures.length,
        resources: totals.resources + config.resourceIds.length,
        packs: totals.packs + config.packIds.length,
        resourceGroups: totals.resourceGroups + config.resourceGroupIds.length,
        categories: totals.categories + config.categoryIds.length,
      };
    },
    {
      staff: 0,
      services: 0,
      resources: 0,
      packs: 0,
      resourceGroups: 0,
      categories: 0,
    },
  );
}

async function cleanupTemplate(
  tx: Prisma.TransactionClient,
  config: DemoCleanupConfig,
  result: DemoCleanupResult,
): Promise<void> {
  const settings = await tx.businessSettings.findUnique({
    where: { id: 1 },
    select: {
      templateSlug: true,
      name: true,
      email: true,
      address: true,
      taxId: true,
    },
  });
  if (!matchesDemoCleanupSettings(settings, config.templateSlug)) {
    result.skipped.push(config.templateSlug);
    return;
  }

  // Reservas demo: por IDs de clientes ficticios o referencias demo exactas.
  const bookingFilters: Prisma.BookingWhereInput[] = [
    { customerId: { in: [...config.customerIds] } },
  ];
  if (config.bookingReferencePrefix) {
    bookingFilters.push(
      config.bookingReferenceExcludePrefix
        ? {
            AND: [
              { reference: { startsWith: config.bookingReferencePrefix } },
              {
                NOT: {
                  reference: {
                    startsWith: config.bookingReferenceExcludePrefix,
                  },
                },
              },
            ],
          }
        : { reference: { startsWith: config.bookingReferencePrefix } },
    );
  }
  const bookings = await tx.booking.deleteMany({
    where: { OR: bookingFilters },
  });
  result.bookings += bookings.count;

  if (config.waitlistEntryIds.length > 0) {
    const waitlist = await tx.waitlistEntry.deleteMany({
      where: {
        OR: [
          { id: { in: [...config.waitlistEntryIds] } },
          { customerId: { in: [...config.customerIds] } },
        ],
      },
    });
    result.waitlistEntries += waitlist.count;
  }

  if (config.groupSessionIds.length > 0) {
    const sessions = await tx.groupSession.deleteMany({
      where: { id: { in: [...config.groupSessionIds] } },
    });
    result.groupSessions += sessions.count;
  }

  const seriesFilters: Prisma.SeriesWhereInput[] = [];
  if (config.seriesIds.length > 0) {
    seriesFilters.push({ id: { in: [...config.seriesIds] } });
  }
  if (config.customerIds.length > 0) {
    seriesFilters.push({ customerId: { in: [...config.customerIds] } });
  }
  if (seriesFilters.length > 0) {
    const series = await tx.series.deleteMany({
      where: {
        OR: seriesFilters,
        bookings: { none: {} },
      },
    });
    result.series += series.count;
  }

  if (config.resourceBlockReasons.length > 0 && config.resourceIds.length > 0) {
    const resourceBlocks = await tx.resourceBlock.deleteMany({
      where: {
        OR: config.resourceBlockReasons.map((reason) => ({
          reason,
          resourceId: { in: [...config.resourceIds] },
        })),
      },
    });
    result.resourceBlocks += resourceBlocks.count;
  }

  if (config.absenceNotes.length > 0) {
    const absences = await tx.staffAbsence.deleteMany({
      where: { notes: { in: [...config.absenceNotes] } },
    });
    result.absences += absences.count;
  }

  if (config.manualBlockReasons.length > 0) {
    const blocks = await tx.manualBlock.deleteMany({
      where: { reason: { in: [...config.manualBlockReasons] } },
    });
    result.blocks += blocks.count;
  }

  if (config.packIds.length > 0) {
    const packs = await tx.pack.deleteMany({
      where: {
        id: { in: [...config.packIds] },
        bookings: { none: {} },
        series: { none: {} },
      },
    });
    result.packs += packs.count;
  }

  // Las relaciones StaffService explícitas de profesionales demo se eliminan
  // antes de borrar servicios; así el guard `staffServices: none` protege
  // servicios demo que un profesional real siguiera teniendo asignados.
  if (config.staffIds.length > 0) {
    await tx.staffService.deleteMany({
      where: { staffId: { in: [...config.staffIds] } },
    });
  }

  const serviceFilters: Prisma.ServiceWhereInput[] = [];
  if (config.serviceIds.length > 0) {
    serviceFilters.push({ id: { in: [...config.serviceIds] } });
  }
  for (const signature of config.serviceSignatures) {
    serviceFilters.push({
      slug: signature.slug,
      name: signature.name,
      priceCents: signature.priceCents,
      durationMinutes: signature.durationMinutes,
    });
  }
  if (serviceFilters.length > 0) {
    const services = await tx.service.deleteMany({
      where: {
        OR: serviceFilters,
        bookingItems: { none: {} },
        staffServices: { none: {} },
        series: { none: {} },
        packItems: { none: {} },
        groupSessions: { none: {} },
        waitlistEntries: { none: {} },
      },
    });
    result.services += services.count;
  }

  if (config.resourceGroupIds.length > 0) {
    const resourceGroups = await tx.resourceGroup.deleteMany({
      where: {
        id: { in: [...config.resourceGroupIds] },
        requirements: { none: {} },
      },
    });
    result.resourceGroups += resourceGroups.count;
  }

  if (config.resourceIds.length > 0) {
    const resources = await tx.resource.deleteMany({
      where: {
        id: { in: [...config.resourceIds] },
        requirements: { none: {} },
        exclusiveAllocations: { none: {} },
        sharedUsages: { none: {} },
        blocks: { none: {} },
        scheduleRules: { none: {} },
        scheduleSeasons: { none: {} },
        scheduleExceptions: { none: {} },
        groupMembers: { none: {} },
        groupSessions: { none: {} },
        series: { none: {} },
        waitlistEntries: { none: {} },
        waitlistOffers: { none: {} },
      },
    });
    result.resources += resources.count;
  }

  if (config.staffIds.length > 0) {
    const staff = await tx.staff.deleteMany({
      where: {
        id: { in: [...config.staffIds] },
        staffServices: { none: {} },
        bookingItems: { none: {} },
        bookingEnvelopes: { none: {} },
        bookingGaps: { none: {} },
        allocations: { none: {} },
        holds: { none: {} },
        groupSessions: { none: {} },
        series: { none: {} },
        waitlistEntries: { none: {} },
        waitlistOffers: { none: {} },
      },
    });
    result.staff += staff.count;
  }

  if (config.customerIds.length > 0) {
    // CustomerContact es la única autoridad de contacto: se eliminan los
    // contactos de los clientes demo antes de borrarlos (sin columnas
    // Customer.phone/email inexistentes en el modelo único).
    await tx.customerContact.deleteMany({
      where: { customerId: { in: [...config.customerIds] } },
    });
    const customers = await tx.customer.deleteMany({
      where: {
        id: { in: [...config.customerIds] },
        contacts: { none: {} },
        bookings: { none: {} },
        series: { none: {} },
        groupSessionEnrollments: { none: {} },
        waitlistEntries: { none: {} },
        holds: { none: {} },
        blockEvents: { none: {} },
        mergeSources: { none: {} },
        mergeTargets: { none: {} },
      },
    });
    result.customers += customers.count;
  }

  if (config.categoryIds.length > 0) {
    const categories = await tx.serviceCategory.deleteMany({
      where: {
        id: { in: [...config.categoryIds] },
        services: { none: {} },
      },
    });
    result.categories += categories.count;
  }
}

/**
 * Elimina solo datos ficticios de las plantillas indicadas, respetando
 * cualquier fila con referencias reales y sin tocar BusinessSettings. Si
 * BusinessSettings no acredita los marcadores demo de la plantilla, no borra
 * nada y la marca en `skipped`.
 */
export async function cleanupDemoData(
  tx: Prisma.TransactionClient,
  targets: readonly DemoTemplateSlug[] = [...DEMO_TEMPLATE_SLUGS],
): Promise<DemoCleanupResult> {
  const uniqueTargets = [...new Set(targets)];
  const result: DemoCleanupResult = {
    templates: uniqueTargets,
    skipped: [],
    bookings: 0,
    customers: 0,
    staff: 0,
    services: 0,
    absences: 0,
    blocks: 0,
    resources: 0,
    resourceGroups: 0,
    resourceBlocks: 0,
    packs: 0,
    categories: 0,
    series: 0,
    groupSessions: 0,
    waitlistEntries: 0,
  };
  // Serializa cleanup con seed/reset cooperantes sobre la misma base demo.
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(734002026)`;
  for (const target of uniqueTargets) {
    await cleanupTemplate(tx, DEMO_CLEANUP_CONFIGS[target], result);
  }
  return result;
}
