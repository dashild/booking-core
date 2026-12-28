import Link from "next/link";

import { definePage } from "@dashild/core";

import {
  AuditLogViewer,
  type AuditLogViewerEvent,
} from "../../components/dashild/audit-log-viewer";
import {
  AUDIT_ACTOR_LABELS,
  AUDIT_EVENT_LABELS,
  canViewAudit,
  listPanelAuditEvents,
} from "../../domain/audit";

const inputClass =
  "min-h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";
const labelClass = "flex flex-col gap-1 text-xs font-medium text-muted-foreground";

function first(value: string | string[] | undefined): string {
  if (Array.isArray(value)) return value[0] ?? "";
  return value ?? "";
}

function formatJson(value: unknown): string | null {
  if (value === null || value === undefined) return null;
  return JSON.stringify(value, null, 2);
}

export const auditPage = definePage({
  slug: "audit",
  label: "Auditoría",
  icon: "shield",
  group: "Seguridad",
  order: 10,
  canView: ({ user }) => canViewAudit(user),

  async render({ user, searchParams, formatLocale, timezone, path }) {
    const eventType = first(searchParams.eventType).trim();
    const entityType = first(searchParams.entityType).trim();
    const actorType = first(searchParams.actorType).trim();
    const entityId = first(searchParams.entityId).trim();
    const bookingId = first(searchParams.bookingId).trim();
    const events = await listPanelAuditEvents(user, {
      eventType: eventType || null,
      entityType: entityType || null,
      actorType: actorType || null,
      entityId: entityId || null,
      bookingId: bookingId || null,
      limit: 150,
    });
    const formatter = new Intl.DateTimeFormat(formatLocale || "es-ES", {
      dateStyle: "short",
      timeStyle: "medium",
      timeZone: timezone ?? "Europe/Madrid",
    });
    const viewerEvents: AuditLogViewerEvent[] = events.map((event) => ({
      id: event.id,
      eventLabel: AUDIT_EVENT_LABELS[event.eventType] ?? event.eventType,
      eventType: event.eventType,
      entityType: event.entityType,
      entityId: event.entityId,
      bookingId: event.bookingId ?? null,
      actorLabel: AUDIT_ACTOR_LABELS[event.actorType] ?? event.actorType,
      actorRole: event.actorRole ?? null,
      actorUserId: event.actorUserId ?? null,
      channel: event.channel ?? null,
      customerVisible: event.customerVisible,
      redactionCount: event.redactionCount,
      reason: event.reason ?? null,
      oldValues: formatJson(event.oldValues),
      newValues: formatJson(event.newValues),
      createdAtLabel: formatter.format(event.createdAt),
    }));

    return (
      <div className="flex min-w-0 max-w-5xl flex-col gap-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">Auditoría</h1>
          <p className="text-sm text-muted-foreground">
            Registro append-only de cambios y transiciones. Los valores mostrados
            están sanitizados por allowlist y pueden estar redactados.
          </p>
        </div>

        <form
          method="get"
          className="grid gap-3 rounded-lg border p-4 sm:grid-cols-2 lg:grid-cols-3"
        >
          <label className={labelClass}>
            <span>Tipo de evento</span>
            <input
              name="eventType"
              defaultValue={eventType}
              placeholder="booking.cancelled"
              className={inputClass}
            />
          </label>
          <label className={labelClass}>
            <span>Entidad</span>
            <select name="entityType" defaultValue={entityType} className={inputClass}>
              <option value="">Todas</option>
              {[
                "Booking",
                "Customer",
                "Service",
                "Staff",
                "BusinessSettings",
                "BusinessHour",
                "StaffHour",
                "StaffAbsence",
                "ManualBlock",
                "BusinessClosure",
                "AuditEvent",
              ].map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </label>
          <label className={labelClass}>
            <span>Actor</span>
            <select name="actorType" defaultValue={actorType} className={inputClass}>
              <option value="">Todos</option>
              {Object.entries(AUDIT_ACTOR_LABELS).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </label>
          <label className={labelClass}>
            <span>ID de entidad</span>
            <input
              name="entityId"
              defaultValue={entityId}
              className={inputClass}
            />
          </label>
          <label className={labelClass}>
            <span>ID de reserva</span>
            <input
              name="bookingId"
              defaultValue={bookingId}
              className={inputClass}
            />
          </label>
          <div className="flex items-end gap-2">
            <button
              type="submit"
              className="min-h-10 rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground"
            >
              Filtrar
            </button>
            <Link
              href={`${path}/audit`}
              className="inline-flex min-h-10 items-center rounded-md border px-4 text-sm"
            >
              Limpiar
            </Link>
          </div>
        </form>

        {viewerEvents.length === 0 ? (
          <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
            No hay eventos de auditoría con estos filtros.
          </p>
        ) : (
          <AuditLogViewer events={viewerEvents} />
        )}
      </div>
    );
  },
});
