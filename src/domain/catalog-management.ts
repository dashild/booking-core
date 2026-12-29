import { Prisma } from "@prisma/client";
import { prisma } from "../lib/prisma";
import {
  AUDIT_EVENT_TYPES,
  resolveAuditActor,
  writeAuditEvent,
} from "./audit";
import { BookingError } from "./booking-error";
import { readPolicyOverrides } from "./booking-policy";
import { normalizeCatalogTranslations } from "./catalog-translations";
import { requireUserPermission } from "./rbac";


const slugPattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

function cleanName(value: string, label: string, max = 160): string {
  const trimmed = value.trim().slice(0, max);
  if (!trimmed) throw new BookingError(`${label} es obligatorio.`, "invalid");
  return trimmed;
}

function cleanSlug(value: string): string {
  const slug = value.trim().toLowerCase();
  if (!slugPattern.test(slug) || slug.length > 120) {
    throw new BookingError("El slug no es válido.", "invalid");
  }
  return slug;
}

function nullableCents(value: number | null | undefined, label: string): number | null {
  if (value === null || value === undefined) return null;
  if (!Number.isInteger(value) || value < 0 || value > 100_000_000) {
    throw new BookingError(`${label} no es válido.`, "invalid");
  }
  return value;
}

function nullableMinutes(
  value: number | null | undefined,
  label: string,
  min: number,
  max: number,
): number | null {
  if (value === null || value === undefined) return null;
  if (!Number.isInteger(value) || value < min || value > max) {
    throw new BookingError(`${label} no es válido.`, "invalid");
  }
  return value;
}

function nonNegativeInt(value: number, label: string): number {
  if (!Number.isInteger(value) || value < 0 || value > 10_000) {
    throw new BookingError(`${label} no es válido.`, "invalid");
  }
  return value;
}

export async function saveServiceCategoryAdmin(input: {
  actorUserId: string;
  id?: string | null;
  name: string;
  slug: string;
  description?: string | null;
  active?: boolean;
  displayOrder?: number;
  translations?: unknown;
}) {
  const name = cleanName(input.name, "El nombre de la categoría");
  const slug = cleanSlug(input.slug);
  const translations = normalizeCatalogTranslations(input.translations);
  const displayOrder = nonNegativeInt(input.displayOrder ?? 0, "El orden");
  const active = input.active ?? true;
  return prisma.$transaction(async (tx) => {
    await requireUserPermission(tx, input.actorUserId, "service.manage");
    const existing = input.id
      ? await tx.serviceCategory.findUnique({ where: { id: input.id } })
      : null;
    if (input.id && !existing) {
      throw new BookingError("Categoría no encontrada.", "invalid");
    }
    const data = {
      name,
      slug,
      description: input.description?.trim().slice(0, 1000) || null,
      active,
      archivedAt: active ? null : existing?.archivedAt ?? new Date(),
      displayOrder,
      translations: translations as object,
    };
    const row = existing
      ? await tx.serviceCategory.update({ where: { id: existing.id }, data })
      : await tx.serviceCategory.create({ data });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.serviceUpdated,
      entityType: "ServiceCategory",
      entityId: row.id,
      actor: await resolveAuditActor(tx, {
        actorUserId: input.actorUserId,
        channel: "panel",
      }),
      reason: existing ? "Categoría actualizada" : "Categoría creada",
      oldValues: existing
        ? {
            name: existing.name,
            slug: existing.slug,
            active: existing.active,
            displayOrder: existing.displayOrder,
          }
        : undefined,
      newValues: {
        name: row.name,
        slug: row.slug,
        active: row.active,
        displayOrder: row.displayOrder,
      },
    });
    return row;
  });
}

export async function archiveServiceCategoryAdmin(input: {
  actorUserId: string;
  id: string;
}) {
  return prisma.$transaction(async (tx) => {
    await requireUserPermission(tx, input.actorUserId, "service.manage");
    const existing = await tx.serviceCategory.findUnique({ where: { id: input.id } });
    if (!existing) throw new BookingError("Categoría no encontrada.", "invalid");
    const row = await tx.serviceCategory.update({
      where: { id: existing.id },
      data: { active: false, archivedAt: existing.archivedAt ?? new Date() },
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.serviceUpdated,
      entityType: "ServiceCategory",
      entityId: row.id,
      actor: await resolveAuditActor(tx, {
        actorUserId: input.actorUserId,
        channel: "panel",
      }),
      reason: "Categoría archivada",
      oldValues: { active: existing.active },
      newValues: { active: false },
    });
    return row;
  });
}

