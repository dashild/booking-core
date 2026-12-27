import Link from "next/link";
import { Bell } from "lucide-react";
import type { PanelHeaderContext } from "@dashild/core";

import { dashboardMessage } from "./dashboard-messages";
import { loadNotificationBellState } from "./notification-bell-data";

/**
 * Campana de notificaciones internas renderizada en el header del panel
 * (`panel.headerSlot`). Enlaza al centro de notificaciones, muestra el
 * contador de no leídas del usuario y se oculta sin `notification.view`.
 * No incluye PII y mantiene un objetivo táctil de 44×44 px.
 */
export async function panelNotificationBell({
  user,
  locale,
  db,
}: PanelHeaderContext) {
  const state = await loadNotificationBellState(db, user);
  if (!state) return null;
  const { unreadCount } = state;
  const ariaLabel =
    unreadCount > 0
      ? dashboardMessage(locale, "header.notificationsUnread", {
          count: unreadCount > 99 ? "99+" : unreadCount,
        })
      : dashboardMessage(locale, "header.notifications");

  return (
    <Link
      href="/dashboard/notificaciones"
      aria-label={ariaLabel}
      className="relative inline-flex min-h-11 min-w-11 items-center justify-center rounded-md text-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring focus-visible:ring-2 focus-visible:ring-ring"
    >
      <Bell className="size-5" aria-hidden="true" />
      {unreadCount > 0 ? (
        <span
          aria-hidden="true"
          className="absolute -top-0.5 -right-0.5 inline-flex min-w-5 items-center justify-center rounded-full bg-destructive px-1 text-[11px] leading-5 font-semibold text-background tabular-nums"
        >
          {unreadCount > 99 ? "99+" : unreadCount}
        </span>
      ) : null}
    </Link>
  );
}
