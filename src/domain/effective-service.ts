import type { Prisma, PrismaClient } from "@prisma/client";

import { resolveEffectiveService, type EffectiveServiceValues } from "./catalog";

type DbClient = Prisma.TransactionClient | PrismaClient;

export interface ResolvedStaffService {
  service: {
    id: string;
    name: string;
    slug: string;
    priceCents: number;
    durationMinutes: number;
    bufferAfterMinutes: number;
    bufferBeforeMinutes: number;
    active: boolean;
    bookableOnline: boolean;
    archivedAt: Date | null;
    policyOverrides: Prisma.JsonValue | null;
  };
  staff: {
    id: string;
    firstName: string;
    lastName: string;
    active: boolean;
    publiclyBookable: boolean;
    archivedAt: Date | null;
  } | null;
  staffService: {
    id: string;
    enabled: boolean;
    archivedAt: Date | null;
    policyOverrides: Prisma.JsonValue | null;
  } | null;
  variant: { id: string; name: string } | null;
  effective: EffectiveServiceValues;
}

function baseServiceValues(service: {
  priceCents: number;
  durationMinutes: number;
  bufferAfterMinutes: number;
  bufferBeforeMinutes: number;
  bookableOnline: boolean;
  active: boolean;
  archivedAt: Date | null;
}) {
  return {
    priceCents: service.priceCents,
    durationMinutes: service.durationMinutes,
    bufferBeforeMinutes: service.bufferBeforeMinutes,
    bufferAfterMinutes: service.bufferAfterMinutes,
    bookableOnline: service.bookableOnline,
    active: service.active,
    archivedAt: service.archivedAt,
  };
}

/**
 * Resuelve el servicio efectivo de un profesional concreto (StaffService y
 * StaffServiceVariant) usando el evaluador puro `resolveEffectiveService`.
 */
export async function resolveStaffService(
  db: DbClient,
  input: { staffId: string; serviceId: string; variantId?: string | null },
): Promise<ResolvedStaffService | null> {
  const service = await db.service.findUnique({
    where: { id: input.serviceId },
    select: {
      id: true,
      name: true,
      slug: true,
      priceCents: true,
      durationMinutes: true,
      bufferAfterMinutes: true,
      bufferBeforeMinutes: true,
      active: true,
      bookableOnline: true,
      archivedAt: true,
      policyOverrides: true,
    },
  });
  if (!service) return null;
  const staff = await db.staff.findUnique({
    where: { id: input.staffId },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      active: true,
      publiclyBookable: true,
      archivedAt: true,
    },
  });
  const staffService = await db.staffService.findUnique({
    where: {
      staffId_serviceId: {
        staffId: input.staffId,
        serviceId: input.serviceId,
      },
    },
    select: {
      id: true,
      enabled: true,
      archivedAt: true,
      priceCents: true,
      durationMinutes: true,
      bufferBeforeMinutes: true,
      bufferAfterMinutes: true,
      bookableOnline: true,
      policyOverrides: true,
      variants: true,
    },
  });
  const variant = input.variantId
    ? await db.serviceVariant.findFirst({
        where: { id: input.variantId, serviceId: input.serviceId },
        select: {
          id: true,
          name: true,
          active: true,
          archivedAt: true,
          priceCents: true,
          durationMinutes: true,
          bufferBeforeMinutes: true,
          bufferAfterMinutes: true,
        },
      })
    : null;
  const staffServiceVariant =
    variant && staffService
      ? staffService.variants.find((entry) => entry.variantId === variant.id) ?? null
      : null;
  const effective = resolveEffectiveService({
    service: baseServiceValues(service),
    variant: variant
      ? {
          active: variant.active,
          archivedAt: variant.archivedAt,
          priceCents: variant.priceCents,
          durationMinutes: variant.durationMinutes,
          bufferBeforeMinutes: variant.bufferBeforeMinutes,
          bufferAfterMinutes: variant.bufferAfterMinutes,
        }
      : null,
    staffService: staffService
      ? {
          enabled: staffService.enabled,
          archivedAt: staffService.archivedAt,
          priceCents: staffService.priceCents,
          durationMinutes: staffService.durationMinutes,
          bufferBeforeMinutes: staffService.bufferBeforeMinutes,
          bufferAfterMinutes: staffService.bufferAfterMinutes,
          bookableOnline: staffService.bookableOnline,
        }
      : null,
    staffServiceVariant: staffServiceVariant
      ? {
          enabled: staffServiceVariant.enabled,
          archivedAt: staffServiceVariant.archivedAt,
          priceCents: staffServiceVariant.priceCents,
          durationMinutes: staffServiceVariant.durationMinutes,
          bufferBeforeMinutes: staffServiceVariant.bufferBeforeMinutes,
          bufferAfterMinutes: staffServiceVariant.bufferAfterMinutes,
        }
      : null,
  });
  return {
    service,
    staff,
    staffService: staffService
      ? {
          id: staffService.id,
          enabled: staffService.enabled,
          archivedAt: staffService.archivedAt,
          policyOverrides: staffService.policyOverrides,
        }
      : null,
    variant: variant ? { id: variant.id, name: variant.name } : null,
    effective,
  };
}

