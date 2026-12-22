import Link from "next/link";

import { defineWidget } from "@dashild/core";

const linkClass =
  "inline-flex min-h-11 items-center rounded-md border border-input bg-background px-3 text-sm font-medium text-foreground shadow-xs transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:ring-2 focus-visible:ring-ring";

/**
 * Server-rendered custom widget with the most common panel shortcuts.
 * Links are filtered by role so each user only sees actions they can perform.
 */
export const quickActionsWidget = defineWidget({
  type: "custom",
  title: "Acciones rápidas",
  description: "Atajos para las tareas más frecuentes del negocio.",
  width: "full",
  sort: 10,
  canView: ({ user }) =>
    user.roles?.some(
      (role) =>
        role === "owner" || role === "receptionist" || role === "staff",
    ) ?? false,
  render({ user }) {
    const roles = new Set(user.roles ?? []);
    const canManageBookings =
      roles.has("owner") || roles.has("receptionist");
    const isOwner = roles.has("owner");

    const actions: Array<{ href: string; label: string }> = [];
    if (canManageBookings) {
      actions.push(
        { href: "/dashboard/calendar?new=1", label: "Nueva reserva" },
        { href: "/dashboard/customers/create", label: "Nuevo cliente" },
      );
    }
    if (isOwner) {
      actions.push(
        { href: "/dashboard/services/create", label: "Nuevo servicio" },
        { href: "/dashboard/staff/create", label: "Nuevo profesional" },
      );
    }
    actions.push(
      { href: "/dashboard/calendar", label: "Ver calendario" },
      { href: "/dashboard/availability", label: "Disponibilidad" },
    );
    if (isOwner) {
      actions.push({ href: "/dashboard/settings", label: "Configuración" });
    }

    return (
      <nav aria-label="Acciones rápidas" className="flex flex-wrap gap-2">
        {actions.map((action) => (
          <Link key={action.href} href={action.href} className={linkClass}>
            {action.label}
          </Link>
        ))}
      </nav>
    );
  },
});
