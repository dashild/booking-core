import Link from "next/link";

import { definePage } from "@dashild/core";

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

function formatJson(value: unknown): string {
  if (value === null || value === undefined) return "—";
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

        {events.length === 0 ? (
          <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
            No hay eventos de auditoría con estos filtros.
          </p>
        ) : (
          <ol className="flex flex-col gap-3">
            {events.map((event) => (
              <li key={event.id} className="rounded-lg border p-4 text-sm">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <p className="font-semibold">
                      {AUDIT_EVENT_LABELS[event.eventType] ?? event.eventType}
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {event.entityType} · {event.entityId}
                      {event.bookingId ? ` · reserva ${event.bookingId}` : ""}
                    </p>
                  </div>
                  <time className="text-xs text-muted-foreground">
                    {formatter.format(event.createdAt)}
                  </time>
                </div>
                <p className="mt-2 text-xs text-muted-foreground">
                  {AUDIT_ACTOR_LABELS[event.actorType] ?? event.actorType}
                  {event.actorRole ? ` (${event.actorRole})` : ""}
                  {event.actorUserId ? ` · usuario ${event.actorUserId}` : ""}
                  {event.channel ? ` · canal ${event.channel}` : ""}
                  {event.customerVisible ? " · visible al cliente" : ""}
                  {event.redactionCount > 0
                    ? ` · redactado ${event.redactionCount} veces`
                    : ""}
                </p>
                {event.reason ? (
                  <p className="mt-2">
                    <span className="text-muted-foreground">Motivo:</span>{" "}
                    {event.reason}
                  </p>
                ) : null}
                {event.oldValues !== null || event.newValues !== null ? (
                  <details className="mt-2">
                    <summary className="cursor-pointer text-xs font-medium text-muted-foreground">
                      Valores anteriores y nuevos
                    </summary>
                    <div className="mt-2 grid gap-2 sm:grid-cols-2">
                      <div>
                        <p className="text-xs font-medium text-muted-foreground">
                          Antes
                        </p>
                        <pre className="mt-1 overflow-x-auto rounded-md bg-muted p-2 text-xs">
                          {formatJson(event.oldValues)}
                        </pre>
                      </div>
                      <div>
                        <p className="text-xs font-medium text-muted-foreground">
                          Después
                        </p>
                        <pre className="mt-1 overflow-x-auto rounded-md bg-muted p-2 text-xs">
                          {formatJson(event.newValues)}
                        </pre>
                      </div>
                    </div>
                  </details>
                ) : null}
              </li>
            ))}
          </ol>
        )}
      </div>
    );
  },
});
