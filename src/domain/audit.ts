import { createHmac, randomUUID } from "node:crypto";

import {
  Prisma,
  type AuditActorType,
  type PrismaClient,
} from "@prisma/client";

import { prisma } from "../lib/prisma";
import {
  statePairForDisplayStatus,
  type BookingDisplayStatus,
} from "./booking-status-view";
import {
  currentUserCan,
  PermissionDeniedError,
  requireUserPermission,
} from "./rbac";

type DbClient = Prisma.TransactionClient | PrismaClient;

export class AuditError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "AuditError";
  }
}

export const AUDIT_EVENT_LABELS: Record<string, string> = {
  "booking.created": "Reserva creada",
  "booking.confirmed": "Reserva confirmada",
  "booking.cancelled": "Reserva cancelada",
  "booking.rescheduled": "Reserva reprogramada",
  "booking.started": "Cita iniciada",
  "booking.completed": "Cita completada",
  "booking.interrupted": "Cita interrumpida",
  "booking.no_show": "Cliente no presentado",
  "booking.expired": "Reserva caducada",
  "booking.status_corrected": "Estado corregido",
  "booking.terms_changed": "Condiciones modificadas",
  "booking.guest_verified": "Correo de invitado verificado",
  "booking.guest_verification_requested": "Verificación de invitado solicitada",
  "booking.released_early": "Ocupación liberada anticipadamente",
  "customer.created": "Cliente creado",
  "customer.updated": "Cliente actualizado",
  "customer.profile_updated": "Perfil del cliente actualizado",
  "customer.blocked_online": "Reservas online bloqueadas",
  "customer.unblocked_online": "Reservas online reactivadas",
  "customer.identity_linked": "Cuenta web vinculada",
  "customer.identity_unlinked": "Cuenta web desvinculada",
  "customer.invitation_sent": "Invitación enviada",
  "customer.invitation_accepted": "Invitación aceptada",
  "customer.claim_requested": "Reclamación solicitada",
  "customer.claim_approved": "Reclamación aprobada",
  "customer.claim_rejected": "Reclamación rechazada",
  "customer.merged": "Clientes fusionados",
  "customer.merge_requested": "Confirmación de fusión solicitada",
  "customer.merge_confirmed": "Fusión confirmada",
  "service.created": "Servicio creado",
  "service.updated": "Servicio actualizado",
  "staff.created": "Personal creado",
  "staff.updated": "Personal actualizado",
  "staff.invitation_sent": "Invitación de personal enviada",
  "settings.updated": "Configuración actualizada",
  "schedule.updated": "Horario actualizado",
  "availability.updated": "Disponibilidad actualizada",
  "media.uploaded": "Imagen subida",
  "notification.resent": "Notificación reenviada",
  "audit.redacted": "Datos redactados en auditoría",
  "booking.item_cancelled": "Item de reserva cancelado",
  "booking.hole_released": "Hueco interno liberado",
  "group_session.seats_cancelled": "Plazas de sesión canceladas",
  "group_session.enrolled": "Inscripción en sesión",
  "group_session.updated": "Sesión grupal actualizada",
  "series.created": "Serie recurrente creada",
  "series.updated": "Serie recurrente actualizada",
  "series.cancelled": "Serie recurrente cancelada",
  "waitlist.created": "Entrada en lista de espera",
  "waitlist.offered": "Oferta de lista de espera",
  "waitlist.converted": "Lista de espera convertida",
  "resource.allocated": "Recurso asignado",
  "resource.blocked": "Recurso bloqueado",
  "resource.created": "Recurso creado",
  "resource.updated": "Recurso actualizado",
  "customer.contact_added": "Contacto de cliente añadido",
  "customer.contact_updated": "Contacto de cliente actualizado",
  "customer.contact_removed": "Contacto de cliente eliminado",
  "customer.contact_verified": "Contacto de cliente verificado",
  "customer.custom_field_definition_saved": "Definición de campo personalizado guardada",
  "customer.custom_field_value_saved": "Valor de campo personalizado guardado",
  "customer.consent_recorded": "Consentimiento registrado",
  "customer.consent_withdrawn": "Consentimiento retirado",
  "customer.preference_updated": "Preferencias del cliente actualizadas",
  "booking.third_party_requested": "Reserva para tercero solicitada",
  "booking.beneficiary_verified": "Beneficiario verificado",
  "privacy.request_created": "Solicitud de privacidad creada",
  "privacy.request_reviewed": "Solicitud de privacidad revisada",
  "privacy.request_approved": "Solicitud de privacidad aprobada",
  "privacy.request_rejected": "Solicitud de privacidad rechazada",
  "privacy.request_executed": "Solicitud de privacidad ejecutada",
  "privacy.request_cancelled": "Solicitud de privacidad cancelada",
  "privacy.exported": "Datos exportados",
  "privacy.rectified": "Datos rectificados",
  "privacy.anonymized": "Cliente anonimizado",
  "privacy.retention_run": "Retención ejecutada",
  "security.session_revoked": "Sesión revocada",
  "security.sessions_revoked_all": "Sesiones revocadas",
  "security.mfa_enabled": "MFA activada",
  "security.mfa_disabled": "MFA desactivada",
  "security.passkey_registered": "Clave de acceso registrada",
  "security.passkey_removed": "Clave de acceso eliminada",
  "security.passkey_signed_in": "Inicio de sesión con clave de acceso",
  "security.step_up_verified": "Reautenticación verificada",
  "security.alert": "Alerta de seguridad",
  "rbac.role_updated": "Rol actualizado",
  "rbac.user_role_changed": "Rol de usuario cambiado",
  "rbac.user_permission_changed": "Permiso individual actualizado",
  "notification.template_updated": "Plantilla de notificación actualizada",
  "notification.template_restored": "Plantilla restaurada",
  "notification.preference_updated": "Preferencias de notificación actualizadas",
  "notification.reminder_rule_updated": "Recordatorio actualizado",
  "notification.in_app_read": "Notificación interna leída",
  "customer.csv_previewed": "CSV de clientes previsualizado",
  "customer.csv_imported": "CSV de clientes importado",
  "customer.csv_exported": "CSV de clientes exportado",
  "business.exported": "Datos del negocio exportados",
  "business.imported": "Datos del negocio importados",
  "report.viewed": "Informe consultado",
  "report.exported": "Informe exportado",
  "template.changed": "Plantilla de la instalación cambiada",
};

