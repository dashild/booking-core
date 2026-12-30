"use client";

import { useEffect, useRef, useState } from "react";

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
  const selectRefs = useRef(new Map<number, HTMLSelectElement>());
  const removeRefs = useRef(new Map<number, HTMLButtonElement>());
  const addRef = useRef<HTMLButtonElement>(null);
  const pendingFocusRef = useRef<number | null>(null);

  useEffect(() => {
    const key = pendingFocusRef.current;
    if (key === null) return;
    pendingFocusRef.current = null;
    selectRefs.current.get(key)?.focus();
  }, [rows]);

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
    pendingFocusRef.current = nextKey;
    setNextKey((value) => value + 1);
  }

  function removeRow(key: number) {
    const index = rows.findIndex((row) => row.key === key);
    const remaining = rows.filter((row) => row.key !== key);
    if (rows.length <= 1 || remaining.length === 0) return;
    setRows(remaining);
    // The focused remove button disappears with its row; move focus to the
    // previous row's remove control (or the add button) instead of body.
    const fallbackKey = remaining[Math.max(0, index - 1)]?.key;
    requestAnimationFrame(() => {
      const target =
        (fallbackKey !== undefined ? removeRefs.current.get(fallbackKey) : undefined) ??
        addRef.current;
      target?.focus();
    });
  }

  return (
    <fieldset className="flex min-w-0 flex-col gap-2 sm:col-span-2">
      <legend className="text-sm font-medium text-[color:var(--tpl-muted)]">{labels.heading}</legend>
      <p aria-live="polite" className="sr-only">{labels.heading}: {rows.length}</p>
      {rows.map((row, index) => {
        const service = services.find((entry) => entry.id === row.serviceId);
        return (
          <div key={row.key} className="grid items-start gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_6rem_auto]">
            <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-[color:var(--tpl-muted)]">
              <span>{labels.service} {index + 1}</span>
            <select
              ref={(element) => {
                if (element) selectRefs.current.set(row.key, element);
                else selectRefs.current.delete(row.key);
              }}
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
            </label>
            <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-[color:var(--tpl-muted)]">
              <span>{labels.variant} {index + 1}</span>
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
            </label>
            <label className="flex min-w-0 flex-col gap-1 text-xs font-medium text-[color:var(--tpl-muted)]">
              <span>{labels.quantity} {index + 1}</span>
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
            </label>
            <button
              type="button"
              ref={(element) => {
                if (element) removeRefs.current.set(row.key, element);
                else removeRefs.current.delete(row.key);
              }}
              onClick={() => removeRow(row.key)}
              disabled={rows.length <= 1}
              aria-label={`${labels.remove} ${index + 1}`}
              className="mt-5 inline-flex min-h-11 items-center justify-center rounded-xl border border-[color:var(--tpl-control-border)] px-3 text-sm text-[color:var(--tpl-text)] disabled:opacity-50"
            >
              {labels.remove}
            </button>
          </div>
        );
      })}
      <div>
        <button
          ref={addRef}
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
