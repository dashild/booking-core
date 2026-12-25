// dashild:generated 0.1.0-alpha.15
import type { CurrentUser, DashildMetadata } from "@dashild/core";
import {
  createDashildRuntime,
  type DashboardRuntime,
} from "@dashild/core/server";

import metadataJson from "../generated/dashild/dashild-metadata.json";
import { prisma } from "../lib/prisma";

import { resourceActions } from "./actions";
import { writeHooks } from "./hooks";
import { panel } from "./panel";
import { policies } from "./policies";
import { userResource } from "./resources/user";

const metadata = metadataJson as unknown as DashildMetadata;

const FILTER_LABELS: Record<string, Record<string, string>> = {
  status: {
    pending: "Pendiente",
    confirmed: "Confirmada",
    in_progress: "En curso",
    completed: "Completada",
    cancelled: "Cancelada",
    no_show: "No presentada",
    sent: "Enviado",
    failed: "Fallido",
    superseded: "Reemplazado",
    dead_letter: "Cola de fallos (DLQ)",
  },
  source: {
    online: "Online",
    manual: "Panel",
    phone: "Teléfono",
    whatsapp: "WhatsApp",
    walk_in: "Presencial",
  },
  kind: {
    booking_created: "Reserva creada",
    booking_confirmed: "Reserva confirmada",
    booking_modified: "Reserva modificada",
    booking_cancelled: "Reserva cancelada",
    booking_reminder: "Recordatorio",
  },
};

/**
 * App runtime.
 *
 * The generic query and write logic lives in @dashild/core/server. This file
 * only wires the app's Prisma client, metadata, policies and action handlers.
 */
export function createRuntime(
  timezone: string = panel.timezone ?? "Europe/Madrid",
  locale = panel.locale,
  formatLocale = panel.formatLocale,
): DashboardRuntime<CurrentUser> {
  const base = createDashildRuntime<CurrentUser>({
    prisma,
    metadata,
    resources: [...panel.resources, userResource],
    policies,
    locale,
    formatLocale,
    timezone,
    actions: resourceActions,
    hooks: writeHooks,
    // BookingCore gestiona Better Auth, sesiones, verificaciones y rate limit
    // con casos de uso propios (no son recursos del panel). Los recursos
    // declarados siguen aplicando su política; el acceso a modelos sin recurso
    // queda restringido a hooks/acciones de dominio autorizadas.
    allowUnmanagedModels: true,
  });

  return {
    ...base,
    async filterOptions(resource, user) {
      const options = await base.filterOptions(resource, user);
      const translated: typeof options = {};
      for (const [field, list] of Object.entries(options)) {
        const labels = FILTER_LABELS[field];
        translated[field] = labels
          ? list.map((option) =>
              labels[option.value] ? { ...option, label: labels[option.value] } : option,
            )
          : list;
      }
      return translated;
    },
  };
}

export const runtime = createRuntime();