export const AUDIT_ACTOR_LABELS: Record<string, string> = {
  customer: "Cliente",
  admin: "Administración",
  staff: "Profesional",
  system: "Sistema",
};

export interface AuditUserLike {
  id?: string | null;
  role?: string | null;
  roles?: readonly string[] | null;
}

export function auditRoleFromUser(
  user: AuditUserLike | null | undefined,
): string | null {
  return user?.role ?? user?.roles?.[0] ?? null;
}

export interface AuditActorInput {
  type: AuditActorType;
  userId?: string | null;
  staffId?: string | null;
  role?: string | null;
  requestId?: string | null;
  channel?: string | null;
}

export const AUDIT_EVENT_TYPES = {
  bookingCreated: "booking.created",
  bookingConfirmed: "booking.confirmed",
  bookingCancelled: "booking.cancelled",
  bookingRescheduled: "booking.rescheduled",
  bookingStarted: "booking.started",
  bookingCompleted: "booking.completed",
  bookingInterrupted: "booking.interrupted",
  bookingNoShow: "booking.no_show",
  bookingExpired: "booking.expired",
  bookingStatusCorrected: "booking.status_corrected",
  bookingTermsChanged: "booking.terms_changed",
  bookingGuestVerified: "booking.guest_verified",
  bookingGuestVerificationRequested: "booking.guest_verification_requested",
  bookingReleasedEarly: "booking.released_early",
  customerCreated: "customer.created",
  customerUpdated: "customer.updated",
  customerProfileUpdated: "customer.profile_updated",
  customerBlockedOnline: "customer.blocked_online",
  customerUnblockedOnline: "customer.unblocked_online",
  customerIdentityLinked: "customer.identity_linked",
  customerIdentityUnlinked: "customer.identity_unlinked",
  customerInvitationSent: "customer.invitation_sent",
  customerInvitationAccepted: "customer.invitation_accepted",
  customerClaimRequested: "customer.claim_requested",
  customerClaimApproved: "customer.claim_approved",
  customerClaimRejected: "customer.claim_rejected",
  customerMerged: "customer.merged",
  customerMergeRequested: "customer.merge_requested",
  customerMergeConfirmed: "customer.merge_confirmed",
  serviceCreated: "service.created",
  serviceUpdated: "service.updated",
  staffCreated: "staff.created",
  staffUpdated: "staff.updated",
  staffInvitationSent: "staff.invitation_sent",
  settingsUpdated: "settings.updated",
  scheduleUpdated: "schedule.updated",
  availabilityUpdated: "availability.updated",
  mediaUploaded: "media.uploaded",
  notificationResent: "notification.resent",
  auditRedacted: "audit.redacted",
  bookingItemCancelled: "booking.item_cancelled",
  bookingHoleReleased: "booking.hole_released",
  groupSessionSeatsCancelled: "group_session.seats_cancelled",
  groupSessionEnrolled: "group_session.enrolled",
  groupSessionUpdated: "group_session.updated",
  seriesCreated: "series.created",
  seriesUpdated: "series.updated",
  seriesCancelled: "series.cancelled",
  waitlistCreated: "waitlist.created",
  waitlistOffered: "waitlist.offered",
  waitlistConverted: "waitlist.converted",
  resourceAllocated: "resource.allocated",
  resourceBlocked: "resource.blocked",
  resourceCreated: "resource.created",
  resourceUpdated: "resource.updated",
  customerContactAdded: "customer.contact_added",
  customerContactUpdated: "customer.contact_updated",
  customerContactRemoved: "customer.contact_removed",
  customerContactVerified: "customer.contact_verified",
  customerCustomFieldDefinitionSaved: "customer.custom_field_definition_saved",
  customerCustomFieldValueSaved: "customer.custom_field_value_saved",
  customerConsentRecorded: "customer.consent_recorded",
  customerConsentWithdrawn: "customer.consent_withdrawn",
  customerPreferenceUpdated: "customer.preference_updated",
  bookingThirdPartyRequested: "booking.third_party_requested",
  bookingBeneficiaryVerified: "booking.beneficiary_verified",
  privacyRequestCreated: "privacy.request_created",
  privacyRequestReviewed: "privacy.request_reviewed",
  privacyRequestApproved: "privacy.request_approved",
  privacyRequestRejected: "privacy.request_rejected",
  privacyRequestExecuted: "privacy.request_executed",
  privacyRequestCancelled: "privacy.request_cancelled",
  privacyExported: "privacy.exported",
  privacyRectified: "privacy.rectified",
  privacyAnonymized: "privacy.anonymized",
  privacyRetentionRun: "privacy.retention_run",
  securitySessionRevoked: "security.session_revoked",
  securitySessionsRevokedAll: "security.sessions_revoked_all",
  securityMfaEnabled: "security.mfa_enabled",
  securityMfaDisabled: "security.mfa_disabled",
  securityPasskeyRegistered: "security.passkey_registered",
  securityPasskeyRemoved: "security.passkey_removed",
  securityPasskeySignedIn: "security.passkey_signed_in",
  securityStepUpVerified: "security.step_up_verified",
  securityAlert: "security.alert",
  rbacRoleUpdated: "rbac.role_updated",
  rbacUserRoleChanged: "rbac.user_role_changed",
  rbacUserPermissionChanged: "rbac.user_permission_changed",
  notificationTemplateUpdated: "notification.template_updated",
  notificationTemplateRestored: "notification.template_restored",
  notificationPreferenceUpdated: "notification.preference_updated",
  notificationReminderRuleUpdated: "notification.reminder_rule_updated",
  notificationInAppRead: "notification.in_app_read",
  customerCsvPreviewed: "customer.csv_previewed",
  customerCsvImported: "customer.csv_imported",
  customerCsvExported: "customer.csv_exported",
  businessExported: "business.exported",
  businessImported: "business.imported",
  reportViewed: "report.viewed",
  reportExported: "report.exported",
  templateChanged: "template.changed",
} as const;

