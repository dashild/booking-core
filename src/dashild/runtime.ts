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
import {
  genericDeleteDenied,
  genericExportDenied,
  genericImportDenied,
  guardGenericSave,
  guardRelationWrite,
} from "./write-guards";

const metadata = metadataJson as unknown as DashildMetadata;

const ALL_RESOURCES = [...panel.resources, userResource];
const MODEL_BY_SLUG = new Map(
  ALL_RESOURCES.map((resource) => [resource.navigation.slug, resource.model]),
);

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
 * Envuelve el runtime de Dashild con las guardas de BC-SEC-06: el CRUD, CSV y
 * las relaciones genéricas no pueden saltarse los casos de uso de dominio ni
 * escribir campos fuera de la allowlist. Incluye `withLocale` para que el
 * runtime por petición mantenga las mismas guardas.
 */
function guardRuntime(
  base: DashboardRuntime<CurrentUser>,
): DashboardRuntime<CurrentUser> {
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
    async save(input, user) {
      const model = MODEL_BY_SLUG.get(input.slug);
      if (model) {
        const guard = guardGenericSave({
          model,
          values: input.values ?? {},
          user,
        });
        if (!guard.ok) return guard;
      }
      return base.save(input, user);
    },
    async remove() {
      return genericDeleteDenied();
    },
    async importCsv() {
      return genericImportDenied();
    },
    async exportCsv() {
      return genericExportDenied();
    },
    async relationAction(input, user) {
      const model = MODEL_BY_SLUG.get(input.parentSlug) ?? "unknown";
      const guard = guardRelationWrite({
        model,
        relation: input.relation,
        user,
      });
      if (!guard.ok) return guard;
      return base.relationAction(input, user);
    },
    async relationMutation() {
      return {
        ok: false,
        message:
          "La mutación del editor de relaciones no está habilitada sin un caso de uso de dominio.",
      };
    },
    async relationImportCsv() {
      return genericImportDenied();
    },
    withLocale(nextLocale, nextFormatLocale) {
      return guardRuntime(base.withLocale(nextLocale, nextFormatLocale));
    },
  };
}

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
    resources: ALL_RESOURCES,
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

  return guardRuntime(base);
}

export const runtime = createRuntime();
