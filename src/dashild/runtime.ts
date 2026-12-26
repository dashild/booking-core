// dashild:generated 0.1.0-alpha.15
import type { CurrentUser, DashildMetadata } from "@dashild/core";
import {
  createDashildRuntime,
  type DashboardRuntime,
} from "@dashild/core/server";

import metadataJson from "../generated/dashild/dashild-metadata.json";
import { prisma } from "../lib/prisma";
import {
  AUDIT_EVENT_TYPES,
  auditActorFromUser,
  computeChangedFields,
  writeAuditEvent,
} from "../domain/audit";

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
    interrupted: "Interrumpida",
    expired: "Caducada",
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


type GenericAuditableModel = "Customer" | "Staff" | "Service";

const GENERIC_AUDIT_MODELS = new Set<string>(["Customer", "Staff", "Service"]);

interface GenericSnapshot {
  id: string;
  values: Record<string, unknown>;
}

async function genericSnapshot(
  model: GenericAuditableModel,
  id: string,
): Promise<GenericSnapshot | null> {
  if (model === "Service") {
    const row = await prisma.service.findUnique({ where: { id } });
    if (!row) return null;
    return { id: row.id, values: { ...row } };
  }
  if (model === "Staff") {
    const row = await prisma.staff.findUnique({
      where: { id },
      include: { services: { select: { id: true } } },
    });
    if (!row) return null;
    const { services, ...rest } = row;
    return {
      id: row.id,
      values: {
        ...rest,
        serviceIds: services.map((entry) => entry.id).sort(),
        hasPhone: Boolean(row.phone),
        hasEmail: Boolean(row.email),
      },
    };
  }
  const row = await prisma.customer.findUnique({ where: { id } });
  if (!row) return null;
  return {
    id: row.id,
    values: {
      ...row,
      hasPhone: Boolean(row.phone),
      hasEmail: Boolean(row.email),
      hasInternalNotes: Boolean(row.internalNotes),
    },
  };
}

async function findCreatedGenericSnapshot(
  model: GenericAuditableModel,
  values: Record<string, unknown>,
): Promise<GenericSnapshot | null> {
  if (model === "Service" && typeof values.slug === "string") {
    const row = await prisma.service.findUnique({
      where: { slug: values.slug },
      select: { id: true },
    });
    return row ? genericSnapshot(model, row.id) : null;
  }
  const firstName =
    typeof values.firstName === "string" ? values.firstName.trim() : "";
  const lastName =
    typeof values.lastName === "string" ? values.lastName.trim() : "";
  if (firstName && lastName) {
    if (model === "Staff") {
      const row = await prisma.staff.findFirst({
        where: { firstName, lastName },
        orderBy: { createdAt: "desc" },
        select: { id: true },
      });
      return row ? genericSnapshot(model, row.id) : null;
    }
    if (model === "Customer") {
      const row = await prisma.customer.findFirst({
        where: { firstName, lastName },
        orderBy: { createdAt: "desc" },
        select: { id: true },
      });
      return row ? genericSnapshot(model, row.id) : null;
    }
  }
  return null;
}

function genericEventType(
  model: GenericAuditableModel,
  created: boolean,
): string {
  if (model === "Service") {
    return created
      ? AUDIT_EVENT_TYPES.serviceCreated
      : AUDIT_EVENT_TYPES.serviceUpdated;
  }
  if (model === "Staff") {
    return created
      ? AUDIT_EVENT_TYPES.staffCreated
      : AUDIT_EVENT_TYPES.staffUpdated;
  }
  return created
    ? AUDIT_EVENT_TYPES.customerCreated
    : AUDIT_EVENT_TYPES.customerUpdated;
}

async function recordGenericAudit(input: {
  model: GenericAuditableModel;
  before: GenericSnapshot | null;
  after: GenericSnapshot | null;
  created: boolean;
  user: CurrentUser;
}): Promise<void> {
  if (!input.after) return;
  const changedFields = computeChangedFields(
    input.before?.values ?? null,
    input.after.values,
  );
  if (!input.created && changedFields.length === 0) return;
  await writeAuditEvent(prisma, {
    eventType: genericEventType(input.model, input.created),
    entityType: input.model,
    entityId: input.after.id,
    actor: auditActorFromUser(input.user, { channel: "panel" }),
    reason: input.created
      ? "Alta desde el panel"
      : "Edición desde el panel",
    oldValues: input.before
      ? { ...input.before.values, changedFields }
      : null,
    newValues: { ...input.after.values, changedFields },
    customerVisible: false,
  });
}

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
      const auditable =
        model && GENERIC_AUDIT_MODELS.has(model)
          ? (model as GenericAuditableModel)
          : null;
      const before =
        auditable && input.id
          ? await genericSnapshot(auditable, input.id).catch(() => null)
          : null;
      const result = await base.save(input, user);
      if (result.ok && auditable) {
        try {
          const after = input.id
            ? await genericSnapshot(auditable, input.id)
            : await findCreatedGenericSnapshot(
                auditable,
                input.values ?? {},
              );
          await recordGenericAudit({
            model: auditable,
            before,
            after,
            created: !input.id,
            user,
          });
        } catch (error) {
          console.error("No se pudo registrar la auditoría de la edición", {
            model: auditable,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
      return result;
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
      const auditable =
        model === "Staff" && input.relation === "services"
          ? ("Staff" as const)
          : null;
      const before = auditable
        ? await genericSnapshot(auditable, input.parentId).catch(() => null)
        : null;
      const result = await base.relationAction(input, user);
      if (result.ok && auditable) {
        try {
          const after = await genericSnapshot(auditable, input.parentId);
          await recordGenericAudit({
            model: auditable,
            before,
            after,
            created: false,
            user,
          });
        } catch (error) {
          console.error("No se pudo registrar la auditoría de la relación", {
            model,
            relation: input.relation,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
      return result;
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
