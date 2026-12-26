// dashild:generated 0.1.0-alpha.15
import { definePanel } from "@dashild/core";

import { signOut } from "../lib/auth-actions";
import { getCurrentUser } from "../lib/session";
import { serviceResource } from "./resources/service";
import { customerResource } from "./resources/customer";
import { staffResource } from "./resources/staff";
import { bookingResource } from "./resources/booking";
import { notificationResource } from "./resources/notification";
import { settingsPage } from "./pages/settings";
import { calendarPage } from "./pages/calendar";
import { availabilityPage } from "./pages/availability";
import { auditPage } from "./pages/audit";
import { dashboardOverviewWidget, upcomingBookingsWidget } from "./widgets/dashboard-overview";
import { quickActionsWidget } from "./widgets/quick-actions";

/**
 * Panel configuration.
 *
 * Better Auth is wired in lib/auth.ts. The other packages never import it:
 * the panel only needs getCurrentUser and signOut.
 */
export const panel = definePanel({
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
  resources: [
    serviceResource,
    customerResource,
    staffResource,
    bookingResource,
    notificationResource,
  ],
  pages: [calendarPage, availabilityPage, settingsPage, auditPage],
  widgets: [dashboardOverviewWidget, quickActionsWidget, upcomingBookingsWidget],
  auth: {
    getCurrentUser,
    signOut,
  },
});
