"use client";

import type { CellRendererProps } from "@dashild/admin";
import { Badge } from "@dashild/admin/ui/badge";

export function CustomerAccountStatusCell({ value }: CellRendererProps) {
  if (value === null || value === undefined) {
    return <Badge variant="neutral">Sin cuenta</Badge>;
  }
  const relation = value as { display?: unknown };
  if (relation.display === true) {
    return <Badge variant="success">Cuenta verificada</Badge>;
  }
  return <Badge variant="warning">Cuenta sin verificar</Badge>;
}
