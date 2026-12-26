import { Temporal } from "@js-temporal/polyfill";
import type {
  AuditActorType,
  ConsentDefinition,
  ConsentPurpose,
  CustomFieldDefinition,
  CustomFieldType,
  Prisma,
  PrismaClient,
} from "@prisma/client";

import { prisma } from "../lib/prisma";
import {
  AUDIT_EVENT_TYPES,
  computeChangedFields,
  customerAuditActor,
  resolveAuditActor,
  systemAuditActor,
  writeAuditEvent,
  type AuditActorInput,
} from "./audit";
import { requireUserPermission } from "./rbac";

type DbClient = Prisma.TransactionClient | PrismaClient;

export class CustomerExtensionError extends Error {
  constructor(
    message: string,
    readonly code: string = "invalid",
  ) {
    super(message);
    this.name = "CustomerExtensionError";
  }
}

export interface CustomerExtensionActor {
  userId?: string | null;
  customerId?: string | null;
  role?: string | null;
  type?: AuditActorType | null;
  channel?: string | null;
  requestId?: string | null;
  staffId?: string | null;
}

/**
 * Autoriza operaciones de extensiones de cliente.
 *
 * - Un actor ausente representa una llamada interna/sistema (jobs, seeds).
 * - Un actor `customer` (o un `customerId`/`userId` que coincide con la ficha)
 *   solo puede operar sobre su propia ficha.
 * - Cualquier otro usuario con `userId` requiere el permiso indicado.
 */
export async function resolveCustomerExtensionActor(
  db: DbClient,
  input: {
    actor?: CustomerExtensionActor | AuditActorInput | null;
    customerId: string;
    permission: string;
    allowOwner?: boolean;
    defaultChannel?: string;
  },
): Promise<{ auditActor: AuditActorInput; isCustomerSelf: boolean }> {
  const customer = await db.customer.findUnique({
    where: { id: input.customerId },
    select: { id: true, userId: true },
  });
  if (!customer) {
    throw new CustomerExtensionError("Cliente no encontrado.", "not_found");
  }
  const actor: CustomerExtensionActor | null = input.actor
    ? { ...input.actor }
    : null;
  if (!actor) {
    return { auditActor: systemAuditActor("system"), isCustomerSelf: false };
  }
  const channel = actor.channel ?? input.defaultChannel ?? "panel";
  const actorType = actor.type ?? null;
  if (actorType === "system" && !actor.userId && !actor.customerId) {
    return { auditActor: systemAuditActor(channel), isCustomerSelf: false };
  }
  const allowOwner = input.allowOwner !== false;
  if (allowOwner) {
    if (actorType === "customer") {
      const matchesUser = Boolean(
        actor.userId && customer.userId && actor.userId === customer.userId,
      );
      const matchesCustomer = Boolean(
        actor.customerId && actor.customerId === input.customerId,
      );
      if (matchesUser || matchesCustomer) {
        return {
          auditActor: customerAuditActor(
            actor.userId ?? null,
            channel,
            actor.requestId ?? null,
          ),
          isCustomerSelf: true,
        };
      }
      throw new CustomerExtensionError(
        "No tienes permiso para realizar esta acción.",
        "forbidden",
      );
    }
    if (!actorType) {
      if (actor.customerId && actor.customerId === input.customerId) {
        return {
          auditActor: customerAuditActor(
            actor.userId ?? null,
            channel,
            actor.requestId ?? null,
          ),
          isCustomerSelf: true,
        };
      }
      if (actor.userId && customer.userId === actor.userId) {
        return {
          auditActor: customerAuditActor(
            actor.userId,
            channel,
            actor.requestId ?? null,
          ),
          isCustomerSelf: true,
        };
      }
    }
    if (
      actor.customerId &&
      actor.customerId !== input.customerId &&
      actorType !== "admin" &&
      actorType !== "staff"
    ) {
      throw new CustomerExtensionError(
        "No tienes permiso para realizar esta acción.",
        "forbidden",
      );
    }
  }
  if (actor.userId) {
    await requireUserPermission(db, actor.userId, input.permission);
    const auditActor = await resolveAuditActor(db, {
      actorUserId: actor.userId,
      actorRole: actor.role ?? null,
      actorStaffId: actor.staffId ?? null,
      actorType: actorType ?? undefined,
      channel,
      requestId: actor.requestId ?? null,
    });
    return { auditActor, isCustomerSelf: false };
  }
  throw new CustomerExtensionError(
    "No tienes permiso para realizar esta acción.",
    "forbidden",
  );
}

// ---------------------------------------------------------------------------
// Campos personalizados configurables (sin campos clínicos/salud en 1.0)
// ---------------------------------------------------------------------------

export const CUSTOM_FIELD_TYPES = [
  "text",
  "number",
  "date",
  "boolean",
  "select",
] as const satisfies readonly CustomFieldType[];

export const CUSTOM_FIELD_KEY_PATTERN = /^[a-z][a-z0-9_-]{0,63}$/;
export const CUSTOM_FIELD_TEXT_MAX_LENGTH = 500;
export const CUSTOM_FIELD_OPTION_VALUE_MAX_LENGTH = 80;
export const CUSTOM_FIELD_MAX_OPTIONS = 100;

const CLINICAL_TERMS_PATTERN =
  /\b(salud|medic[oa]s?|medical|health|alergia[s]?|allerg(?:y|ies)|diagnostic[oa]?s?|diagnosis|diagnostico|medicacion|medication|medicamentos?|medicina|medicine|tratamiento[s]?|treatment[s]?|terapia[s]?|therapy|discapacidad(?:es)?|disabilit(?:y|ies)|enfermedad(?:es)?|disease[s]?|sintoma[s]?|symptom[s]?|vacuna[s]?|vaccine[s]?|receta[s]?|prescription[s]?|clinica[s]?|clinic(?:al|s)?|sangre|blood|embarazo|pregnan(?:t|cy|tacy)|cirugia[s]?|surgery|dosis|dose[s]?|psicologic[oa]s?|psicologia|psychological|psychology|historial medico|medical history)\b/;

