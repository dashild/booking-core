import { Prisma } from "@prisma/client";

/**
 * BC-DIST-01 — Registro de entidades portables del negocio.
 *
 * Este módulo es puro (sin BD ni filesystem) y define:
 * - qué tablas/modelos forman el paquete portable del negocio;
 * - qué columnas se excluyen siempre (referencias a usuarios/auth, tokens,
 *   secretos, hashes de credenciales);
 * - el orden de dependencias para exportar/importar respetando FKs;
 * - las referencias que se validan antes de escribir (dry-run incluido).
 *
 * Decisiones de exclusión documentadas:
 * - Auth/identidad/sesiones: User, Role, RolePermission, UserPermission,
 *   Session, Account, Verification, TwoFactor, RecoveryCode, Passkey,
 *   CustomerAccountLink, CustomerMerge, CustomerIdentityVerification,
 *   CustomerContactVerification. Las contraseñas/hashes/tokens nunca salen y
 *   las cuentas web se recrean o invitan después de importar.
 * - Tokens/enlaces y verificación: BookingAccessToken, GuestVerification.
 * - Operación efímera/interna: Hold, IdempotencyRecord, RateLimitEvent,
 *   NotificationMessage, InternalNotification, WaitlistOfferEmail,
 *   CsvImportJob, CsvImportRow, CsvExportToken, RetentionRun. `Hold` queda excluido de la portabilidad:
 *   su ocupación es efímera y se recalcula en destino; nunca viaja en el
 *   paquete ni se reimporta.
 * - Privacidad/auditoría interna: PrivacyRequest, PrivacyRequestEvent,
 *   AnonymizationRecord, AuditEvent, AuditRedaction. El ledger append-only de
 *   auditoría puede contener motivos libres y referencias a usuarios/sesiones
 *   excluidos; permanece en la instalación de origen y en sus backups.
 * - Campos de usuario/tokens dentro de entidades incluidas (p. ej.
 *   Customer.userId, Staff.userId, Booking.createdByUserId,
 *   BookingEvent.actorUserId, BookingBeneficiary.accessTokenHash,
 *   NotificationTemplate.updatedByUserId, Customer.onlineBookingBlockedById,
 *   ScheduleException.authorizedByUserId) se eliminan con
 *   `isForbiddenBusinessField` y quedan NULL al importar.
 * - `MediaAsset.data` no va dentro del NDJSON; los bytes viajan como ficheros
 *   binarios `media/<id>.bin` con checksum SHA-256 en el manifiesto.
 * - Formato v2 (modelo único): `StaffService` es la única autoridad del
 *   catálogo profesional-servicio; la tabla puente legacy `_ServiceToStaff`
 *   (`StaffServiceLegacyLink`) se elimina del paquete. `Booking` no conserva
 *   columnas legacy: su ocupación y snapshot viven en `BookingItem`,
 *   `StaffAllocation`, `BookingEnvelope`, `BookingGap` y los snapshots de
 *   ítem. `CustomerContact` es la única autoridad de contacto del cliente.
 */

export const BUSINESS_EXPORT_FORMAT_VERSION = 2 as const;
export const BUSINESS_EXPORT_APP = "booking-core";
/** Sincronizado con package.json (manifestVersion/app package version). */
export const BUSINESS_EXPORT_DEFAULT_VERSION = "1.0.0-dev.1";
export const BUSINESS_EXPORT_MAX_MEDIA_BYTES = 2 * 1024 * 1024;
export const BUSINESS_EXPORT_BATCH_SIZE = 500;

/** Entidades que nunca deben aparecer en un paquete portable. */
export const EXCLUDED_BUSINESS_ENTITY_NAMES = [
  "Account",
  "AnonymizationRecord",
  "AuditEvent",
  "AuditRedaction",
  "BookingAccessToken",
  "CsvExportToken",
  "CsvImportJob",
  "CsvImportRow",
  "CustomerAccountLink",
  "CustomerContactVerification",
  "CustomerIdentityVerification",
  "CustomerMerge",
  "GuestVerification",
  "Hold",
  "IdempotencyRecord",
  "InternalNotification",
  "NotificationMessage",
  "Passkey",
  "PrivacyRequest",
  "PrivacyRequestEvent",
  "RateLimitEvent",
  "RecoveryCode",
  "RetentionRun",
  "Role",
  "RolePermission",
  "Session",
  "TwoFactor",
  "User",
  "UserPermission",
  "Verification",
  "WaitlistOfferEmail",
  "WaitlistAccessToken",
] as const;

