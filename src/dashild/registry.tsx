"use client";

// dashild:generated 0.1.0-alpha.20

import { RegistryProvider } from "@dashild/admin";

import { CustomerAccountStatusCell } from "../components/dashild/customer-account-status-cell";
import { ImageField } from "../components/dashild/image-field";
import {
  PanelFontField,
  PanelThemeModeField,
  PanelThemePrimaryField,
} from "../components/dashild/panel-appearance-fields";
import {
  StaffAccountField,
  StaffPanelRoleField,
} from "../components/dashild/staff-role-field";
import { PanelRoleBadgeCell } from "../components/dashild/status-cells";

const cells = {
  "customer-account-status": CustomerAccountStatusCell,
  "panel-role-badge": PanelRoleBadgeCell,
};

const fields = {
  "image-field": ImageField,
  "panel-font": PanelFontField,
  "panel-theme-mode": PanelThemeModeField,
  "panel-theme-primary": PanelThemePrimaryField,
  "staff-panel-role": StaffPanelRoleField,
  "staff-account": StaffAccountField,
};

/**
 * App registry for custom cells and fields.
 *
 * Custom renderers are functions, so they stay in this client module and are
 * passed to the admin shell through context.
 */
export function AppRegistryProvider({ children }: { children: React.ReactNode }) {
  return (
    <RegistryProvider cells={cells} fields={fields}>
      {children}
    </RegistryProvider>
  );
}