function normalizeForClinicalCheck(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

export function containsClinicalFieldTerms(value: string): boolean {
  return CLINICAL_TERMS_PATTERN.test(normalizeForClinicalCheck(value));
}

export function assertNoClinicalFieldTerms(...values: readonly string[]): void {
  for (const value of values) {
    if (value && containsClinicalFieldTerms(value)) {
      throw new CustomerExtensionError(
        "No se permiten campos clínicos o de salud en esta versión.",
        "clinical_field_blocked",
      );
    }
  }
}

export function normalizeCustomFieldKey(rawKey: string): string {
  const key = rawKey.trim().toLowerCase();
  if (!CUSTOM_FIELD_KEY_PATTERN.test(key)) {
    throw new CustomerExtensionError(
      "La clave del campo debe ser un slug en minúsculas (letras, números, guion o guion bajo).",
      "invalid",
    );
  }
  return key;
}

function assertCustomFieldType(type: string): asserts type is CustomFieldType {
  if (!(CUSTOM_FIELD_TYPES as readonly string[]).includes(type)) {
    throw new CustomerExtensionError(
      "El tipo de campo personalizado no es válido.",
      "invalid",
    );
  }
}

export type LocalizedText = { es: string; en?: string };

export function normalizeLocalizedText(
  raw: unknown,
  options: {
    field?: string;
    requireBoth?: boolean;
    maxLength?: number;
  } = {},
): LocalizedText {
  const field = options.field ?? "label";
  const maxLength = options.maxLength ?? 120;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new CustomerExtensionError(
      `El campo ${field} debe ser un objeto i18n con claves es/en.`,
      "invalid",
    );
  }
  const record = raw as Record<string, unknown>;
  const read = (locale: "es" | "en", required: boolean): string | undefined => {
    const value = record[locale];
    if (value === undefined || value === null) {
      if (required) {
        throw new CustomerExtensionError(
          `El campo ${field}.${locale} es obligatorio.`,
          "invalid",
        );
      }
      return undefined;
    }
    if (typeof value !== "string") {
      throw new CustomerExtensionError(
        `El campo ${field}.${locale} debe ser texto.`,
        "invalid",
      );
    }
    const trimmed = value.trim();
    if (!trimmed) {
      if (required) {
        throw new CustomerExtensionError(
          `El campo ${field}.${locale} es obligatorio.`,
          "invalid",
        );
      }
      return undefined;
    }
    if (trimmed.length > maxLength) {
      throw new CustomerExtensionError(
        `El campo ${field}.${locale} supera el máximo de ${maxLength} caracteres.`,
        "invalid",
      );
    }
    return trimmed;
  };
  const es = read("es", true);
  const en = read("en", options.requireBoth === true);
  if (!es) {
    throw new CustomerExtensionError(
      `El campo ${field}.es es obligatorio.`,
      "invalid",
    );
  }
  const result: LocalizedText = { es };
  if (en) result.en = en;
  return result;
}

function localizedValues(label: unknown): string[] {
  if (!label || typeof label !== "object" || Array.isArray(label)) return [];
  const values = Object.values(label as Record<string, unknown>);
  return values.filter((value): value is string => typeof value === "string");
}

function normalizeFieldOptionLabel(
  raw: unknown,
  fallback: string,
): LocalizedText {
  if (typeof raw === "string") {
    const trimmed = raw.trim();
    if (!trimmed) {
      throw new CustomerExtensionError(
        "La etiqueta de la opción es obligatoria.",
        "invalid",
      );
    }
    if (trimmed.length > 120) {
      throw new CustomerExtensionError(
        "La etiqueta de la opción no puede superar 120 caracteres.",
        "invalid",
      );
    }
    return { es: trimmed };
  }
  if (raw === undefined || raw === null) {
    return { es: fallback };
  }
  return normalizeLocalizedText(raw, {
    field: "option.label",
    maxLength: 120,
  });
}

export interface CustomFieldOption {
  value: string;
  label: LocalizedText;
}

export function normalizeCustomFieldOptions(
  type: CustomFieldType,
  rawOptions: unknown,
): CustomFieldOption[] {
  if (type !== "select") return [];
  if (!Array.isArray(rawOptions) || rawOptions.length === 0) {
    throw new CustomerExtensionError(
      "Los campos select requieren al menos una opción válida.",
      "invalid",
    );
  }
  if (rawOptions.length > CUSTOM_FIELD_MAX_OPTIONS) {
    throw new CustomerExtensionError(
      `Un campo select no puede tener más de ${CUSTOM_FIELD_MAX_OPTIONS} opciones.`,
      "invalid",
    );
  }
  const seen = new Set<string>();
  const options: CustomFieldOption[] = [];
  for (const entry of rawOptions) {
    let value: unknown;
    let labelRaw: unknown;
    if (typeof entry === "string") {
      value = entry;
      labelRaw = entry;
    } else if (entry && typeof entry === "object" && !Array.isArray(entry)) {
      const record = entry as Record<string, unknown>;
      value = record.value;
      labelRaw = record.label ?? record.value;
    } else {
      throw new CustomerExtensionError(
        "Cada opción debe ser un texto o un objeto { value, label }.",
        "invalid",
      );
    }
    if (typeof value !== "string") {
      throw new CustomerExtensionError(
        "El valor de cada opción debe ser texto.",
        "invalid",
      );
    }
    const normalizedValue = value.trim();
    if (!normalizedValue) {
      throw new CustomerExtensionError(
        "El valor de la opción no puede estar vacío.",
        "invalid",
      );
    }
    if (normalizedValue.length > CUSTOM_FIELD_OPTION_VALUE_MAX_LENGTH) {
      throw new CustomerExtensionError(
        `El valor de la opción no puede superar ${CUSTOM_FIELD_OPTION_VALUE_MAX_LENGTH} caracteres.`,
        "invalid",
      );
    }
    if (seen.has(normalizedValue)) {
      throw new CustomerExtensionError(
        "Las opciones de un campo select no pueden repetirse.",
        "invalid",
      );
    }
    seen.add(normalizedValue);
    const label = normalizeFieldOptionLabel(labelRaw, normalizedValue);
    assertNoClinicalFieldTerms(
      normalizedValue,
      ...localizedValues(label),
    );
    options.push({ value: normalizedValue, label });
  }
  return options;
}