export type ExcludedBusinessEntityName =
  (typeof EXCLUDED_BUSINESS_ENTITY_NAMES)[number];

const EXCLUDED_ENTITY_SET = new Set<string>(EXCLUDED_BUSINESS_ENTITY_NAMES);

export function isExcludedBusinessEntityName(name: string): boolean {
  return EXCLUDED_ENTITY_SET.has(name);
}

const FORBIDDEN_FIELD_NAMES = new Set<string>([
  "accessToken",
  "accessTokenHash",
  "actorStaffId",
  "actorUserId",
  "authorizedByUserId",
  "backupCodes",
  "codeHash",
  "createdByUserId",
  "credentialID",
  "credentialId",
  "executedByUserId",
  "idToken",
  "onlineBookingBlockedById",
  "password",
  "passwordHash",
  "publicKey",
  "refreshToken",
  "requesterUserId",
  "reviewedByUserId",
  "revokedByUserId",
  "secret",
  "token",
  "tokenHash",
  "updatedByUserId",
  "userId",
]);

/**
 * Detecta campos prohibidos por nombre. Se aplica al validar entradas y
 * también al derivar columnas exportables (defensa en profundidad si el
 * esquema añade nuevas referencias a usuarios o credenciales).
 */
export function isForbiddenBusinessField(name: string): boolean {
  if (FORBIDDEN_FIELD_NAMES.has(name)) return true;
  if (/(?:UserId|ById)$/.test(name)) return true;
  if (/(?:token|secret|password|backupCodes|publicKey|credentialID|codeHash)/i.test(name)) {
    return true;
  }
  return false;
}

export interface BusinessEntityReference {
  field: string;
  entity: string;
  optional: boolean;
}

export interface BusinessEntityCompositeReference {
  fields: readonly string[];
  entity: string;
  targetFields: readonly string[];
}

export interface BusinessEntityDefinition {
  name: string;
  /** Modelo Prisma; ausente solo para la tabla puente raw. */
  model?: string;
  table: string;
  /** Columnas usadas para orden determinista y unicidad básica. */
  primaryKey: readonly string[];
  /** Columnas explícitas para tablas raw sin modelo Prisma. */
  explicitColumns?: readonly string[];
  /** Mapa columna lógica -> columna física (tabla puente legacy). */
  columnMap?: Readonly<Record<string, string>>;
  /** Columnas escalares que no se exportan (aparte de las prohibidas). */
  excludeFields?: readonly string[];
  /** Serialización YYYY-MM-DD para columnas `@db.Date`. */
  dateOnlyFields?: readonly string[];
  /** Claves únicas naturales adicionales (para referencias compuestas). */
  uniqueKeys?: readonly (readonly string[])[];
  /** Filtro de filas exportables (solo NotificationPreference por ahora). */
  where?: Readonly<Record<string, unknown>>;
  references?: readonly BusinessEntityReference[];
  compositeReferences?: readonly BusinessEntityCompositeReference[];
  /** Exige que la única fila sea BusinessSettings id=1. */
  singletonId?: number;
}

