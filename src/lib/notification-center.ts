import type { InternalNotification, PrismaClient } from "@prisma/client";

import { hasNotificationPermission } from "../domain/notification-access";
import { currentUserCan } from "../domain/rbac";
import {
  countUnread,
  dismissInternalNotification,
  listInternalNotifications,
  markAllRead,
  markInternalNotificationRead,
  type InternalNotificationOwner,
} from "./notification-internal";
import type { NotificationFilter } from "./notification-ui";
import { prisma } from "./prisma";

type PermissionedUser = { id: string; permissions?: readonly string[] };

export function userCanViewNotificationsLite(
  user: { permissions?: readonly string[] } | null | undefined,
): boolean {
  return (
    currentUserCan(user, "notification.view") ||
    currentUserCan(user, "notification.manage")
  );
}

export async function canUserViewNotifications(
  user: PermissionedUser,
  db: PrismaClient = prisma,
): Promise<boolean> {
  if (userCanViewNotificationsLite(user)) return true;
  return (
    (await hasNotificationPermission(db, user.id, "notification.view")) ||
    (await hasNotificationPermission(db, user.id, "notification.manage"))
  );
}

export async function canUserManageNotifications(
  user: PermissionedUser,
  db: PrismaClient = prisma,
): Promise<boolean> {
  if (currentUserCan(user, "notification.manage")) return true;
  return hasNotificationPermission(db, user.id, "notification.manage");
}

function assertOwner(owner: InternalNotificationOwner): void {
  if (!owner.userId && !owner.customerId) {
    throw new Error(
      "El centro de notificaciones necesita un usuario o cliente autenticado.",
    );
  }
}

export async function listOwnerNotifications(
  owner: InternalNotificationOwner,
  filter: NotificationFilter = "all",
  options: { limit?: number } = {},
): Promise<InternalNotification[]> {
  assertOwner(owner);
  const limit = Math.min(Math.max(Math.floor(options.limit ?? 100), 1), 200);
  if (filter === "unread") {
    return listInternalNotifications(owner, { unreadOnly: true, limit });
  }
  if (filter === "read") {
    const rows = await listInternalNotifications(owner, { limit: 200 });
    return rows.filter((row) => row.readAt !== null).slice(0, limit);
  }
  return listInternalNotifications(owner, { limit });
}

export async function listOwnerNotificationsWithCount(
  owner: InternalNotificationOwner,
  filter: NotificationFilter = "all",
  options: { limit?: number } = {},
): Promise<{ notifications: InternalNotification[]; unreadCount: number }> {
  assertOwner(owner);
  const [notifications, unreadCount] = await Promise.all([
    listOwnerNotifications(owner, filter, options),
    countUnread(owner),
  ]);
  return { notifications, unreadCount };
}

export async function markOwnerNotificationRead(
  owner: InternalNotificationOwner,
  id: string,
  actorUserId?: string | null,
): Promise<boolean> {
  assertOwner(owner);
  return markInternalNotificationRead({
    id,
    userId: owner.userId ?? null,
    customerId: owner.customerId ?? null,
    ...(actorUserId ? { actorUserId } : {}),
  });
}

export async function markAllOwnerNotificationsRead(
  owner: InternalNotificationOwner,
): Promise<number> {
  assertOwner(owner);
  return markAllRead(owner);
}

export async function dismissOwnerNotification(
  owner: InternalNotificationOwner,
  id: string,
): Promise<boolean> {
  assertOwner(owner);
  return dismissInternalNotification({
    id,
    userId: owner.userId ?? null,
    customerId: owner.customerId ?? null,
  });
}
