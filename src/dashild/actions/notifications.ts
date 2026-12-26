import type { ActionHandler, CurrentUser } from "@dashild/core";
import type { PrismaClient } from "@prisma/client";

import { AUDIT_EVENT_TYPES, auditActorFromUser, writeAuditEvent } from "../../domain/audit";
import { resendNotificationById } from "../../lib/booking-notifications";

export const notificationActions: Record<string, ActionHandler<CurrentUser>> = {
  resendNotification: async ({ db, id, user }) => {
    if (!id) return { ok: false, message: "Notificación no válida." };
    const client = db as PrismaClient;
    const existing = await client.notificationMessage.findFirst({
      where: { id },
      select: { id: true, bookingId: true, kind: true },
    });
    if (!existing) return { ok: false, message: "Notificación no encontrada." };
    const result = await resendNotificationById(existing.id);
    if (result.ok) {
      await writeAuditEvent(client, {
        eventType: AUDIT_EVENT_TYPES.notificationResent,
        entityType: "NotificationMessage",
        entityId: existing.id,
        bookingId: existing.bookingId,
        actor: auditActorFromUser(user, { channel: "panel" }),
        reason: "Reenvío manual desde el panel",
        newValues: { kind: existing.kind, status: "pending" },
        customerVisible: false,
      });
    }
    return result;
  },
};
