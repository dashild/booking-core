// dashild:generated 0.1.0-alpha.15
import { definePanel, jsonFieldWidgetPreferences, type CurrentUser } from "@dashild/core";

import { signOut } from "../lib/auth-actions";
import { getCurrentUser } from "../lib/session";
import { serviceResource } from "./resources/service";
import { customerResource } from "./resources/customer";
import { staffResource } from "./resources/staff";
import { bookingResource } from "./resources/booking";
import { notificationResource } from "./resources/notification";
import { settingsPage } from "./pages/settings";
import { calendarPage } from "./pages/calendar";
import { advancedBookingsPage } from "./pages/advanced-bookings";
import { availabilityPage } from "./pages/availability";
import { catalogPage } from "./pages/catalog";
import { resourcesPage } from "./pages/resources";
import { auditPage } from "./pages/audit";
import { reportsPage } from "./pages/reports";
import { rbacPage } from "./pages/rbac";
import {
  dashboardOverviewWidget,
  upcomingBookingsWidget,
} from "./widgets/dashboard-overview";
import {
  bookingsOccupancyChartWidget,
  customersWidget,
  sessionsCapacityWidget,
  topServicesWidget,
} from "./widgets/dashboard-metrics-widgets";
import { quickActionsWidget } from "./widgets/quick-actions";
import { dashboardText } from "./widgets/dashboard-messages";
import { panelNotificationBell } from "./widgets/notification-bell";

const dashboardWidgets = [
  dashboardOverviewWidget,
  quickActionsWidget,
  upcomingBookingsWidget,
  bookingsOccupancyChartWidget,
  topServicesWidget,
  sessionsCapacityWidget,
  customersWidget,
];

/**
 * Panel configuration.
 *
 * Better Auth is wired in lib/auth.ts. The other packages never import it:
 * the panel only needs getCurrentUser and signOut.
 */
export const panel = definePanel<CurrentUser>({
  title: "Administración",
  path: "/dashboard",
  locale: "es",
  timezone: "Europe/Madrid",
  theme: { defaultMode: "system", toggle: true },
  home: {
    subtitle: false,
    resources: { title: "Recursos", showModel: false },
  },
  navigation: {
    dashboard: { group: "Panel", order: 0 },
    groups: ["Panel", "Operaciones", "Negocio", "Seguridad"],
  },
  dashboardFilters: [
    {
      field: "period",
      type: "dateRange",
      label: dashboardText("filters.period"),
    },
    {
      field: "compare",
      type: "boolean",
      label: dashboardText("filters.compare"),
    },
  ],
  widgetPreferences: jsonFieldWidgetPreferences({
    model: "User",
    field: "dashboardPreferences",
  }),
  headerSlot: (context) => panelNotificationBell(context),
  resources: [
    serviceResource,
    customerResource,
    staffResource,
    bookingResource,
    notificationResource,
  ],
  pages: [calendarPage, advancedBookingsPage, catalogPage, resourcesPage, availabilityPage, settingsPage, auditPage, reportsPage, rbacPage],
  widgets: dashboardWidgets,
  auth: {
    getCurrentUser,
    signOut,
  },
});
