"use client";

import type { ColumnDefinition } from "@dashild/core";
import type { CellRendererProps } from "@dashild/admin";

/**
 * Formats date/datetime columns in the business timezone with an explicit IANA
 * zone, so server rendering (UTC on Netlify) and browser hydration match.
 */
export function BusinessDateCell({
  value,
  column,
  locale,
}: CellRendererProps) {
  if (value === null || value === undefined || value === "") {
    return <span className="text-muted-foreground">—</span>;
  }
  const date = new Date(String(value));
  if (Number.isNaN(date.getTime())) {
    return <span>{String(value)}</span>;
  }
  const intlLocale = locale === "es" ? "es-ES" : "en-US";
  const timeZone =
    (column as ColumnDefinition & { timezone?: string }).timezone ??
    "Europe/Madrid";
  const options: Intl.DateTimeFormatOptions =
    column.format === "date"
      ? { dateStyle: "medium", timeZone }
      : { dateStyle: "medium", timeStyle: "short", timeZone };
  return (
    <span className="whitespace-nowrap">
      {new Intl.DateTimeFormat(intlLocale, options).format(date)}
    </span>
  );
}