export const BUSINESS_EXPORT_ENTITIES: readonly BusinessEntityDefinition[] = [
  {
    name: "BusinessSettings",
    model: "BusinessSettings",
    table: "BusinessSettings",
    primaryKey: ["id"],
    singletonId: 1,
  },
  {
    name: "BusinessHour",
    model: "BusinessHour",
    table: "BusinessHour",
    primaryKey: ["id"],
  },
  {
    name: "BusinessClosure",
    model: "BusinessClosure",
    table: "BusinessClosure",
    primaryKey: ["id"],
  },
  {
    name: "ServiceCategory",
    model: "ServiceCategory",
    table: "ServiceCategory",
    primaryKey: ["id"],
  },
  {
    name: "Service",
    model: "Service",
    table: "Service",
    primaryKey: ["id"],
    references: [
      { field: "categoryId", entity: "ServiceCategory", optional: true },
    ],
  },
  {
    name: "ServiceVariant",
    model: "ServiceVariant",
    table: "ServiceVariant",
    primaryKey: ["id"],
    references: [{ field: "serviceId", entity: "Service", optional: false }],
  },
  {
    name: "Resource",
    model: "Resource",
    table: "Resource",
    primaryKey: ["id"],
  },
  {
    name: "ResourceGroup",
    model: "ResourceGroup",
    table: "ResourceGroup",
    primaryKey: ["id"],
  },
  {
    name: "ResourceGroupMember",
    model: "ResourceGroupMember",
    table: "ResourceGroupMember",
    primaryKey: ["groupId", "resourceId"],
    references: [
      { field: "groupId", entity: "ResourceGroup", optional: false },
      { field: "resourceId", entity: "Resource", optional: false },
    ],
  },
  {
    name: "ResourceBlock",
    model: "ResourceBlock",
    table: "ResourceBlock",
    primaryKey: ["id"],
    references: [{ field: "resourceId", entity: "Resource", optional: false }],
  },
  {
    name: "ServiceResourceRequirement",
    model: "ServiceResourceRequirement",
    table: "ServiceResourceRequirement",
    primaryKey: ["id"],
    references: [
      { field: "serviceId", entity: "Service", optional: false },
      { field: "variantId", entity: "ServiceVariant", optional: true },
      { field: "resourceId", entity: "Resource", optional: true },
      { field: "groupId", entity: "ResourceGroup", optional: true },
    ],
  },
  {
    name: "Staff",
    model: "Staff",
    table: "Staff",
    primaryKey: ["id"],
  },
  {
    name: "StaffHour",
    model: "StaffHour",
    table: "StaffHour",
    primaryKey: ["id"],
    references: [{ field: "staffId", entity: "Staff", optional: false }],
  },
  {
    name: "StaffAbsence",
    model: "StaffAbsence",
    table: "StaffAbsence",
    primaryKey: ["id"],
    references: [{ field: "staffId", entity: "Staff", optional: false }],
  },
  {
    name: "ManualBlock",
    model: "ManualBlock",
    table: "ManualBlock",
    primaryKey: ["id"],
    references: [{ field: "staffId", entity: "Staff", optional: true }],
  },
  {
    name: "ScheduleRule",
    model: "ScheduleRule",
    table: "ScheduleRule",
    primaryKey: ["id"],
    references: [
      { field: "staffId", entity: "Staff", optional: true },
      { field: "resourceId", entity: "Resource", optional: true },
    ],
  },
  {
    name: "ScheduleSeason",
    model: "ScheduleSeason",
    table: "ScheduleSeason",
    primaryKey: ["id"],
    dateOnlyFields: ["startsOn", "endsOn"],
    references: [
      { field: "staffId", entity: "Staff", optional: true },
      { field: "resourceId", entity: "Resource", optional: true },
    ],
  },
  {
    name: "ScheduleException",
    model: "ScheduleException",
    table: "ScheduleException",
    primaryKey: ["id"],
    dateOnlyFields: ["date"],
    references: [
      { field: "staffId", entity: "Staff", optional: true },
      { field: "resourceId", entity: "Resource", optional: true },
    ],
  },
  {
    name: "StaffService",
    model: "StaffService",
    table: "StaffService",
    primaryKey: ["id"],
    uniqueKeys: [["staffId", "serviceId"]],
    references: [
      { field: "staffId", entity: "Staff", optional: false },
      { field: "serviceId", entity: "Service", optional: false },
    ],
  },
  {
    name: "StaffServiceVariant",
    model: "StaffServiceVariant",
    table: "StaffServiceVariant",
    primaryKey: ["id"],
    references: [
      {
        field: "staffServiceId",
        entity: "StaffService",
        optional: false,
      },
      { field: "variantId", entity: "ServiceVariant", optional: false },
    ],
  },
  {
    name: "Pack",
    model: "Pack",
    table: "Pack",
    primaryKey: ["id"],
  },
  {
    name: "PackItem",
    model: "PackItem",
    table: "PackItem",
    primaryKey: ["id"],
    references: [
      { field: "packId", entity: "Pack", optional: false },
      { field: "serviceId", entity: "Service", optional: false },
      { field: "variantId", entity: "ServiceVariant", optional: true },
    ],
  },
  {
    name: "CustomFieldDefinition",
    model: "CustomFieldDefinition",
    table: "CustomFieldDefinition",
    primaryKey: ["id"],
  },
  {
    name: "ConsentDefinition",
    model: "ConsentDefinition",
    table: "ConsentDefinition",
    primaryKey: ["id"],
  },
  {
    name: "Customer",
    model: "Customer",
    table: "Customer",
    primaryKey: ["id"],
    references: [{ field: "mergedIntoId", entity: "Customer", optional: true }],
  },
  {
    name: "CustomerContact",
    model: "CustomerContact",
    table: "CustomerContact",
    primaryKey: ["id"],
    uniqueKeys: [["customerId", "type", "value"]],
    references: [{ field: "customerId", entity: "Customer", optional: false }],
  },
  {
    name: "CustomerBlockEvent",
    model: "CustomerBlockEvent",
    table: "CustomerBlockEvent",
    primaryKey: ["id"],
    references: [{ field: "customerId", entity: "Customer", optional: false }],
  },
  {
    name: "CustomerConsent",
    model: "CustomerConsent",
    table: "CustomerConsent",
    primaryKey: ["id"],
    references: [
      { field: "customerId", entity: "Customer", optional: false },
      { field: "definitionId", entity: "ConsentDefinition", optional: false },
    ],
  },
  {
    name: "CustomerPreference",
    model: "CustomerPreference",
    table: "CustomerPreference",
    primaryKey: ["id"],
    references: [{ field: "customerId", entity: "Customer", optional: false }],
  },
  {
    name: "CustomerCustomFieldValue",
    model: "CustomerCustomFieldValue",
    table: "CustomerCustomFieldValue",
    primaryKey: ["id"],
    references: [
      { field: "customerId", entity: "Customer", optional: false },
      {
        field: "definitionId",
        entity: "CustomFieldDefinition",
        optional: false,
      },
    ],
  },
  {
    name: "GroupSession",
    model: "GroupSession",
    table: "GroupSession",
    primaryKey: ["id"],
    references: [
      { field: "serviceId", entity: "Service", optional: true },
      { field: "staffId", entity: "Staff", optional: true },
      { field: "resourceId", entity: "Resource", optional: true },
    ],
  },
  {
    name: "Series",
    model: "Series",
    table: "Series",
    primaryKey: ["id"],
    dateOnlyFields: ["startDate", "endDate"],
    references: [
      { field: "customerId", entity: "Customer", optional: false },
      { field: "serviceId", entity: "Service", optional: false },
      { field: "staffId", entity: "Staff", optional: true },
      { field: "resourceId", entity: "Resource", optional: true },
      { field: "packId", entity: "Pack", optional: true },
    ],
  },
  {
    name: "Booking",
    model: "Booking",
    table: "Booking",
    primaryKey: ["id"],
    references: [
      { field: "customerId", entity: "Customer", optional: false },
      { field: "packId", entity: "Pack", optional: true },
      { field: "seriesId", entity: "Series", optional: true },
    ],
  },
  {
    name: "BookingItem",
    model: "BookingItem",
    table: "BookingItem",
    primaryKey: ["id"],
    uniqueKeys: [["bookingId", "order"]],
    references: [
      { field: "bookingId", entity: "Booking", optional: false },
      { field: "serviceId", entity: "Service", optional: false },
      { field: "variantId", entity: "ServiceVariant", optional: true },
      { field: "staffId", entity: "Staff", optional: true },
    ],
  },
  {
    name: "StaffAllocation",
    model: "StaffAllocation",
    table: "StaffAllocation",
    primaryKey: ["id"],
    references: [
      { field: "bookingId", entity: "Booking", optional: false },
      { field: "bookingItemId", entity: "BookingItem", optional: true },
      { field: "staffId", entity: "Staff", optional: false },
    ],
  },
  {
    name: "BookingEnvelope",
    model: "BookingEnvelope",
    table: "BookingEnvelope",
    primaryKey: ["id"],
    uniqueKeys: [["bookingId"]],
    references: [
      { field: "bookingId", entity: "Booking", optional: false },
      { field: "staffId", entity: "Staff", optional: true },
    ],
  },
  {
    name: "BookingGap",
    model: "BookingGap",
    table: "BookingGap",
    primaryKey: ["id"],
    references: [
      { field: "bookingId", entity: "Booking", optional: false },
      { field: "staffId", entity: "Staff", optional: true },
    ],
  },
  {
    name: "ResourceExclusiveAllocation",
    model: "ResourceExclusiveAllocation",
    table: "ResourceExclusiveAllocation",
    primaryKey: ["id"],
    references: [
      { field: "resourceId", entity: "Resource", optional: false },
      { field: "bookingId", entity: "Booking", optional: false },
      { field: "bookingItemId", entity: "BookingItem", optional: true },
    ],
  },
  {
    name: "ResourceSharedUsage",
    model: "ResourceSharedUsage",
    table: "ResourceSharedUsage",
    primaryKey: ["id"],
    references: [
      { field: "resourceId", entity: "Resource", optional: false },
      { field: "bookingId", entity: "Booking", optional: false },
      { field: "bookingItemId", entity: "BookingItem", optional: true },
    ],
  },
  {
    name: "BookingBeneficiary",
    model: "BookingBeneficiary",
    table: "BookingBeneficiary",
    primaryKey: ["id"],
    references: [{ field: "bookingId", entity: "Booking", optional: false }],
  },
  {
    name: "BookingEvent",
    model: "BookingEvent",
    table: "BookingEvent",
    primaryKey: ["id"],
    references: [{ field: "bookingId", entity: "Booking", optional: false }],
  },
  {
    name: "GroupSessionEnrollment",
    model: "GroupSessionEnrollment",
    table: "GroupSessionEnrollment",
    primaryKey: ["id"],
    references: [
      { field: "sessionId", entity: "GroupSession", optional: false },
      { field: "customerId", entity: "Customer", optional: false },
    ],
  },
  {
    name: "GroupSessionSeat",
    model: "GroupSessionSeat",
    table: "GroupSessionSeat",
    primaryKey: ["id"],
    references: [
      { field: "sessionId", entity: "GroupSession", optional: false },
      { field: "enrollmentId", entity: "GroupSessionEnrollment", optional: false },
    ],
  },
  {
    name: "WaitlistEntry",
    model: "WaitlistEntry",
    table: "WaitlistEntry",
    primaryKey: ["id"],
    dateOnlyFields: ["preferredDateFrom", "preferredDateTo"],
    references: [
      { field: "customerId", entity: "Customer", optional: true },
      { field: "serviceId", entity: "Service", optional: true },
      { field: "resourceId", entity: "Resource", optional: true },
      { field: "sessionId", entity: "GroupSession", optional: true },
      { field: "staffId", entity: "Staff", optional: true },
      { field: "convertedBookingId", entity: "Booking", optional: true },
    ],
  },
  {
    name: "WaitlistOffer",
    model: "WaitlistOffer",
    table: "WaitlistOffer",
    primaryKey: ["id"],
    references: [
      { field: "entryId", entity: "WaitlistEntry", optional: false },
      { field: "staffId", entity: "Staff", optional: true },
      { field: "resourceId", entity: "Resource", optional: true },
      { field: "sessionId", entity: "GroupSession", optional: true },
    ],
  },
  {
    name: "NotificationTemplate",
    model: "NotificationTemplate",
    table: "NotificationTemplate",
    primaryKey: ["id"],
    uniqueKeys: [["key", "locale", "channel"]],
  },
  {
    name: "NotificationTemplateVersion",
    model: "NotificationTemplateVersion",
    table: "NotificationTemplateVersion",
    primaryKey: ["id"],
    compositeReferences: [
      {
        fields: ["templateKey", "locale", "channel"],
        entity: "NotificationTemplate",
        targetFields: ["key", "locale", "channel"],
      },
    ],
  },
  {
    name: "NotificationReminderRule",
    model: "NotificationReminderRule",
    table: "NotificationReminderRule",
    primaryKey: ["id"],
    references: [{ field: "serviceId", entity: "Service", optional: true }],
  },
  {
    name: "NotificationPreference",
    model: "NotificationPreference",
    table: "NotificationPreference",
    primaryKey: ["id"],
    where: { customerId: { not: null } },
    references: [{ field: "customerId", entity: "Customer", optional: false }],
  },
  {
    name: "MediaAsset",
    model: "MediaAsset",
    table: "MediaAsset",
    primaryKey: ["id"],
    excludeFields: ["data"],
  },
  {
    name: "RetentionPolicy",
    model: "RetentionPolicy",
    table: "RetentionPolicy",
    primaryKey: ["id"],
  },
];

