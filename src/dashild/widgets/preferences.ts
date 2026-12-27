import type { PrismaClient, Prisma } from "@prisma/client";
import type {
  WidgetDefinition,
  WidgetPreferences,
  WidgetWidth,
} from "@dashild/core";

import { prisma } from "../../lib/prisma";

export const WIDGET_WIDTHS: readonly WidgetWidth[] = [
  "full",
  "half",
  "third",
  "two-thirds",
] as const;

const MAX_WIDGETS = 100;
const MAX_ID_LENGTH = 120;
const MAX_ORDER = 10_000;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) === Object.prototype
  );
}

function isWidgetWidth(value: unknown): value is WidgetWidth {
  return typeof value === "string" && (WIDGET_WIDTHS as readonly string[]).includes(value);
}

function validId(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_ID_LENGTH) return null;
  if (/[\u0000-\u001f]/.test(trimmed)) return null;
  return trimmed;
}

/** Ids estables de los widgets declarados en `panel.widgets`. */
export function widgetIdsFor(widgets: readonly WidgetDefinition[]): string[] {
  const ids: string[] = [];
  for (const [index, widget] of widgets.entries()) {
    ids.push(widget.id ?? `${widget.type}-${index}`);
  }
  return ids;
}

/**
 * Valida y normaliza preferencias de widgets almacenadas en
 * `User.dashboardPreferences`. Falla cerrado (`null`) si la forma no es un
 * objeto JSON serializable válido; ignora ids desconocidos y anchos no
 * permitidos.
 */
export function sanitizeWidgetPreferencesValue(
  raw: unknown,
  allowedIds: readonly string[],
): WidgetPreferences | null {
  if (!isPlainObject(raw)) return null;
  const allowed = new Set(allowedIds);
  const orderRaw = raw.order;
  const widthsRaw = raw.widths;
  const hiddenRaw = raw.hidden;
  let order: string[] | undefined;
  if (orderRaw !== undefined) {
    if (!Array.isArray(orderRaw) || orderRaw.length > MAX_WIDGETS) return null;
    const seen = new Set<string>();
    const next: string[] = [];
    for (const entry of orderRaw) {
      const id = validId(entry);
      if (!id) return null;
      if (!allowed.has(id) || seen.has(id)) continue;
      seen.add(id);
      next.push(id);
    }
    order = next;
  }
  let widths: Partial<Record<string, WidgetWidth>> | undefined;
  if (widthsRaw !== undefined) {
    if (!isPlainObject(widthsRaw)) return null;
    const next: Partial<Record<string, WidgetWidth>> = {};
    for (const [key, value] of Object.entries(widthsRaw)) {
      const id = validId(key);
      if (!id || !allowed.has(id)) continue;
      if (!isWidgetWidth(value)) return null;
      next[id] = value;
    }
    widths = next;
  }
  let hidden: string[] | undefined;
  if (hiddenRaw !== undefined) {
    if (!Array.isArray(hiddenRaw) || hiddenRaw.length > MAX_WIDGETS) return null;
    const seen = new Set<string>();
    const next: string[] = [];
    for (const entry of hiddenRaw) {
      const id = validId(entry);
      if (!id) return null;
      if (!allowed.has(id) || seen.has(id)) continue;
      seen.add(id);
      next.push(id);
    }
    hidden = next;
  }
  const result: WidgetPreferences = {
    ...(order ? { order } : {}),
    ...(widths ? { widths } : {}),
    ...(hidden ? { hidden } : {}),
  };
  // Garantiza que el resultado sea JSON serializable y sin prototipos raros.
  return JSON.parse(JSON.stringify(result)) as WidgetPreferences;
}

export interface ParsedWidgetPreferencesForm {
  ok: true;
  value: WidgetPreferences;
}
export interface InvalidWidgetPreferencesForm {
  ok: false;
  error: string;
}

/**
 * Parsea el formulario nativo de DashboardHome:
 * `widgetIds` (JSON array), `order:<id>`, `width:<id>`, `hidden:<id>`.
 * Solo admite widgets permitidos, orden entero acotado y ancho del enum.
 */