const COMMON_SAFE_FIELDS = [
  "changedFields",
  "fields",
  "verificationId",
  "redactionId",
  "redactedFields",
  "redactionCount",
  "redactedAt",
  "eventType",
  "fromStatus",
  "toStatus",
  "status",
  "method",
  "purpose",
  "sourceCustomerId",
  "targetCustomerId",
  "movedBookings",
  "movedContacts",
  "movedSeries",
  "movedEnrollments",
  "movedWaitlistEntries",
  "movedHolds",
  "mergedNotes",
  "transferredUserId",
  "absorbedUserId",
  "serviceIds",
  "hasPhone",
  "hasEmail",
  "hasInternalNotes",
  "customerId",
  "bookingId",
  "contactId",
  "definitionId",
  "requestId",
  "fieldKey",
  "fieldKeys",
  "count",
  "contactType",
  "contactVerified",
  "purpose",
  "version",
  "granted",
  "locale",
  "channel",
  "templateKey",
  "offsetMinutes",
  "category",
  "enabled",
  "essential",
  "serviceId",
  "preferenceCount",
  "ruleCount",
  "sessionId",
  "sessionCount",
  "revokedSessions",
  "revokedAt",
  "rowsProcessed",
  "fileHash",
  "rowCount",
  "importedCount",
  "skippedCount",
  "errorCount",
  "validCount",
  "duplicateCount",
  "duplicateInFile",
  "duplicateExisting",
  "consumed",
  "errorCodes",
  "mode",
  "statusCounts",
  "anonymizedFields",
  "counts",
  "scope",
  "retentionDays",
  "runId",
  "exportTokenId",
  "expiresAt",
  "tokensRevoked",
  "movedEnrollments",
  "movedSeries",
  "movedWaitlist",
  "movedHolds",
  "movedConsents",
  "movedCustomValues",
  "stepUpVerified",
  "mfaEnabled",
  "passkeyCount",
  "passkeyId",
  "passkeyName",
  "credentialIDHash",
  "templateSlug",
  "manifestVersion",
  "entityCounts",
  "mediaCount",
  "reportKey",
  "format",
  "filterKeys",
  "filterHash",
  "fromDate",
  "toDate",
  "compare",
  "includesFinancial",
  "mfaVerified",
  "role",
  "previousRole",
  "permissions",
  "permission",
  "effect",
  "beneficiaryId",
  "thirdParty",
] as const;

