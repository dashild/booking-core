"use client";

import type { FieldRendererProps } from "@dashild/admin";

const selectClass =
  "min-h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";

const ROLE_OPTIONS = [
  { value: "", label: "Sin acceso al panel" },
  { value: "staff", label: "Profesional — solo su agenda y sus citas" },
  { value: "receptionist", label: "Recepción — clientes, agenda y reservas" },
  { value: "owner", label: "Administrador — acceso completo al negocio" },
] as const;

export function StaffPanelRoleField({
  value,
  onChange,
  onBlur,
  id,
  name,
}: FieldRendererProps) {
  const current = typeof value === "string" ? value : "";
  return (
    <div className="flex flex-col gap-2">
      <select
        id={id}
        name={name}
        value={current}
        onChange={(event) => onChange(event.target.value)}
        onBlur={onBlur}
        className={selectClass}
      >
        {ROLE_OPTIONS.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <p className="text-xs text-muted-foreground">
        Al asignar un rol se crea o vincula una cuenta con el correo del miembro
        del equipo y se envía una invitación para crear su contraseña. Los
        administradores pueden gestionar todo el negocio, igual que el
        propietario.
      </p>
    </div>
  );
}

/**
 * Relación Staff.user. No se edita a mano: el hook de guardado crea o vincula
 * la cuenta según el rol seleccionado. El modelo User tiene un recurso interno
 * (no navegable) para que Dashild valide la relación bajo política (DSH-A).
 */
export function StaffAccountField({ value }: FieldRendererProps) {
  const linked = typeof value === "string" && value !== "";
  return (
    <p className="rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground">
      {linked
        ? "Cuenta de acceso vinculada. Se actualiza automáticamente al guardar el rol."
        : "Sin cuenta vinculada todavía. Se creará al asignar un rol de acceso."}
    </p>
  );
}