export function parseWidgetPreferencesFormData(
  formData: FormData,
  allowedIds: readonly string[],
): ParsedWidgetPreferencesForm | InvalidWidgetPreferencesForm {
  const allowed = new Set(allowedIds);
  const rawIds = formData.get("widgetIds");
  if (typeof rawIds !== "string" || rawIds.length > MAX_ID_LENGTH * MAX_WIDGETS * 2) {
    return { ok: false, error: "widgetIds no válido." };
  }
  let parsedIds: unknown;
  try {
    parsedIds = JSON.parse(rawIds);
  } catch {
    return { ok: false, error: "widgetIds no es JSON válido." };
  }
  if (
    !Array.isArray(parsedIds) ||
    parsedIds.length > MAX_WIDGETS ||
    parsedIds.some((entry) => typeof entry !== "string")
  ) {
    return { ok: false, error: "widgetIds debe ser una lista de identificadores." };
  }
  const submittedIds: string[] = [];
  const seen = new Set<string>();
  for (const entry of parsedIds) {
    const id = validId(entry);
    if (!id) return { ok: false, error: "Identificador de widget no válido." };
    if (!allowed.has(id) || seen.has(id)) continue;
    seen.add(id);
    submittedIds.push(id);
  }
  if (submittedIds.length === 0) {
    return { ok: false, error: "No hay widgets permitidos en la solicitud." };
  }

  const orderEntries: Array<{ id: string; order: number; index: number }> = [];
  const widths: Partial<Record<string, WidgetWidth>> = {};
  const hidden: string[] = [];

  for (const [index, id] of submittedIds.entries()) {
    const rawOrder = formData.get(`order:${id}`);
    let order = index;
    if (typeof rawOrder === "string" && rawOrder.trim() !== "") {
      if (!/^-?\d+$/.test(rawOrder.trim())) {
        return { ok: false, error: `Orden no válido para ${id}.` };
      }
      order = Number.parseInt(rawOrder.trim(), 10);
      if (!Number.isFinite(order) || order < 0 || order > MAX_ORDER) {
        return { ok: false, error: `Orden fuera de rango para ${id}.` };
      }
    }
    orderEntries.push({ id, order, index });

    const rawWidth = formData.get(`width:${id}`);
    if (typeof rawWidth === "string" && rawWidth.trim() !== "") {
      if (!isWidgetWidth(rawWidth.trim())) {
        return { ok: false, error: `Ancho no válido para ${id}.` };
      }
      widths[id] = rawWidth.trim() as WidgetWidth;
    }

    const rawHidden = formData.get(`hidden:${id}`);
    if (
      rawHidden === "on" ||
      rawHidden === "true" ||
      rawHidden === "1"
    ) {
      hidden.push(id);
    }
  }

  orderEntries.sort((left, right) => left.order - right.order || left.index - right.index);
  const order = orderEntries.map((entry) => entry.id);
  const value = sanitizeWidgetPreferencesValue(
    { order, widths, hidden },
    allowedIds,
  );
  if (!value) {
    return { ok: false, error: "Preferencias de widgets no válidas." };
  }
  return { ok: true, value };
}

/**
 * Carga las preferencias propias del usuario. Se consulta la base con
 * `where: { id: userId }` y `select` mínimo: la política del recurso `User`
 * del panel falla cerrado para roles no gestores y estas preferencias son
 * personales (no datos de negocio).
 */
export async function readUserWidgetPreferences(
  userId: string,
  allowedIds: readonly string[],
  db: Pick<PrismaClient, "user"> = prisma,
): Promise<WidgetPreferences | null> {
  const id = validId(userId);
  if (!id) return null;
  const row = await db.user.findUnique({
    where: { id },
    select: { dashboardPreferences: true },
  });
  if (!row || row.dashboardPreferences === null) return null;
  return sanitizeWidgetPreferencesValue(row.dashboardPreferences, allowedIds);
}

/**
 * Guarda las preferencias propias del usuario en `User.dashboardPreferences`.
 * Valida forma/ids/anchos y falla cerrado lanzando error si algo no cumple.
 */
export async function writeUserWidgetPreferences(
  userId: string,
  preferences: unknown,
  allowedIds: readonly string[],
  db: Pick<PrismaClient, "user"> = prisma,
): Promise<WidgetPreferences> {
  const id = validId(userId);
  if (!id) throw new Error("Usuario no válido para guardar preferencias.");
  const sanitized = sanitizeWidgetPreferencesValue(preferences, allowedIds);
  if (!sanitized) {
    throw new Error("Preferencias de widgets no válidas.");
  }
  const serialized = JSON.parse(JSON.stringify(sanitized)) as Prisma.InputJsonValue;
  await db.user.update({
    where: { id },
    data: { dashboardPreferences: serialized },
  });
  return sanitized;
}


