import { Prisma, type PrismaClient } from "@prisma/client";

import { prisma } from "../lib/prisma";
import { resolveEffectiveService } from "./catalog";
import { BookingError } from "./booking-error";
import { resolveStaffService } from "./effective-service";
import { requireUserPermission } from "./rbac";
import { readPolicyOverrides } from "./booking-policy";

type DbClient = Prisma.TransactionClient | PrismaClient;

export function assertSingleVariantPerGroup(
  variants: readonly { id: string; groupKey?: string | null }[],
): void {
  const groups = new Set<string>();
  for (const variant of variants) {
    const key = variant.groupKey?.trim() || "default";
    if (groups.has(key)) {
      throw new BookingError(
        "No se puede seleccionar más de una variante del mismo grupo.",
        "invalid",
      );
    }
    groups.add(key);
  }
}

export async function createServiceVariants(
  db: DbClient,
  input: {
    serviceId: string;
    variants: readonly {
      id?: string;
      name: string;
      slug: string;
      groupKey?: string;
      priceCents?: number | null;
      durationMinutes?: number | null;
      bufferBeforeMinutes?: number | null;
      bufferAfterMinutes?: number | null;
      displayOrder?: number;
    }[];
  },
) {
  return db.serviceVariant.createMany({
    data: input.variants.map((variant) => ({
      ...(variant.id ? { id: variant.id } : {}),
      serviceId: input.serviceId,
      name: variant.name.trim(),
      slug: variant.slug.trim(),
      groupKey: variant.groupKey?.trim() || "default",
      priceCents: variant.priceCents ?? null,
      durationMinutes: variant.durationMinutes ?? null,
      bufferBeforeMinutes: variant.bufferBeforeMinutes ?? null,
      bufferAfterMinutes: variant.bufferAfterMinutes ?? null,
      displayOrder: variant.displayOrder ?? 0,
    })),
  });
}

export async function upsertStaffService(
  db: DbClient,
  input: {
    staffId: string;
    serviceId: string;
    enabled?: boolean;
    priceCents?: number | null;
    durationMinutes?: number | null;
    bufferBeforeMinutes?: number | null;
    bufferAfterMinutes?: number | null;
    bookableOnline?: boolean | null;
    policyOverrides?: Prisma.InputJsonValue | null;
  },
) {
  return db.staffService.upsert({
    where: {
      staffId_serviceId: {
        staffId: input.staffId,
        serviceId: input.serviceId,
      },
    },
    update: {
      ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
      ...(input.priceCents !== undefined ? { priceCents: input.priceCents } : {}),
      ...(input.durationMinutes !== undefined
        ? { durationMinutes: input.durationMinutes }
        : {}),
      ...(input.bufferBeforeMinutes !== undefined
        ? { bufferBeforeMinutes: input.bufferBeforeMinutes }
        : {}),
      ...(input.bufferAfterMinutes !== undefined
        ? { bufferAfterMinutes: input.bufferAfterMinutes }
        : {}),
      ...(input.bookableOnline !== undefined
        ? { bookableOnline: input.bookableOnline }
        : {}),
      ...(input.policyOverrides !== undefined
        ? {
            policyOverrides:
              input.policyOverrides === null
                ? Prisma.JsonNull
                : input.policyOverrides,
          }
        : {}),
    },
    create: {
      staffId: input.staffId,
      serviceId: input.serviceId,
      enabled: input.enabled ?? true,
      priceCents: input.priceCents ?? null,
      durationMinutes: input.durationMinutes ?? null,
      bufferBeforeMinutes: input.bufferBeforeMinutes ?? null,
      bufferAfterMinutes: input.bufferAfterMinutes ?? null,
      bookableOnline: input.bookableOnline ?? null,
      policyOverrides:
        input.policyOverrides === undefined || input.policyOverrides === null
          ? Prisma.JsonNull
          : input.policyOverrides,
    },
  });
}