const SAFE_FIELDS: Record<string, readonly string[]> = {
  Booking: [
    "status",
    "commercialStatus",
    "fulfillmentStatus",
    "startsAt",
    "endsAt",
    "occupiedUntil",
    "durationMinutes",
    "bufferAfterMinutes",
    "gapMinutes",
    "staffId",
    "serviceId",
    "variantId",
    "allocationUntil",
    "occupiedFrom",
    "releasedAt",
    "actualStartedAt",
    "actualEndedAt",
    "interruptedAt",
    "itemOrder",
    "itemId",
    "remainingItems",
    "gapId",
    "seriesId",
    "occurrenceKey",
    "groupSessionId",
    "seatsCount",
    "waitlistEntryId",
    "resourceId",
    "priceCents",
    "version",
    "currency",
    "customerId",
    "packId",
    "quoteHash",
    "quoteVersion",
    "source",
    "guestVerificationRequired",
    "guestEmailVerifiedAt",
    "guestVerificationExpiresAt",
    "pendingExpiresAt",
    "expiredAt",
    "cancelledAt",
  ],
  BookingItem: [
    "order",
    "itemId",
    "bookingItemId",
    "startsAt",
    "endsAt",
    "originalStartsAt",
    "originalEndsAt",
    "actualStartedAt",
    "actualEndedAt",
    "interruptedAt",
    "durationMinutes",
    "priceCents",
    "bufferBeforeMinutes",
    "bufferAfterMinutes",
    "gapMinutes",
    "fulfillment",
    "commercialStatus",
    "fulfillmentStatus",
    "version",
    "serviceId",
    "variantId",
    "staffId",
    "currency",
    "cancelledAt",
  ],
  Customer: [
    "active",
    "onlineBookingBlocked",
    "onlineBookingBlockedUntil",
    "onlineBookingBlockedAt",
    "identityStatus",
    "mergedIntoId",
    "mergedAt",
    "userId",
  ],
  CustomerContact: ["type", "isPrimary", "verifiedAt", "verificationSource"],
  Service: [
    "name",
    "slug",
    "description",
    "priceCents",
    "durationMinutes",
    "bufferAfterMinutes",
    "bufferBeforeMinutes",
    "active",
    "bookableOnline",
    "displayOrder",
    "archivedAt",
    "categoryId",
  ],
  Staff: [
    "active",
    "publiclyBookable",
    "archivedAt",
    "displayOrder",
    "panelRole",
    "specialty",
    "color",
  ],
  BusinessSettings: [
    "name",
    "timezone",
    "locale",
    "currency",
    "onlineBooking",
    "allowResourceOnlyPublicBooking",
    "allowGuests",
    "publicRegistration",
    "autoConfirm",
    "requireGuestVerification",
    "guestVerificationMethod",
    "allowStaffSelection",
    "allowStaffAssignment",
    "allowStaffOtherAgendas",
    "allowCancellation",
    "allowRescheduling",
    "cancellationMinutes",
    "reschedulingMinutes",
    "slotMinutes",
    "minLeadMinutes",
    "maxLeadDays",
    "gapMinutes",
    "confirmationMessage",
    "requireMfa",
    "stepUpMinutes",
    "maxConcurrentSessions",
    "sessionMaxAgeDays",
  ],
  BusinessHour: ["dayOfWeek", "opensMinute", "closesMinute"],
  StaffHour: ["staffId", "dayOfWeek", "opensMinute", "closesMinute"],
  StaffAbsence: ["staffId", "kind", "startsAt", "endsAt"],
  ManualBlock: ["staffId", "startsAt", "endsAt"],
  BusinessClosure: ["startsAt", "endsAt"],
  CustomerIdentityVerification: [
    "purpose",
    "channel",
    "status",
    "requiresReview",
  ],
  CustomerMerge: [
    "sourceCustomerId",
    "targetCustomerId",
    "movedBookings",
    "movedContacts",
    "mergedNotes",
    "transferredUserId",
    "absorbedUserId",
  ],
  CustomerAccountLink: ["method", "status", "evidence"],
  NotificationMessage: ["kind", "status", "version", "attempts"],
  MediaAsset: ["mimeType", "size"],
  ServiceCategory: ["name", "slug", "active", "displayOrder"],
  ServiceVariant: [
    "serviceId",
    "name",
    "slug",
    "groupKey",
    "priceCents",
    "durationMinutes",
    "bufferBeforeMinutes",
    "bufferAfterMinutes",
    "active",
    "displayOrder",
  ],
  StaffService: [
    "staffId",
    "serviceId",
    "enabled",
    "priceCents",
    "durationMinutes",
    "bufferBeforeMinutes",
    "bufferAfterMinutes",
    "bookableOnline",
    "archivedAt",
  ],
  StaffServiceVariant: [
    "staffServiceId",
    "variantId",
    "enabled",
    "priceCents",
    "durationMinutes",
    "bufferBeforeMinutes",
    "bufferAfterMinutes",
    "archivedAt",
  ],
  Pack: [
    "name",
    "slug",
    "pricingMode",
    "fixedPriceCents",
    "divisible",
    "active",
    "displayOrder",
    "itemCount",
  ],
  PackItem: ["packId", "serviceId", "variantId", "quantity", "order"],
  Resource: [
    "name",
    "slug",
    "kind",
    "capacity",
    "active",
    "displayOrder",
    "archivedAt",
    "visibleToCustomer",
  ],
  ResourceGroup: ["name", "slug", "active", "displayOrder", "memberCount"],
  ServiceResourceRequirement: [
    "serviceId",
    "variantId",
    "resourceId",
    "groupId",
    "quantity",
  ],
  ResourceBlock: ["resourceId", "kind", "startsAt", "endsAt"],
  AuditEvent: [
    "eventType",
    "entityType",
    "entityId",
    "actorType",
    "redactionCount",
    "redactedAt",
    "redactedFields",
    "redactionId",
  ],
};

