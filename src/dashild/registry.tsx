"use client";

// dashild:generated 0.1.0-alpha.15

import {
  registerCell,
  registeredCells,
  registeredFields,
} from "@dashild/core";
import { RegistryProvider, type Registry } from "@dashild/admin";

import { BusinessDateCell } from "../components/dashild/business-date-cell";

registerCell("businessDate", BusinessDateCell);

/** App registry for custom cells and fields. */
export function AppRegistryProvider({ children }: { children: React.ReactNode }) {
  return (
    <RegistryProvider
      cells={registeredCells() as Registry["cells"]}
      fields={registeredFields() as Registry["fields"]}
    >
      {children}
    </RegistryProvider>
  );
}