function optionValuesFromJson(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const values: string[] = [];
  for (const entry of raw) {
    if (typeof entry === "string") {
      values.push(entry);
    } else if (entry && typeof entry === "object" && !Array.isArray(entry)) {
      const value = (entry as Record<string, unknown>).value;
      if (typeof value === "string") values.push(value);
    }
  }
  return values;
}

export type CustomFieldValue = string | number | boolean | null;

function isValidIsoDate(value: string): boolean {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    try {
      Temporal.PlainDate.from(value);
      return true;
    } catch {
      return false;
    }
  }
  if (!/^\d{4}-\d{2}-\d{2}T/.test(value)) return false;
  const parsed = new Date(value);
  return !Number.isNaN(parsed.getTime());
}

/**
 * Valida y normaliza un valor para una definición. Devuelve `null` para
 * valores vacíos (el guardado elimina la fila). Lanza CustomerExtensionError
 * ante cualquier tipo/valor inválido.
 */
export function validateCustomFieldValue(
  definition: { type: CustomFieldType; options: unknown },
  value: unknown,
): CustomFieldValue {
  if (value === null || value === undefined) return null;
  switch (definition.type) {
    case "text": {
      if (typeof value !== "string") {
        throw new CustomerExtensionError(
          "El valor del campo de texto debe ser texto.",
          "invalid_value",
        );
      }
      const trimmed = value.trim();
      if (!trimmed) return null;
      if (trimmed.length > CUSTOM_FIELD_TEXT_MAX_LENGTH) {
        throw new CustomerExtensionError(
          `El texto no puede superar ${CUSTOM_FIELD_TEXT_MAX_LENGTH} caracteres.`,
          "invalid_value",
        );
      }
      return trimmed;
    }
    case "number": {
      if (typeof value !== "number" || !Number.isFinite(value)) {
        throw new CustomerExtensionError(
          "El valor del campo numérico debe ser un número finito.",
          "invalid_value",
        );
      }
      return value;
    }
    case "date": {
      if (typeof value !== "string") {
        throw new CustomerExtensionError(
          "El valor de fecha debe ser una cadena ISO.",
          "invalid_value",
        );
      }
      const trimmed = value.trim();
      if (!trimmed) return null;
      if (!isValidIsoDate(trimmed)) {
        throw new CustomerExtensionError(
          "La fecha no es una fecha ISO válida.",
          "invalid_value",
        );
      }
      return trimmed;
    }
    case "boolean": {
      if (typeof value !== "boolean") {
        throw new CustomerExtensionError(
          "El valor del campo booleano debe ser true o false.",
          "invalid_value",
        );
      }
      return value;
    }
    case "select": {
      if (typeof value !== "string") {
        throw new CustomerExtensionError(
          "El valor del campo select debe ser texto.",
          "invalid_value",
        );
      }
      const trimmed = value.trim();
      if (!trimmed) return null;
      if (!optionValuesFromJson(definition.options).includes(trimmed)) {
        throw new CustomerExtensionError(
          "La opción seleccionada no pertenece al campo.",
          "invalid_value",
        );
      }
      return trimmed;
    }
    default:
      throw new CustomerExtensionError(
        "El tipo de campo personalizado no es válido.",
        "invalid",
      );
  }
}

export async function listCustomFieldDefinitions(input: {
  includeInactive?: boolean;
} = {}): Promise<CustomFieldDefinition[]> {
  return prisma.customFieldDefinition.findMany({
    where: input.includeInactive
      ? undefined
      : { active: true, archivedAt: null },
    orderBy: [{ displayOrder: "asc" }, { key: "asc" }],
  });
}

export async function saveCustomFieldDefinition(input: {
  actorUserId: string;
  id?: string;
  key: string;
  label: unknown;
  type: CustomFieldType;
  options?: unknown;
  required?: boolean;
  active?: boolean;
  visibleToCustomer?: boolean;
  displayOrder?: number;
}): Promise<CustomFieldDefinition> {
  const key = normalizeCustomFieldKey(input.key);
  assertCustomFieldType(input.type);
  const label = normalizeLocalizedText(input.label, {
    field: "label",
    maxLength: 120,
  });
  const options = normalizeCustomFieldOptions(input.type, input.options);
  const clinicalTexts = [
    key,
    label.es,
    ...(label.en ? [label.en] : []),
    ...options.flatMap((option) => [
      option.value,
      option.label.es,
      ...(option.label.en ? [option.label.en] : []),
    ]),
  ];
  assertNoClinicalFieldTerms(...clinicalTexts);
  if (
    input.displayOrder !== undefined &&
    (!Number.isInteger(input.displayOrder) || input.displayOrder < 0)
  ) {
    throw new CustomerExtensionError(
      "El orden de visualización debe ser un entero no negativo.",
      "invalid",
    );
  }

  return prisma.$transaction(async (tx) => {
    await requireUserPermission(tx, input.actorUserId, "customer.manage_custom_fields");
    const existing = input.id
      ? await tx.customFieldDefinition.findUnique({ where: { id: input.id } })
      : null;
    if (input.id && !existing) {
      throw new CustomerExtensionError("Campo personalizado no encontrado.", "not_found");
    }
    if (!existing) {
      const byKey = await tx.customFieldDefinition.findUnique({
        where: { key },
        select: { id: true },
      });
      if (byKey) {
        throw new CustomerExtensionError(
          "Ya existe un campo personalizado con esa clave.",
          "conflict",
        );
      }
    } else {
      const byKey = await tx.customFieldDefinition.findUnique({
        where: { key },
        select: { id: true },
      });
      if (byKey && byKey.id !== existing.id) {
        throw new CustomerExtensionError(
          "Ya existe un campo personalizado con esa clave.",
          "conflict",
        );
      }
      if (existing.type !== input.type) {
        const values = await tx.customerCustomFieldValue.count({
          where: { definitionId: existing.id },
        });
        if (values > 0) {
          throw new CustomerExtensionError(
            "No se puede cambiar el tipo de un campo que ya tiene valores guardados.",
            "conflict",
          );
        }
      }
    }
    const saved = existing
      ? await tx.customFieldDefinition.update({
          where: { id: existing.id },
          data: {
            key,
            label: label as unknown as Prisma.InputJsonValue,
            type: input.type,
            options: options as unknown as Prisma.InputJsonValue,
            ...(input.required !== undefined ? { required: input.required } : {}),
            ...(input.active !== undefined ? { active: input.active } : {}),
            ...(input.visibleToCustomer !== undefined
              ? { visibleToCustomer: input.visibleToCustomer }
              : {}),
            ...(input.displayOrder !== undefined
              ? { displayOrder: input.displayOrder }
              : {}),
          },
        })
      : await tx.customFieldDefinition.create({
          data: {
            key,
            label: label as unknown as Prisma.InputJsonValue,
            type: input.type,
            options: options as unknown as Prisma.InputJsonValue,
            required: input.required ?? false,
            active: input.active ?? true,
            visibleToCustomer: input.visibleToCustomer ?? false,
            displayOrder: input.displayOrder ?? 0,
          },
        });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.customerCustomFieldDefinitionSaved,
      entityType: "CustomFieldDefinition",
      entityId: saved.id,
      actor: await resolveAuditActor(tx, {
        actorUserId: input.actorUserId,
        channel: "panel",
      }),
      reason: existing
        ? "Definición de campo personalizado actualizada"
        : "Definición de campo personalizado creada",
      oldValues: existing
        ? { definitionId: existing.id, fieldKey: existing.key }
        : null,
      newValues: {
        definitionId: saved.id,
        fieldKey: saved.key,
        mode: existing ? "updated" : "created",
        ...(existing
          ? { changedFields: computeChangedFields(existing, saved) }
          : {}),
      },
      customerVisible: false,
    });
    return saved;
  });
}

