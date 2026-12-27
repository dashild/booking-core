import Link from "next/link";

import { defineWidget } from "@dashild/core";

import { currentUserCan } from "../../domain/rbac";
import { dashboardMessage, dashboardText } from "./dashboard-messages";

const linkClass =
  "inline-flex min-h-11 items-center rounded-md border border-input bg-background px-3 text-sm font-medium text-foreground shadow-xs transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring";

/**
 * Server-rendered custom widget with the most common panel shortcuts.
 * Links are filtered by role so each user only sees actions they can perform.
 */
export const quickActionsWidget = defineWidget({
  type: "custom",
  id: "quick-actions",
  title: dashboardText("widgets.quick.title"),
  description: dashboardText("widgets.quick.description"),
  width: "full",
  sort: 10,
  canView: ({ user }) => currentUserCan(user, "panel.access"),
  render({ user, locale }) {
    const actions: Array<{ href: string; label: string }> = [];
    if (currentUserCan(user, "booking.create")) {
      actions.push({
        href: "/dashboard/calendar?new=1",
        label: dashboardMessage(locale, "widgets.quick.actions.newBooking"),
      });
    }
    if (currentUserCan(user, "customer.create")) {
      actions.push({
        href: "/dashboard/customers/create",
        label: dashboardMessage(locale, "widgets.quick.actions.newCustomer"),
      });
    }
    if (currentUserCan(user, "service.manage")) {
      actions.push({
        href: "/dashboard/services/create",
        label: dashboardMessage(locale, "widgets.quick.actions.newService"),
      });
    }
    if (currentUserCan(user, "staff.manage")) {
      actions.push({
        href: "/dashboard/staff/create",
        label: dashboardMessage(locale, "widgets.quick.actions.newStaff"),
      });
    }
    if (currentUserCan(user, "calendar.view")) {
      actions.push({
        href: "/dashboard/calendar",
        label: dashboardMessage(locale, "widgets.quick.actions.calendar"),
      });
    }
    if (currentUserCan(user, "availability.view")) {
      actions.push({
        href: "/dashboard/availability",
        label: dashboardMessage(locale, "widgets.quick.actions.availability"),
      });
    }
    if (currentUserCan(user, "settings.manage")) {
      actions.push({
        href: "/dashboard/settings",
        label: dashboardMessage(locale, "widgets.quick.actions.settings"),
      });
    }

    return (
      <nav
        aria-label={dashboardMessage(locale, "widgets.quick.aria")}
        className="flex flex-wrap gap-2"
      >
        {actions.map((action) => (
          <Link key={action.href} href={action.href} className={linkClass}>
            {action.label}
          </Link>
        ))}
      </nav>
    );
  },
});