export async function saveServiceVariantAdmin(input: {
  actorUserId: string;
  id?: string | null;
  serviceId: string;
  name: string;
  slug: string;
  description?: string | null;
  groupKey?: string | null;
  priceCents?: number | null;
  durationMinutes?: number | null;
  bufferBeforeMinutes?: number | null;
  bufferAfterMinutes?: number | null;
  active?: boolean;
  displayOrder?: number;
  translations?: unknown;
}) {
  const name = cleanName(input.name, "El nombre de la variante");
  const slug = cleanSlug(input.slug);
  const translations = normalizeCatalogTranslations(input.translations);
  const groupKey = input.groupKey?.trim().slice(0, 64) || "default";
  const priceCents = nullableCents(input.priceCents, "El precio");
  const durationMinutes = nullableMinutes(input.durationMinutes, "La duración", 1, 1440);
  const bufferBeforeMinutes = nullableMinutes(input.bufferBeforeMinutes, "El margen previo", 0, 1440);
  const bufferAfterMinutes = nullableMinutes(input.bufferAfterMinutes, "El margen posterior", 0, 1440);
  const displayOrder = nonNegativeInt(input.displayOrder ?? 0, "El orden");
  const active = input.active ?? true;
  return prisma.$transaction(async (tx) => {
    await requireUserPermission(tx, input.actorUserId, "service.manage");
    const service = await tx.service.findUnique({
      where: { id: input.serviceId },
      select: { id: true },
    });
    if (!service) throw new BookingError("Servicio no encontrado.", "invalid");
    const existing = input.id
      ? await tx.serviceVariant.findUnique({ where: { id: input.id } })
      : null;
    if (input.id && (!existing || existing.serviceId !== service.id)) {
      throw new BookingError("Variante no encontrada para el servicio.", "invalid");
    }
    const data = {
      serviceId: service.id,
      name,
      slug,
      description: input.description?.trim().slice(0, 1000) || null,
      groupKey,
      priceCents,
      durationMinutes,
      bufferBeforeMinutes,
      bufferAfterMinutes,
      active,
      archivedAt: active ? null : existing?.archivedAt ?? new Date(),
      displayOrder,
      translations: translations as object,
    };
    const row = existing
      ? await tx.serviceVariant.update({ where: { id: existing.id }, data })
      : await tx.serviceVariant.create({ data });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.serviceUpdated,
      entityType: "ServiceVariant",
      entityId: row.id,
      actor: await resolveAuditActor(tx, {
        actorUserId: input.actorUserId,
        channel: "panel",
      }),
      reason: existing ? "Variante actualizada" : "Variante creada",
      oldValues: existing
        ? {
            serviceId: existing.serviceId,
            name: existing.name,
            slug: existing.slug,
            priceCents: existing.priceCents,
            durationMinutes: existing.durationMinutes,
            active: existing.active,
          }
        : undefined,
      newValues: {
        serviceId: row.serviceId,
        name: row.name,
        slug: row.slug,
        priceCents: row.priceCents,
        durationMinutes: row.durationMinutes,
        active: row.active,
      },
    });
    return row;
  });
}

export async function archiveServiceVariantAdmin(input: {
  actorUserId: string;
  id: string;
}) {
  return prisma.$transaction(async (tx) => {
    await requireUserPermission(tx, input.actorUserId, "service.manage");
    const existing = await tx.serviceVariant.findUnique({ where: { id: input.id } });
    if (!existing) throw new BookingError("Variante no encontrada.", "invalid");
    const row = await tx.serviceVariant.update({
      where: { id: existing.id },
      data: { active: false, archivedAt: existing.archivedAt ?? new Date() },
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.serviceUpdated,
      entityType: "ServiceVariant",
      entityId: row.id,
      actor: await resolveAuditActor(tx, {
        actorUserId: input.actorUserId,
        channel: "panel",
      }),
      reason: "Variante archivada",
      oldValues: { active: existing.active },
      newValues: { active: false },
    });
    return row;
  });
}

export interface PackAdminItemInput {
  serviceId: string;
  variantId?: string | null;
  quantity?: number;
  order?: number;
}

