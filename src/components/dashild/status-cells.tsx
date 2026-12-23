"use client";

import type { CellRendererProps } from "@dashild/admin";
import { Badge } from "@dashild/admin/ui/badge";

const ROLE_LABELS: Record<string, string> = {
  owner: "Administrador",
  receptionist: "Recepción",
  staff: "Profesional",
};

const ROLE_VARIANTS: Record<string, "warning" | "info" | "default"> = {
  owner: "warning",
  receptionist: "info",
  staff: "default",
};

export function PanelRoleBadgeCell({ value }: CellRendererProps) {
  if (value === null || value === undefined || value === "") {
    return <Badge variant="neutral">Sin acceso</Badge>;
  }
  const raw = String(value);
  return (
    <Badge variant={ROLE_VARIANTS[raw] ?? "neutral"}>
      {ROLE_LABELS[raw] ?? raw}
    </Badge>
  );
}