export async function saveCustomerCustomFieldValues(input: {
  actorUserId: string;
  customerId: string;
  values: Record<string, unknown>;
}): Promise<{
  customerId: string;
  savedFieldKeys: string[];
  deletedFieldKeys: string[];
}> {
  return prisma.$transaction(async (tx) => {
    await requireUserPermission(tx, input.actorUserId, "customer.edit_custom_fields");
    const customer = await tx.customer.findUnique({
      where: { id: input.customerId },
      select: { id: true, mergedIntoId: true },
    });
    if (!customer) {
      throw new CustomerExtensionError("Cliente no encontrado.", "not_found");
    }
    if (customer.mergedIntoId) {
      throw new CustomerExtensionError(
        "La ficha está fusionada en otro cliente; opera sobre la ficha destino.",
        "conflict",
      );
    }
    const activeDefinitions = await tx.customFieldDefinition.findMany({
      where: { active: true, archivedAt: null },
      orderBy: [{ displayOrder: "asc" }, { key: "asc" }],
    });
    const byKey = new Map(activeDefinitions.map((definition) => [definition.key, definition]));
    const byId = new Map(activeDefinitions.map((definition) => [definition.id, definition]));
    const savedFieldKeys: string[] = [];
    const deletedFieldKeys: string[] = [];
    const processedKeys: string[] = [];

    for (const [rawIdentifier, rawValue] of Object.entries(input.values)) {
      const identifier = rawIdentifier.trim();
      const definition = byKey.get(identifier) ?? byId.get(identifier);
      if (!definition) {
        throw new CustomerExtensionError(
          "El campo personalizado no existe o no está activo.",
          "invalid_field",
        );
      }
      const normalized = validateCustomFieldValue(definition, rawValue);
      processedKeys.push(definition.key);
      if (normalized === null) {
        if (definition.required) {
          throw new CustomerExtensionError(
            `El campo ${definition.key} es obligatorio.`,
            "required_field",
          );
        }
        const deleted = await tx.customerCustomFieldValue.deleteMany({
          where: { customerId: customer.id, definitionId: definition.id },
        });
        if (deleted.count > 0) deletedFieldKeys.push(definition.key);
        continue;
      }
      await tx.customerCustomFieldValue.upsert({
        where: {
          customerId_definitionId: {
            customerId: customer.id,
            definitionId: definition.id,
          },
        },
        update: { value: normalized as Prisma.InputJsonValue },
        create: {
          customerId: customer.id,
          definitionId: definition.id,
          value: normalized as Prisma.InputJsonValue,
        },
      });
      savedFieldKeys.push(definition.key);
    }

    const requiredDefinitions = activeDefinitions.filter(
      (definition) => definition.required,
    );
    if (requiredDefinitions.length > 0) {
      const stored = await tx.customerCustomFieldValue.findMany({
        where: {
          customerId: customer.id,
          definitionId: { in: requiredDefinitions.map((definition) => definition.id) },
        },
        select: { definitionId: true },
      });
      const storedIds = new Set(stored.map((row) => row.definitionId));
      const missing = requiredDefinitions.find(
        (definition) => !storedIds.has(definition.id),
      );
      if (missing) {
        throw new CustomerExtensionError(
          `El campo ${missing.key} es obligatorio.`,
          "required_field",
        );
      }
    }

    if (processedKeys.length > 0) {
      await writeAuditEvent(tx, {
        eventType: AUDIT_EVENT_TYPES.customerCustomFieldValueSaved,
        entityType: "Customer",
        entityId: customer.id,
        actor: await resolveAuditActor(tx, {
          actorUserId: input.actorUserId,
          channel: "panel",
        }),
        reason: "Valores de campos personalizados guardados",
        newValues: {
          fieldKeys: [...new Set(processedKeys)].sort(),
          count: processedKeys.length,
        },
        customerVisible: false,
      });
    }
    return {
      customerId: customer.id,
      savedFieldKeys,
      deletedFieldKeys,
    };
  });
}

export interface CustomerCustomFieldValueView {
  definitionId: string;
  key: string;
  label: Prisma.JsonValue;
  type: CustomFieldType;
  options: Prisma.JsonValue;
  value: Prisma.JsonValue;
  visibleToCustomer: boolean;
}