function sanitizePrimitive(value: unknown): Prisma.InputJsonValue | null | undefined {
  if (value === null) return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === "boolean") return value;
  if (typeof value === "number") return Number.isFinite(value) ? value : undefined;
  if (typeof value === "string") return value.slice(0, 500);
  if (Array.isArray(value)) {
    if (value.length > 50) return undefined;
    const items = value
      .map((entry) => sanitizePrimitive(entry))
      .filter((entry): entry is Prisma.InputJsonValue => entry !== undefined && entry !== null);
    return items as Prisma.InputJsonValue;
  }
  return undefined;
}

/**
 * Allowlist sanitizer for old/new audit snapshots. Never stores notes, full
 * contact data, free-form PII, tokens or secrets; only known operational
 * fields survive, dates serialize to ISO strings and nested objects are
 * dropped.
 */
export function sanitizeAuditValues(
  entityType: string,
  values: Record<string, unknown> | null | undefined,
): Prisma.InputJsonObject | null {
  if (!values || typeof values !== "object" || Array.isArray(values)) return null;
  const allowed = new Set<string>([
    ...COMMON_SAFE_FIELDS,
    ...(SAFE_FIELDS[entityType] ?? []),
  ]);
  const result: Record<string, Prisma.InputJsonValue | null> = {};
  for (const [key, value] of Object.entries(values)) {
    if (!allowed.has(key)) continue;
    const normalized = sanitizePrimitive(value);
    if (normalized === undefined) continue;
    result[key] = normalized;
  }
  return Object.keys(result).length > 0
    ? (result as Prisma.InputJsonObject)
    : null;
}

function serializeForComparison(value: unknown): string {
  if (value instanceof Date) return JSON.stringify(value.toISOString());
  if (value === undefined) return "undefined";
  if (value === null) return "null";
  if (Array.isArray(value)) {
    return `[${value.map((entry) => serializeForComparison(entry)).join(",")}]`;
  }
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => left.localeCompare(right));
    return `{${entries
      .map(
        ([key, entry]) =>
          `${JSON.stringify(key)}:${serializeForComparison(entry)}`,
      )
      .join(",")}}`;
  }
  return JSON.stringify(value);
}

export function computeChangedFields(
  before: Record<string, unknown> | null | undefined,
  after: Record<string, unknown> | null | undefined,
): string[] {
  const left = before ?? {};
  const right = after ?? {};
  const keys = new Set([...Object.keys(left), ...Object.keys(right)]);
  return [...keys]
    .filter(
      (key) =>
        serializeForComparison(left[key]) !== serializeForComparison(right[key]),
    )
    .sort();
}

export function actorTypeForRole(role: string | null | undefined): AuditActorType {
  if (role === "customer") return "customer";
  if (role === "staff") return "staff";
  if (role) return "admin";
  return "system";
}

export function auditActorFromUser(
  user: AuditUserLike | null | undefined,
  options: { channel?: string; requestId?: string; staffId?: string } = {},
): AuditActorInput {
  const role = auditRoleFromUser(user);
  return {
    type: actorTypeForRole(role),
    userId: user?.id ?? null,
    staffId: options.staffId ?? null,
    role,
    requestId: options.requestId ?? null,
    channel: options.channel ?? "panel",
  };
}

export function systemAuditActor(channel = "system"): AuditActorInput {
  return { type: "system", channel };
}

export function customerAuditActor(
  userId: string | null | undefined,
  channel: string,
  requestId?: string | null,
): AuditActorInput {
  return {
    type: "customer",
    userId: userId ?? null,
    role: userId ? "customer" : null,
    channel,
    requestId: requestId ?? null,
  };
}

export async function resolveAuditActor(
  db: DbClient,
  input: {
    actorUserId?: string | null;
    actorStaffId?: string | null;
    actorType?: AuditActorType;
    actorRole?: string | null;
    channel?: string | null;
    requestId?: string | null;
  },
): Promise<AuditActorInput> {
  let role = input.actorRole ?? null;
  if (!role && input.actorUserId) {
    const user = await db.user.findUnique({
      where: { id: input.actorUserId },
      select: { role: true },
    });
    role = user?.role ?? null;
  }
  const type =
    input.actorType ??
    (role ? actorTypeForRole(role) : input.actorUserId ? "admin" : "system");
  return {
    type,
    userId: input.actorUserId ?? null,
    staffId: input.actorStaffId ?? null,
    role,
    channel: input.channel ?? null,
    requestId: input.requestId ?? null,
  };
}