/**
 * Resuelve en lote el servicio efectivo de varios profesionales (sin variante
 * seleccionada) para el motor de disponibilidad.
 */
export async function resolveEffectiveForStaffIds(
  db: DbClient,
  input: { staffIds: readonly string[]; serviceId: string; variantId?: string | null },
): Promise<Map<string, EffectiveServiceValues>> {
  const result = new Map<string, EffectiveServiceValues>();
  if (input.staffIds.length === 0) return result;
  const service = await db.service.findUnique({
    where: { id: input.serviceId },
    select: {
      priceCents: true,
      durationMinutes: true,
      bufferAfterMinutes: true,
      bufferBeforeMinutes: true,
      bookableOnline: true,
      active: true,
      archivedAt: true,
    },
  });
  if (!service) return result;
  const variant = input.variantId
    ? await db.serviceVariant.findFirst({
        where: { id: input.variantId, serviceId: input.serviceId },
        select: {
          id: true,
          active: true,
          archivedAt: true,
          priceCents: true,
          durationMinutes: true,
          bufferBeforeMinutes: true,
          bufferAfterMinutes: true,
        },
      })
    : null;
  if (input.variantId && !variant) return result;
  const staffServices = await db.staffService.findMany({
    where: {
      staffId: { in: [...input.staffIds] },
      serviceId: input.serviceId,
    },
    select: {
      staffId: true,
      enabled: true,
      archivedAt: true,
      priceCents: true,
      durationMinutes: true,
      bufferBeforeMinutes: true,
      bufferAfterMinutes: true,
      bookableOnline: true,
      variants: variant
        ? {
            where: { variantId: variant.id },
            select: {
              enabled: true,
              archivedAt: true,
              priceCents: true,
              durationMinutes: true,
              bufferBeforeMinutes: true,
              bufferAfterMinutes: true,
            },
          }
        : false,
    },
  });
  const base = baseServiceValues(service);
  const variantLayer = variant
    ? {
        active: variant.active,
        archivedAt: variant.archivedAt,
        priceCents: variant.priceCents,
        durationMinutes: variant.durationMinutes,
        bufferBeforeMinutes: variant.bufferBeforeMinutes,
        bufferAfterMinutes: variant.bufferAfterMinutes,
      }
    : null;
  for (const row of staffServices) {
    const override = variant && Array.isArray(row.variants) ? row.variants[0] ?? null : null;
    result.set(
      row.staffId,
      resolveEffectiveService({
        service: base,
        variant: variantLayer,
        staffService: {
          enabled: row.enabled,
          archivedAt: row.archivedAt,
          priceCents: row.priceCents,
          durationMinutes: row.durationMinutes,
          bufferBeforeMinutes: row.bufferBeforeMinutes,
          bufferAfterMinutes: row.bufferAfterMinutes,
          bookableOnline: row.bookableOnline,
        },
        staffServiceVariant: override
          ? {
              enabled: override.enabled,
              archivedAt: override.archivedAt,
              priceCents: override.priceCents,
              durationMinutes: override.durationMinutes,
              bufferBeforeMinutes: override.bufferBeforeMinutes,
              bufferAfterMinutes: override.bufferAfterMinutes,
            }
          : null,
      }),
    );
  }
  return result;
}
