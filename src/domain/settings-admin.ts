import type { Prisma } from "@prisma/client";

import { prisma } from "../lib/prisma";
import {
  AUDIT_EVENT_TYPES,
  computeChangedFields,
  resolveAuditActor,
  writeAuditEvent,
} from "./audit";

export async function saveBusinessSettingsWithAudit(input: {
  data: Prisma.BusinessSettingsUncheckedUpdateInput;
  actorUserId: string;
  actorRole?: string | null;
  reason?: string | null;
}) {
  return prisma.$transaction(async (tx) => {
    const before = await tx.businessSettings.findUnique({ where: { id: 1 } });
    const after = await tx.businessSettings.upsert({
      where: { id: 1 },
      update: input.data,
      create: {
        id: 1,
        name: "Mi negocio",
        ...input.data,
      } as Prisma.BusinessSettingsUncheckedCreateInput,
    });
    const changedFields = computeChangedFields(before, after);
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.settingsUpdated,
      entityType: "BusinessSettings",
      entityId: "1",
      actor: await resolveAuditActor(tx, {
        actorUserId: input.actorUserId,
        actorRole: input.actorRole ?? null,
        channel: "panel",
      }),
      reason: input.reason ?? "Configuración del negocio actualizada",
      oldValues: before ?? null,
      newValues: {
        ...after,
        changedFields,
      },
      customerVisible: false,
    });
    return after;
  });
}

export async function addBusinessHourWithAudit(input: {
  dayOfWeek: number;
  opensMinute: number;
  closesMinute: number;
  actorUserId: string;
}) {
  return prisma.$transaction(async (tx) => {
    const created = await tx.businessHour.create({
      data: {
        dayOfWeek: input.dayOfWeek,
        opensMinute: input.opensMinute,
        closesMinute: input.closesMinute,
      },
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.scheduleUpdated,
      entityType: "BusinessHour",
      entityId: created.id,
      actor: await resolveAuditActor(tx, {
        actorUserId: input.actorUserId,
        channel: "panel",
      }),
      reason: "Franja horaria del negocio añadida",
      newValues: {
        dayOfWeek: created.dayOfWeek,
        opensMinute: created.opensMinute,
        closesMinute: created.closesMinute,
      },
      customerVisible: false,
    });
    return created;
  });
}

export async function deleteBusinessHourWithAudit(input: {
  id: string;
  actorUserId: string;
}) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.businessHour.findUnique({ where: { id: input.id } });
    if (!existing) return null;
    await tx.businessHour.delete({ where: { id: existing.id } });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.scheduleUpdated,
      entityType: "BusinessHour",
      entityId: existing.id,
      actor: await resolveAuditActor(tx, {
        actorUserId: input.actorUserId,
        channel: "panel",
      }),
      reason: "Franja horaria del negocio eliminada",
      oldValues: {
        dayOfWeek: existing.dayOfWeek,
        opensMinute: existing.opensMinute,
        closesMinute: existing.closesMinute,
      },
      customerVisible: false,
    });
    return existing;
  });
}