const BOOKING_DISPLAY_STATUSES: readonly BookingDisplayStatus[] = [
  "pending",
  "confirmed",
  "in_progress",
  "completed",
  "cancelled",
  "no_show",
  "interrupted",
  "expired",
];

function asDisplayStatus(value: unknown): BookingDisplayStatus | null {
  return typeof value === "string" &&
    (BOOKING_DISPLAY_STATUSES as readonly string[]).includes(value)
    ? (value as BookingDisplayStatus)
    : null;
}

export function bookingStatusAuditEvent(
  toStatus: BookingDisplayStatus,
  options: { corrected?: boolean } = {},
): string {
  if (options.corrected) return AUDIT_EVENT_TYPES.bookingStatusCorrected;
  switch (toStatus) {
    case "confirmed":
      return AUDIT_EVENT_TYPES.bookingConfirmed;
    case "cancelled":
      return AUDIT_EVENT_TYPES.bookingCancelled;
    case "in_progress":
      return AUDIT_EVENT_TYPES.bookingStarted;
    case "completed":
      return AUDIT_EVENT_TYPES.bookingCompleted;
    case "no_show":
      return AUDIT_EVENT_TYPES.bookingNoShow;
    case "interrupted":
      return AUDIT_EVENT_TYPES.bookingInterrupted;
    case "expired":
      return AUDIT_EVENT_TYPES.bookingExpired;
    case "pending":
      return AUDIT_EVENT_TYPES.bookingStatusCorrected;
  }
}

export interface WriteAuditEventInput {
  id?: string;
  eventType: string;
  entityType: string;
  entityId: string;
  bookingId?: string | null;
  actor: AuditActorInput;
  reason?: string | null;
  oldValues?: Record<string, unknown> | null;
  newValues?: Record<string, unknown> | null;
  customerVisible?: boolean;
  createdAt?: Date;
}

export async function writeAuditEvent(
  db: DbClient,
  input: WriteAuditEventInput,
): Promise<{ id: string; createdAt: Date }> {
  const eventType = input.eventType.trim().slice(0, 100);
  const entityType = input.entityType.trim().slice(0, 100);
  const entityId = input.entityId.trim().slice(0, 100);
  if (!eventType || !entityType || !entityId) {
    throw new AuditError("Evento de auditoría incompleto.");
  }
  const oldValues = sanitizeAuditValues(input.entityType, input.oldValues);
  const newValues = sanitizeAuditValues(input.entityType, input.newValues);
  const reason =
    typeof input.reason === "string" && input.reason.trim()
      ? input.reason.trim().slice(0, 1000)
      : null;
  return db.auditEvent.create({
    data: {
      ...(input.id ? { id: input.id } : {}),
      eventType,
      entityType,
      entityId,
      bookingId: input.bookingId ?? null,
      actorType: input.actor.type,
      actorUserId: input.actor.userId ?? null,
      actorStaffId: input.actor.staffId ?? null,
      actorRole: input.actor.role ?? null,
      requestId: input.actor.requestId ?? null,
      channel: input.actor.channel ?? null,
      reason,
      ...(oldValues ? { oldValues } : {}),
      ...(newValues ? { newValues } : {}),
      customerVisible: input.customerVisible ?? false,
      createdAt: input.createdAt ?? new Date(),
    },
    select: { id: true, createdAt: true },
  });
}

export async function writeBookingStatusAudit(
  db: DbClient,
  input: {
    bookingId: string;
    fromStatus: BookingDisplayStatus | string;
    toStatus: BookingDisplayStatus;
    actor: AuditActorInput;
    reason?: string | null;
    oldValues?: Record<string, unknown> | null;
    newValues?: Record<string, unknown> | null;
    corrected?: boolean;
    customerVisible?: boolean;
    createdAt?: Date;
  },
): Promise<{ id: string; createdAt: Date }> {
  const fromStatus = asDisplayStatus(input.fromStatus) ?? input.fromStatus;
  const fromPair =
    typeof fromStatus === "string" ? statePairOrNull(fromStatus) : null;
  const toPair = statePairForDisplayStatus(input.toStatus);
  return writeAuditEvent(db, {
    eventType: bookingStatusAuditEvent(input.toStatus, {
      corrected: input.corrected,
    }),
    entityType: "Booking",
    entityId: input.bookingId,
    bookingId: input.bookingId,
    actor: input.actor,
    reason: input.reason ?? null,
    oldValues: {
      status: fromStatus,
      ...(fromPair
        ? {
            commercialStatus: fromPair.commercialStatus,
            fulfillmentStatus: fromPair.fulfillmentStatus,
          }
        : {}),
      ...(input.oldValues ?? {}),
    },
    newValues: {
      status: input.toStatus,
      commercialStatus: toPair.commercialStatus,
      fulfillmentStatus: toPair.fulfillmentStatus,
      ...(input.newValues ?? {}),
    },
    customerVisible: input.customerVisible ?? true,
    createdAt: input.createdAt,
  });
}

