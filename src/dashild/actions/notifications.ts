import type { ActionHandler, CurrentUser } from "@dashild/core";
import type { PrismaClient } from "@prisma/client";

import { resendNotificationById } from "../../lib/booking-notifications";

export const notificationActions: Record<string, ActionHandler<CurrentUser>> = {
  resendNotification: async ({ db, id }) => {
    if (!id) return { ok: false, message: "Notificación no válida." };
    const client = db as PrismaClient;
      const existing = await client.notificationMessage.findFirst({
        where: { id },
        select: { id: true },
      });
    if (!existing) return { ok: false, message: "Notificación no encontrada." };
    return resendNotificationById(existing.id);
  },
};