export async function upsertStaffServiceVariant(
  db: DbClient,
  input: {
    staffServiceId: string;
    variantId: string;
    enabled?: boolean;
    priceCents?: number | null;
    durationMinutes?: number | null;
    bufferBeforeMinutes?: number | null;
    bufferAfterMinutes?: number | null;
  },
) {
  const variant = await db.staffServiceVariant.findUnique({
    where: {
      staffServiceId_variantId: {
        staffServiceId: input.staffServiceId,
        variantId: input.variantId,
      },
    },
    select: { id: true },
  });
  if (variant) {
    return db.staffServiceVariant.update({
      where: { id: variant.id },
      data: {
        ...(input.enabled !== undefined ? { enabled: input.enabled } : {}),
        ...(input.priceCents !== undefined ? { priceCents: input.priceCents } : {}),
        ...(input.durationMinutes !== undefined
          ? { durationMinutes: input.durationMinutes }
          : {}),
        ...(input.bufferBeforeMinutes !== undefined
          ? { bufferBeforeMinutes: input.bufferBeforeMinutes }
          : {}),
        ...(input.bufferAfterMinutes !== undefined
          ? { bufferAfterMinutes: input.bufferAfterMinutes }
          : {}),
      },
    });
  }
  return db.staffServiceVariant.create({
    data: {
      staffServiceId: input.staffServiceId,
      variantId: input.variantId,
      enabled: input.enabled ?? true,
      priceCents: input.priceCents ?? null,
      durationMinutes: input.durationMinutes ?? null,
      bufferBeforeMinutes: input.bufferBeforeMinutes ?? null,
      bufferAfterMinutes: input.bufferAfterMinutes ?? null,
    },
  });
}

export async function resolveCatalogSelection(
  db: DbClient,
  input: {
    staffId: string;
    serviceId: string;
    variantIds?: readonly string[];
  },
) {
  if (input.variantIds && input.variantIds.length > 0) {
    const variants = await db.serviceVariant.findMany({
      where: { id: { in: [...input.variantIds] }, serviceId: input.serviceId },
      select: { id: true, groupKey: true, active: true, archivedAt: true },
    });
    if (variants.length !== input.variantIds.length) {
      throw new BookingError("Alguna variante no pertenece al servicio.", "invalid");
    }
    assertSingleVariantPerGroup(variants);
    if (variants.some((variant) => !variant.active || variant.archivedAt)) {
      throw new BookingError("La variante no está disponible.", "unavailable");
    }
  }
  const variantId = input.variantIds?.[0] ?? null;
  const resolved = await resolveStaffService(db, {
    staffId: input.staffId,
    serviceId: input.serviceId,
    variantId,
  });
  if (!resolved || !resolved.effective.enabled) {
    throw new BookingError("Servicio no disponible para el profesional.", "unavailable");
  }
  return resolved;
}

export async function saveCatalogStaffService(
  input: {
    actorUserId: string;
    staffId: string;
    serviceId: string;
    variantId?: string | null;
    enabled?: boolean;
    priceCents?: number | null;
    durationMinutes?: number | null;
    bufferBeforeMinutes?: number | null;
    bufferAfterMinutes?: number | null;
    bookableOnline?: boolean | null;
    policyOverrides?: unknown;
  },
) {
  return prisma.$transaction(async (tx) => {
    await requireUserPermission(tx, input.actorUserId, "service.manage");
    const policyOverrides = input.policyOverrides !== undefined
      ? readPolicyOverrides(input.policyOverrides)
      : undefined;
    const staffService = await upsertStaffService(tx, {
      staffId: input.staffId,
      serviceId: input.serviceId,
      enabled: input.enabled,
      priceCents: input.priceCents,
      durationMinutes: input.durationMinutes,
      bufferBeforeMinutes: input.bufferBeforeMinutes,
      bufferAfterMinutes: input.bufferAfterMinutes,
      bookableOnline: input.bookableOnline,
      policyOverrides:
        policyOverrides !== undefined
          ? (Object.keys(policyOverrides).length > 0
              ? (policyOverrides as Prisma.InputJsonValue)
              : null)
          : undefined,
    });
    if (input.variantId) {
      const variant = await tx.serviceVariant.findFirst({
        where: { id: input.variantId, serviceId: input.serviceId },
        select: { id: true },
      });
      if (!variant) {
        throw new BookingError("Variante no encontrada para el servicio.", "invalid");
      }
      await upsertStaffServiceVariant(tx, {
        staffServiceId: staffService.id,
        variantId: variant.id,
        priceCents: input.priceCents,
        durationMinutes: input.durationMinutes,
        bufferBeforeMinutes: input.bufferBeforeMinutes,
        bufferAfterMinutes: input.bufferAfterMinutes,
      });
    }
    return staffService;
  });
}