function statePairOrNull(status: string) {
  const displayStatus = asDisplayStatus(status);
  return displayStatus ? statePairForDisplayStatus(displayStatus) : null;
}

export interface PanelAuditFilters {
  eventType?: string | null;
  entityType?: string | null;
  entityId?: string | null;
  bookingId?: string | null;
  actorType?: string | null;
  limit?: number;
}

export function canViewAudit(user: unknown): boolean {
  return currentUserCan(user, "audit.view");
}

export function canRedactAudit(user: unknown): boolean {
  return currentUserCan(user, "audit.redact");
}

export async function listPanelAuditEvents(
  user: unknown,
  filters: PanelAuditFilters = {},
) {
  if (!canViewAudit(user)) {
    throw new PermissionDeniedError("No tienes permiso para ver la auditoría.");
  }
  const where: Prisma.AuditEventWhereInput = {};
  if (filters.eventType) where.eventType = filters.eventType.slice(0, 100);
  if (filters.entityType) where.entityType = filters.entityType.slice(0, 100);
  if (filters.entityId) where.entityId = filters.entityId.slice(0, 100);
  if (filters.bookingId) where.bookingId = filters.bookingId.slice(0, 100);
  if (
    filters.actorType &&
    ["customer", "admin", "staff", "system"].includes(filters.actorType)
  ) {
    where.actorType = filters.actorType as AuditActorType;
  }
  const limit = Math.min(Math.max(filters.limit ?? 100, 1), 200);
  return prisma.auditEvent.findMany({
    where,
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: limit,
    select: {
      id: true,
      eventType: true,
      entityType: true,
      entityId: true,
      bookingId: true,
      actorType: true,
      actorUserId: true,
      actorStaffId: true,
      actorRole: true,
      channel: true,
      reason: true,
      oldValues: true,
      newValues: true,
      customerVisible: true,
      redactedAt: true,
      redactionCount: true,
      createdAt: true,
    },
  });
}

export async function listCustomerBookingAudit(input: {
  bookingId: string;
  customerId: string;
  limit?: number;
}) {
  const booking = await prisma.booking.findFirst({
    where: { id: input.bookingId, customerId: input.customerId },
    select: { id: true },
  });
  if (!booking) return [];
  const limit = Math.min(Math.max(input.limit ?? 50, 1), 100);
  return prisma.auditEvent.findMany({
    where: { bookingId: booking.id, customerVisible: true },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: limit,
    select: {
      id: true,
      eventType: true,
      actorType: true,
      reason: true,
      oldValues: true,
      newValues: true,
      redactedAt: true,
      redactionCount: true,
      createdAt: true,
    },
  });
}

/**
 * Canonical JSON used to hash redacted originals. Hashing with HMAC prevents
 * recovering low-entropy PII from the tombstone without the application secret.
 */
export function canonicalAuditJson(value: unknown): string {
  return serializeForComparison(value);
}

export function hashRedactedValue(value: unknown): string {
  const secret = process.env.BETTER_AUTH_SECRET ?? "booking-core-audit-dev-secret";
  return createHmac("sha256", secret)
    .update(canonicalAuditJson(value))
    .digest("hex");
}

export function buildRedactionTombstone(input: {
  redactionId: string;
  hash: string;
}): Prisma.InputJsonObject {
  return {
    __redacted: true,
    redactionId: input.redactionId,
    hash: input.hash,
  };
}

function cloneJson(value: unknown): unknown {
  if (value === null || typeof value !== "object") return value;
  if (Array.isArray(value)) return value.map((entry) => cloneJson(entry));
  return Object.fromEntries(
    Object.entries(value as Record<string, unknown>).map(([key, entry]) => [
      key,
      cloneJson(entry),
    ]),
  );
}

export interface RedactAuditEventInput {
  eventId: string;
  actorUserId: string;
  reason: string;
  legalBasis?: string | null;
  fields?: readonly string[];
  now?: Date;
  requestId?: string | null;
}

export interface RedactAuditEventResult {
  redactionId: string;
  redactedPaths: string[];
  redactionEventId: string;
}

function normalizeRedactionFields(fields: readonly string[] | undefined): string[] {
  if (!fields || fields.length === 0) {
    return ["oldValues", "newValues", "reason"];
  }
  const allowed = new Set<string>();
  for (const raw of fields) {
    const path = raw.trim();
    if (!/^((oldValues|newValues)(\.[A-Za-z0-9_]+)*|reason)$/.test(path)) {
      throw new AuditError(
        "Solo se pueden redactar reason, oldValues o newValues (y sus campos).",
      );
    }
    allowed.add(path);
  }
  return [...allowed];
}