/**
 * Devuelve los valores del cliente. Para `viewer: "customer"` solo se exponen
 * definiciones visibles, activas y no archivadas; `panel` ve todo el histórico
 * de valores guardados.
 */
export async function getCustomerCustomFieldValues(input: {
  customerId: string;
  viewer: "panel" | "customer";
}): Promise<CustomerCustomFieldValueView[]> {
  if (input.viewer !== "panel" && input.viewer !== "customer") {
    throw new CustomerExtensionError("Vista no válida.", "invalid");
  }
  const rows = await prisma.customerCustomFieldValue.findMany({
    where: {
      customerId: input.customerId,
      ...(input.viewer === "customer"
        ? {
            definition: {
              visibleToCustomer: true,
              active: true,
              archivedAt: null,
            },
          }
        : {}),
    },
    include: {
      definition: {
        select: {
          id: true,
          key: true,
          label: true,
          type: true,
          options: true,
          visibleToCustomer: true,
          displayOrder: true,
        },
      },
    },
  });
  return rows
    .sort((left, right) => {
      const order =
        left.definition.displayOrder - right.definition.displayOrder;
      if (order !== 0) return order;
      return left.definition.key.localeCompare(right.definition.key);
    })
    .map((row) => ({
      definitionId: row.definition.id,
      key: row.definition.key,
      label: row.definition.label,
      type: row.definition.type,
      options: row.definition.options,
      value: row.value,
      visibleToCustomer: row.definition.visibleToCustomer,
    }));
}

// ---------------------------------------------------------------------------
// Consentimientos versionados
// ---------------------------------------------------------------------------

export const DEFAULT_CONSENT_DEFINITIONS: ReadonlyArray<{
  slug: string;
  purpose: ConsentPurpose;
  version: string;
  title: LocalizedText;
  body: LocalizedText;
  required: boolean;
}> = [
  {
    slug: "service",
    purpose: "service",
    version: "1.0",
    required: true,
    title: {
      es: "Consentimiento para la gestión de la reserva",
      en: "Consent for booking management",
    },
    body: {
      es: "Acepto el tratamiento de mis datos personales para gestionar mis reservas, citas y las comunicaciones necesarias para prestar el servicio.",
      en: "I agree to the processing of my personal data to manage my bookings, appointments and the communications required to provide the service.",
    },
  },
  {
    slug: "marketing",
    purpose: "marketing",
    version: "1.0",
    required: false,
    title: {
      es: "Comunicaciones comerciales",
      en: "Marketing communications",
    },
    body: {
      es: "Acepto recibir comunicaciones comerciales sobre ofertas, novedades y promociones del negocio. Puedo retirar mi consentimiento en cualquier momento.",
      en: "I agree to receive marketing communications about offers, news and promotions. I can withdraw my consent at any time.",
    },
  },
  {
    slug: "cookies",
    purpose: "cookies",
    version: "1.0",
    required: false,
    title: {
      es: "Cookies no esenciales",
      en: "Non-essential cookies",
    },
    body: {
      es: "Acepto el uso de cookies no esenciales para analítica y mejora del servicio. Puedo cambiar mi elección en cualquier momento.",
      en: "I agree to the use of non-essential cookies for analytics and service improvement. I can change my choice at any time.",
    },
  },
];

function isUniqueViolation(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "P2002"
  );
}

/**
 * Crea las definiciones por defecto de forma idempotente. No sobrescribe
 * definiciones existentes (respeta textos/versiones editados por el negocio).
 */
export async function ensureDefaultConsentDefinitions(
  db: DbClient = prisma,
): Promise<ConsentDefinition[]> {
  const definitions: ConsentDefinition[] = [];
  for (const seed of DEFAULT_CONSENT_DEFINITIONS) {
    const existing = await db.consentDefinition.findUnique({
      where: { slug: seed.slug },
    });
    if (existing) {
      definitions.push(existing);
      continue;
    }
    try {
      const created = await db.consentDefinition.create({
        data: {
          slug: seed.slug,
          purpose: seed.purpose,
          version: seed.version,
          title: seed.title as unknown as Prisma.InputJsonValue,
          body: seed.body as unknown as Prisma.InputJsonValue,
          required: seed.required,
          active: true,
        },
      });
      definitions.push(created);
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
      const raced = await db.consentDefinition.findUniqueOrThrow({
        where: { slug: seed.slug },
      });
      definitions.push(raced);
    }
  }
  return definitions;
}

const CONSENT_SLUG_PATTERN = /^[a-z][a-z0-9_-]{1,63}$/;
const CONSENT_VERSION_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,31}$/;
const CONSENT_PURPOSES: readonly ConsentPurpose[] = [
  "service",
  "marketing",
  "cookies",
];

function assertConsentPurpose(purpose: string): asserts purpose is ConsentPurpose {
  if (!(CONSENT_PURPOSES as readonly string[]).includes(purpose)) {
    throw new CustomerExtensionError(
      "El propósito del consentimiento no es válido.",
      "invalid",
    );
  }
}

export async function listConsentDefinitions(input: {
  activeOnly?: boolean;
  ensureDefaults?: boolean;
  db?: DbClient;
} = {}): Promise<ConsentDefinition[]> {
  const db = input.db ?? prisma;
  if (input.ensureDefaults) {
    await ensureDefaultConsentDefinitions(db);
  }
  return db.consentDefinition.findMany({
    where: input.activeOnly ? { active: true } : undefined,
    orderBy: [{ purpose: "asc" }, { slug: "asc" }],
  });
}

/**
 * CRUD de definiciones de consentimiento. Se exige `settings.manage` porque
 * los textos legales versionados son configuración del negocio (no una tarea
 * de recepción). `customer.manage_custom_fields` queda reservado a campos.
 */