export function resolveEffectiveValues(
  service: {
    priceCents: number;
    durationMinutes: number;
    bufferBeforeMinutes: number | null;
    bufferAfterMinutes: number | null;
    bookableOnline?: boolean | null;
    active?: boolean;
    archivedAt?: Date | null;
  },
  layers: {
    variant?: {
      priceCents?: number | null;
      durationMinutes?: number | null;
      bufferBeforeMinutes?: number | null;
      bufferAfterMinutes?: number | null;
      active?: boolean;
      archivedAt?: Date | null;
    } | null;
    staffService?: {
      priceCents?: number | null;
      durationMinutes?: number | null;
      bufferBeforeMinutes?: number | null;
      bufferAfterMinutes?: number | null;
      bookableOnline?: boolean | null;
      enabled?: boolean;
      archivedAt?: Date | null;
    } | null;
    staffServiceVariant?: {
      priceCents?: number | null;
      durationMinutes?: number | null;
      bufferBeforeMinutes?: number | null;
      bufferAfterMinutes?: number | null;
      enabled?: boolean;
      archivedAt?: Date | null;
    } | null;
  },
) {
  return resolveEffectiveService({
    service: {
      priceCents: service.priceCents,
      durationMinutes: service.durationMinutes,
      bufferBeforeMinutes: service.bufferBeforeMinutes ?? 0,
      bufferAfterMinutes: service.bufferAfterMinutes ?? 0,
      bookableOnline: service.bookableOnline ?? true,
      active: service.active,
      archivedAt: service.archivedAt,
    },
    variant: layers.variant ?? null,
    staffService: layers.staffService ?? null,
    staffServiceVariant: layers.staffServiceVariant ?? null,
  });
}

export async function createVariantAdmin(input: {
  actorUserId: string;
  serviceId: string;
  name: string;
  slug: string;
  groupKey?: string;
  priceCents?: number | null;
  durationMinutes?: number | null;
  bufferBeforeMinutes?: number | null;
  bufferAfterMinutes?: number | null;
  displayOrder?: number;
}) {
  const name = input.name.trim();
  const slug = input.slug.trim().toLowerCase();
  if (!name || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) {
    throw new BookingError("Nombre o slug de variante no válidos.", "invalid");
  }
  return prisma.$transaction(async (tx) => {
    await requireUserPermission(tx, input.actorUserId, "service.manage");
    const service = await tx.service.findUnique({
      where: { id: input.serviceId },
      select: { id: true },
    });
    if (!service) throw new BookingError("Servicio no encontrado.", "invalid");
    const created = await tx.serviceVariant.create({
      data: {
        serviceId: service.id,
        name: name.slice(0, 160),
        slug,
        groupKey: input.groupKey?.trim() || "default",
        priceCents: input.priceCents ?? null,
        durationMinutes: input.durationMinutes ?? null,
        bufferBeforeMinutes: input.bufferBeforeMinutes ?? null,
        bufferAfterMinutes: input.bufferAfterMinutes ?? null,
        displayOrder: input.displayOrder ?? 0,
      },
    });
    return created;
  });
}

export async function saveStaffServiceVariantAdmin(input: {
  actorUserId: string;
  staffServiceId: string;
  variantId: string;
  enabled?: boolean;
  priceCents?: number | null;
  durationMinutes?: number | null;
  bufferBeforeMinutes?: number | null;
  bufferAfterMinutes?: number | null;
}) {
  return prisma.$transaction(async (tx) => {
    await requireUserPermission(tx, input.actorUserId, "service.manage");
    const staffService = await tx.staffService.findUnique({
      where: { id: input.staffServiceId },
      select: { id: true },
    });
    if (!staffService) {
      throw new BookingError("StaffService no encontrado.", "invalid");
    }
    return upsertStaffServiceVariant(tx, {
      staffServiceId: staffService.id,
      variantId: input.variantId,
      enabled: input.enabled,
      priceCents: input.priceCents,
      durationMinutes: input.durationMinutes,
      bufferBeforeMinutes: input.bufferBeforeMinutes,
      bufferAfterMinutes: input.bufferAfterMinutes,
    });
  });
}