function applyRedactionPath(
  event: {
    oldValues: unknown;
    newValues: unknown;
    reason: string | null;
  },
  path: string,
  redactionId: string,
): { changed: boolean; hash: string | null } {
  if (path === "reason") {
    if (event.reason === null) return { changed: false, hash: null };
    const hash = hashRedactedValue(event.reason);
    event.reason = `[redactado:${redactionId.slice(0, 8)}:${hash.slice(0, 16)}]`;
    return { changed: true, hash };
  }
  const [root, ...rest] = path.split(".");
  if (root !== "oldValues" && root !== "newValues") {
    return { changed: false, hash: null };
  }
  const current = event[root];
  if (current === null || current === undefined) {
    return { changed: false, hash: null };
  }
  if (rest.length === 0) {
    const hash = hashRedactedValue(current);
    event[root] = buildRedactionTombstone({ redactionId, hash });
    return { changed: true, hash };
  }
  let cursor: unknown = cloneJson(current);
  let parent: Record<string, unknown> | null = null;
  let lastKey = "";
  for (const key of rest) {
    if (
      cursor === null ||
      typeof cursor !== "object" ||
      Array.isArray(cursor)
    ) {
      return { changed: false, hash: null };
    }
    parent = cursor as Record<string, unknown>;
    lastKey = key;
    cursor = parent[key];
    if (cursor === undefined) return { changed: false, hash: null };
  }
  if (!parent) return { changed: false, hash: null };
  const hash = hashRedactedValue(cursor);
  parent[lastKey] = buildRedactionTombstone({ redactionId, hash });
  event[root] = cloneJson(parent);
  return { changed: true, hash };
}

/**
 * Controlled PII redaction: requires `audit.redact`, replaces targeted values
 * with irreversible HMAC tombstones, keeps the event row/order/actor/timestamp
 * and records the redaction itself (AuditRedaction + audit.redacted event).
 */
export async function redactAuditEvent(
  input: RedactAuditEventInput,
): Promise<RedactAuditEventResult> {
  const now = input.now ?? new Date();
  const reason = input.reason.trim().slice(0, 1000);
  if (!reason) throw new AuditError("Indica el motivo de la redacción.");
  const paths = normalizeRedactionFields(input.fields);
  return prisma.$transaction(async (tx) => {
    const authorization = await requireUserPermission(
      tx,
      input.actorUserId,
      "audit.redact",
    );
    const event = await tx.auditEvent.findUnique({
      where: { id: input.eventId },
      select: {
        id: true,
        eventType: true,
        entityType: true,
        entityId: true,
        bookingId: true,
        actorType: true,
        actorUserId: true,
        reason: true,
        oldValues: true,
        newValues: true,
        redactionCount: true,
      },
    });
    if (!event) throw new AuditError("Evento de auditoría no encontrado.");

    const redactionId = randomUUID();
    const working = {
      oldValues: cloneJson(event.oldValues),
      newValues: cloneJson(event.newValues),
      reason: event.reason,
    };
    const applied: Array<{ path: string; hash: string }> = [];
    for (const path of paths) {
      const outcome = applyRedactionPath(working, path, redactionId);
      if (outcome.changed && outcome.hash) {
        applied.push({ path, hash: outcome.hash });
      }
    }
    if (applied.length === 0) {
      throw new AuditError("No hay campos redactables en el evento indicado.");
    }

    const actor = {
      type: actorTypeForRole(authorization.role),
      userId: input.actorUserId,
      staffId: null,
      role: authorization.role,
      requestId: input.requestId ?? null,
      channel: "panel",
    } satisfies AuditActorInput;

    await tx.$queryRaw`SELECT set_config('booking.audit_redaction', 'on', true)`;
    const updated = await tx.auditEvent.update({
      where: { id: event.id },
      data: {
        ...(working.oldValues !== event.oldValues
          ? {
              oldValues:
                working.oldValues === null
                  ? Prisma.JsonNull
                  : (working.oldValues as Prisma.InputJsonValue),
            }
          : {}),
        ...(working.newValues !== event.newValues
          ? {
              newValues:
                working.newValues === null
                  ? Prisma.JsonNull
                  : (working.newValues as Prisma.InputJsonValue),
            }
          : {}),
        ...(working.reason !== event.reason ? { reason: working.reason } : {}),
        redactedAt: now,
        redactionCount: { increment: 1 },
      },
      select: { id: true, redactionCount: true, bookingId: true },
    });

    await tx.auditRedaction.create({
      data: {
        id: redactionId,
        eventId: event.id,
        actorType: actor.type,
        actorUserId: actor.userId ?? null,
        actorStaffId: null,
        actorRole: actor.role ?? null,
        reason,
        legalBasis: input.legalBasis?.trim().slice(0, 500) || null,
        fields: applied,
        createdAt: now,
      },
    });

    const redactedPaths = applied.map((entry) => entry.path);
    const auditEvent = await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.auditRedacted,
      entityType: "AuditEvent",
      entityId: event.id,
      bookingId: updated.bookingId,
      actor,
      reason,
      oldValues: {
        eventType: event.eventType,
        redactionCount: event.redactionCount,
        redactedFields: redactedPaths,
      },
      newValues: {
        redactionId,
        redactionCount: updated.redactionCount,
        redactedFields: redactedPaths,
        redactedAt: now.toISOString(),
      },
      customerVisible: false,
      createdAt: now,
    });

    return {
      redactionId,
      redactedPaths,
      redactionEventId: auditEvent.id,
    };
  });
}
