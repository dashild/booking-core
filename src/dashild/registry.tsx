"use client";

// dashild:generated 0.1.0-alpha.19

import { RegistryProvider } from "@dashild/admin";

import { CustomerAccountStatusCell } from "../components/dashild/customer-account-status-cell";

const cells = {
  "customer-account-status": CustomerAccountStatusCell,
};

/**
 * App registry for custom cells and fields.
 *
 * Custom renderers are functions, so they stay in this client module and are
 * passed to the admin shell through context.
 */
export function AppRegistryProvider({ children }: { children: React.ReactNode }) {
  return <RegistryProvider cells={cells}>{children}</RegistryProvider>;
}
