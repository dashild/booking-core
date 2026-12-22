export const PANEL_ROLE_LABELS: Record<string, string> = {
  owner: "Administrador",
  receptionist: "Recepción",
  staff: "Profesional",
  customer: "Cliente",
};

export function panelRoleLabel(role: string | null | undefined): string {
  if (!role) return "Sin acceso";
  return PANEL_ROLE_LABELS[role] ?? role;
}