export const BUSINESS_EXPORT_ORDER: readonly string[] =
  BUSINESS_EXPORT_ENTITIES.map((entity) => entity.name);

export const BUSINESS_ENTITY_BY_NAME: ReadonlyMap<
  string,
  BusinessEntityDefinition
> = new Map(BUSINESS_EXPORT_ENTITIES.map((entity) => [entity.name, entity]));

export interface BusinessColumnInfo {
  kind: "scalar" | "enum";
  type: string;
}

const PRISMA_MODELS = new Map(
  Prisma.dmmf.datamodel.models.map((model) => [model.name, model]),
);

const COLUMN_INFO_CACHE = new Map<string, Record<string, BusinessColumnInfo>>();
const COLUMNS_CACHE = new Map<string, readonly string[]>();

function modelColumns(modelName: string): Record<string, BusinessColumnInfo> {
  const cached = COLUMN_INFO_CACHE.get(modelName);
  if (cached) return cached;
  const model = PRISMA_MODELS.get(modelName);
  if (!model) {
    throw new Error(`Modelo Prisma desconocido en exportación: ${modelName}`);
  }
  const info: Record<string, BusinessColumnInfo> = {};
  for (const field of model.fields) {
    if (field.kind !== "scalar" && field.kind !== "enum") continue;
    info[field.name] = {
      kind: field.kind,
      type: field.type,
    };
  }
  COLUMN_INFO_CACHE.set(modelName, info);
  return info;
}

