"use client";

import { useState } from "react";

export interface PublicMultiBookingService {
  id: string;
  name: string;
  variants: Array<{ id: string; name: string }>;
}

export interface PublicMultiBookingRow {
  serviceId: string;
  variantId: string;
  quantity: string;
}

const MAX_ITEMS = 20;

export function PublicMultiBookingItems({
  services,
  initialRows,
  labels,
  inputClass,
}: {
  services: PublicMultiBookingService[];
  initialRows: PublicMultiBookingRow[];
  labels: {
    heading: string;
    service: string;
    variant: string;
    noVariant: string;
    quantity: string;
    add: string;
    remove: string;
  };
  inputClass: string;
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
    <fieldset className="flex min-w-0 flex-col gap-2 sm:col-span-2">
      <legend className="text-sm font-medium text-[color:var(--tpl-muted)]">{labels.heading}</legend>
      {rows.map((row, index) => {
        const service = services.find((entry) => entry.id === row.serviceId);
        return (
          <div key={row.key} className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_6rem_auto]">
            <select
              name={`item${index}ServiceId`}
              value={row.serviceId}
              onChange={(event) =>
                updateRow(row.key, { serviceId: event.target.value, variantId: "" })
              }
              aria-label={`${labels.service} ${index + 1}`}
              className={inputClass}
            >
              <option value="">{labels.service} {index + 1}</option>
              {services.map((entry) => (
                <option key={entry.id} value={entry.id}>{entry.name}</option>
              ))}
            </select>
            <select
              name={`item${index}VariantId`}
              value={row.variantId}
              onChange={(event) => updateRow(row.key, { variantId: event.target.value })}
              aria-label={`${labels.variant} ${index + 1}`}
              className={inputClass}
            >
              <option value="">{labels.noVariant}</option>
              {(service?.variants ?? []).map((variant) => (
                <option key={variant.id} value={variant.id}>
                  {service?.name ?? ""} · {variant.name}
                </option>
              ))}
            </select>
            <input
              name={`item${index}Quantity`}
              type="number"
              min={1}
              max={MAX_ITEMS}
              value={row.quantity}
              onChange={(event) => updateRow(row.key, { quantity: event.target.value })}
              aria-label={`${labels.quantity} ${index + 1}`}
              className={inputClass}
            />
            <button
              type="button"
              onClick={() => removeRow(row.key)}
              disabled={rows.length <= 1}
              aria-label={`${labels.remove} ${index + 1}`}
              className="inline-flex min-h-11 items-center justify-center rounded-xl border border-[color:var(--tpl-control-border)] px-3 text-sm text-[color:var(--tpl-text)] disabled:opacity-50"
            >
              {labels.remove}
            </button>
          </div>
        );
      })}
      <div>
        <button
          type="button"
          onClick={addRow}
          disabled={rows.length >= MAX_ITEMS}
          className="inline-flex min-h-11 items-center justify-center rounded-full border border-[color:var(--tpl-control-border)] px-4 text-sm text-[color:var(--tpl-text)] hover:border-[color:var(--tpl-primary)] disabled:opacity-50"
        >
          {labels.add}
        </button>
      </div>
    </fieldset>
  );
}
