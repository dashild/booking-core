import { randomUUID } from "node:crypto";

import {
  Prisma,
  type PrivacyRequest,
  type PrivacyRequestStatus,
  type PrivacyRequestType,
  type PrismaClient,
} from "@prisma/client";

import { prisma } from "../lib/prisma";
import { issuePrivacyExportToken } from "../lib/privacy-export";
import {
  AUDIT_EVENT_TYPES,
  AuditError,
  actorTypeForRole,
  computeChangedFields,
  customerAuditActor,
  redactAuditEvent,
  systemAuditActor,
  writeAuditEvent,
  type AuditActorInput,
} from "./audit";
import {
  getPrimaryCustomerEmail,
  getPrimaryCustomerPhone,
  syncPrimaryContacts,
} from "./customer-contacts";
import { normalizePhone } from "./phone";
import {
  loadAuthorization,
  PermissionDeniedError,
  requireUserPermission,
  type LoadedAuthorization,
} from "./rbac";

type DbClient = Prisma.TransactionClient | PrismaClient;

export class PrivacyError extends Error {
  constructor(
    message: string,
    readonly code: string = "invalid",
  ) {
    super(message);
    this.name = "PrivacyError";
  }
}

export const PRIVACY_REQUEST_TYPES: readonly PrivacyRequestType[] = [
  "export",
  "rectification",
  "erasure",
  "anonymization",
  "access",
  "portability",
];

export const PRIVACY_REQUEST_TRANSITIONS: Record<
  PrivacyRequestStatus,
  readonly PrivacyRequestStatus[]
> = {
  pending: ["review", "cancelled"],
  review: ["approved", "rejected", "cancelled"],
  approved: ["executing", "cancelled"],
  executing: ["completed"],
  completed: [],
  rejected: [],
  cancelled: [],
};

export function canTransitionPrivacyRequest(
  from: PrivacyRequestStatus,
  to: PrivacyRequestStatus,
): boolean {
  return PRIVACY_REQUEST_TRANSITIONS[from]?.includes(to) ?? false;
}

export function assertPrivacyRequestTransition(
  from: PrivacyRequestStatus,
  to: PrivacyRequestStatus,
): void {
  if (!canTransitionPrivacyRequest(from, to)) {
    throw new PrivacyError(
      `Transición de solicitud de privacidad no permitida: ${from} → ${to}.`,
      "invalid_transition",
    );
  }
}

export function isTerminalPrivacyRequestStatus(
  status: PrivacyRequestStatus | string,
): boolean {
  return status === "completed" || status === "rejected" || status === "cancelled";
}

export const PRIVACY_REQUEST_CANCELLED_AUDIT_EVENT = "privacy.request_cancelled";

function actorFromAuthorization(
  authorization: Pick<LoadedAuthorization, "userId" | "role">,
  channel = "panel",
): AuditActorInput {
  return {
    type: actorTypeForRole(authorization.role),
    userId: authorization.userId,
    staffId: null,
    role: authorization.role,
    requestId: null,
    channel,
  };
}

function normalizeMetadata(
  metadata: Prisma.InputJsonValue | null | undefined,
): Prisma.InputJsonObject {
  if (metadata === null || metadata === undefined) return {};
  if (typeof metadata !== "object" || Array.isArray(metadata)) {
    throw new PrivacyError("Los metadatos de la solicitud deben ser un objeto.");
  }
  return metadata as Prisma.InputJsonObject;
}

function normalizeRequiredText(
  value: string | null | undefined,
  label: string,
  maxLength: number,
): string {
  const trimmed = value?.trim() ?? "";
  if (!trimmed) throw new PrivacyError(`Indica ${label}.`);
  return trimmed.slice(0, maxLength);
}

function normalizeOptionalText(
  value: string | null | undefined,
  maxLength: number,
): string | null {
  const trimmed = value?.trim() ?? "";
  return trimmed ? trimmed.slice(0, maxLength) : null;
}

// ---------------------------------------------------------------------------
// 1) PrivacyRequest — creación, transiciones, legal hold y ejecución
// ---------------------------------------------------------------------------

export interface CreatePrivacyRequestInput {
  type: PrivacyRequestType;
  reason: string;
  legalBasis?: string | null;
  legalHold?: boolean;
  legalHoldReason?: string | null;
  customerId?: string | null;
  /** Cliente autenticado (self-service) o usuario solicitante en una alta administrativa. */
  userId?: string | null;
  /** Actor administrativo que registra la solicitud. */
  actorUserId?: string | null;
  requesterUserId?: string | null;
  metadata?: Prisma.InputJsonValue | null;
  idempotencyKey?: string | null;
  now?: Date;
  channel?: string;
}

function assertPrivacyRequestType(
  type: string,
): asserts type is PrivacyRequestType {
  if (!(PRIVACY_REQUEST_TYPES as readonly string[]).includes(type)) {
    throw new PrivacyError("Tipo de solicitud de privacidad no válido.");
  }
}

function assertIdempotentRequestMatches(
  existing: PrivacyRequest,
  input: {
    type: PrivacyRequestType;
    customerId: string | null;
    requesterUserId: string | null;
  },
): void {
  if (
    existing.type !== input.type ||
    (existing.customerId ?? null) !== input.customerId ||
    (existing.requesterUserId ?? null) !== input.requesterUserId
  ) {
    throw new PrivacyError(
      "La clave de idempotencia ya se usó para otra solicitud.",
      "conflict",
    );
  }
}

export async function createPrivacyRequest(
  input: CreatePrivacyRequestInput,
): Promise<PrivacyRequest> {
  assertPrivacyRequestType(input.type);
  const reason = normalizeRequiredText(input.reason, "el motivo de la solicitud", 1000);
  const legalBasis = normalizeOptionalText(input.legalBasis, 500);
  const legalHold = Boolean(input.legalHold);
  const legalHoldReason = legalHold
    ? normalizeRequiredText(
        input.legalHoldReason,
        "el motivo de la retención legal",
        500,
      )
    : null;
  const metadata = normalizeMetadata(input.metadata);
  const idempotencyKey =
    input.idempotencyKey?.trim().slice(0, 200) || null;
  const now = input.now ?? new Date();

  const run = () =>
    prisma.$transaction(async (tx) => {
      let actor: AuditActorInput;
      let requesterUserId: string | null = null;
      let actorUserIdForEvent: string | null = null;
      let customerId: string | null = null;
      let isAdmin = false;

      if (input.actorUserId) {
        isAdmin = true;
        const authorization = await loadAuthorization(tx, input.actorUserId);
        if (
          !authorization.permissions.includes("privacy.review") &&
          !authorization.permissions.includes("privacy.execute")
        ) {
          throw new PermissionDeniedError(
            "No tienes permiso para registrar solicitudes de privacidad.",
          );
        }
        actor = actorFromAuthorization(authorization, input.channel ?? "panel");
        actorUserIdForEvent = authorization.userId;
        requesterUserId =
          input.requesterUserId?.trim() || input.userId?.trim() || null;
        customerId = input.customerId?.trim() || null;
        if (customerId) {
          const customer = await tx.customer.findUnique({
            where: { id: customerId },
            select: { id: true },
          });
          if (!customer) {
            throw new PrivacyError("Cliente no encontrado.", "not_found");
          }
        } else if (requesterUserId) {
          const linked = await tx.customer.findUnique({
            where: { userId: requesterUserId },
            select: { id: true, mergedIntoId: true },
          });
          if (linked) customerId = linked.mergedIntoId ?? linked.id;
        }
      } else if (input.userId) {
        const user = await tx.user.findUnique({
          where: { id: input.userId },
          select: { id: true, role: true, emailVerified: true },
        });
        if (!user || user.role !== "customer" || !user.emailVerified) {
          throw new PrivacyError(
            "La cuenta debe ser un cliente verificado para solicitar derechos de privacidad.",
            "forbidden",
          );
        }
        const customer = await tx.customer.findUnique({
          where: { userId: user.id },
          select: { id: true, mergedIntoId: true },
        });
        if (!customer || customer.mergedIntoId) {
          throw new PrivacyError(
            "No hay una ficha de cliente activa vinculada a esta cuenta.",
            "forbidden",
          );
        }
        if (input.customerId && input.customerId !== customer.id) {
          throw new PrivacyError(
            "No puedes crear una solicitud para otro cliente.",
            "forbidden",
          );
        }
        customerId = customer.id;
        requesterUserId = user.id;
        actorUserIdForEvent = user.id;
        actor = customerAuditActor(user.id, input.channel ?? "web");
      } else {
        throw new PrivacyError(
          "Indica el usuario solicitante o el actor administrativo.",
        );
      }

      if (idempotencyKey) {
        const existing = await tx.privacyRequest.findUnique({
          where: { idempotencyKey },
        });
        if (existing) {
          assertIdempotentRequestMatches(existing, {
            type: input.type,
            customerId,
            requesterUserId,
          });
          return existing;
        }
      }

      const created = await tx.privacyRequest.create({
        data: {
          customerId,
          requesterUserId,
          type: input.type,
          status: "pending",
          reason,
          legalBasis,
          legalHold,
          legalHoldReason,
          metadata,
          idempotencyKey,
          requestedAt: now,
          createdAt: now,
        },
      });
      await tx.privacyRequestEvent.create({
        data: {
          requestId: created.id,
          type: "created",
          actorUserId: actorUserIdForEvent,
          note: null,
          metadata: { source: isAdmin ? "panel" : "web" },
          createdAt: now,
        },
      });
      await writeAuditEvent(tx, {
        eventType: AUDIT_EVENT_TYPES.privacyRequestCreated,
        entityType: "PrivacyRequest",
        entityId: created.id,
        actor,
        reason: "Solicitud de privacidad creada",
        newValues: {
          requestId: created.id,
          customerId,
          status: created.status,
          method: created.type,
          purpose: created.type,
        },
        customerVisible: false,
        createdAt: now,
      });
      return created;
    });

  try {
    return await run();
  } catch (error) {
    if (
      idempotencyKey &&
      typeof error === "object" &&
      error !== null &&
      "code" in error &&
      (error as { code?: unknown }).code === "P2002"
    ) {
      const existing = await prisma.privacyRequest.findUnique({
        where: { idempotencyKey },
      });
      if (existing) {
        const selfService = !input.actorUserId && Boolean(input.userId);
        const linked = selfService
          ? await prisma.customer.findUnique({
              where: { userId: input.userId! },
              select: { id: true },
            })
          : null;
        const customerId = input.customerId?.trim() || linked?.id || null;
        const requesterUserId = selfService
          ? (input.userId ?? null)
          : (input.requesterUserId?.trim() || input.userId?.trim() || null);
        assertIdempotentRequestMatches(existing, {
          type: input.type,
          customerId,
          requesterUserId,
        });
        return existing;
      }
    }
    throw error;
  }
}