export async function savePackAdmin(input: {
  actorUserId: string;
  id?: string | null;
  name: string;
  slug: string;
  description?: string | null;
  pricingMode: "sum" | "fixed";
  fixedPriceCents?: number | null;
  divisible?: boolean;
  active?: boolean;
  displayOrder?: number;
  translations?: unknown;
  items: readonly PackAdminItemInput[];
}) {
  const name = cleanName(input.name, "El nombre del pack");
  const slug = cleanSlug(input.slug);
  const translations = normalizeCatalogTranslations(input.translations);
  const displayOrder = nonNegativeInt(input.displayOrder ?? 0, "El orden");
  const active = input.active ?? true;
  const divisible = input.divisible ?? false;
  const pricingMode = input.pricingMode;
  if (pricingMode !== "sum" && pricingMode !== "fixed") {
    throw new BookingError("Modo de precio del pack no válido.", "invalid");
  }
  const fixedPriceCents =
    pricingMode === "fixed"
      ? nullableCents(input.fixedPriceCents, "El precio fijo")
      : null;
  if (pricingMode === "fixed" && (fixedPriceCents === null || fixedPriceCents < 0)) {
    throw new BookingError("Un pack de precio fijo requiere precio.", "invalid");
  }
  if (input.items.length === 0) {
    throw new BookingError("El pack debe incluir al menos un servicio.", "invalid");
  }
  const seenOrders = new Set<number>();
  const cleanItems = input.items.map((item, index) => {
    const quantity = item.quantity ?? 1;
    const order = item.order ?? index + 1;
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 1000) {
      throw new BookingError("Cantidad de item de pack no válida.", "invalid");
    }
    if (!Number.isInteger(order) || order < 1 || order > 1000 || seenOrders.has(order)) {
      throw new BookingError("Orden de item de pack no válido o duplicado.", "invalid");
    }
    seenOrders.add(order);
    return {
      serviceId: item.serviceId.trim(),
      variantId: item.variantId?.trim() || null,
      quantity,
      order,
    };
  });
  return prisma.$transaction(async (tx) => {
    await requireUserPermission(tx, input.actorUserId, "service.manage");
    const existing = input.id
      ? await tx.pack.findUnique({ where: { id: input.id }, include: { items: true } })
      : null;
    if (input.id && !existing) throw new BookingError("Pack no encontrado.", "invalid");
    const serviceIds = [...new Set(cleanItems.map((item) => item.serviceId))];
    const services = await tx.service.findMany({
      where: { id: { in: serviceIds } },
      select: { id: true },
    });
    if (services.length !== serviceIds.length) {
      throw new BookingError("Algún servicio del pack no existe.", "invalid");
    }
    for (const item of cleanItems) {
      if (!item.variantId) continue;
      const variant = await tx.serviceVariant.findFirst({
        where: { id: item.variantId, serviceId: item.serviceId },
        select: { id: true },
      });
      if (!variant) {
        throw new BookingError("La variante no pertenece al servicio del pack.", "invalid");
      }
    }
    const data = {
      name,
      slug,
      description: input.description?.trim().slice(0, 2000) || null,
      pricingMode,
      fixedPriceCents,
      divisible,
      active,
      archivedAt: active ? null : existing?.archivedAt ?? new Date(),
      displayOrder,
      translations: translations as object,
    };
    const row = existing
      ? await tx.pack.update({ where: { id: existing.id }, data })
      : await tx.pack.create({ data });
    await tx.packItem.deleteMany({ where: { packId: row.id } });
    await tx.packItem.createMany({
      data: cleanItems.map((item) => ({
        packId: row.id,
        serviceId: item.serviceId,
        variantId: item.variantId,
        quantity: item.quantity,
        order: item.order,
      })),
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.serviceUpdated,
      entityType: "Pack",
      entityId: row.id,
      actor: await resolveAuditActor(tx, {
        actorUserId: input.actorUserId,
        channel: "panel",
      }),
      reason: existing ? "Pack actualizado" : "Pack creado",
      oldValues: existing
        ? {
            name: existing.name,
            slug: existing.slug,
            pricingMode: existing.pricingMode,
            fixedPriceCents: existing.fixedPriceCents,
            divisible: existing.divisible,
            active: existing.active,
            itemCount: existing.items.length,
          }
        : undefined,
      newValues: {
        name: row.name,
        slug: row.slug,
        pricingMode: row.pricingMode,
        fixedPriceCents: row.fixedPriceCents,
        divisible: row.divisible,
        active: row.active,
        itemCount: cleanItems.length,
      },
    });
    return row;
  });
}

