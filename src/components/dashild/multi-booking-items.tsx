"use client";

import { useState } from "react";

export interface MultiBookingItemOption {
  serviceId: string;
  serviceName: string;
  variantId: string;
  variantName: string;
}

export interface MultiBookingItemRow {
  serviceId: string;
  variantId: string;
  quantity: string;
}

const MAX_ITEMS = 20;

const inputClass =
  "min-h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm";

export function MultiBookingItems({
  services,
  initialRows,
  prefix = "qItem",
}: {
  services: Array<{
    id: string;
    name: string;
    variants: Array<{ id: string; name: string }>;
  }>;
  initialRows: MultiBookingItemRow[];
  prefix?: string;
}) {
  const [rows, setRows] = useState<
    Array<{ key: number; serviceId: string; variantId: string; quantity: string }>
  >(() => {
    const source =
      initialRows.length > 0
        ? initialRows
        : [{ serviceId: "", variantId: "", quantity: "1" }];
    return source.slice(0, MAX_ITEMS).map((row, index) => ({
      key: index + 1,
      ...row,
    }));
  });
  const [nextKey, setNextKey] = useState(rows.length + 1);

  function updateRow(
    key: number,
    patch: Partial<{ serviceId: string; variantId: string; quantity: string }>,
  ) {
    setRows((current) =>
      current.map((row) => (row.key === key ? { ...row, ...patch } : row)),
    );
  }

  function addRow() {
    if (rows.length >= MAX_ITEMS) return;
    setRows((current) => [
      ...current,
      { key: nextKey, serviceId: "", variantId: "", quantity: "1" },
    ]);
    setNextKey((value) => value + 1);
  }

  function removeRow(key: number) {
    setRows((current) =>
      current.length <= 1 ? current : current.filter((row) => row.key !== key),
    );
  }

  return (
    <div className="flex flex-col gap-2 sm:col-span-3">
      <p className="text-sm font-medium">Servicios de la reserva (hasta {MAX_ITEMS})</p>
      {rows.map((row, index) => {
        const service = services.find((entry) => entry.id === row.serviceId);
        return (
          <div
            key={row.key}
            className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_6rem_auto]"
          >
            <select
              name={`${prefix}${index}ServiceId`}
              value={row.serviceId}
              onChange={(event) => {
                const serviceId = event.target.value;
                updateRow(row.key, {
                  serviceId,
                  variantId: "",
                });
              }}
              aria-label={`Servicio ${index + 1}`}
              className={inputClass}
            >
              <option value="">Servicio {index + 1} (vacío = sin fila)</option>
              {services.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {entry.name}
                </option>
              ))}
            </select>
            <select
              name={`${prefix}${index}VariantId`}
              value={row.variantId}
              onChange={(event) =>
                updateRow(row.key, { variantId: event.target.value })
              }
              aria-label={`Variante ${index + 1}`}
              className={inputClass}
            >
              <option value="">Sin variante</option>
              {(service?.variants ?? []).map((variant) => (
                <option key={variant.id} value={variant.id}>
                  {service?.name ?? ""} · {variant.name}
                </option>
              ))}
            </select>
            <input
              name={`${prefix}${index}Quantity`}
              type="number"
              min={1}
              max={MAX_ITEMS}
              value={row.quantity}
              onChange={(event) =>
                updateRow(row.key, { quantity: event.target.value })
              }
              aria-label={`Cantidad ${index + 1}`}
              className={inputClass}
            />
            <button
              type="button"
              onClick={() => removeRow(row.key)}
              disabled={rows.length <= 1}
              className="inline-flex min-h-11 items-center justify-center rounded-md border px-3 text-sm disabled:opacity-50"
            >
              Quitar
            </button>
          </div>
        );
      })}
      <div>
        <button
          type="button"
          onClick={addRow}
          disabled={rows.length >= MAX_ITEMS}
          className="inline-flex min-h-11 items-center justify-center rounded-md border px-4 text-sm font-medium hover:bg-muted disabled:opacity-50"
        >
          Añadir servicio
        </button>
      </div>
    </div>
  );
}
