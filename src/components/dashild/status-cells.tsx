"use client";

import type { CellRendererProps } from "@dashild/admin";
import { useTranslations } from "next-intl";
import { Badge } from "@dashild/admin/ui/badge";



const ROLE_VARIANTS: Record<string, "warning" | "info" | "default"> = {
  owner: "warning",
  receptionist: "info",
  staff: "default",
};

export function PanelRoleBadgeCell({ value }: CellRendererProps) {
  const t = useTranslations("panel.roles");
  if (value === null || value === undefined || value === "") {
    return <Badge variant="neutral">{t("noAccess")}</Badge>;
  }
  const raw = String(value);
  const label =
    raw === "owner"
      ? t("owner")
      : raw === "receptionist"
        ? t("receptionist")
        : raw === "staff"
          ? t("staff")
          : raw;
  return (
    <Badge variant={ROLE_VARIANTS[raw] ?? "neutral"}>
      {label}
    </Badge>
  );
}