export function getBusinessEntityDefinition(
  name: string,
): BusinessEntityDefinition {
  const definition = BUSINESS_ENTITY_BY_NAME.get(name);
  if (!definition) {
    throw new Error(`Entidad portable desconocida: ${name}`);
  }
  return definition;
}

export function getBusinessEntityColumnInfo(
  definition: BusinessEntityDefinition,
): Record<string, BusinessColumnInfo> {
  if (definition.explicitColumns) {
    const info: Record<string, BusinessColumnInfo> = {};
    for (const column of definition.explicitColumns) {
      info[column] = { kind: "scalar", type: "String" };
    }
    return info;
  }
  if (!definition.model) {
    throw new Error(`Entidad sin modelo ni columnas explícitas: ${definition.name}`);
  }
  const excluded = new Set(definition.excludeFields ?? []);
  const raw = modelColumns(definition.model);
  const allowed: Record<string, BusinessColumnInfo> = {};
  for (const [name, info] of Object.entries(raw)) {
    if (excluded.has(name) || isForbiddenBusinessField(name)) continue;
    allowed[name] = info;
  }
  return allowed;
}

export function getBusinessEntityColumns(
  definitionOrName: BusinessEntityDefinition | string,
): readonly string[] {
  const definition =
    typeof definitionOrName === "string"
      ? getBusinessEntityDefinition(definitionOrName)
      : definitionOrName;
  const cached = COLUMNS_CACHE.get(definition.name);
  if (cached) return cached;
  const columns = Object.keys(
    getBusinessEntityColumnInfo(definition),
  ).sort((left, right) => (left < right ? -1 : left > right ? 1 : 0));
  COLUMNS_CACHE.set(definition.name, columns);
  return columns;
}

export function getBusinessEntityPrimaryKey(
  definition: BusinessEntityDefinition,
): readonly string[] {
  return definition.primaryKey;
}

export function isBusinessDateOnlyField(
  definition: BusinessEntityDefinition,
  field: string,
): boolean {
  return Boolean(definition.dateOnlyFields?.includes(field));
}

export function businessEntityDelegateName(
  definition: BusinessEntityDefinition,
): string {
  if (!definition.model) {
    throw new Error(`La entidad ${definition.name} no tiene modelo Prisma.`);
  }
  return definition.model.charAt(0).toLowerCase() + definition.model.slice(1);
}

/** Clave lógica de una fila para las unique keys declaradas en metadata. */
export function compositeKeyOf(
  record: Record<string, unknown>,
  fields: readonly string[],
): string {
  return JSON.stringify(fields.map((field) => record[field] ?? null));
}