export async function saveConsentDefinition(input: {
  actorUserId: string;
  id?: string;
  slug: string;
  purpose: ConsentPurpose;
  version: string;
  title: LocalizedText;
  body: LocalizedText;
  required?: boolean;
  active?: boolean;
}): Promise<ConsentDefinition> {
  const slug = input.slug.trim().toLowerCase();
  if (!CONSENT_SLUG_PATTERN.test(slug)) {
    throw new CustomerExtensionError(
      "El slug del consentimiento no es válido.",
      "invalid",
    );
  }
  assertConsentPurpose(input.purpose);
  const version = input.version.trim();
  if (!CONSENT_VERSION_PATTERN.test(version)) {
    throw new CustomerExtensionError(
      "La versión del consentimiento no es válida.",
      "invalid",
    );
  }
  const title = normalizeLocalizedText(input.title, {
    field: "title",
    requireBoth: true,
    maxLength: 200,
  });
  const body = normalizeLocalizedText(input.body, {
    field: "body",
    requireBoth: true,
    maxLength: 5000,
  });

  return prisma.$transaction(async (tx) => {
    await requireUserPermission(tx, input.actorUserId, "settings.manage");
    const existing = input.id
      ? await tx.consentDefinition.findUnique({ where: { id: input.id } })
      : null;
    if (input.id && !existing) {
      throw new CustomerExtensionError("Definición de consentimiento no encontrada.", "not_found");
    }
    const bySlug = await tx.consentDefinition.findUnique({
      where: { slug },
      select: { id: true },
    });
    if (bySlug && bySlug.id !== existing?.id) {
      throw new CustomerExtensionError(
        "Ya existe una definición de consentimiento con ese slug.",
        "conflict",
      );
    }
    const required =
      input.purpose === "service"
        ? true
        : input.required ?? existing?.required ?? false;
    const saved = existing
      ? await tx.consentDefinition.update({
          where: { id: existing.id },
          data: {
            slug,
            purpose: input.purpose,
            version,
            title: title as unknown as Prisma.InputJsonValue,
            body: body as unknown as Prisma.InputJsonValue,
            required,
            ...(input.active !== undefined ? { active: input.active } : {}),
          },
        })
      : await tx.consentDefinition.create({
          data: {
            slug,
            purpose: input.purpose,
            version,
            title: title as unknown as Prisma.InputJsonValue,
            body: body as unknown as Prisma.InputJsonValue,
            required,
            active: input.active ?? true,
          },
        });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.settingsUpdated,
      entityType: "ConsentDefinition",
      entityId: saved.id,
      actor: await resolveAuditActor(tx, {
        actorUserId: input.actorUserId,
        channel: "panel",
      }),
      reason: existing
        ? "Definición de consentimiento actualizada"
        : "Definición de consentimiento creada",
      oldValues: existing
        ? { definitionId: existing.id, version: existing.version, purpose: existing.purpose }
        : null,
      newValues: {
        definitionId: saved.id,
        version: saved.version,
        purpose: saved.purpose,
        mode: existing ? "updated" : "created",
      },
      customerVisible: false,
    });
    return saved;
  });
}

export async function setConsentDefinitionActive(input: {
  actorUserId: string;
  id: string;
  active: boolean;
}): Promise<ConsentDefinition> {
  return prisma.$transaction(async (tx) => {
    await requireUserPermission(tx, input.actorUserId, "settings.manage");
    const existing = await tx.consentDefinition.findUnique({ where: { id: input.id } });
    if (!existing) {
      throw new CustomerExtensionError("Definición de consentimiento no encontrada.", "not_found");
    }
    const saved = await tx.consentDefinition.update({
      where: { id: existing.id },
      data: { active: input.active },
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.settingsUpdated,
      entityType: "ConsentDefinition",
      entityId: saved.id,
      actor: await resolveAuditActor(tx, {
        actorUserId: input.actorUserId,
        channel: "panel",
      }),
      reason: input.active
        ? "Definición de consentimiento reactivada"
        : "Definición de consentimiento desactivada",
      newValues: {
        definitionId: saved.id,
        version: saved.version,
        purpose: saved.purpose,
        mode: input.active ? "activated" : "deactivated",
      },
      customerVisible: false,
    });
    return saved;
  });
}

const CONSENT_EVIDENCE_ALLOWLIST = new Set([
  "method",
  "formVersion",
  "locale",
  "channel",
  "documentHash",
  "ipHash",
  "userAgentHash",
  "source",
  "version",
]);

/**
 * Evidencia mínima no PII: solo claves técnicas permitidas y valores
 * primitivos acotados. Cualquier dato libre (email, teléfono, IP, user-agent)
 * se descarta.
 */
export function sanitizeConsentEvidence(raw: unknown): Prisma.InputJsonObject {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const result: Record<string, string | boolean | number> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!CONSENT_EVIDENCE_ALLOWLIST.has(key)) continue;
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (trimmed) result[key] = trimmed.slice(0, 200);
    } else if (typeof value === "boolean") {
      result[key] = value;
    } else if (typeof value === "number" && Number.isFinite(value)) {
      result[key] = value;
    }
  }
  return result as Prisma.InputJsonObject;
}

function normalizeConsentSource(rawSource: string): string {
  const source = rawSource.trim().toLowerCase();
  if (!/^[a-z0-9_.:-]{1,64}$/.test(source)) {
    throw new CustomerExtensionError(
      "El origen del consentimiento no es válido.",
      "invalid",
    );
  }
  return source;
}

export interface CustomerConsentRecordView {
  id: string;
  customerId: string;
  definitionId: string;
  slug: string;
  purpose: ConsentPurpose;
  version: string;
  granted: boolean;
  source: string;
  acceptedAt: Date | null;
  withdrawnAt: Date | null;
}

/**
 * Registra una aceptación o retirada contra la versión vigente de la
 * definición. Se reutiliza la fila de la misma versión (histórico por versión)
 * y se conserva la evidencia mínima no PII.
 */
