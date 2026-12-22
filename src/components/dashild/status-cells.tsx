"use client";

import type { CellRendererProps } from "@dashild/admin";

type Tone =
  | "amber"
  | "sky"
  | "indigo"
  | "emerald"
  | "rose"
  | "violet"
  | "slate";

const TONE_CLASSES: Record<Tone, string> = {
  amber:
    "border-amber-500/30 bg-amber-500/10 text-amber-700 dark:border-amber-400/30 dark:bg-amber-400/10 dark:text-amber-200",
  sky: "border-sky-500/30 bg-sky-500/10 text-sky-700 dark:border-sky-400/30 dark:bg-sky-400/10 dark:text-sky-200",
  indigo:
    "border-indigo-500/30 bg-indigo-500/10 text-indigo-700 dark:border-indigo-400/30 dark:bg-indigo-400/10 dark:text-indigo-200",
  emerald:
    "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:border-emerald-400/30 dark:bg-emerald-400/10 dark:text-emerald-200",
  rose: "border-rose-500/30 bg-rose-500/10 text-rose-700 dark:border-rose-400/30 dark:bg-rose-400/10 dark:text-rose-200",
  violet:
    "border-violet-500/30 bg-violet-500/10 text-violet-700 dark:border-violet-400/30 dark:bg-violet-400/10 dark:text-violet-200",
  slate:
    "border-border bg-muted text-muted-foreground dark:border-white/15 dark:bg-white/10",
};

type StateMeta = { label: string; tone: Tone };

const STATES: Record<string, StateMeta> = {
  // BookingStatus
  pending: { label: "Pendiente", tone: "amber" },
  confirmed: { label: "Confirmada", tone: "sky" },
  in_progress: { label: "En curso", tone: "violet" },
  completed: { label: "Completada", tone: "emerald" },
  cancelled: { label: "Cancelada", tone: "rose" },
  no_show: { label: "No presentada", tone: "rose" },
  // BookingSource
  online: { label: "Online", tone: "emerald" },
  manual: { label: "Panel", tone: "slate" },
  phone: { label: "Teléfono", tone: "sky" },
  whatsapp: { label: "WhatsApp", tone: "emerald" },
  walk_in: { label: "Presencial", tone: "slate" },
  // BookingNotificationStatus
  sent: { label: "Enviado", tone: "emerald" },
  failed: { label: "Fallido", tone: "rose" },
  // BookingNotificationKind
  booking_created: { label: "Reserva creada", tone: "sky" },
  booking_confirmed: { label: "Reserva confirmada", tone: "indigo" },
  booking_modified: { label: "Reserva modificada", tone: "amber" },
  booking_cancelled: { label: "Reserva cancelada", tone: "rose" },
  booking_reminder: { label: "Recordatorio", tone: "violet" },
  // UserRole (Staff panel access)
  owner: { label: "Administrador", tone: "amber" },
  receptionist: { label: "Recepción", tone: "sky" },
  staff: { label: "Profesional", tone: "indigo" },
  customer: { label: "Cliente", tone: "slate" },
};

const PANEL_ACCESS_TONES: Record<string, Tone> = {
  owner: "amber",
  receptionist: "sky",
  staff: "indigo",
};

function Badge({ tone, children }: { tone: Tone; children: React.ReactNode }) {
  return (
    <span
      className={`inline-flex max-w-full items-center truncate rounded-full border px-2 py-0.5 text-xs font-medium ${TONE_CLASSES[tone]}`}
    >
      {children}
    </span>
  );
}

/**
 * Renders enum/boolean columns as translated, toned badges instead of raw
 * English database values.
 */
export function StateBadgeCell({ value, column }: CellRendererProps) {
  if (value === null || value === undefined || value === "") {
    return <Badge tone="slate">Sin asignar</Badge>;
  }

  if (typeof value === "boolean") {
    if (column.field === "active") {
      return <Badge tone={value ? "emerald" : "slate"}>{value ? "Activo" : "Inactivo"}</Badge>;
    }
    if (column.field === "publiclyBookable") {
      return (
        <Badge tone={value ? "emerald" : "slate"}>
          {value ? "Reservable online" : "Solo interno"}
        </Badge>
      );
    }
    return <Badge tone={value ? "emerald" : "slate"}>{value ? "Sí" : "No"}</Badge>;
  }

  const raw = String(value);
  const meta = STATES[raw];
  if (meta) {
    return <Badge tone={meta.tone}>{meta.label}</Badge>;
  }
  return <Badge tone="slate">{raw}</Badge>;
}

export function PanelRoleBadgeCell({ value }: CellRendererProps) {
  if (value === null || value === undefined || value === "") {
    return <Badge tone="slate">Sin acceso</Badge>;
  }
  const raw = String(value);
  const label = STATES[raw]?.label ?? raw;
  const tone = PANEL_ACCESS_TONES[raw] ?? "slate";
  return <Badge tone={tone}>{label}</Badge>;
}
