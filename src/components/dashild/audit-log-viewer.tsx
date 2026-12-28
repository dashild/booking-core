"use client";

import { useState } from "react";

export interface AuditLogViewerEvent {
  id: string;
  eventLabel: string;
  eventType: string;
  entityType: string;
  entityId: string;
  bookingId: string | null;
  actorLabel: string;
  actorRole: string | null;
  actorUserId: string | null;
  channel: string | null;
  customerVisible: boolean;
  redactionCount: number;
  reason: string | null;
  oldValues: string | null;
  newValues: string | null;
  createdAtLabel: string;
}

function ValueBlock({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="min-w-0">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <pre
        tabIndex={0}
        className="mt-1 max-h-80 overflow-auto rounded-md border bg-muted/50 p-2.5 text-xs leading-relaxed"
      >
        {value ?? "—"}
      </pre>
    </div>
  );
}

export function AuditLogViewer({
  events,
}: {
  events: readonly AuditLogViewerEvent[];
}) {
  const [selectedId, setSelectedId] = useState<string>(events[0]?.id ?? "");
  const selected = events.find((event) => event.id === selectedId) ?? events[0];

  if (!selected) return null;

  return (
    <div className="grid min-w-0 gap-4 lg:grid-cols-[minmax(0,24rem)_minmax(0,1fr)] lg:items-start">
      <section
        aria-label="Eventos de auditoría"
        className="flex min-w-0 flex-col overflow-hidden rounded-xl border"
      >
        <div className="flex items-center justify-between gap-2 border-b bg-muted/30 px-3 py-2 text-xs text-muted-foreground">
          <span>Eventos</span>
          <span>{events.length}</span>
        </div>
        <ul className="flex max-h-[min(70vh,40rem)] flex-col overflow-y-auto">
          {events.map((event) => {
            const active = event.id === selected.id;
            return (
              <li key={event.id} className="border-b last:border-b-0">
                <button
                  type="button"
                  onClick={() => setSelectedId(event.id)}
                  aria-pressed={active}
                  className={`flex w-full min-w-0 flex-col gap-0.5 px-3 py-2.5 text-left text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${
                    active
                      ? "bg-primary/10"
                      : "hover:bg-muted/60"
                  }`}
                >
                  <span className="flex min-w-0 items-baseline justify-between gap-2">
                    <span className="truncate font-medium">{event.eventLabel}</span>
                    <time className="shrink-0 text-[11px] text-muted-foreground">
                      {event.createdAtLabel}
                    </time>
                  </span>
                  <span className="truncate text-xs text-muted-foreground">
                    {event.entityType} · {event.entityId}
                  </span>
                  <span className="flex min-w-0 items-center justify-between gap-2 text-xs text-muted-foreground">
                    <span className="truncate">{event.actorLabel}</span>
                    {event.redactionCount > 0 ? (
                      <span className="shrink-0 rounded-full border px-1.5 py-0.5 text-[10px]">
                        redactado ×{event.redactionCount}
                      </span>
                    ) : null}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      </section>

      <article
        aria-live="polite"
        className="flex min-w-0 flex-col gap-4 rounded-xl border p-4 lg:sticky lg:top-4"
      >
        <header className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <h2 className="text-base font-semibold">{selected.eventLabel}</h2>
            <p className="mt-0.5 break-all text-xs text-muted-foreground">
              {selected.eventType} · {selected.entityType} · {selected.entityId}
              {selected.bookingId ? ` · reserva ${selected.bookingId}` : ""}
            </p>
          </div>
          <time className="shrink-0 text-xs text-muted-foreground">
            {selected.createdAtLabel}
          </time>
        </header>

        <dl className="grid gap-x-4 gap-y-2 rounded-lg bg-muted/30 p-3 text-xs sm:grid-cols-2">
          <div>
            <dt className="text-muted-foreground">Actor</dt>
            <dd className="font-medium">
              {selected.actorLabel}
              {selected.actorRole ? ` (${selected.actorRole})` : ""}
            </dd>
          </div>
          <div>
            <dt className="text-muted-foreground">Canal</dt>
            <dd className="font-medium">{selected.channel ?? "—"}</dd>
          </div>
          {selected.actorUserId ? (
            <div className="sm:col-span-2">
              <dt className="text-muted-foreground">Usuario</dt>
              <dd className="break-all font-mono text-[11px]">
                {selected.actorUserId}
              </dd>
            </div>
          ) : null}
          {selected.customerVisible || selected.redactionCount > 0 ? (
            <div className="sm:col-span-2 flex flex-wrap gap-2 text-[11px] text-muted-foreground">
              {selected.customerVisible ? (
                <span className="rounded-full border px-2 py-0.5">
                  visible al cliente
                </span>
              ) : null}
              {selected.redactionCount > 0 ? (
                <span className="rounded-full border px-2 py-0.5">
                  redactado {selected.redactionCount} veces
                </span>
              ) : null}
            </div>
          ) : null}
        </dl>

        {selected.reason ? (
          <div>
            <h3 className="text-xs font-medium text-muted-foreground">Mensaje</h3>
            <p className="mt-1 whitespace-pre-line text-sm">{selected.reason}</p>
          </div>
        ) : null}

        {selected.oldValues !== null || selected.newValues !== null ? (
          <div>
            <h3 className="mb-2 text-xs font-medium text-muted-foreground">
              Valores anteriores y nuevos
            </h3>
            <div className="grid min-w-0 gap-3 xl:grid-cols-2">
              <ValueBlock label="Antes" value={selected.oldValues} />
              <ValueBlock label="Después" value={selected.newValues} />
            </div>
          </div>
        ) : null}
      </article>
    </div>
  );
}
