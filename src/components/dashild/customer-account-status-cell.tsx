"use client";

import type { CellRendererProps } from "@dashild/admin";

const BASE =
  "inline-flex max-w-full items-center truncate rounded-full border px-2 py-0.5 text-xs font-medium";

export function CustomerAccountStatusCell({ value }: CellRendererProps) {
  if (value === null || value === undefined) {
    return (
      <span className={`${BASE} border-border bg-muted text-muted-foreground dark:border-white/15 dark:bg-white/10`}>
        Sin cuenta
      </span>
    );
  }
  const relation = value as { display?: unknown };
  if (relation.display === true) {
    return (
      <span
        className={`${BASE} border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:border-emerald-400/30 dark:bg-emerald-400/10 dark:text-emerald-200`}
      >
        Cuenta verificada
      </span>
    );
  }
  return (
    <span
      className={`${BASE} border-amber-500/30 bg-amber-500/10 text-amber-700 dark:border-amber-400/30 dark:bg-amber-400/10 dark:text-amber-200`}
    >
      Cuenta sin verificar
    </span>
  );
}