async function lockPrivacyRequest(
  tx: Prisma.TransactionClient,
  requestId: string,
): Promise<PrivacyRequest> {
  const rows = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "PrivacyRequest" WHERE "id" = ${requestId} FOR UPDATE
  `;
  if (!rows[0]) {
    throw new PrivacyError(
      "Solicitud de privacidad no encontrada.",
      "not_found",
    );
  }
  const request = await tx.privacyRequest.findUnique({
    where: { id: requestId },
  });
  if (!request) {
    throw new PrivacyError(
      "Solicitud de privacidad no encontrada.",
      "not_found",
    );
  }
  return request;
}

async function recordPrivacyTransition(
  tx: Prisma.TransactionClient,
  input: {
    request: PrivacyRequest;
    fromStatus: PrivacyRequestStatus;
    toStatus: PrivacyRequestStatus;
    actor: AuditActorInput;
    actorUserId: string | null;
    eventType: string;
    auditEventType: string;
    auditReason: string;
    now: Date;
    note?: string | null;
    metadata?: Prisma.InputJsonObject;
    extraNewValues?: Record<string, unknown>;
  },
): Promise<void> {
  await tx.privacyRequestEvent.create({
    data: {
      requestId: input.request.id,
      type: input.eventType,
      actorUserId: input.actorUserId,
      note: normalizeOptionalText(input.note, 1000),
      metadata: input.metadata ?? {},
      createdAt: input.now,
    },
  });
  await writeAuditEvent(tx, {
    eventType: input.auditEventType,
    entityType: "PrivacyRequest",
    entityId: input.request.id,
    actor: input.actor,
    reason: input.auditReason,
    oldValues: {
      requestId: input.request.id,
      status: input.fromStatus,
      fromStatus: input.fromStatus,
      customerId: input.request.customerId,
      method: input.request.type,
      purpose: input.request.type,
    },
    newValues: {
      requestId: input.request.id,
      status: input.toStatus,
      fromStatus: input.fromStatus,
      toStatus: input.toStatus,
      customerId: input.request.customerId,
      method: input.request.type,
      purpose: input.request.type,
      ...(input.extraNewValues ?? {}),
    },
    customerVisible: false,
    createdAt: input.now,
  });
}

export async function startPrivacyRequestReview(input: {
  requestId: string;
  actorUserId: string;
  note?: string | null;
  now?: Date;
}): Promise<PrivacyRequest> {
  const now = input.now ?? new Date();
  return prisma.$transaction(async (tx) => {
    const authorization = await requireUserPermission(
      tx,
      input.actorUserId,
      "privacy.review",
    );
    const request = await lockPrivacyRequest(tx, input.requestId);
    assertPrivacyRequestTransition(request.status, "review");
    const updated = await tx.privacyRequest.update({
      where: { id: request.id },
      data: {
        status: "review",
        reviewedByUserId: authorization.userId,
        reviewedAt: now,
        ...(input.note !== undefined
          ? { reviewNote: normalizeOptionalText(input.note, 1000) }
          : {}),
      },
    });
    await recordPrivacyTransition(tx, {
      request,
      fromStatus: request.status,
      toStatus: "review",
      actor: actorFromAuthorization(authorization),
      actorUserId: authorization.userId,
      eventType: "review_started",
      auditEventType: AUDIT_EVENT_TYPES.privacyRequestReviewed,
      auditReason: "Solicitud de privacidad en revisión",
      note: input.note,
      now,
    });
    return updated;
  });
}

export type PrivacyRequestDecision = "approve" | "reject";

export interface DecidePrivacyRequestInput {
  requestId: string;
  actorUserId: string;
  decision: PrivacyRequestDecision;
  reviewNote?: string | null;
  legalBasis?: string | null;
  legalHold?: boolean;
  legalHoldReason?: string | null;
  resolution?: string | null;
  now?: Date;
}

export async function decidePrivacyRequest(
  input: DecidePrivacyRequestInput,
): Promise<PrivacyRequest> {
  if (input.decision !== "approve" && input.decision !== "reject") {
    throw new PrivacyError("Decisión no válida.");
  }
  const toStatus: PrivacyRequestStatus =
    input.decision === "approve" ? "approved" : "rejected";
  const now = input.now ?? new Date();
  return prisma.$transaction(async (tx) => {
    const authorization = await requireUserPermission(
      tx,
      input.actorUserId,
      "privacy.review",
    );
    const request = await lockPrivacyRequest(tx, input.requestId);
    assertPrivacyRequestTransition(request.status, toStatus);

    let legalHold = request.legalHold;
    let legalHoldReason = request.legalHoldReason;
    if (input.legalHold !== undefined) {
      if (input.legalHold) {
        const reason = normalizeRequiredText(
          input.legalHoldReason ??
            (request.legalHold ? request.legalHoldReason : null),
          "el motivo de la retención legal",
          500,
        );
        legalHold = true;
        legalHoldReason = reason;
      } else {
        legalHold = false;
        legalHoldReason = null;
      }
    }
    const reviewNote =
      input.reviewNote !== undefined
        ? normalizeOptionalText(input.reviewNote, 1000)
        : request.reviewNote;
    const legalBasis =
      input.legalBasis !== undefined
        ? normalizeOptionalText(input.legalBasis, 500)
        : request.legalBasis;
    const resolution =
      input.decision === "reject"
        ? normalizeOptionalText(input.resolution, 1000) || reviewNote || null
        : request.resolution;

    const updated = await tx.privacyRequest.update({
      where: { id: request.id },
      data: {
        status: toStatus,
        reviewNote,
        legalBasis,
        legalHold,
        legalHoldReason,
        ...(input.decision === "reject" ? { resolution } : {}),
        ...(input.decision === "approve"
          ? {
              approvedByUserId: authorization.userId,
              approvedAt: now,
            }
          : {}),
      },
    });
    await recordPrivacyTransition(tx, {
      request,
      fromStatus: request.status,
      toStatus,
      actor: actorFromAuthorization(authorization),
      actorUserId: authorization.userId,
      eventType: input.decision === "approve" ? "approved" : "rejected",
      auditEventType:
        input.decision === "approve"
          ? AUDIT_EVENT_TYPES.privacyRequestApproved
          : AUDIT_EVENT_TYPES.privacyRequestRejected,
      auditReason:
        input.decision === "approve"
          ? "Solicitud de privacidad aprobada"
          : "Solicitud de privacidad rechazada",
      note: reviewNote,
      now,
    });
    return updated;
  });
}

export async function approvePrivacyRequest(
  input: Omit<DecidePrivacyRequestInput, "decision">,
): Promise<PrivacyRequest> {
  return decidePrivacyRequest({ ...input, decision: "approve" });
}

export async function rejectPrivacyRequest(
  input: Omit<DecidePrivacyRequestInput, "decision">,
): Promise<PrivacyRequest> {
  return decidePrivacyRequest({ ...input, decision: "reject" });
}

export async function cancelPrivacyRequest(input: {
  requestId: string;
  actorUserId?: string | null;
  requesterUserId?: string | null;
  reason?: string | null;
  now?: Date;
}): Promise<PrivacyRequest> {
  const now = input.now ?? new Date();
  return prisma.$transaction(async (tx) => {
    let actor: AuditActorInput;
    let actorUserId: string | null;
    let requesterCustomerId: string | null = null;
    let isAdmin = false;

    if (input.actorUserId) {
      isAdmin = true;
      const authorization = await requireUserPermission(
        tx,
        input.actorUserId,
        "privacy.review",
      );
      actor = actorFromAuthorization(authorization);
      actorUserId = authorization.userId;
    } else if (input.requesterUserId) {
      const user = await tx.user.findUnique({
        where: { id: input.requesterUserId },
        select: {
          id: true,
          role: true,
          emailVerified: true,
          customer: { select: { id: true, mergedIntoId: true } },
        },
      });
      if (!user || user.role !== "customer" || !user.emailVerified) {
        throw new PrivacyError(
          "La cuenta debe ser un cliente verificado para cancelar la solicitud.",
          "forbidden",
        );
      }
      actor = customerAuditActor(user.id, "web");
      actorUserId = user.id;
      requesterCustomerId = user.customer?.mergedIntoId
        ? null
        : (user.customer?.id ?? null);
    } else {
      throw new PrivacyError("Indica el actor que cancela la solicitud.");
    }

    const request = await lockPrivacyRequest(tx, input.requestId);
    if (!isAdmin) {
      const owns =
        request.requesterUserId === input.requesterUserId ||
        Boolean(request.customerId && request.customerId === requesterCustomerId);
      if (!owns) {
        throw new PrivacyError(
          "No puedes cancelar una solicitud que no es tuya.",
          "forbidden",
        );
      }
    }
    assertPrivacyRequestTransition(request.status, "cancelled");
    const updated = await tx.privacyRequest.update({
      where: { id: request.id },
      data: {
        status: "cancelled",
        resolution:
          normalizeOptionalText(input.reason, 1000) || request.resolution,
      },
    });
    await recordPrivacyTransition(tx, {
      request,
      fromStatus: request.status,
      toStatus: "cancelled",
      actor,
      actorUserId,
      eventType: "cancelled",
      auditEventType: AUDIT_EVENT_TYPES.privacyRequestCancelled,
      auditReason: "Solicitud de privacidad cancelada",
      note: input.reason,
      now,
    });
    return updated;
  });
}

export async function setPrivacyRequestLegalHold(input: {
  requestId: string;
  actorUserId: string;
  legalHold: boolean;
  reason?: string | null;
  now?: Date;
}): Promise<PrivacyRequest> {
  const now = input.now ?? new Date();
  return prisma.$transaction(async (tx) => {
    const authorization = await requireUserPermission(
      tx,
      input.actorUserId,
      "privacy.review",
    );
    const request = await lockPrivacyRequest(tx, input.requestId);
    const reason = input.legalHold
      ? normalizeRequiredText(
          input.reason ?? request.legalHoldReason,
          "el motivo de la retención legal",
          500,
        )
      : null;
    const updated = await tx.privacyRequest.update({
      where: { id: request.id },
      data: {
        legalHold: input.legalHold,
        legalHoldReason: reason,
      },
    });
    await recordPrivacyTransition(tx, {
      request,
      fromStatus: request.status,
      toStatus: request.status,
      actor: actorFromAuthorization(authorization),
      actorUserId: authorization.userId,
      eventType: input.legalHold ? "legal_hold_set" : "legal_hold_cleared",
      auditEventType: AUDIT_EVENT_TYPES.privacyRequestReviewed,
      auditReason: input.legalHold
        ? "Retención legal activada"
        : "Retención legal desactivada",
      note: reason,
      now,
    });
    return updated;
  });
}

export interface PrivacyRectificationChanges {
  firstName?: string;
  lastName?: string;
  phone?: string;
  email?: string | null;
  locale?: string | null;
}

export interface NormalizedPrivacyRectification {
  firstName?: string;
  lastName?: string;
  phone?: string;
  email?: string | null;
  locale?: string | null;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LOCALE_PATTERN = /^[a-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;

export function normalizePrivacyRectification(
  changes: PrivacyRectificationChanges,
): NormalizedPrivacyRectification {
  const result: NormalizedPrivacyRectification = {};
  if (changes.firstName !== undefined) {
    const value = normalizeRequiredText(changes.firstName, "el nombre", 120);
    result.firstName = value;
  }
  if (changes.lastName !== undefined) {
    const value = normalizeRequiredText(changes.lastName, "los apellidos", 120);
    result.lastName = value;
  }
  if (changes.phone !== undefined) {
    const value = normalizePhone(changes.phone ?? "");
    if (!value) throw new PrivacyError("El teléfono no es válido.");
    result.phone = value;
  }
  if (changes.email !== undefined) {
    if (changes.email === null || changes.email.trim() === "") {
      result.email = null;
    } else {
      const value = changes.email.trim().toLowerCase();
      if (value.length > 254 || !EMAIL_PATTERN.test(value)) {
        throw new PrivacyError("El correo electrónico no es válido.");
      }
      result.email = value;
    }
  }
  if (changes.locale !== undefined) {
    if (changes.locale === null || changes.locale.trim() === "") {
      result.locale = null;
    } else {
      const value = changes.locale.trim();
      if (!LOCALE_PATTERN.test(value)) {
        throw new PrivacyError("El idioma indicado no es válido.");
      }
      result.locale = value;
    }
  }
  if (Object.keys(result).length === 0) {
    throw new PrivacyError("Indica al menos un campo a rectificar.");
  }
  return result;
}

function readRectificationFromMetadata(
  metadata: unknown,
): PrivacyRectificationChanges | null {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
    return null;
  }
  const raw = (metadata as Record<string, unknown>).rectification;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const source = raw as Record<string, unknown>;
  const changes: PrivacyRectificationChanges = {};
  if (typeof source.firstName === "string") changes.firstName = source.firstName;
  if (typeof source.lastName === "string") changes.lastName = source.lastName;
  if (typeof source.phone === "string") changes.phone = source.phone;
  if (typeof source.email === "string" || source.email === null) {
    changes.email = source.email as string | null;
  }
  if (typeof source.locale === "string" || source.locale === null) {
    changes.locale = source.locale as string | null;
  }
  return Object.keys(changes).length > 0 ? changes : null;
}

const ANONYMIZATION_TABLES = [
  "Customer",
  "CustomerContact",
  "CustomerContactVerification",
  "CustomerCustomFieldValue",
  "CustomerConsent",
  "CustomerPreference",
  "CustomerBlockEvent",
  "CustomerIdentityVerification",
  "CustomerAccountLink",
  "CustomerMerge",
  "Booking",
  "BookingItem",
  "StaffAllocation",
  "BookingEnvelope",
  "BookingGap",
  "BookingEvent",
  "BookingBeneficiary",
  "Series",
  "GroupSessionEnrollment",
  "GroupSessionSeat",
  "WaitlistEntry",
  "WaitlistOfferEmail",
  "WaitlistAccessToken",
  "Hold",
  "GuestVerification",
  "BookingAccessToken",
  "NotificationMessage",
  "InternalNotification",
  "IdempotencyRecord",
  "CsvImportJob",
  "CsvImportRow",
  "CsvExportToken",
  "User",
  "Session",
  "Account",
  "TwoFactor",
  "Verification",
] as const;

export const ANONYMIZATION_TABLES_LIST: readonly string[] = ANONYMIZATION_TABLES;

export const ANONYMIZATION_FIELDS: readonly string[] = [
  "Customer.firstName",
  "Customer.lastName",
  "Customer.internalNotes",
  "Customer.active",
  "Customer.onlineBookingBlocked",
  "Customer.onlineBookingBlockedUntil",
  "Customer.onlineBookingBlockReason",
  "Customer.onlineBookingBlockedAt",
  "Customer.onlineBookingBlockedById",
  "Customer.locale",
  "Customer.userId",
  "Customer.identityStatus",
  "CustomerContact.value",
  "CustomerContact.verifiedAt",
  "CustomerContact.verificationSource",
  "CustomerContactVerification",
  "CustomerCustomFieldValue.value",
  "CustomerConsent.evidence",
  "CustomerPreference.locale",
  "CustomerBlockEvent.reason",
  "CustomerIdentityVerification.evidence",
  "CustomerIdentityVerification.codeHash",
  "CustomerIdentityVerification.tokenHash",
  "CustomerIdentityVerification.reviewNote",
  "CustomerIdentityVerification.status",
  "CustomerAccountLink",
  "CustomerMerge.reason",
  "CustomerMerge.summary",
  "CustomerMerge.absorbedUserId",
  "Booking.customerNotes",
  "Booking.internalNotes",
  "Booking.cancellationReason",
  "Booking.guestVerificationRequired",
  "Booking.guestEmailVerifiedAt",
  "Booking.guestVerificationExpiresAt",
  "Booking.idempotencyKey",
  "BookingItem.cancellationReason",
  "BookingItem.interruptionReason",
  "StaffAllocation.releaseReason",
  "BookingGap.reason",
  "BookingEvent.reason",
  "BookingBeneficiary.firstName",
  "BookingBeneficiary.lastName",
  "BookingBeneficiary.email",
  "BookingBeneficiary.phone",
  "BookingBeneficiary.verifiedAt",
  "BookingBeneficiary.accessTokenHash",
  "BookingBeneficiary.accessExpiresAt",
  "Series.name",
  "Series.customerNotes",
  "Series.internalNotes",
  "GroupSessionEnrollment.notes",
  "GroupSessionEnrollment.accessTokenHash",
  "GroupSessionEnrollment.accessTokenExpiresAt",
  "GroupSessionSeat.participantName",
  "WaitlistEntry.guestName",
  "WaitlistEntry.guestPhone",
  "WaitlistEntry.guestEmail",
  "WaitlistEntry.accessTokenHash",
  "WaitlistEntry.accessTokenExpiresAt",
  "WaitlistEntry.notes",
  "WaitlistAccessToken.tokenHash",
  "WaitlistOfferEmail.recipient",
  "WaitlistOfferEmail.lastError",
  "Hold.reason",
  "GuestVerification",
  "BookingAccessToken",
  "NotificationMessage.recipient",
  "NotificationMessage.subject",
  "NotificationMessage.text",
  "NotificationMessage.html",
  "NotificationMessage.lastError",
  "InternalNotification.title",
  "InternalNotification.body",
  "InternalNotification.metadata",
  "IdempotencyRecord.requestHash",
  "IdempotencyRecord.resultJson",
  "CsvImportJob.filename",
  "CsvImportJob.summary",
  "CsvImportRow.errorMessage",
  "CsvExportToken",
  "User.name",
  "User.email",
  "User.emailVerified",
  "User.image",
  "User.locale",
  "User.twoFactorEnabled",
  "Session",
  "Account",
  "TwoFactor",
  "Verification",
];

const ANONYMIZED_TEXT = "[redactado]";
const ANONYMIZED_CUSTOMER_FIRST_NAME = "Cliente";
const ANONYMIZED_CUSTOMER_LAST_NAME = "Anonimizado";
const ANONYMIZED_BENEFICIARY_FIRST_NAME = "Beneficiario";
const ANONYMIZED_ACCOUNT_NAME = "Cuenta anonimizada";

function anonymizedContactValue(contactId: string): string {
  return `redacted:${contactId}`;
}

function anonymizedUserEmail(userId: string): string {
  return `anon-${userId}@anonimizado.invalid`;
}

// ---------------------------------------------------------------------------
// Anonimización de artefactos CSV (importaciones y exportaciones)
// ---------------------------------------------------------------------------

export interface PrivacyScrubCounts {
  csvImportJobsDeleted: number;
  csvImportJobsSanitized: number;
  csvImportRowsSanitized: number;
  customerCsvExportTokensRevoked: number;
  privacyExportTokensRevoked: number;
  tokensRevoked: number;
}

function emptyScrubCounts(): PrivacyScrubCounts {
  return {
    csvImportJobsDeleted: 0,
    csvImportJobsSanitized: 0,
    csvImportRowsSanitized: 0,
    customerCsvExportTokensRevoked: 0,
    privacyExportTokensRevoked: 0,
    tokensRevoked: 0,
  };
}

function addScrubCounts(
  target: PrivacyScrubCounts,
  source: PrivacyScrubCounts,
): void {
  target.csvImportJobsDeleted += source.csvImportJobsDeleted;
  target.csvImportJobsSanitized += source.csvImportJobsSanitized;
  target.csvImportRowsSanitized += source.csvImportRowsSanitized;
  target.customerCsvExportTokensRevoked += source.customerCsvExportTokensRevoked;
  target.privacyExportTokensRevoked += source.privacyExportTokensRevoked;
  target.tokensRevoked += source.tokensRevoked;
}

function scrubAuditCountEntries(counts: PrivacyScrubCounts): string[] {
  return [
    `csv_import_jobs_deleted:${counts.csvImportJobsDeleted}`,
    `csv_import_jobs_sanitized:${counts.csvImportJobsSanitized}`,
    `csv_import_rows_sanitized:${counts.csvImportRowsSanitized}`,
    `customer_csv_export_tokens_revoked:${counts.customerCsvExportTokensRevoked}`,
    `privacy_export_tokens_revoked:${counts.privacyExportTokensRevoked}`,
    `tokens_revoked:${counts.tokensRevoked}`,
  ];
}

const CSV_IMPORT_METRIC_KEYS = [
  "total",
  "imported",
  "valid",
  "error",
  "duplicate",
  "duplicateInFile",
  "duplicateExisting",
  "skipped",
] as const;

const CSV_IMPORT_STATUS_KEYS = new Set([
  "valid",
  "error",
  "duplicate",
  "imported",
  "skipped",
  "pending",
  "failed",
  "cancelled",
]);

function asPlainObject(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

/**
 * Conserva solo métricas numéricas del resumen de importación; descarta
 * `staged` (payload cifrado con PII), `fileHash`, `columns` y cualquier otro
 * campo libre.
 */
function sanitizeCsvImportSummary(value: unknown): Prisma.InputJsonObject {
  const raw = asPlainObject(value) ?? {};
  const sanitized: Record<string, Prisma.InputJsonValue> = {};
  for (const key of CSV_IMPORT_METRIC_KEYS) {
    const entry = raw[key];
    if (typeof entry === "number" && Number.isFinite(entry)) {
      sanitized[key] = entry;
    }
  }
  const statusCounts = asPlainObject(raw.statusCounts);
  if (statusCounts) {
    const safeCounts: Record<string, number> = {};
    for (const [key, entry] of Object.entries(statusCounts)) {
      if (
        CSV_IMPORT_STATUS_KEYS.has(key) &&
        typeof entry === "number" &&
        Number.isFinite(entry)
      ) {
        safeCounts[key] = entry;
      }
    }
    if (Object.keys(safeCounts).length > 0) {
      sanitized.statusCounts = safeCounts;
    }
  }
  return sanitized as Prisma.InputJsonObject;
}

function csvImportSummaryHasResidualPii(value: unknown): boolean {
  const raw = asPlainObject(value);
  if (!raw) return true;
  const allowedMetrics = new Set<string>(CSV_IMPORT_METRIC_KEYS);
  for (const [key, entry] of Object.entries(raw)) {
    if (key === "statusCounts") {
      const statusCounts = asPlainObject(entry);
      if (!statusCounts) return true;
      for (const [statusKey, count] of Object.entries(statusCounts)) {
        if (
          !CSV_IMPORT_STATUS_KEYS.has(statusKey) ||
          typeof count !== "number" ||
          !Number.isFinite(count)
        ) {
          return true;
        }
      }
      continue;
    }
    if (!allowedMetrics.has(key)) return true;
    if (typeof entry !== "number" || !Number.isFinite(entry)) return true;
  }
  return false;
}

const CUSTOMER_CSV_EXPORT_EXPLICIT_KEYS = new Set([
  "customerid",
  "customerids",
  "customer",
  "customers",
  "clientid",
  "clientids",
  "client",
  "clients",
  "email",
  "emails",
  "phone",
  "phones",
  "all",
  "includeall",
  "allcustomers",
]);

function filterStringList(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (typeof value === "number" || typeof value === "boolean") {
    return [String(value)];
  }
  if (Array.isArray(value)) return value.flatMap(filterStringList);
  return [];
}

function isCsvAllFilterValue(value: unknown): boolean {
  if (value === true) return true;
  if (typeof value === "number") return value === 1;
  if (typeof value === "string") {
    const normalized = value.trim().toLowerCase();
    return (
      normalized === "all" ||
      normalized === "*" ||
      normalized === "todos" ||
      normalized === "todas" ||
      normalized === "true" ||
      normalized === "1"
    );
  }
  return false;
}

interface CustomerCsvFilterIdentity {
  customerId: string;
  userId: string | null;
  emails: readonly string[];
  phones: readonly string[];
}

function evaluateCustomerCsvExportFilters(
  filters: unknown,
  identity: CustomerCsvFilterIdentity,
): {
  referencesCustomer: boolean;
  allCustomers: boolean;
  explicitConstraint: boolean;
  broad: boolean;
} {
  const emailSet = new Set(
    identity.emails.map((email) => email.trim().toLowerCase()).filter(Boolean),
  );
  const phoneSet = new Set<string>();
  for (const phone of identity.phones) {
    const raw = phone.trim();
    if (!raw) continue;
    phoneSet.add(raw);
    const normalized = normalizePhone(raw);
    if (normalized) phoneSet.add(normalized);
  }
  let referencesCustomer = false;
  let allCustomers = false;
  let explicitConstraint = false;

  const matchesEmail = (value: string): boolean => {
    const lower = value.trim().toLowerCase();
    if (!lower) return false;
    if (isCsvAllFilterValue(value)) return true;
    for (const email of emailSet) {
      if (lower === email || lower.includes(email)) return true;
    }
    return false;
  };
  const matchesPhone = (value: string): boolean => {
    const raw = value.trim();
    if (!raw) return false;
    if (isCsvAllFilterValue(value)) return true;
    const normalized = normalizePhone(raw) ?? raw;
    for (const phone of phoneSet) {
      if (
        raw === phone ||
        normalized === phone ||
        raw.includes(phone) ||
        (normalized.length >= 6 && phone.includes(normalized))
      ) {
        return true;
      }
    }
    return false;
  };
  const matchesCustomerId = (value: string): boolean => {
    const trimmed = value.trim();
    if (!trimmed) return false;
    if (isCsvAllFilterValue(trimmed)) return true;
    return (
      trimmed === identity.customerId ||
      trimmed.includes(identity.customerId)
    );
  };

  const visit = (value: unknown, key: string | null): void => {
    if (value === null || value === undefined) return;
    if (key) {
      const compact = key.trim().toLowerCase().replace(/[_\-\s]/g, "");
      if (CUSTOMER_CSV_EXPORT_EXPLICIT_KEYS.has(compact)) {
        explicitConstraint = true;
      }
      if (
        compact === "all" ||
        compact === "includeall" ||
        compact === "allcustomers"
      ) {
        if (isCsvAllFilterValue(value)) {
          allCustomers = true;
          referencesCustomer = true;
        }
      }
      if (
        compact === "customerid" ||
        compact === "customerids" ||
        compact === "customer" ||
        compact === "customers" ||
        compact === "clientid" ||
        compact === "clientids"
      ) {
        for (const item of filterStringList(value)) {
          if (isCsvAllFilterValue(item)) {
            allCustomers = true;
            referencesCustomer = true;
          } else if (matchesCustomerId(item)) {
            referencesCustomer = true;
          }
        }
      }
      if (compact === "email" || compact === "emails") {
        for (const item of filterStringList(value)) {
          if (isCsvAllFilterValue(item)) {
            allCustomers = true;
            referencesCustomer = true;
          } else if (emailSet.size > 0 && matchesEmail(item)) {
            referencesCustomer = true;
          }
        }
      }
      if (compact === "phone" || compact === "phones") {
        for (const item of filterStringList(value)) {
          if (isCsvAllFilterValue(item)) {
            allCustomers = true;
            referencesCustomer = true;
          } else if (phoneSet.size > 0 && matchesPhone(item)) {
            referencesCustomer = true;
          }
        }
      }
    }
    if (typeof value === "string") {
      if (value.includes(identity.customerId)) referencesCustomer = true;
      if (emailSet.size > 0 && matchesEmail(value)) referencesCustomer = true;
      if (phoneSet.size > 0 && matchesPhone(value)) referencesCustomer = true;
    } else if (Array.isArray(value)) {
      for (const item of value) visit(item, key);
    } else if (typeof value === "object") {
      for (const [childKey, childValue] of Object.entries(
        value as Record<string, unknown>,
      )) {
        visit(childValue, childKey);
      }
    }
  };

  if (filters && typeof filters === "object" && !Array.isArray(filters)) {
    for (const [key, value] of Object.entries(
      filters as Record<string, unknown>,
    )) {
      visit(value, key);
    }
  }
  return {
    referencesCustomer,
    allCustomers,
    explicitConstraint,
    broad: !explicitConstraint && !referencesCustomer,
  };
}

/**
 * Criterio de revocación de exportaciones CSV de clientes vigentes:
 * - cualquier token `kind: "customer"` no consumido/revocado del usuario del
 *   cliente (`actorUserId === userId`);
 * - cualquiera cuyos filtros referencien al cliente por `customerId`, email,
 *   teléfono o `all` (incluidos filtros anidados);
 * - los filtros amplios sin restricción explícita (p. ej. `{ active: true }`
 *   o `{}`) porque la exportación puede incluir al cliente;
 * - y, por seguridad, todos los tokens vigentes del mismo actor que tenga algún
 *   filtro que referencie al cliente o `all`.
 */
async function customerCsvExportTokenIdsToRevoke(
  tx: Prisma.TransactionClient,
  identity: CustomerCsvFilterIdentity,
): Promise<string[]> {
  const tokens = await tx.csvExportToken.findMany({
    where: {
      kind: "customer",
      revokedAt: null,
      consumedAt: null,
    },
    select: { id: true, actorUserId: true, filters: true },
  });
  const matched = new Set<string>();
  const actorsReferencingCustomer = new Set<string>();
  for (const token of tokens) {
    const evaluation = evaluateCustomerCsvExportFilters(
      token.filters,
      identity,
    );
    const actorOfCustomer = Boolean(
      identity.userId && token.actorUserId === identity.userId,
    );
    if (evaluation.referencesCustomer || evaluation.allCustomers) {
      actorsReferencingCustomer.add(token.actorUserId);
    }
    if (
      actorOfCustomer ||
      evaluation.referencesCustomer ||
      evaluation.allCustomers ||
      evaluation.broad
    ) {
      matched.add(token.id);
    }
  }
  for (const token of tokens) {
    if (
      !matched.has(token.id) &&
      actorsReferencingCustomer.has(token.actorUserId)
    ) {
      matched.add(token.id);
    }
  }
  return [...matched];
}

function csvImportJobLinkedWhere(
  customerId: string,
  userId: string | null,
): Prisma.CsvImportJobWhereInput {
  return {
    OR: [
      ...(userId ? [{ actorUserId: userId }] : []),
      { rows: { some: { customerId } } },
    ],
  };
}

function csvImportRowsLinkedWhere(
  customerId: string,
  jobIds: readonly string[],
): Prisma.CsvImportRowWhereInput {
  return {
    OR: [
      { customerId },
      { duplicateOfCustomerId: customerId },
      ...(jobIds.length > 0 ? [{ jobId: { in: [...jobIds] } }] : []),
    ],
  };
}

/**
 * Borra previews CSV vinculados (staged cifrado caducable), sanea resúmenes
 * y errores de importaciones ligadas al cliente y revoca exportaciones CSV de
 * clientes vigentes que puedan incluirle.
 */
async function scrubCustomerCsvArtifacts(
  tx: Prisma.TransactionClient,
  input: CustomerCsvFilterIdentity & { now: Date },
): Promise<{
  csvImportJobsDeleted: number;
  csvImportJobsSanitized: number;
  csvImportRowsSanitized: number;
  customerCsvExportTokensRevoked: number;
}> {
  const linkedWhere = csvImportJobLinkedWhere(
    input.customerId,
    input.userId,
  );
  const previewJobs = await tx.csvImportJob.findMany({
    where: { AND: [linkedWhere, { status: "preview" }] },
    select: { id: true },
  });
  let csvImportJobsDeleted = 0;
  if (previewJobs.length > 0) {
    const deleted = await tx.csvImportJob.deleteMany({
      where: { id: { in: previewJobs.map((job) => job.id) } },
    });
    csvImportJobsDeleted = deleted.count;
  }

  const remainingJobs = await tx.csvImportJob.findMany({
    where: linkedWhere,
    select: { id: true, filename: true, summary: true },
  });
  let csvImportJobsSanitized = 0;
  for (const job of remainingJobs) {
    if (
      job.filename !== "import.csv" ||
      csvImportSummaryHasResidualPii(job.summary)
    ) {
      await tx.csvImportJob.update({
        where: { id: job.id },
        data: {
          filename: "import.csv",
          summary: sanitizeCsvImportSummary(job.summary),
        },
      });
      csvImportJobsSanitized += 1;
    }
  }
  const jobIds = remainingJobs.map((job) => job.id);
  const rowsUpdate = await tx.csvImportRow.updateMany({
    where: {
      AND: [
        csvImportRowsLinkedWhere(input.customerId, jobIds),
        { errorMessage: { not: null } },
      ],
    },
    data: { errorMessage: null },
  });

  const tokenIds = await customerCsvExportTokenIdsToRevoke(tx, input);
  let customerCsvExportTokensRevoked = 0;
  if (tokenIds.length > 0) {
    const revoked = await tx.csvExportToken.updateMany({
      where: { id: { in: tokenIds }, revokedAt: null },
      data: { revokedAt: input.now },
    });
    customerCsvExportTokensRevoked = revoked.count;
  }
  return {
    csvImportJobsDeleted,
    csvImportJobsSanitized,
    csvImportRowsSanitized: rowsUpdate.count,
    customerCsvExportTokensRevoked,
  };
}

async function customerCsvArtifactsHaveResidualPii(
  tx: Prisma.TransactionClient,
  identity: CustomerCsvFilterIdentity,
): Promise<boolean> {
  const linkedWhere = csvImportJobLinkedWhere(
    identity.customerId,
    identity.userId,
  );
  const previewCount = await tx.csvImportJob.count({
    where: { AND: [linkedWhere, { status: "preview" }] },
  });
  if (previewCount > 0) return true;
  const jobs = await tx.csvImportJob.findMany({
    where: linkedWhere,
    select: { id: true, filename: true, summary: true },
  });
  if (
    jobs.some(
      (job) =>
        job.filename !== "import.csv" ||
        csvImportSummaryHasResidualPii(job.summary),
    )
  ) {
    return true;
  }
  const dirtyRows = await tx.csvImportRow.count({
    where: {
      AND: [
        csvImportRowsLinkedWhere(
          identity.customerId,
          jobs.map((job) => job.id),
        ),
        { errorMessage: { not: null } },
      ],
    },
  });
  if (dirtyRows > 0) return true;
  const tokenIds = await customerCsvExportTokenIdsToRevoke(tx, identity);
  return tokenIds.length > 0;
}

async function scrubIdempotencyRecordsForCustomer(
  tx: Prisma.TransactionClient,
  input: {
    customerId: string;
    userId: string | null;
    bookingIds: readonly string[];
    seriesIds: readonly string[];
  },
): Promise<Array<{ id: string; requestHash: string }>> {
  const patterns = [input.customerId, ...input.bookingIds, ...input.seriesIds]
    .filter(Boolean)
    .map((id) => `%${id}%`);
  const conditions: Prisma.Sql[] = [];
  if (input.userId) {
    conditions.push(Prisma.sql`"actorKey" = ${input.userId}`);
  }
  for (const pattern of patterns) {
    conditions.push(
      Prisma.sql`("resultJson" IS NOT NULL AND "resultJson"::text LIKE ${pattern})`,
    );
  }
  if (conditions.length === 0) return [];
  const rows = await tx.$queryRaw<Array<{ id: string; requestHash: string }>>(
    Prisma.sql`
      SELECT "id", "requestHash" FROM "IdempotencyRecord"
      WHERE ${Prisma.join(conditions, " OR ")}
    `,
  );
  return rows;
}

async function activePrivacyExportTokenIds(
  tx: Prisma.TransactionClient,
  input: { customerId: string; userId: string | null },
): Promise<string[]> {
  const rows = await tx.csvExportToken.findMany({
    where: {
      kind: "privacy_export",
      revokedAt: null,
      consumedAt: null,
    },
    select: { id: true, filters: true, actorUserId: true },
  });
  return rows
    .filter((row) => {
      if (input.userId && row.actorUserId === input.userId) return true;
      const filters =
        row.filters && typeof row.filters === "object" && !Array.isArray(row.filters)
          ? (row.filters as Record<string, unknown>)
          : {};
      return filters.customerId === input.customerId;
    })
    .map((row) => row.id);
}

async function scrubCustomerInTransaction(
  tx: Prisma.TransactionClient,
  input: { customerId: string; userId: string | null; now: Date },
): Promise<PrivacyScrubCounts> {
  const { customerId, userId, now } = input;

  const userBeforeScrub = userId
    ? await tx.user.findUnique({
        where: { id: userId },
        select: { id: true, role: true, email: true },
      })
    : null;

  // Se guardan tipo/primario/fecha antes de borrar los contactos: se recrean
  // con IDs aleatorios y valor redactado para no colisionar con una
  // restauración posterior de PII. CustomerContact es la única autoridad de
  // contacto; Customer no conserva columnas phone/email.
  const existingContacts = await tx.customerContact.findMany({
    where: { customerId },
    orderBy: [{ isPrimary: "desc" }, { createdAt: "asc" }],
    select: { type: true, value: true, isPrimary: true, createdAt: true },
  });
  const customerEmails = [
    ...(userBeforeScrub?.email ? [userBeforeScrub.email] : []),
    ...existingContacts
      .filter((contact) => contact.type === "email")
      .map((contact) => contact.value),
  ];
  const customerPhones = existingContacts
    .filter((contact) => contact.type === "phone")
    .map((contact) => contact.value);

  const customerData: Prisma.CustomerUpdateInput = {
    firstName: ANONYMIZED_CUSTOMER_FIRST_NAME,
    lastName: ANONYMIZED_CUSTOMER_LAST_NAME,
    internalNotes: null,
    active: false,
    onlineBookingBlocked: false,
    onlineBookingBlockedUntil: null,
    onlineBookingBlockReason: null,
    onlineBookingBlockedAt: null,
    onlineBookingBlockedById: null,
    locale: null,
    identityStatus: "unverified",
  };
  if (userId) {
    customerData.user = { disconnect: true };
  }
  await tx.customer.update({
    where: { id: customerId },
    data: customerData,
  });

  // Elimina los contactos y sus verificaciones; se recrean redactados
  // conservando tipo/primario.
  await tx.customerContactVerification.deleteMany({
    where: { contact: { customerId } },
  });
  await tx.customerContact.deleteMany({ where: { customerId } });
  for (const contact of existingContacts) {
    const id = randomUUID();
    await tx.customerContact.create({
      data: {
        id,
        customerId,
        type: contact.type,
        value: anonymizedContactValue(id),
        isPrimary: contact.isPrimary,
        verifiedAt: null,
        verificationSource: null,
        createdAt: contact.createdAt,
      },
    });
  }

  await tx.customerCustomFieldValue.updateMany({
    where: { customerId },
    data: { value: ANONYMIZED_TEXT },
  });
  await tx.customerConsent.updateMany({
    where: { customerId },
    data: { evidence: {} },
  });
  await tx.customerPreference.updateMany({
    where: { customerId },
    data: { locale: null },
  });
  await tx.customerBlockEvent.updateMany({
    where: { customerId },
    data: { reason: null },
  });

  const identityWhere: Prisma.CustomerIdentityVerificationWhereInput = {
    OR: [
      { customerId },
      ...(userId ? [{ userId }] : []),
    ],
  };
  await tx.customerIdentityVerification.updateMany({
    where: identityWhere,
    data: {
      evidence: null,
      codeHash: null,
      tokenHash: null,
      reviewNote: null,
    },
  });
  await tx.customerIdentityVerification.updateMany({
    where: {
      AND: [
        identityWhere,
        { status: { in: ["pending", "awaiting_review"] } },
      ],
    },
    data: { status: "cancelled", consumedAt: now },
  });

  await tx.customerAccountLink.deleteMany({
    where: {
      OR: [
        { customerId },
        ...(userId ? [{ userId }] : []),
      ],
    },
  });

  await tx.customerMerge.updateMany({
    where: {
      OR: [
        { sourceCustomerId: customerId },
        { targetCustomerId: customerId },
        ...(userId ? [{ absorbedUserId: userId }] : []),
      ],
    },
    data: {
      reason: ANONYMIZED_TEXT,
      summary: {},
      absorbedUserId: null,
    },
  });

  const bookings = await tx.booking.findMany({
    where: { customerId },
    select: { id: true },
  });
  const bookingIds = bookings.map((row) => row.id);
  const seriesRows = await tx.series.findMany({
    where: { customerId },
    select: { id: true },
  });
  const seriesIds = seriesRows.map((row) => row.id);

  await tx.booking.updateMany({
    where: { customerId },
    data: {
      customerNotes: null,
      internalNotes: null,
      cancellationReason: null,
      guestVerificationRequired: false,
      guestEmailVerifiedAt: null,
      guestVerificationExpiresAt: null,
      idempotencyKey: null,
    },
  });
  if (bookingIds.length > 0) {
    await tx.bookingItem.updateMany({
      where: { bookingId: { in: bookingIds } },
      data: { cancellationReason: null, interruptionReason: null },
    });
    await tx.staffAllocation.updateMany({
      where: { bookingId: { in: bookingIds } },
      data: { releaseReason: null },
    });
    await tx.bookingGap.updateMany({
      where: { bookingId: { in: bookingIds } },
      data: { reason: null },
    });
    await tx.bookingEvent.updateMany({
      where: { bookingId: { in: bookingIds } },
      data: { reason: null },
    });
    await tx.bookingBeneficiary.updateMany({
      where: { bookingId: { in: bookingIds } },
      data: {
        firstName: ANONYMIZED_BENEFICIARY_FIRST_NAME,
        lastName: ANONYMIZED_CUSTOMER_LAST_NAME,
        email: null,
        phone: null,
        verifiedAt: null,
        accessTokenHash: null,
        accessExpiresAt: null,
      },
    });
    await tx.guestVerification.deleteMany({
      where: { bookingId: { in: bookingIds } },
    });
    await tx.bookingAccessToken.updateMany({
      where: { bookingId: { in: bookingIds }, revokedAt: null },
      data: { revokedAt: now },
    });
    await tx.notificationMessage.updateMany({
      where: { bookingId: { in: bookingIds } },
      data: {
        recipient: ANONYMIZED_TEXT,
        subject: ANONYMIZED_TEXT,
        text: ANONYMIZED_TEXT,
        html: null,
        lastError: null,
      },
    });
  }

  await tx.series.updateMany({
    where: { customerId },
    data: {
      name: null,
      customerNotes: null,
      internalNotes: null,
    },
  });

  const enrollments = await tx.groupSessionEnrollment.findMany({
    where: { customerId },
    select: { id: true },
  });
  const enrollmentIds = enrollments.map((row) => row.id);
  if (enrollmentIds.length > 0) {
    await tx.groupSessionEnrollment.updateMany({
      where: { id: { in: enrollmentIds } },
      data: { notes: null, accessTokenHash: null, accessTokenExpiresAt: null },
    });
    await tx.groupSessionSeat.updateMany({
      where: { enrollmentId: { in: enrollmentIds } },
      data: { participantName: null },
    });
  }

  await tx.waitlistOfferEmail.deleteMany({
    where: { entry: { customerId } },
  });
  await tx.waitlistAccessToken.deleteMany({
    where: { entry: { customerId } },
  });
  await tx.waitlistEntry.updateMany({
    where: { customerId },
    data: {
      guestName: null,
      guestPhone: null,
      guestEmail: null,
      notes: null,
      accessTokenHash: null,
      accessTokenExpiresAt: null,
    },
  });
  await tx.hold.updateMany({
    where: { customerId },
    data: { reason: null },
  });

  await tx.internalNotification.updateMany({
    where: {
      OR: [
        { customerId },
        ...(userId ? [{ userId }] : []),
      ],
    },
    data: {
      title: ANONYMIZED_TEXT,
      body: ANONYMIZED_TEXT,
      metadata: {},
    },
  });

  const idempotencyRows = await scrubIdempotencyRecordsForCustomer(tx, {
    customerId,
    userId,
    bookingIds,
    seriesIds,
  });
  if (idempotencyRows.length > 0) {
    await tx.idempotencyRecord.updateMany({
      where: { id: { in: idempotencyRows.map((row) => row.id) } },
      data: {
        requestHash: ANONYMIZED_TEXT,
        resultJson: { redacted: true },
      },
    });
  }

  const exportTokenIds = await activePrivacyExportTokenIds(tx, {
    customerId,
    userId,
  });
  let privacyExportTokensRevoked = 0;
  if (exportTokenIds.length > 0) {
    const revoked = await tx.csvExportToken.updateMany({
      where: { id: { in: exportTokenIds }, revokedAt: null },
      data: { revokedAt: now },
    });
    privacyExportTokensRevoked = revoked.count;
  }

  const csvScrub = await scrubCustomerCsvArtifacts(tx, {
    customerId,
    userId,
    emails: customerEmails,
    phones: customerPhones,
    now,
  });

  if (userId && userBeforeScrub && userBeforeScrub.role === "customer") {
    const user = userBeforeScrub;
    await tx.user.update({
      where: { id: user.id },
      data: {
        name: ANONYMIZED_ACCOUNT_NAME,
        email: anonymizedUserEmail(user.id),
        emailVerified: false,
        image: null,
        locale: null,
        twoFactorEnabled: false,
      },
    });
    await tx.session.deleteMany({ where: { userId: user.id } });
    await tx.account.deleteMany({ where: { userId: user.id } });
    await tx.twoFactor.deleteMany({ where: { userId: user.id } });
    await tx.passkey.deleteMany({ where: { userId: user.id } });
    await tx.recoveryCode.deleteMany({ where: { userId: user.id } });
    const verificationWhere: Prisma.VerificationWhereInput[] = [
      { value: user.id },
    ];
    if (user.email) {
      const email = user.email.trim();
      verificationWhere.push(
        { identifier: email },
        { value: email },
        { identifier: email.toLowerCase() },
        { value: email.toLowerCase() },
      );
    }
    await tx.verification.deleteMany({
      where: { OR: verificationWhere },
    });
  }

  const counts = emptyScrubCounts();
  counts.privacyExportTokensRevoked = privacyExportTokensRevoked;
  counts.csvImportJobsDeleted = csvScrub.csvImportJobsDeleted;
  counts.csvImportJobsSanitized = csvScrub.csvImportJobsSanitized;
  counts.csvImportRowsSanitized = csvScrub.csvImportRowsSanitized;
  counts.customerCsvExportTokensRevoked =
    csvScrub.customerCsvExportTokensRevoked;
  counts.tokensRevoked = privacyExportTokensRevoked + csvScrub.customerCsvExportTokensRevoked;
  return counts;
}

async function customerHasResidualPii(
  tx: Prisma.TransactionClient,
  customerId: string,
  userId: string | null,
): Promise<boolean> {
  const customer = await tx.customer.findUnique({
    where: { id: customerId },
    select: {
      firstName: true,
      lastName: true,
      internalNotes: true,
      active: true,
      onlineBookingBlocked: true,
      onlineBookingBlockedUntil: true,
      onlineBookingBlockReason: true,
      onlineBookingBlockedAt: true,
      onlineBookingBlockedById: true,
      locale: true,
      userId: true,
      identityStatus: true,
    },
  });
  if (!customer) return false;
  if (
    customer.firstName !== ANONYMIZED_CUSTOMER_FIRST_NAME ||
    customer.lastName !== ANONYMIZED_CUSTOMER_LAST_NAME ||
    customer.internalNotes !== null ||
    customer.active !== false ||
    customer.onlineBookingBlocked !== false ||
    customer.onlineBookingBlockedUntil !== null ||
    customer.onlineBookingBlockReason !== null ||
    customer.onlineBookingBlockedAt !== null ||
    customer.onlineBookingBlockedById !== null ||
    customer.locale !== null ||
    customer.userId !== null ||
    customer.identityStatus !== "unverified"
  ) {
    return true;
  }

  const contacts = await tx.customerContact.findMany({
    where: { customerId },
    select: { id: true, type: true, value: true, verifiedAt: true, verificationSource: true },
  });
  const residualCsvIdentity: CustomerCsvFilterIdentity = {
    customerId,
    userId,
    emails: contacts
      .filter((contact) => contact.type === "email")
      .map((contact) => contact.value),
    phones: contacts
      .filter((contact) => contact.type === "phone")
      .map((contact) => contact.value),
  };
  if (
    contacts.some(
      (contact) =>
        contact.verifiedAt !== null ||
        contact.verificationSource !== null ||
        contact.value !== anonymizedContactValue(contact.id),
    )
  ) {
    return true;
  }
  if (
    contacts.length > 0 &&
    (await tx.customerContactVerification.count({
      where: { contactId: { in: contacts.map((contact) => contact.id) } },
    })) > 0
  ) {
    return true;
  }

  const customValues = await tx.customerCustomFieldValue.findMany({
    where: { customerId },
    select: { value: true },
  });
  if (
    customValues.some(
      (row) => JSON.stringify(row.value) !== JSON.stringify(ANONYMIZED_TEXT),
    )
  ) {
    return true;
  }
  const consents = await tx.customerConsent.findMany({
    where: { customerId },
    select: { evidence: true },
  });
  if (
    consents.some((row) => {
      const evidence = row.evidence;
      return (
        evidence !== null &&
        typeof evidence === "object" &&
        !Array.isArray(evidence) &&
        Object.keys(evidence as Record<string, unknown>).length > 0
      );
    })
  ) {
    return true;
  }
  if (
    (await tx.customerPreference.count({
      where: { customerId, locale: { not: null } },
    })) > 0
  ) {
    return true;
  }
  if (
    (await tx.customerBlockEvent.count({
      where: { customerId, reason: { not: null } },
    })) > 0
  ) {
    return true;
  }
  if (
    (await tx.customerIdentityVerification.count({
      where: {
        OR: [{ customerId }, ...(userId ? [{ userId }] : [])],
        AND: [
          {
            OR: [
              { evidence: { not: null } },
              { codeHash: { not: null } },
              { tokenHash: { not: null } },
              { reviewNote: { not: null } },
              { status: { in: ["pending", "awaiting_review"] } },
            ],
          },
        ],
      },
    })) > 0
  ) {
    return true;
  }
  if (
    (await tx.customerAccountLink.count({
      where: {
        OR: [{ customerId }, ...(userId ? [{ userId }] : [])],
      },
    })) > 0
  ) {
    return true;
  }
  const merges = await tx.customerMerge.findMany({
    where: {
      OR: [
        { sourceCustomerId: customerId },
        { targetCustomerId: customerId },
        ...(userId ? [{ absorbedUserId: userId }] : []),
      ],
    },
    select: { reason: true, summary: true, absorbedUserId: true },
  });
  if (
    merges.some(
      (row) =>
        row.reason !== ANONYMIZED_TEXT ||
        row.absorbedUserId !== null ||
        (row.summary !== null &&
          typeof row.summary === "object" &&
          !Array.isArray(row.summary) &&
          Object.keys(row.summary as Record<string, unknown>).length > 0),
    )
  ) {
    return true;
  }

  const booking = await tx.booking.findFirst({
    where: {
      customerId,
      OR: [
        { customerNotes: { not: null } },
        { internalNotes: { not: null } },
        { cancellationReason: { not: null } },
        { guestVerificationRequired: true },
        { guestEmailVerifiedAt: { not: null } },
        { guestVerificationExpiresAt: { not: null } },
        { idempotencyKey: { not: null } },
      ],
    },
    select: { id: true },
  });
  if (booking) return true;
  if (
    (await tx.bookingItem.count({
      where: {
        booking: { customerId },
        OR: [
          { cancellationReason: { not: null } },
          { interruptionReason: { not: null } },
        ],
      },
    })) > 0
  ) {
    return true;
  }
  if (
    (await tx.staffAllocation.count({
      where: { booking: { customerId }, releaseReason: { not: null } },
    })) > 0 ||
    (await tx.bookingGap.count({
      where: { booking: { customerId }, reason: { not: null } },
    })) > 0
  ) {
    return true;
  }
  if (
    (await tx.bookingEvent.count({
      where: { booking: { customerId }, reason: { not: null } },
    })) > 0
  ) {
    return true;
  }
  const beneficiaries = await tx.bookingBeneficiary.findMany({
    where: { booking: { customerId } },
    select: {
      firstName: true,
      lastName: true,
      email: true,
      phone: true,
      verifiedAt: true,
      accessTokenHash: true,
      accessExpiresAt: true,
    },
  });
  if (
    beneficiaries.some(
      (row) =>
        row.firstName !== ANONYMIZED_BENEFICIARY_FIRST_NAME ||
        row.lastName !== ANONYMIZED_CUSTOMER_LAST_NAME ||
        row.email !== null ||
        row.phone !== null ||
        row.verifiedAt !== null ||
        row.accessTokenHash !== null ||
        row.accessExpiresAt !== null,
    )
  ) {
    return true;
  }
  if (
    (await tx.notificationMessage.count({
      where: {
        booking: { customerId },
        OR: [
          { recipient: { not: ANONYMIZED_TEXT } },
          { subject: { not: ANONYMIZED_TEXT } },
          { text: { not: ANONYMIZED_TEXT } },
          { html: { not: null } },
          { lastError: { not: null } },
        ],
      },
    })) > 0
  ) {
    return true;
  }
  if (
    (await tx.guestVerification.count({
      where: { booking: { customerId } },
    })) > 0
  ) {
    return true;
  }
  if (
    (await tx.bookingAccessToken.count({
      where: { booking: { customerId }, revokedAt: null },
    })) > 0
  ) {
    return true;
  }
  if (
    (await tx.series.count({
      where: {
        customerId,
        OR: [
          { name: { not: null } },
          { customerNotes: { not: null } },
          { internalNotes: { not: null } },
        ],
      },
    })) > 0
  ) {
    return true;
  }
  if (
    (await tx.groupSessionEnrollment.count({
      where: { customerId, notes: { not: null } },
    })) > 0
  ) {
    return true;
  }
  if (
    (await tx.groupSessionSeat.count({
      where: { enrollment: { customerId }, participantName: { not: null } },
    })) > 0
  ) {
    return true;
  }
  if (
    (await tx.waitlistEntry.count({
      where: {
        customerId,
        OR: [
          { guestName: { not: null } },
          { guestPhone: { not: null } },
          { guestEmail: { not: null } },
          { notes: { not: null } },
        ],
      },
    })) > 0
  ) {
    return true;
  }
  if (
    (await tx.waitlistOfferEmail.count({
      where: { entry: { customerId } },
    })) > 0
  ) {
    return true;
  }
  if (
    (await tx.waitlistAccessToken.count({
      where: { entry: { customerId } },
    })) > 0
  ) {
    return true;
  }
  if (
    (await tx.hold.count({ where: { customerId, reason: { not: null } } })) > 0
  ) {
    return true;
  }

  const internalNotifications = await tx.internalNotification.findMany({
    where: {
      OR: [
        { customerId },
        ...(userId ? [{ userId }] : []),
      ],
    },
    select: { title: true, body: true, metadata: true },
  });
  if (
    internalNotifications.some(
      (row) =>
        row.title !== ANONYMIZED_TEXT ||
        row.body !== ANONYMIZED_TEXT ||
        (row.metadata !== null &&
          typeof row.metadata === "object" &&
          !Array.isArray(row.metadata) &&
          Object.keys(row.metadata as Record<string, unknown>).length > 0),
    )
  ) {
    return true;
  }

  const bookings = await tx.booking.findMany({
    where: { customerId },
    select: { id: true },
  });
  const series = await tx.series.findMany({
    where: { customerId },
    select: { id: true },
  });
  const idempotencyRows = await scrubIdempotencyRecordsForCustomer(tx, {
    customerId,
    userId,
    bookingIds: bookings.map((row) => row.id),
    seriesIds: series.map((row) => row.id),
  });
  if (idempotencyRows.some((row) => row.requestHash !== ANONYMIZED_TEXT)) {
    return true;
  }
  if (
    (await activePrivacyExportTokenIds(tx, { customerId, userId })).length > 0
  ) {
    return true;
  }
  if (
    await customerCsvArtifactsHaveResidualPii(tx, residualCsvIdentity)
  ) {
    return true;
  }

  if (userId) {
    const user = await tx.user.findUnique({
      where: { id: userId },
      select: {
        name: true,
        email: true,
        emailVerified: true,
        image: true,
        locale: true,
        twoFactorEnabled: true,
      },
    });
    if (
      user &&
      (user.name !== ANONYMIZED_ACCOUNT_NAME ||
        user.email !== anonymizedUserEmail(userId) ||
        user.emailVerified !== false ||
        user.image !== null ||
        user.locale !== null ||
        user.twoFactorEnabled !== false)
    ) {
      return true;
    }
    if (
      (await tx.session.count({ where: { userId } })) > 0 ||
      (await tx.account.count({ where: { userId } })) > 0 ||
      (await tx.twoFactor.count({ where: { userId } })) > 0 ||
      (await tx.passkey.count({ where: { userId } })) > 0 ||
      (await tx.recoveryCode.count({ where: { userId } })) > 0
    ) {
      return true;
    }
    if ((await tx.verification.count({ where: { value: userId } })) > 0) {
      return true;
    }
  }
  return false;
}

async function rectifyCustomerDataInTransaction(
  tx: Prisma.TransactionClient,
  input: {
    customerId: string;
    actor: AuditActorInput;
    changes: PrivacyRectificationChanges;
    reason: string;
    requestId?: string | null;
    now: Date;
  },
): Promise<{ customerId: string; changedFields: string[] }> {
  const normalized = normalizePrivacyRectification(input.changes);
  await tx.$queryRaw`
    SELECT "id" FROM "Customer" WHERE "id" = ${input.customerId} FOR UPDATE
  `;
  const customer = await tx.customer.findUnique({
    where: { id: input.customerId },
    select: {
      id: true,
      firstName: true,
      lastName: true,
      locale: true,
      contacts: {
        where: { isPrimary: true },
        select: { type: true, value: true, isPrimary: true },
      },
    },
  });
  if (!customer) {
    throw new PrivacyError("Cliente no encontrado.", "not_found");
  }
  const anonymized = await tx.anonymizationRecord.findFirst({
    where: { customerId: customer.id },
    select: { id: true },
  });
  if (anonymized) {
    throw new PrivacyError(
      "El cliente está anonimizado y no admite rectificación.",
      "anonymized",
    );
  }

  const before = {
    firstName: customer.firstName,
    lastName: customer.lastName,
    phone: getPrimaryCustomerPhone(customer.contacts),
    email: getPrimaryCustomerEmail(customer.contacts),
    locale: customer.locale ?? null,
  };
  const after: typeof before = {
    firstName: normalized.firstName ?? before.firstName,
    lastName: normalized.lastName ?? before.lastName,
    phone: normalized.phone !== undefined ? normalized.phone : before.phone,
    email: normalized.email !== undefined ? normalized.email : before.email,
    locale: normalized.locale !== undefined ? normalized.locale : before.locale,
  };
  const changedFields = computeChangedFields(before, after);
  if (changedFields.length === 0) {
    throw new PrivacyError("No hay cambios que aplicar.");
  }
  const data: Prisma.CustomerUncheckedUpdateInput = {};
  if (changedFields.includes("firstName")) {
    data.firstName = normalized.firstName!;
  }
  if (changedFields.includes("lastName")) {
    data.lastName = normalized.lastName!;
  }
  if (changedFields.includes("locale")) data.locale = normalized.locale ?? null;
  await tx.customer.update({ where: { id: customer.id }, data });

  if (changedFields.includes("phone")) {
    await syncPrimaryContacts(tx, customer.id, {
      phone: normalized.phone ?? null,
    });
    if (before.phone && normalized.phone && normalized.phone !== before.phone) {
      await tx.customerContact.deleteMany({
        where: {
          customerId: customer.id,
          type: "phone",
          value: before.phone,
        },
      });
    }
  }
  if (changedFields.includes("email")) {
    await syncPrimaryContacts(tx, customer.id, {
      email: normalized.email ?? null,
    });
    const oldEmail = before.email;
    if (
      oldEmail &&
      oldEmail.trim().toLowerCase() !== (normalized.email ?? "")
    ) {
      await tx.customerContact.deleteMany({
        where: {
          customerId: customer.id,
          type: "email",
          value: {
            in: [...new Set([oldEmail, oldEmail.trim().toLowerCase()])],
          },
        },
      });
    }
  }

  await writeAuditEvent(tx, {
    eventType: AUDIT_EVENT_TYPES.privacyRectified,
    entityType: "Customer",
    entityId: customer.id,
    actor: input.actor,
    reason: "Rectificación de datos del cliente",
    oldValues: {
      hasPhone: Boolean(before.phone),
      hasEmail: Boolean(before.email),
      locale: before.locale,
      changedFields,
    },
    newValues: {
      customerId: customer.id,
      changedFields,
      hasPhone: Boolean(after.phone),
      hasEmail: Boolean(after.email),
      locale: after.locale,
      requestId: input.requestId ?? null,
      method: "rectification",
    },
    customerVisible: false,
    createdAt: input.now,
  });
  return { customerId: customer.id, changedFields };
}

export async function rectifyCustomerData(input: {
  customerId: string;
  actorUserId: string;
  changes: PrivacyRectificationChanges;
  reason: string;
  requestId?: string | null;
  now?: Date;
}): Promise<{ customerId: string; changedFields: string[] }> {
  const reason = normalizeRequiredText(
    input.reason,
    "el motivo de la rectificación",
    1000,
  );
  // Valida los campos antes de abrir la transacción.
  normalizePrivacyRectification(input.changes);
  const now = input.now ?? new Date();
  return prisma.$transaction(async (tx) => {
    const authorization = await requireUserPermission(
      tx,
      input.actorUserId,
      "privacy.execute",
    );
    const actor = actorFromAuthorization(authorization);
    return rectifyCustomerDataInTransaction(tx, {
      customerId: input.customerId,
      actor,
      changes: input.changes,
      reason,
      requestId: input.requestId ?? null,
      now,
    });
  });
}

function storedAnonymizedUserId(scope: Prisma.JsonValue | null | undefined): string | null {
  if (!scope || typeof scope !== "object" || Array.isArray(scope)) return null;
  const value = (scope as Record<string, unknown>).userId;
  return typeof value === "string" && value.length > 0 ? value : null;
}

async function anonymizeCustomerInTransaction(
  tx: Prisma.TransactionClient,
  input: {
    customerId: string;
    actor: AuditActorInput;
    actorUserId: string | null;
    requestId?: string | null;
    now: Date;
  },
): Promise<{
  recordId: string;
  customerId: string;
  fields: string[];
  alreadyAnonymized: boolean;
  reapplied: boolean;
  counts: PrivacyScrubCounts;
}> {
  const { customerId, now } = input;
  await tx.$queryRaw`
    SELECT "id" FROM "Customer" WHERE "id" = ${customerId} FOR UPDATE
  `;
  const customer = await tx.customer.findUnique({
    where: { id: customerId },
    select: { id: true, userId: true },
  });
  if (!customer) {
    throw new PrivacyError("Cliente no encontrado.", "not_found");
  }
  if (input.requestId) {
    const request = await tx.privacyRequest.findUnique({
      where: { id: input.requestId },
      select: { legalHold: true, customerId: true },
    });
    if (!request) {
      throw new PrivacyError(
        "Solicitud de privacidad no encontrada.",
        "not_found",
      );
    }
    if (request.customerId && request.customerId !== customer.id) {
      throw new PrivacyError(
        "La solicitud no pertenece al cliente indicado.",
        "forbidden",
      );
    }
    if (request.legalHold) {
      throw new PrivacyError(
        "La solicitud tiene retención legal y bloquea la anonimización.",
        "legal_hold",
      );
    }
  }
  const activeHold = await tx.privacyRequest.findFirst({
    where: {
      customerId: customer.id,
      legalHold: true,
      status: { notIn: ["rejected", "cancelled"] },
    },
    select: { id: true },
  });
  if (activeHold) {
    throw new PrivacyError(
      "Existe una retención legal activa para este cliente.",
      "legal_hold",
    );
  }

  const existing = await tx.anonymizationRecord.findFirst({
    where: { customerId: customer.id },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true, fields: true, scope: true },
  });
  const anonymizedUserId =
    customer.userId ?? storedAnonymizedUserId(existing?.scope ?? null);
  const residual = await customerHasResidualPii(tx, customer.id, anonymizedUserId);
  if (existing && !residual) {
    return {
      recordId: existing.id,
      customerId: customer.id,
      fields: Array.isArray(existing.fields)
        ? (existing.fields as string[])
        : [...ANONYMIZATION_FIELDS],
      alreadyAnonymized: true,
      reapplied: false,
      counts: emptyScrubCounts(),
    };
  }

  const scrubCounts = await scrubCustomerInTransaction(tx, {
    customerId: customer.id,
    userId: anonymizedUserId,
    now,
  });

  let recordId: string;
  if (existing) {
    recordId = existing.id;
    await tx.anonymizationRecord.update({
      where: { id: existing.id },
      data: {
        reappliedAt: now,
        scope: {
          tables: [...ANONYMIZATION_TABLES],
          version: 2,
          userId: anonymizedUserId,
        },
      },
    });
  } else {
    const created = await tx.anonymizationRecord.create({
      data: {
        customerId: customer.id,
        requestId: input.requestId ?? null,
        actorUserId: input.actorUserId ?? null,
        scope: {
          tables: [...ANONYMIZATION_TABLES],
          version: 2,
          userId: anonymizedUserId,
        },
        fields: [...ANONYMIZATION_FIELDS],
        createdAt: now,
      },
      select: { id: true },
    });
    recordId = created.id;
  }

  await writeAuditEvent(tx, {
    eventType: AUDIT_EVENT_TYPES.privacyAnonymized,
    entityType: "Customer",
    entityId: customer.id,
    actor: input.actor,
    reason: "Anonimización de cliente",
    newValues: {
      customerId: customer.id,
      requestId: input.requestId ?? null,
      anonymizedFields: [...ANONYMIZATION_TABLES],
      scope: "customer",
      method: "anonymize",
      counts: scrubAuditCountEntries(scrubCounts),
      tokensRevoked: scrubCounts.tokensRevoked,
      rowsProcessed: scrubCounts.csvImportRowsSanitized,
    },
    customerVisible: false,
    createdAt: now,
  });

  return {
    recordId,
    customerId: customer.id,
    fields: [...ANONYMIZATION_FIELDS],
    alreadyAnonymized: Boolean(existing),
    reapplied: Boolean(existing),
    counts: scrubCounts,
  };
}

export async function anonymizeCustomer(input: {
  customerId: string;
  actorUserId?: string | null;
  reason: string;
  requestId?: string | null;
  now?: Date;
}): Promise<{
  recordId: string;
  customerId: string;
  fields: string[];
  alreadyAnonymized: boolean;
  reapplied: boolean;
  counts: PrivacyScrubCounts;
}> {
  normalizeRequiredText(input.reason, "el motivo de la anonimización", 1000);
  const now = input.now ?? new Date();
  return prisma.$transaction(async (tx) => {
    let actor: AuditActorInput;
    if (input.actorUserId) {
      const authorization = await requireUserPermission(
        tx,
        input.actorUserId,
        "privacy.execute",
      );
      actor = actorFromAuthorization(authorization);
    } else {
      actor = systemAuditActor("system");
    }
    return anonymizeCustomerInTransaction(tx, {
      customerId: input.customerId,
      actor,
      actorUserId: input.actorUserId ?? null,
      requestId: input.requestId ?? null,
      now,
    });
  });
}

export async function reapplyPrivacyAnonymizations(input: {
  now?: Date;
} = {}): Promise<{
  checked: number;
  reapplied: number;
  recordIds: string[];
  counts: PrivacyScrubCounts;
}> {
  const now = input.now ?? new Date();
  const records = await prisma.anonymizationRecord.findMany({
    where: { customerId: { not: null } },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    select: { id: true, customerId: true, requestId: true, scope: true },
  });
  let checked = 0;
  let reapplied = 0;
  const recordIds: string[] = [];
  const totalCounts = emptyScrubCounts();
  for (const record of records) {
    if (!record.customerId) continue;
    checked += 1;
    const changed = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`
        SELECT "id" FROM "Customer" WHERE "id" = ${record.customerId} FOR UPDATE
      `;
      const customer = await tx.customer.findUnique({
        where: { id: record.customerId! },
        select: { id: true, userId: true },
      });
      if (!customer) return null;
      const anonymizedUserId =
        customer.userId ?? storedAnonymizedUserId(record.scope);
      const residual = await customerHasResidualPii(
        tx,
        customer.id,
        anonymizedUserId,
      );
      if (!residual) return null;
      const scrubCounts = await scrubCustomerInTransaction(tx, {
        customerId: customer.id,
        userId: anonymizedUserId,
        now,
      });
      await tx.anonymizationRecord.update({
        where: { id: record.id },
        data: { reappliedAt: now },
      });
      await writeAuditEvent(tx, {
        eventType: AUDIT_EVENT_TYPES.privacyAnonymized,
        entityType: "Customer",
        entityId: customer.id,
        actor: systemAuditActor("system"),
        reason: "Reaplicación de anonimización tras restauración",
        newValues: {
          customerId: customer.id,
          requestId: record.requestId ?? null,
          anonymizedFields: [...ANONYMIZATION_TABLES],
          scope: "reapply",
          method: "reapply",
          counts: scrubAuditCountEntries(scrubCounts),
          tokensRevoked: scrubCounts.tokensRevoked,
          rowsProcessed: scrubCounts.csvImportRowsSanitized,
        },
        customerVisible: false,
        createdAt: now,
      });
      return scrubCounts;
    });
    if (changed) {
      reapplied += 1;
      recordIds.push(record.id);
      addScrubCounts(totalCounts, changed);
    }
  }
  return { checked, reapplied, recordIds, counts: totalCounts };
}

// ---------------------------------------------------------------------------
// 2) Exportación de datos del cliente (self-service verificada y administrativa)
// ---------------------------------------------------------------------------

export interface PrivacyExportGrant {
  token: string;
  tokenId: string;
  expiresAt: Date;
  customerId: string;
}

async function writePrivacyExportAudit(
  db: DbClient,
  input: {
    actor: AuditActorInput;
    customerId: string;
    tokenId: string;
    expiresAt: Date;
    requestId?: string | null;
    now: Date;
  },
): Promise<void> {
  await writeAuditEvent(db, {
    eventType: AUDIT_EVENT_TYPES.privacyExported,
    entityType: "Customer",
    entityId: input.customerId,
    actor: input.actor,
    reason: "Exportación de datos del cliente",
    newValues: {
      customerId: input.customerId,
      exportTokenId: input.tokenId,
      expiresAt: input.expiresAt,
      requestId: input.requestId ?? null,
      scope: "privacy_export",
    },
    customerVisible: false,
    createdAt: input.now,
  });
}

export async function exportCustomerData(input: {
  customerId: string;
  actorUserId: string;
  requestId?: string | null;
  ttlMinutes?: number | null;
  now?: Date;
}): Promise<PrivacyExportGrant> {
  const now = input.now ?? new Date();
  return prisma.$transaction(async (tx) => {
    const authorization = await requireUserPermission(
      tx,
      input.actorUserId,
      "privacy.execute",
    );
    const customer = await tx.customer.findUnique({
      where: { id: input.customerId },
      select: { id: true },
    });
    if (!customer) {
      throw new PrivacyError("Cliente no encontrado.", "not_found");
    }
    const actor = actorFromAuthorization(authorization);
    const issued = await issuePrivacyExportToken(tx, {
      customerId: customer.id,
      actorUserId: authorization.userId,
      requestId: input.requestId ?? null,
      ttlMinutes: input.ttlMinutes ?? null,
      now,
      mode: "admin",
    });
    await writePrivacyExportAudit(tx, {
      actor,
      customerId: customer.id,
      tokenId: issued.tokenId,
      expiresAt: issued.expiresAt,
      requestId: input.requestId ?? null,
      now,
    });
    return {
      token: issued.token,
      tokenId: issued.tokenId,
      expiresAt: issued.expiresAt,
      customerId: customer.id,
    };
  });
}

export async function exportOwnCustomerData(input: {
  userId: string;
  customerId?: string | null;
  ttlMinutes?: number | null;
  now?: Date;
}): Promise<PrivacyExportGrant> {
  const now = input.now ?? new Date();
  return prisma.$transaction(async (tx) => {
    const user = await tx.user.findUnique({
      where: { id: input.userId },
      select: { id: true, role: true, emailVerified: true },
    });
    if (!user || user.role !== "customer" || !user.emailVerified) {
      throw new PrivacyError(
        "La cuenta debe ser un cliente verificado para exportar sus datos.",
        "forbidden",
      );
    }
    const customer = await tx.customer.findUnique({
      where: { userId: user.id },
      select: { id: true, mergedIntoId: true },
    });
    if (!customer || customer.mergedIntoId) {
      throw new PrivacyError(
        "No hay una ficha de cliente activa vinculada a esta cuenta.",
        "forbidden",
      );
    }
    if (input.customerId && input.customerId !== customer.id) {
      throw new PrivacyError(
        "No puedes exportar datos de otro cliente.",
        "forbidden",
      );
    }
    const actor = customerAuditActor(user.id, "web");
    const issued = await issuePrivacyExportToken(tx, {
      customerId: customer.id,
      actorUserId: user.id,
      requestId: null,
      ttlMinutes: input.ttlMinutes ?? null,
      now,
      mode: "self_service",
    });
    await writePrivacyExportAudit(tx, {
      actor,
      customerId: customer.id,
      tokenId: issued.tokenId,
      expiresAt: issued.expiresAt,
      requestId: null,
      now,
    });
    return {
      token: issued.token,
      tokenId: issued.tokenId,
      expiresAt: issued.expiresAt,
      customerId: customer.id,
    };
  });
}

// ---------------------------------------------------------------------------
// 3) Ejecución de PrivacyRequest
// ---------------------------------------------------------------------------

export interface ExecutePrivacyRequestInput {
  requestId: string;
  actorUserId: string;
  now?: Date;
  ttlMinutes?: number | null;
  rectification?: PrivacyRectificationChanges;
}

export interface ExecutePrivacyRequestResult {
  request: PrivacyRequest;
  export?: PrivacyExportGrant;
  anonymization?: Awaited<ReturnType<typeof anonymizeCustomerInTransaction>>;
  rectification?: Awaited<ReturnType<typeof rectifyCustomerDataInTransaction>>;
}

export async function executePrivacyRequest(
  input: ExecutePrivacyRequestInput,
): Promise<ExecutePrivacyRequestResult> {
  const now = input.now ?? new Date();
  return prisma.$transaction(async (tx) => {
    const authorization = await requireUserPermission(
      tx,
      input.actorUserId,
      "privacy.execute",
    );
    const actor = actorFromAuthorization(authorization);
    const request = await lockPrivacyRequest(tx, input.requestId);
    if (request.legalHold) {
      throw new PrivacyError(
        "La solicitud tiene retención legal y no puede ejecutarse.",
        "legal_hold",
      );
    }
    assertPrivacyRequestTransition(request.status, "executing");
    if (!request.customerId) {
      throw new PrivacyError(
        "La solicitud no tiene un cliente asociado.",
        "invalid",
      );
    }
    await tx.privacyRequest.update({
      where: { id: request.id },
      data: { status: "executing" },
    });
    await recordPrivacyTransition(tx, {
      request,
      fromStatus: request.status,
      toStatus: "executing",
      actor,
      actorUserId: authorization.userId,
      eventType: "executing",
      auditEventType: AUDIT_EVENT_TYPES.privacyRequestExecuted,
      auditReason: "Ejecución de solicitud de privacidad iniciada",
      now,
    });

    let exportGrant: PrivacyExportGrant | undefined;
    let anonymization:
      | Awaited<ReturnType<typeof anonymizeCustomerInTransaction>>
      | undefined;
    let rectification:
      | Awaited<ReturnType<typeof rectifyCustomerDataInTransaction>>
      | undefined;

    if (
      request.type === "export" ||
      request.type === "access" ||
      request.type === "portability"
    ) {
      const customer = await tx.customer.findUnique({
        where: { id: request.customerId },
        select: { id: true },
      });
      if (!customer) {
        throw new PrivacyError("Cliente no encontrado.", "not_found");
      }
      const issued = await issuePrivacyExportToken(tx, {
        customerId: customer.id,
        actorUserId: authorization.userId,
        requestId: request.id,
        ttlMinutes: input.ttlMinutes ?? null,
        now,
        mode: "privacy_request",
      });
      await writePrivacyExportAudit(tx, {
        actor,
        customerId: customer.id,
        tokenId: issued.tokenId,
        expiresAt: issued.expiresAt,
        requestId: request.id,
        now,
      });
      exportGrant = {
        token: issued.token,
        tokenId: issued.tokenId,
        expiresAt: issued.expiresAt,
        customerId: customer.id,
      };
    } else if (request.type === "anonymization" || request.type === "erasure") {
      anonymization = await anonymizeCustomerInTransaction(tx, {
        customerId: request.customerId,
        actor,
        actorUserId: authorization.userId,
        requestId: request.id,
        now,
      });
    } else if (request.type === "rectification") {
      const changes =
        input.rectification ?? readRectificationFromMetadata(request.metadata);
      if (!changes) {
        throw new PrivacyError(
          "Indica los campos a rectificar para ejecutar la solicitud.",
          "invalid",
        );
      }
      rectification = await rectifyCustomerDataInTransaction(tx, {
        customerId: request.customerId,
        actor,
        changes,
        reason: request.reason,
        requestId: request.id,
        now,
      });
    } else {
      throw new PrivacyError("Tipo de solicitud de privacidad no soportado.");
    }

    const completed = await tx.privacyRequest.update({
      where: { id: request.id },
      data: {
        status: "completed",
        executedByUserId: authorization.userId,
        executedAt: now,
        resolution: request.resolution || "Solicitud ejecutada",
      },
    });
    await recordPrivacyTransition(tx, {
      request,
      fromStatus: "executing",
      toStatus: "completed",
      actor,
      actorUserId: authorization.userId,
      eventType: "completed",
      auditEventType: AUDIT_EVENT_TYPES.privacyRequestExecuted,
      auditReason: "Solicitud de privacidad ejecutada",
      metadata: { type: request.type },
      now,
      extraNewValues: {
        ...(exportGrant
          ? {
              exportTokenId: exportGrant.tokenId,
              expiresAt: exportGrant.expiresAt,
            }
          : {}),
        ...(anonymization
          ? { anonymizedFields: [...ANONYMIZATION_TABLES] }
          : {}),
        ...(rectification
          ? { changedFields: rectification.changedFields }
          : {}),
      },
    });
    return {
      request: completed,
      export: exportGrant,
      anonymization,
      rectification,
    };
  });
}

// ---------------------------------------------------------------------------
// 4) Solicitudes: listado auxiliar
// ---------------------------------------------------------------------------

export async function listPrivacyRequests(input: {
  actorUserId: string;
  customerId?: string | null;
  status?: PrivacyRequestStatus | null;
  limit?: number;
}): Promise<PrivacyRequest[]> {
  const authorization = await loadAuthorization(prisma, input.actorUserId);
  if (!authorization.permissions.includes("privacy.view")) {
    throw new PermissionDeniedError(
      "No tienes permiso para ver solicitudes de privacidad.",
    );
  }
  return prisma.privacyRequest.findMany({
    where: {
      ...(input.customerId ? { customerId: input.customerId } : {}),
      ...(input.status ? { status: input.status } : {}),
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: Math.min(Math.max(input.limit ?? 100, 1), 200),
  });
}

export async function listOwnPrivacyRequests(input: {
  userId: string;
  limit?: number;
}): Promise<PrivacyRequest[]> {
  const user = await prisma.user.findUnique({
    where: { id: input.userId },
    select: { id: true, role: true, emailVerified: true, customer: { select: { id: true } } },
  });
  if (!user || user.role !== "customer" || !user.emailVerified) {
    throw new PrivacyError(
      "La cuenta debe ser un cliente verificado.",
      "forbidden",
    );
  }
  return prisma.privacyRequest.findMany({
    where: {
      OR: [
        { requesterUserId: user.id },
        ...(user.customer ? [{ customerId: user.customer.id }] : []),
      ],
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: Math.min(Math.max(input.limit ?? 50, 1), 100),
  });
}

// ---------------------------------------------------------------------------
// 5) Retención
// ---------------------------------------------------------------------------

export const RETENTION_SCOPES = [
  "notification_message",
  "internal_notification",
  "privacy_request",
  "csv_import_job",
] as const;

export type RetentionScope = (typeof RETENTION_SCOPES)[number];

function assertRetentionScope(scope: string): asserts scope is RetentionScope {
  if (!(RETENTION_SCOPES as readonly string[]).includes(scope)) {
    throw new PrivacyError(
      `Ámbito de retención no soportado. Valores permitidos: ${RETENTION_SCOPES.join(", ")}.`,
    );
  }
}

function normalizeRetentionDays(value: number): number {
  if (!Number.isInteger(value) || value < 1 || value > 3650) {
    throw new PrivacyError(
      "Los días de retención deben ser un entero entre 1 y 3650.",
    );
  }
  return value;
}

function normalizeRetentionAction(value: string | undefined | null): string {
  const action = value?.trim() || "delete";
  if (action !== "delete") {
    throw new PrivacyError("Acción de retención no soportada (usa delete).");
  }
  return action;
}

export async function listRetentionPolicies(input: {
  actorUserId: string;
}) {
  return prisma.$transaction(async (tx) => {
    await requireUserPermission(tx, input.actorUserId, "privacy.retention");
    return tx.retentionPolicy.findMany({
      orderBy: [{ scope: "asc" }, { createdAt: "asc" }],
    });
  });
}

export async function createRetentionPolicy(input: {
  actorUserId: string;
  name: string;
  scope: string;
  retentionDays: number;
  action?: string | null;
  enabled?: boolean;
  legalHoldAware?: boolean;
  now?: Date;
}) {
  const name = normalizeRequiredText(input.name, "el nombre de la política", 120);
  assertRetentionScope(input.scope);
  const retentionDays = normalizeRetentionDays(input.retentionDays);
  const action = normalizeRetentionAction(input.action);
  const now = input.now ?? new Date();
  return prisma.$transaction(async (tx) => {
    await requireUserPermission(tx, input.actorUserId, "privacy.retention");
    return tx.retentionPolicy.create({
      data: {
        name,
        scope: input.scope,
        retentionDays,
        action,
        enabled: input.enabled ?? true,
        legalHoldAware: input.legalHoldAware ?? true,
        createdAt: now,
      },
    });
  });
}

export async function updateRetentionPolicy(input: {
  policyId: string;
  actorUserId: string;
  name?: string;
  scope?: string;
  retentionDays?: number;
  action?: string | null;
  enabled?: boolean;
  legalHoldAware?: boolean;
}) {
  const data: Prisma.RetentionPolicyUncheckedUpdateInput = {};
  if (input.name !== undefined) {
    data.name = normalizeRequiredText(
      input.name,
      "el nombre de la política",
      120,
    );
  }
  if (input.scope !== undefined) {
    assertRetentionScope(input.scope);
    data.scope = input.scope;
  }
  if (input.retentionDays !== undefined) {
    data.retentionDays = normalizeRetentionDays(input.retentionDays);
  }
  if (input.action !== undefined) {
    data.action = normalizeRetentionAction(input.action);
  }
  if (input.enabled !== undefined) data.enabled = input.enabled;
  if (input.legalHoldAware !== undefined) {
    data.legalHoldAware = input.legalHoldAware;
  }
  if (Object.keys(data).length === 0) {
    throw new PrivacyError("No hay cambios en la política de retención.");
  }
  return prisma.$transaction(async (tx) => {
    await requireUserPermission(tx, input.actorUserId, "privacy.retention");
    const existing = await tx.retentionPolicy.findUnique({
      where: { id: input.policyId },
      select: { id: true },
    });
    if (!existing) {
      throw new PrivacyError(
        "Política de retención no encontrada.",
        "not_found",
      );
    }
    return tx.retentionPolicy.update({
      where: { id: existing.id },
      data,
    });
  });
}

export async function deleteRetentionPolicy(input: {
  policyId: string;
  actorUserId: string;
}): Promise<void> {
  await prisma.$transaction(async (tx) => {
    await requireUserPermission(tx, input.actorUserId, "privacy.retention");
    const deleted = await tx.retentionPolicy.deleteMany({
      where: { id: input.policyId },
    });
    if (deleted.count === 0) {
      throw new PrivacyError(
        "Política de retención no encontrada.",
        "not_found",
      );
    }
  });
}

export async function listRetentionRuns(input: {
  actorUserId: string;
  limit?: number;
}) {
  const authorization = await loadAuthorization(prisma, input.actorUserId);
  if (
    !authorization.permissions.includes("privacy.retention") &&
    !authorization.permissions.includes("privacy.view")
  ) {
    throw new PermissionDeniedError(
      "No tienes permiso para ver ejecuciones de retención.",
    );
  }
  return prisma.retentionRun.findMany({
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: Math.min(Math.max(input.limit ?? 50, 1), 200),
  });
}

async function countOrDelete(
  tx: Prisma.TransactionClient,
  dryRun: boolean,
  count: () => Promise<number>,
  remove: () => Promise<{ count: number }>,
): Promise<number> {
  if (dryRun) return count();
  const result = await remove();
  return result.count;
}

export async function runRetentionPolicy(input: {
  policyId?: string | null;
  dryRun: boolean;
  /** Obligatorio para ejecuciones manuales de panel; ausente = actor sistema (scheduler/ops). */
  actorUserId?: string | null;
  now?: Date;
}): Promise<{
  id: string;
  policyId: string | null;
  mode: string;
  cutoff: Date | null;
  counts: Prisma.JsonValue;
  report: Prisma.JsonValue;
  actorUserId: string | null;
  createdAt: Date;
}> {
  const now = input.now ?? new Date();
  const dryRun = Boolean(input.dryRun);
  return prisma.$transaction(async (tx) => {
    const authorization = input.actorUserId
      ? await requireUserPermission(tx, input.actorUserId, "privacy.retention")
      : null;
    const policies = input.policyId
      ? [await (async () => {
          const policy = await tx.retentionPolicy.findUnique({
            where: { id: input.policyId! },
          });
          if (!policy) {
            throw new PrivacyError(
              "Política de retención no encontrada.",
              "not_found",
            );
          }
          if (!policy.enabled) {
            throw new PrivacyError(
              "La política de retención está desactivada.",
              "disabled",
            );
          }
          return policy;
        })()]
      : await tx.retentionPolicy.findMany({
          where: { enabled: true },
          orderBy: [{ scope: "asc" }, { createdAt: "asc" }],
        });

    const aggregated: Record<string, number> = {};
    const policyReports: Array<{
      policyId: string;
      name: string;
      scope: string;
      retentionDays: number;
      action: string;
      cutoff: string;
      matched: number;
    }> = [];

    for (const policy of policies) {
      assertRetentionScope(policy.scope);
      const cutoff = new Date(
        now.getTime() - policy.retentionDays * 24 * 60 * 60_000,
      );
      let matched = 0;
      switch (policy.scope as RetentionScope) {
        case "notification_message": {
          const where: Prisma.NotificationMessageWhereInput = {
            status: { in: ["sent", "superseded", "dead_letter"] },
            createdAt: { lt: cutoff },
          };
          matched = await countOrDelete(
            tx,
            dryRun,
            () => tx.notificationMessage.count({ where }),
            () => tx.notificationMessage.deleteMany({ where }),
          );
          break;
        }
        case "internal_notification": {
          const where: Prisma.InternalNotificationWhereInput = {
            createdAt: { lt: cutoff },
            OR: [
              { readAt: { not: null } },
              { dismissedAt: { not: null } },
            ],
          };
          matched = await countOrDelete(
            tx,
            dryRun,
            () => tx.internalNotification.count({ where }),
            () => tx.internalNotification.deleteMany({ where }),
          );
          break;
        }
        case "privacy_request": {
          const where: Prisma.PrivacyRequestWhereInput = {
            status: { in: ["completed", "rejected", "cancelled"] },
            createdAt: { lt: cutoff },
            // `legalHoldAware=true` (default) excluye siempre solicitudes con retención legal.
            ...(policy.legalHoldAware ? { legalHold: false } : {}),
          };
          matched = await countOrDelete(
            tx,
            dryRun,
            () => tx.privacyRequest.count({ where }),
            () => tx.privacyRequest.deleteMany({ where }),
          );
          break;
        }
        case "csv_import_job": {
          const where: Prisma.CsvImportJobWhereInput = {
            expiresAt: { not: null, lt: cutoff },
          };
          matched = await countOrDelete(
            tx,
            dryRun,
            () => tx.csvImportJob.count({ where }),
            () => tx.csvImportJob.deleteMany({ where }),
          );
          break;
        }
      }
      aggregated[policy.scope] = (aggregated[policy.scope] ?? 0) + matched;
      policyReports.push({
        policyId: policy.id,
        name: policy.name,
        scope: policy.scope,
        retentionDays: policy.retentionDays,
        action: policy.action,
        cutoff: cutoff.toISOString(),
        matched,
      });
    }

    const singleCutoff =
      policies.length === 1
        ? new Date(now.getTime() - policies[0].retentionDays * 24 * 60 * 60_000)
        : null;
    const mode = dryRun ? "dry_run" : "execute";
    const report: Prisma.InputJsonObject = {
      dryRun,
      policies: policyReports,
    };
    const run = await tx.retentionRun.create({
      data: {
        policyId: input.policyId ?? null,
        mode,
        cutoff: singleCutoff,
        counts: aggregated,
        report,
        actorUserId: authorization?.userId ?? null,
        createdAt: now,
      },
    });
    const actor = authorization
      ? actorFromAuthorization(authorization)
      : systemAuditActor("system");
    await writeAuditEvent(tx, {
      eventType: AUDIT_EVENT_TYPES.privacyRetentionRun,
      entityType: "RetentionRun",
      entityId: run.id,
      actor,
      reason: dryRun
        ? "Simulación de retención ejecutada"
        : "Retención ejecutada",
      newValues: {
        runId: run.id,
        mode,
        scope: [...new Set(policyReports.map((entry) => entry.scope))].join(","),
        counts: Object.entries(aggregated).map(
          ([scope, count]) => `${scope}:${count}`,
        ),
        rowsProcessed: Object.values(aggregated).reduce(
          (total, value) => total + value,
          0,
        ),
        retentionDays:
          policies.length === 1 ? policies[0].retentionDays : undefined,
      },
      customerVisible: false,
      createdAt: now,
    });
    return run;
  });
}

// ---------------------------------------------------------------------------
// 5.b) Retención programada desde el scheduler
// ---------------------------------------------------------------------------

export type RetentionSchedulerMode = "dry_run" | "execute" | "off";

/**
 * `RETENTION_SCHEDULER_MODE`:
 * - ausente o desconocido -> `dry_run` (fail-closed, nunca borra);
 * - exactamente `execute` -> ejecución destructiva explícita;
 * - `off` -> desactiva la retención programada.
 */
export function resolveRetentionSchedulerMode(
  env: Record<string, string | undefined> = process.env,
): RetentionSchedulerMode {
  const raw = env.RETENTION_SCHEDULER_MODE?.trim();
  if (raw === "execute") return "execute";
  if (raw === "off") return "off";
  return "dry_run";
}

/** Ventana deslizante de deduplicación por política+modo (24 h UTC). */
export const RETENTION_SCHEDULER_DEDUPE_WINDOW_MS = 24 * 60 * 60_000;

export function retentionDedupeWindowStart(
  now: Date,
  windowMs: number = RETENTION_SCHEDULER_DEDUPE_WINDOW_MS,
): Date {
  return new Date(now.getTime() - windowMs);
}

export function isRetentionRunRecent(
  runCreatedAt: Date,
  now: Date,
  windowMs: number = RETENTION_SCHEDULER_DEDUPE_WINDOW_MS,
): boolean {
  return (
    runCreatedAt.getTime() >
    retentionDedupeWindowStart(now, windowMs).getTime()
  );
}

export interface ScheduledRetentionRunSummary {
  policyId: string;
  scope: string;
  mode: RetentionSchedulerMode;
  counts: Record<string, number>;
  total: number;
}

export interface ScheduledRetentionResult {
  mode: RetentionSchedulerMode;
  policiesChecked: number;
  runs: ScheduledRetentionRunSummary[];
  totalMatched: number;
  skippedReason?: string;
  skipped?: Array<{ policyId: string; scope: string; reason: string }>;
}

export async function runScheduledRetention(input: {
  now?: Date;
  policies?: string[];
  mode?: "dry_run" | "execute";
} = {}): Promise<ScheduledRetentionResult> {
  const now = input.now ?? new Date();
  const mode: RetentionSchedulerMode =
    input.mode ?? resolveRetentionSchedulerMode();
  if (mode === "off") {
    return {
      mode,
      policiesChecked: 0,
      runs: [],
      totalMatched: 0,
      skippedReason: "mode_off",
    };
  }

  const filters = input.policies?.map((entry) => entry.trim()).filter(Boolean) ?? [];
  const candidates = await prisma.retentionPolicy.findMany({
    where: {
      enabled: true,
      ...(filters.length > 0
        ? {
            OR: [
              { id: { in: filters } },
              { scope: { in: filters } },
              { name: { in: filters } },
            ],
          }
        : {}),
    },
    orderBy: [{ scope: "asc" }, { createdAt: "asc" }, { id: "asc" }],
    select: { id: true, scope: true, name: true },
  });
  if (candidates.length === 0) {
    return {
      mode,
      policiesChecked: 0,
      runs: [],
      totalMatched: 0,
      skippedReason: "no_policies",
    };
  }

  const candidateIds = candidates.map((policy) => policy.id);
  const recentRuns = await prisma.retentionRun.findMany({
    where: {
      policyId: { in: candidateIds },
      mode,
      createdAt: {
        gt: retentionDedupeWindowStart(now),
      },
    },
    select: { policyId: true, createdAt: true },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
  const alreadyRan = new Set<string>();
  for (const run of recentRuns) {
    if (run.policyId && isRetentionRunRecent(run.createdAt, now)) {
      alreadyRan.add(run.policyId);
    }
  }

  const runs: ScheduledRetentionRunSummary[] = [];
  const skipped: Array<{
    policyId: string;
    scope: string;
    reason: string;
  }> = [];
  let totalMatched = 0;

  for (const policy of candidates) {
    if (alreadyRan.has(policy.id)) {
      skipped.push({
        policyId: policy.id,
        scope: policy.scope,
        reason: "already_ran",
      });
      continue;
    }
    const run = await runRetentionPolicy({
      policyId: policy.id,
      dryRun: mode === "dry_run",
      now,
    });
    const countsRaw =
      run.counts &&
      typeof run.counts === "object" &&
      !Array.isArray(run.counts)
        ? (run.counts as Record<string, unknown>)
        : {};
    const counts: Record<string, number> = {};
    let total = 0;
    for (const [scope, value] of Object.entries(countsRaw)) {
      if (typeof value === "number" && Number.isFinite(value)) {
        counts[scope] = value;
        total += value;
      }
    }
    totalMatched += total;
    runs.push({
      policyId: policy.id,
      scope: policy.scope,
      mode,
      counts,
      total,
    });
  }

  return {
    mode,
    policiesChecked: candidates.length,
    runs,
    totalMatched,
    ...(runs.length === 0 && skipped.length > 0
      ? { skippedReason: "already_ran" }
      : {}),
    ...(skipped.length > 0 ? { skipped } : {}),
  };
}

// ---------------------------------------------------------------------------
// 6) Redacción de auditoría de un cliente
// ---------------------------------------------------------------------------

export async function redactCustomerAuditEvents(input: {
  customerId: string;
  actorUserId: string;
  reason: string;
  legalBasis?: string | null;
  requestId?: string | null;
  now?: Date;
  limit?: number;
}): Promise<{
  redactedEventIds: string[];
  redactionIds: string[];
  skipped: number;
}> {
  const reason = normalizeRequiredText(
    input.reason,
    "el motivo de la redacción",
    1000,
  );
  await requireUserPermission(prisma, input.actorUserId, "audit.redact");
  const bookings = await prisma.booking.findMany({
    where: { customerId: input.customerId },
    select: { id: true },
  });
  const bookingIds = bookings.map((row) => row.id);
  const scopeConditions: Prisma.AuditEventWhereInput[] = [
    { entityType: "Customer", entityId: input.customerId },
    { newValues: { path: ["customerId"], equals: input.customerId } },
    { oldValues: { path: ["customerId"], equals: input.customerId } },
  ];
  if (bookingIds.length > 0) {
    scopeConditions.push(
      { bookingId: { in: bookingIds } },
      { entityType: "Booking", entityId: { in: bookingIds } },
    );
  }
  const events = await prisma.auditEvent.findMany({
    where: {
      redactedAt: null,
      eventType: { not: AUDIT_EVENT_TYPES.auditRedacted },
      OR: scopeConditions,
    },
    orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    take: Math.min(Math.max(input.limit ?? 500, 1), 1000),
    select: {
      id: true,
      reason: true,
      oldValues: true,
      newValues: true,
    },
  });
  const redactedEventIds: string[] = [];
  const redactionIds: string[] = [];
  let skipped = 0;
  for (const event of events) {
    const fields: string[] = [];
    if (event.oldValues !== null && event.oldValues !== undefined) {
      fields.push("oldValues");
    }
    if (event.newValues !== null && event.newValues !== undefined) {
      fields.push("newValues");
    }
    if (event.reason !== null && event.reason !== undefined) {
      fields.push("reason");
    }
    if (fields.length === 0) {
      skipped += 1;
      continue;
    }
    try {
      const result = await redactAuditEvent({
        eventId: event.id,
        actorUserId: input.actorUserId,
        reason,
        legalBasis: input.legalBasis ?? null,
        fields,
        now: input.now,
        requestId: input.requestId ?? null,
      });
      redactedEventIds.push(event.id);
      redactionIds.push(result.redactionId);
    } catch (error) {
      if (error instanceof AuditError) {
        skipped += 1;
        continue;
      }
      throw error;
    }
  }
  return { redactedEventIds, redactionIds, skipped };
}
