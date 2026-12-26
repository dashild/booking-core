import { prisma } from "../lib/prisma";
import {
  AUDIT_EVENT_TYPES,
  resolveAuditActor,
  writeAuditEvent,
} from "./audit";

export async function addStaffHourWithAudit(input: {
  staffId: string;
  dayOfWeek: number;
  opensMinute: number;
  closesMinute: number;
  actorUserId: string;
}) {
  return prisma.$transaction(async (tx) => {
    const created = await tx.staffHour.create({
      data: {
        staffId: input.staffId,
        dayOfWeek: input.dayOfWeek,
        opensMinute: input.opensMinute,
        closesMinute: input.closesMinute,
      },
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.availabilityUpdated,
      entityType: "StaffHour",
      entityId: created.id,
      actor: await resolveAuditActor(tx, {
        actorUserId: input.actorUserId,
        channel: "panel",
      }),
      reason: "Franja horaria del profesional añadida",
      newValues: {
        staffId: created.staffId,
        dayOfWeek: created.dayOfWeek,
        opensMinute: created.opensMinute,
        closesMinute: created.closesMinute,
      },
      customerVisible: false,
    });
    return created;
  });
}

export async function deleteStaffHourWithAudit(input: {
  id: string;
  actorUserId: string;
}) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.staffHour.findUnique({ where: { id: input.id } });
    if (!existing) return null;
    await tx.staffHour.delete({ where: { id: existing.id } });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.availabilityUpdated,
      entityType: "StaffHour",
      entityId: existing.id,
      actor: await resolveAuditActor(tx, {
        actorUserId: input.actorUserId,
        channel: "panel",
      }),
      reason: "Franja horaria del profesional eliminada",
      oldValues: {
        staffId: existing.staffId,
        dayOfWeek: existing.dayOfWeek,
        opensMinute: existing.opensMinute,
        closesMinute: existing.closesMinute,
      },
      customerVisible: false,
    });
    return existing;
  });
}

export async function addStaffAbsenceWithAudit(input: {
  staffId: string;
  kind: "vacation" | "absence";
  startsAt: Date;
  endsAt: Date;
  notes?: string | null;
  actorUserId: string;
}) {
  return prisma.$transaction(async (tx) => {
    const created = await tx.staffAbsence.create({
      data: {
        staffId: input.staffId,
        kind: input.kind,
        startsAt: input.startsAt,
        endsAt: input.endsAt,
        notes: input.notes?.trim() || null,
      },
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.availabilityUpdated,
      entityType: "StaffAbsence",
      entityId: created.id,
      actor: await resolveAuditActor(tx, {
        actorUserId: input.actorUserId,
        channel: "panel",
      }),
      reason: "Ausencia del profesional añadida",
      newValues: {
        staffId: created.staffId,
        kind: created.kind,
        startsAt: created.startsAt,
        endsAt: created.endsAt,
      },
      customerVisible: false,
    });
    return created;
  });
}

export async function deleteStaffAbsenceWithAudit(input: {
  id: string;
  actorUserId: string;
}) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.staffAbsence.findUnique({ where: { id: input.id } });
    if (!existing) return null;
    await tx.staffAbsence.delete({ where: { id: existing.id } });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.availabilityUpdated,
      entityType: "StaffAbsence",
      entityId: existing.id,
      actor: await resolveAuditActor(tx, {
        actorUserId: input.actorUserId,
        channel: "panel",
      }),
      reason: "Ausencia del profesional eliminada",
      oldValues: {
        staffId: existing.staffId,
        kind: existing.kind,
        startsAt: existing.startsAt,
        endsAt: existing.endsAt,
      },
      customerVisible: false,
    });
    return existing;
  });
}

export async function addManualBlockWithAudit(input: {
  staffId: string | null;
  startsAt: Date;
  endsAt: Date;
  reason?: string | null;
  actorUserId: string;
}) {
  const reason = input.reason?.trim().slice(0, 1000) || null;
  return prisma.$transaction(async (tx) => {
    const created = await tx.manualBlock.create({
      data: {
        staffId: input.staffId,
        startsAt: input.startsAt,
        endsAt: input.endsAt,
        reason,
      },
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.availabilityUpdated,
      entityType: "ManualBlock",
      entityId: created.id,
      actor: await resolveAuditActor(tx, {
        actorUserId: input.actorUserId,
        channel: "panel",
      }),
      reason: reason || "Bloqueo manual añadido",
      newValues: {
        staffId: created.staffId,
        startsAt: created.startsAt,
        endsAt: created.endsAt,
      },
      customerVisible: false,
    });
    return created;
  });
}

export async function deleteManualBlockWithAudit(input: {
  id: string;
  actorUserId: string;
}) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.manualBlock.findUnique({ where: { id: input.id } });
    if (!existing) return null;
    await tx.manualBlock.delete({ where: { id: existing.id } });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.availabilityUpdated,
      entityType: "ManualBlock",
      entityId: existing.id,
      actor: await resolveAuditActor(tx, {
        actorUserId: input.actorUserId,
        channel: "panel",
      }),
      reason: "Bloqueo manual eliminado",
      oldValues: {
        staffId: existing.staffId,
        startsAt: existing.startsAt,
        endsAt: existing.endsAt,
      },
      customerVisible: false,
    });
    return existing;
  });
}

export async function addBusinessClosureWithAudit(input: {
  startsAt: Date;
  endsAt: Date;
  reason: string;
  actorUserId: string;
}) {
  return prisma.$transaction(async (tx) => {
    const created = await tx.businessClosure.create({
      data: {
        startsAt: input.startsAt,
        endsAt: input.endsAt,
        reason: input.reason,
      },
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.scheduleUpdated,
      entityType: "BusinessClosure",
      entityId: created.id,
      actor: await resolveAuditActor(tx, {
        actorUserId: input.actorUserId,
        channel: "panel",
      }),
      reason: input.reason,
      newValues: {
        startsAt: created.startsAt,
        endsAt: created.endsAt,
      },
      customerVisible: false,
    });
    return created;
  });
}

export async function deleteBusinessClosureWithAudit(input: {
  id: string;
  actorUserId: string;
}) {
  return prisma.$transaction(async (tx) => {
    const existing = await tx.businessClosure.findUnique({ where: { id: input.id } });
    if (!existing) return null;
    await tx.businessClosure.delete({ where: { id: existing.id } });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.scheduleUpdated,
      entityType: "BusinessClosure",
      entityId: existing.id,
      actor: await resolveAuditActor(tx, {
        actorUserId: input.actorUserId,
        channel: "panel",
      }),
      reason: "Cierre del negocio eliminado",
      oldValues: {
        startsAt: existing.startsAt,
        endsAt: existing.endsAt,
      },
      customerVisible: false,
    });
    return existing;
  });
}
