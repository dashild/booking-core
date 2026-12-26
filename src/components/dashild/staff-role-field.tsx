"use client";

import { useTranslations } from "next-intl";
import type { FieldRendererProps } from "@dashild/admin";

const selectClass =
  "min-h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";



export function StaffPanelRoleField({
  value,
  onChange,
  onBlur,
  id,
  name,
}: FieldRendererProps) {
  const t = useTranslations("panel.roles");
  const roleOptions = [
    { value: "", label: t("noAccess") },
    { value: "staff", label: t("staffOption") },
    { value: "receptionist", label: t("receptionistOption") },
    { value: "owner", label: t("ownerOption") },
  ] as const;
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
        {roleOptions.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
      <p className="text-xs text-muted-foreground">
        {t("help")}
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
  const t = useTranslations("panel.roles");
  const linked = typeof value === "string" && value !== "";
  return (
    <p className="rounded-md border border-dashed px-3 py-2 text-xs text-muted-foreground">
      {linked ? t("linked") : t("notLinked")}
    </p>
  );
}
