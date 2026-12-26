"use client";

import type { CellRendererProps } from "@dashild/admin";
import { useTranslations } from "next-intl";
import { Badge } from "@dashild/admin/ui/badge";

export function CustomerAccountStatusCell({ value }: CellRendererProps) {
  const t = useTranslations("panel.resources");
  if (value === null || value === undefined) {
    return <Badge variant="neutral">{t("noAccount")}</Badge>;
  }
  const relation = value as { display?: unknown };
  if (relation.display === true) {
    return <Badge variant="success">{t("accountVerified")}</Badge>;
  }
  return <Badge variant="warning">{t("accountUnverified")}</Badge>;
}
