import type { PrismaClient } from "@prisma/client";

import { currentUserCan } from "../../domain/rbac";

export interface NotificationBellState {
  unreadCount: number;
}

/**
 * Estado de la campana de notificaciones internas del panel: solo usuario
 * autenticado con `notification.view`, contando sus no leídas y no
 * descartadas (`InternalNotification.readAt/dismissedAt`).
 */
export async function loadNotificationBellState(
  db: unknown,
  user: { id?: string | null; permissions?: readonly string[] } | null | undefined,
): Promise<NotificationBellState | null> {
  if (!user || !currentUserCan(user, "notification.view")) return null;
  if (typeof user.id !== "string" || user.id.length === 0) return null;
  const client = db as PrismaClient;
  const unreadCount = await client.internalNotification.count({
    where: {
      userId: user.id,
      readAt: null,
      dismissedAt: null,
    },
  });
  return { unreadCount };
}