export async function archivePackAdmin(input: {
  actorUserId: string;
  id: string;
}) {
  return prisma.$transaction(async (tx) => {
    await requireUserPermission(tx, input.actorUserId, "service.manage");
    const existing = await tx.pack.findUnique({ where: { id: input.id } });
    if (!existing) throw new BookingError("Pack no encontrado.", "invalid");
    const row = await tx.pack.update({
      where: { id: existing.id },
      data: { active: false, archivedAt: existing.archivedAt ?? new Date() },
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.serviceUpdated,
      entityType: "Pack",
      entityId: row.id,
      actor: await resolveAuditActor(tx, {
        actorUserId: input.actorUserId,
        channel: "panel",
      }),
      reason: "Pack archivado",
      oldValues: { active: existing.active },
      newValues: { active: false },
    });
    return row;
  });
}

export async function saveServiceCatalogAdmin(input: {
  actorUserId: string;
  id: string;
  name: string;
  slug: string;
  description?: string | null;
  categoryId?: string | null;
  priceCents: number;
  durationMinutes: number;
  bufferBeforeMinutes?: number;
  bufferAfterMinutes?: number;
  bookableOnline?: boolean;
  active?: boolean;
  displayOrder?: number;
  translations?: unknown;
  policyOverrides?: unknown;
}) {
  const name = cleanName(input.name, "El nombre del servicio", 120);
  const slug = cleanSlug(input.slug);
  const policyOverrides = readPolicyOverrides(input.policyOverrides);
  const priceCents = nullableCents(input.priceCents, "El precio");
  if (priceCents === null) throw new BookingError("El precio es obligatorio.", "invalid");
  const durationMinutes = nullableMinutes(input.durationMinutes, "La duración", 1, 1440);
  if (durationMinutes === null) throw new BookingError("La duración es obligatoria.", "invalid");
  const bufferBeforeMinutes = nullableMinutes(input.bufferBeforeMinutes ?? 0, "El margen previo", 0, 1440) ?? 0;
  const bufferAfterMinutes = nullableMinutes(input.bufferAfterMinutes ?? 0, "El margen posterior", 0, 1440) ?? 0;
  const displayOrder = nonNegativeInt(input.displayOrder ?? 0, "El orden");
  const translations = normalizeCatalogTranslations(input.translations);
  const active = input.active ?? true;
  const bookableOnline = input.bookableOnline ?? true;
  return prisma.$transaction(async (tx) => {
    await requireUserPermission(tx, input.actorUserId, "service.manage");
    const existing = await tx.service.findUnique({ where: { id: input.id } });
    if (!existing) throw new BookingError("Servicio no encontrado.", "invalid");
    if (input.categoryId) {
      const category = await tx.serviceCategory.findUnique({
        where: { id: input.categoryId },
        select: { id: true },
      });
      if (!category) throw new BookingError("Categoría no encontrada.", "invalid");
    }
    const row = await tx.service.update({
      where: { id: existing.id },
      data: {
        name,
        slug,
        description: input.description?.trim().slice(0, 2000) || null,
        categoryId: input.categoryId || null,
        priceCents,
        durationMinutes,
        bufferBeforeMinutes,
        bufferAfterMinutes,
        bookableOnline,
        active,
        archivedAt: active ? null : existing.archivedAt ?? new Date(),
        displayOrder,
        translations: translations as object,
        policyOverrides:
          Object.keys(policyOverrides).length > 0
            ? (policyOverrides as Prisma.InputJsonValue)
            : Prisma.JsonNull,
      },
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.serviceUpdated,
      entityType: "Service",
      entityId: row.id,
      actor: await resolveAuditActor(tx, {
        actorUserId: input.actorUserId,
        channel: "panel",
      }),
      reason: "Servicio actualizado desde catálogo",
      oldValues: {
        name: existing.name,
        slug: existing.slug,
        categoryId: existing.categoryId,
        priceCents: existing.priceCents,
        durationMinutes: existing.durationMinutes,
        bookableOnline: existing.bookableOnline,
        active: existing.active,
        displayOrder: existing.displayOrder,
      },
      newValues: {
        name: row.name,
        slug: row.slug,
        categoryId: row.categoryId,
        priceCents: row.priceCents,
        durationMinutes: row.durationMinutes,
        bufferBeforeMinutes: row.bufferBeforeMinutes,
        bufferAfterMinutes: row.bufferAfterMinutes,
        bookableOnline: row.bookableOnline,
        active: row.active,
        displayOrder: row.displayOrder,
      },
    });
    return row;
  });
}