export async function recordCustomerConsent(input: {
  actor?: CustomerExtensionActor | AuditActorInput | null;
  customerId: string;
  slug?: string;
  definitionId?: string;
  granted: boolean;
  source: string;
  evidence?: Record<string, unknown> | null;
  now?: Date;
}): Promise<CustomerConsentRecordView> {
  if (!input.slug && !input.definitionId) {
    throw new CustomerExtensionError(
      "Indica el slug o la definición del consentimiento.",
      "invalid",
    );
  }
  if (typeof input.granted !== "boolean") {
    throw new CustomerExtensionError("El estado del consentimiento no es válido.", "invalid");
  }
  const source = normalizeConsentSource(input.source);
  const evidence = sanitizeConsentEvidence(input.evidence);
  const now = input.now ?? new Date();
  return prisma.$transaction(async (tx) => {
    const { auditActor } = await resolveCustomerExtensionActor(tx, {
      actor: input.actor,
      customerId: input.customerId,
      permission: "customer.edit",
      allowOwner: true,
      defaultChannel: "web",
    });
    const customer = await tx.customer.findUnique({
      where: { id: input.customerId },
      select: { id: true, mergedIntoId: true },
    });
    if (!customer) {
      throw new CustomerExtensionError("Cliente no encontrado.", "not_found");
    }
    if (customer.mergedIntoId) {
      throw new CustomerExtensionError(
        "La ficha está fusionada en otro cliente; opera sobre la ficha destino.",
        "conflict",
      );
    }
    const definition = input.definitionId
      ? await tx.consentDefinition.findUnique({
          where: { id: input.definitionId },
        })
      : await tx.consentDefinition.findUnique({
          where: { slug: input.slug!.trim().toLowerCase() },
        });
    if (!definition || !definition.active) {
      throw new CustomerExtensionError(
        "El consentimiento no existe o no está activo.",
        "not_found",
      );
    }
    const existing = await tx.customerConsent.findFirst({
      where: {
        customerId: customer.id,
        definitionId: definition.id,
        version: definition.version,
      },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
    const acceptedAt = input.granted
      ? now
      : existing?.acceptedAt ?? null;
    const withdrawnAt = input.granted ? null : now;
    const row = existing
      ? await tx.customerConsent.update({
          where: { id: existing.id },
          data: {
            granted: input.granted,
            source,
            evidence,
            acceptedAt,
            withdrawnAt,
          },
        })
      : await tx.customerConsent.create({
          data: {
            customerId: customer.id,
            definitionId: definition.id,
            version: definition.version,
            granted: input.granted,
            source,
            evidence,
            acceptedAt,
            withdrawnAt,
          },
        });
    await writeAuditEvent(tx, {
      eventType: input.granted
        ? AUDIT_EVENT_TYPES.customerConsentRecorded
        : AUDIT_EVENT_TYPES.customerConsentWithdrawn,
      entityType: "Customer",
      entityId: customer.id,
      actor: auditActor,
      reason: input.granted
        ? `Consentimiento ${definition.slug} aceptado (${definition.version})`
        : `Consentimiento ${definition.slug} retirado (${definition.version})`,
      oldValues: existing
        ? {
            definitionId: existing.definitionId,
            version: existing.version,
            granted: existing.granted,
            purpose: definition.purpose,
          }
        : null,
      newValues: {
        definitionId: definition.id,
        version: definition.version,
        granted: input.granted,
        purpose: definition.purpose,
        customerId: customer.id,
      },
      customerVisible: false,
      createdAt: now,
    });
    return {
      id: row.id,
      customerId: row.customerId,
      definitionId: row.definitionId,
      slug: definition.slug,
      purpose: definition.purpose,
      version: row.version,
      granted: row.granted,
      source: row.source,
      acceptedAt: row.acceptedAt,
      withdrawnAt: row.withdrawnAt,
    };
  });
}

export async function listCustomerConsents(input: {
  customerId: string;
}): Promise<
  Array<{
    id: string;
    customerId: string;
    definitionId: string;
    slug: string;
    purpose: ConsentPurpose;
    title: Prisma.JsonValue;
    version: string;
    granted: boolean;
    source: string;
    evidence: Prisma.JsonValue;
    acceptedAt: Date | null;
    withdrawnAt: Date | null;
    definitionActive: boolean;
    createdAt: Date;
  }>
> {
  const rows = await prisma.customerConsent.findMany({
    where: { customerId: input.customerId },
    include: {
      definition: {
        select: { slug: true, purpose: true, title: true, active: true },
      },
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  return rows.map((row) => ({
    id: row.id,
    customerId: row.customerId,
    definitionId: row.definitionId,
    slug: row.definition.slug,
    purpose: row.definition.purpose,
    title: row.definition.title,
    version: row.version,
    granted: row.granted,
    source: row.source,
    evidence: row.evidence,
    acceptedAt: row.acceptedAt,
    withdrawnAt: row.withdrawnAt,
    definitionActive: row.definition.active,
    createdAt: row.createdAt,
  }));
}

/**
 * Comprueba si el cliente tiene consentimiento para la versión vigente de la
 * definición. Cambiar la versión de la definición invalida el consentimiento
 * anterior (requiere nuevo consentimiento explícito).
 */
export async function hasCurrentConsent(
  customerId: string,
  slug: string,
  granted = true,
): Promise<boolean> {
  const definition = await prisma.consentDefinition.findUnique({
    where: { slug: slug.trim().toLowerCase() },
    select: { id: true, version: true, active: true },
  });
  if (!definition || !definition.active) return false;
  const latest = await prisma.customerConsent.findFirst({
    where: {
      customerId,
      definitionId: definition.id,
      version: definition.version,
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { granted: true, withdrawnAt: true },
  });
  if (!latest) return false;
  if (granted) return latest.granted === true && latest.withdrawnAt === null;
  return latest.granted === false;
}

// ---------------------------------------------------------------------------
// Preferencias del cliente
// ---------------------------------------------------------------------------

export const CUSTOMER_LOCALES = ["es", "en", "es-ES", "en-US"] as const;
export type CustomerLocale = (typeof CUSTOMER_LOCALES)[number];

export const DEFAULT_CUSTOMER_PREFERENCES = {
  channelEmail: true,
  channelInApp: true,
  remindersEnabled: true,
  securityAlerts: true,
} as const;

export function isValidCustomerLocale(value: unknown): value is CustomerLocale {
  return (
    typeof value === "string" &&
    (CUSTOMER_LOCALES as readonly string[]).includes(value)
  );
}

function validateCustomerLocale(value: unknown): CustomerLocale | null {
  if (value === null) return null;
  if (!isValidCustomerLocale(value)) {
    throw new CustomerExtensionError(
      "El idioma no es válido. Usa es, en, es-ES o en-US.",
      "invalid_locale",
    );
  }
  return value;
}

function assertOptionalBoolean(value: unknown, field: string): void {
  if (value !== undefined && typeof value !== "boolean") {
    throw new CustomerExtensionError(`El campo ${field} debe ser booleano.`, "invalid");
  }
}

export interface CustomerPreferencesView {
  customerId: string;
  locale: string | null;
  channelEmail: boolean;
  channelInApp: boolean;
  remindersEnabled: boolean;
  securityAlerts: boolean;
}

/**
 * Preferencias con defaults conservadores: canales de servicio, recordatorios
 * y alertas de seguridad activos; marketing queda fuera (consentimiento
 * opcional desactivado por defecto).
 */
export async function getCustomerPreferences(input: {
  customerId: string;
}): Promise<CustomerPreferencesView> {
  const customer = await prisma.customer.findUnique({
    where: { id: input.customerId },
    select: {
      id: true,
      locale: true,
      preference: true,
    },
  });
  if (!customer) {
    throw new CustomerExtensionError("Cliente no encontrado.", "not_found");
  }
  const preference = customer.preference;
  return {
    customerId: customer.id,
    locale: preference?.locale ?? customer.locale ?? null,
    channelEmail: preference?.channelEmail ?? DEFAULT_CUSTOMER_PREFERENCES.channelEmail,
    channelInApp: preference?.channelInApp ?? DEFAULT_CUSTOMER_PREFERENCES.channelInApp,
    remindersEnabled:
      preference?.remindersEnabled ?? DEFAULT_CUSTOMER_PREFERENCES.remindersEnabled,
    securityAlerts:
      preference?.securityAlerts ?? DEFAULT_CUSTOMER_PREFERENCES.securityAlerts,
  };
}

export async function updateCustomerPreferences(input: {
  actor?: CustomerExtensionActor | AuditActorInput | null;
  customerId: string;
  locale?: string | null;
  channelEmail?: boolean;
  channelInApp?: boolean;
  remindersEnabled?: boolean;
  securityAlerts?: boolean;
  now?: Date;
}): Promise<CustomerPreferencesView> {
  const locale = input.locale === undefined ? undefined : validateCustomerLocale(input.locale);
  assertOptionalBoolean(input.channelEmail, "channelEmail");
  assertOptionalBoolean(input.channelInApp, "channelInApp");
  assertOptionalBoolean(input.remindersEnabled, "remindersEnabled");
  assertOptionalBoolean(input.securityAlerts, "securityAlerts");
  const now = input.now ?? new Date();
  return prisma.$transaction(async (tx) => {
    const { auditActor } = await resolveCustomerExtensionActor(tx, {
      actor: input.actor,
      customerId: input.customerId,
      permission: "customer.edit",
      allowOwner: true,
      defaultChannel: "web",
    });
    const customer = await tx.customer.findUnique({
      where: { id: input.customerId },
      select: { id: true, locale: true, mergedIntoId: true, preference: true },
    });
    if (!customer) {
      throw new CustomerExtensionError("Cliente no encontrado.", "not_found");
    }
    if (customer.mergedIntoId) {
      throw new CustomerExtensionError(
        "La ficha está fusionada en otro cliente; opera sobre la ficha destino.",
        "conflict",
      );
    }
    const existing = customer.preference;
    const nextLocale =
      locale !== undefined
        ? locale
        : existing?.locale ?? customer.locale ?? null;
    const next = {
      locale: nextLocale,
      channelEmail:
        input.channelEmail ??
        existing?.channelEmail ??
        DEFAULT_CUSTOMER_PREFERENCES.channelEmail,
      channelInApp:
        input.channelInApp ??
        existing?.channelInApp ??
        DEFAULT_CUSTOMER_PREFERENCES.channelInApp,
      remindersEnabled:
        input.remindersEnabled ??
        existing?.remindersEnabled ??
        DEFAULT_CUSTOMER_PREFERENCES.remindersEnabled,
      securityAlerts:
        input.securityAlerts ??
        existing?.securityAlerts ??
        DEFAULT_CUSTOMER_PREFERENCES.securityAlerts,
    };
    const before = {
      locale: existing?.locale ?? customer.locale ?? null,
      channelEmail:
        existing?.channelEmail ?? DEFAULT_CUSTOMER_PREFERENCES.channelEmail,
      channelInApp:
        existing?.channelInApp ?? DEFAULT_CUSTOMER_PREFERENCES.channelInApp,
      remindersEnabled:
        existing?.remindersEnabled ?? DEFAULT_CUSTOMER_PREFERENCES.remindersEnabled,
      securityAlerts:
        existing?.securityAlerts ?? DEFAULT_CUSTOMER_PREFERENCES.securityAlerts,
    };
    const saved = existing
      ? await tx.customerPreference.update({
          where: { customerId: customer.id },
          data: next,
        })
      : await tx.customerPreference.create({
          data: { customerId: customer.id, ...next },
        });
    if ((customer.locale ?? null) !== nextLocale) {
      await tx.customer.update({
        where: { id: customer.id },
        data: { locale: nextLocale },
      });
    }
    const changedFields = computeChangedFields(before, {
      locale: saved.locale,
      channelEmail: saved.channelEmail,
      channelInApp: saved.channelInApp,
      remindersEnabled: saved.remindersEnabled,
      securityAlerts: saved.securityAlerts,
    });
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.customerPreferenceUpdated,
      entityType: "Customer",
      entityId: customer.id,
      actor: auditActor,
      reason: "Preferencias del cliente actualizadas",
      oldValues: {
        locale: before.locale,
        changedFields,
      },
      newValues: {
        locale: nextLocale,
        changedFields,
        customerId: customer.id,
      },
      customerVisible: false,
      createdAt: now,
    });
    return {
      customerId: customer.id,
      locale: saved.locale,
      channelEmail: saved.channelEmail,
      channelInApp: saved.channelInApp,
      remindersEnabled: saved.remindersEnabled,
      securityAlerts: saved.securityAlerts,
    };
  });
}
