import type { PrivacyRequestStatus, PrivacyRequestType } from "@prisma/client";

import { AuditError } from "../domain/audit";
import {
  PrivacyError,
  anonymizeCustomer,
  approvePrivacyRequest,
  cancelPrivacyRequest,
  createPrivacyRequest,
  createRetentionPolicy,
  deleteRetentionPolicy,
  executePrivacyRequest,
  exportCustomerData,
  exportOwnCustomerData,
  redactCustomerAuditEvents,
  rectifyCustomerData,
  reapplyPrivacyAnonymizations,
  rejectPrivacyRequest,
  runRetentionPolicy,
  setPrivacyRequestLegalHold,
  startPrivacyRequestReview,
  updateRetentionPolicy,
  type PrivacyExportGrant,
  type PrivacyRectificationChanges,
} from "../domain/privacy";
import {
  PermissionDeniedError,
  requireUserPermission,
} from "../domain/rbac";
import { prisma } from "./prisma";
import { PrivacyExportError } from "./privacy-export";
import {
  hasRectificationChanges,
  normalizePrivacyRequestType,
  privacyExportDownloadPath,
} from "./privacy-ui";

export interface PrivacyDownloadGrant extends PrivacyExportGrant {
  downloadUrl: string;
}

function withDownloadUrl(grant: PrivacyExportGrant): PrivacyDownloadGrant {
  return { ...grant, downloadUrl: privacyExportDownloadPath(grant.token) };
}

/**
 * Traduce errores de dominio a mensajes ES seguros para la UI sin exponer
 * detalles técnicos ni volcar PII en logs.
 */
export function privacyActionErrorMessage(error: unknown): string {
  if (
    error instanceof PrivacyError ||
    error instanceof PermissionDeniedError ||
    error instanceof PrivacyExportError ||
    error instanceof AuditError
  ) {
    return error.message;
  }
  return "No se pudo completar la operación de privacidad. Inténtalo de nuevo.";
}

// ---------------------------------------------------------------------------
// Área cliente: solo datos propios, actor derivado de la sesión en la acción
// ---------------------------------------------------------------------------

export async function submitOwnPrivacyRequest(input: {
  userId: string;
  type: string;
  reason: string;
  idempotencyKey?: string | null;
}) {
  const type = normalizePrivacyRequestType(input.type);
  if (!type) {
    throw new PrivacyError("Tipo de solicitud de privacidad no válido.");
  }
  return createPrivacyRequest({
    type,
    userId: input.userId,
    reason: input.reason,
    idempotencyKey: input.idempotencyKey ?? null,
    channel: "web",
  });
}

export async function cancelOwnPrivacyRequest(input: {
  userId: string;
  requestId: string;
  reason?: string | null;
}) {
  const requestId = input.requestId?.trim();
  if (!requestId) {
    throw new PrivacyError("Solicitud de privacidad no encontrada.", "not_found");
  }
  return cancelPrivacyRequest({
    requestId,
    requesterUserId: input.userId,
    reason: input.reason ?? null,
  });
}

export async function requestOwnPrivacyExport(input: {
  userId: string;
  ttlMinutes?: number | null;
}): Promise<PrivacyDownloadGrant> {
  const grant = await exportOwnCustomerData({
    userId: input.userId,
    ttlMinutes: input.ttlMinutes ?? null,
  });
  return withDownloadUrl(grant);
}

// ---------------------------------------------------------------------------
// Panel: solicitudes de privacidad
// ---------------------------------------------------------------------------

export async function createPanelPrivacyRequest(input: {
  actorUserId: string;
  customerId: string;
  type: string;
  reason: string;
  legalBasis?: string | null;
  legalHold?: boolean;
  legalHoldReason?: string | null;
}) {
  const type = normalizePrivacyRequestType(input.type);
  if (!type) {
    throw new PrivacyError("Tipo de solicitud de privacidad no válido.");
  }
  const customerId = input.customerId?.trim();
  if (!customerId) {
    throw new PrivacyError("Indica el cliente para la solicitud.");
  }
  return createPrivacyRequest({
    type,
    actorUserId: input.actorUserId,
    customerId,
    reason: input.reason,
    legalBasis: input.legalBasis ?? null,
    legalHold: input.legalHold ?? false,
    legalHoldReason: input.legalHoldReason ?? null,
    channel: "panel",
  });
}

export async function startPanelPrivacyReview(input: {
  actorUserId: string;
  requestId: string;
  note?: string | null;
}) {
  return startPrivacyRequestReview({
    requestId: input.requestId,
    actorUserId: input.actorUserId,
    note: input.note ?? null,
  });
}

export async function decidePanelPrivacyRequest(input: {
  actorUserId: string;
  requestId: string;
  decision: string;
  note?: string | null;
  legalBasis?: string | null;
  resolution?: string | null;
}) {
  if (input.decision !== "approve" && input.decision !== "reject") {
    throw new PrivacyError("Decisión no válida.");
  }
  const shared = {
    requestId: input.requestId,
    actorUserId: input.actorUserId,
    reviewNote: input.note ?? null,
    legalBasis: input.legalBasis ?? null,
    resolution: input.resolution ?? input.note ?? null,
  };
  return input.decision === "approve"
    ? approvePrivacyRequest(shared)
    : rejectPrivacyRequest(shared);
}

export async function cancelPanelPrivacyRequest(input: {
  actorUserId: string;
  requestId: string;
  reason?: string | null;
}) {
  return cancelPrivacyRequest({
    requestId: input.requestId,
    actorUserId: input.actorUserId,
    reason: input.reason ?? null,
  });
}

export async function setPanelPrivacyLegalHold(input: {
  actorUserId: string;
  requestId: string;
  legalHold: boolean;
  reason?: string | null;
}) {
  return setPrivacyRequestLegalHold({
    requestId: input.requestId,
    actorUserId: input.actorUserId,
    legalHold: input.legalHold,
    reason: input.reason ?? null,
  });
}

export async function executePanelPrivacyRequest(input: {
  actorUserId: string;
  requestId: string;
  confirm?: boolean;
  rectification?: PrivacyRectificationChanges;
  ttlMinutes?: number | null;
}) {
  await requireUserPermission(prisma, input.actorUserId, "privacy.execute");
  const existing = await prisma.privacyRequest.findUnique({
    where: { id: input.requestId },
    select: { type: true },
  });
  if (!existing) {
    throw new PrivacyError(
      "Solicitud de privacidad no encontrada.",
      "not_found",
    );
  }
  if (
    (existing.type === "anonymization" || existing.type === "erasure") &&
    input.confirm !== true
  ) {
    throw new PrivacyError(
      "Debes confirmar explícitamente la anonimización o supresión antes de ejecutar.",
      "confirmation_required",
    );
  }
  const result = await executePrivacyRequest({
    requestId: input.requestId,
    actorUserId: input.actorUserId,
    ttlMinutes: input.ttlMinutes ?? null,
    ...(input.rectification && hasRectificationChanges(input.rectification)
      ? { rectification: input.rectification }
      : {}),
  });
  return {
    ...result,
    export: result.export ? withDownloadUrl(result.export) : undefined,
  };
}

// ---------------------------------------------------------------------------
// Panel: exportación, rectificación, anonimización, reaplicación y auditoría
// ---------------------------------------------------------------------------

export async function exportCustomerByAdmin(input: {
  actorUserId: string;
  customerId: string;
  requestId?: string | null;
  ttlMinutes?: number | null;
}): Promise<PrivacyDownloadGrant> {
  const customerId = input.customerId?.trim();
  if (!customerId) {
    throw new PrivacyError("Indica el cliente a exportar.");
  }
  const grant = await exportCustomerData({
    customerId,
    actorUserId: input.actorUserId,
    requestId: input.requestId ?? null,
    ttlMinutes: input.ttlMinutes ?? null,
  });
  return withDownloadUrl(grant);
}

export async function rectifyCustomerByAdmin(input: {
  actorUserId: string;
  customerId: string;
  changes: PrivacyRectificationChanges;
  reason: string;
  requestId?: string | null;
}) {
  const customerId = input.customerId?.trim();
  if (!customerId) {
    throw new PrivacyError("Indica el cliente a rectificar.");
  }
  return rectifyCustomerData({
    customerId,
    actorUserId: input.actorUserId,
    changes: input.changes,
    reason: input.reason,
    requestId: input.requestId ?? null,
  });
}

export async function anonymizeCustomerByAdmin(input: {
  actorUserId: string;
  customerId: string;
  reason: string;
  confirm: boolean;
  requestId?: string | null;
}) {
  if (input.confirm !== true) {
    throw new PrivacyError(
      "Debes confirmar explícitamente la anonimización.",
      "confirmation_required",
    );
  }
  const customerId = input.customerId?.trim();
  if (!customerId) {
    throw new PrivacyError("Indica el cliente a anonimizar.");
  }
  return anonymizeCustomer({
    customerId,
    actorUserId: input.actorUserId,
    reason: input.reason,
    requestId: input.requestId ?? null,
  });
}

export async function reapplyAnonymizationsByAdmin(input: {
  actorUserId: string;
}) {
  await requireUserPermission(prisma, input.actorUserId, "privacy.execute");
  return reapplyPrivacyAnonymizations();
}

export async function redactCustomerAuditByAdmin(input: {
  actorUserId: string;
  customerId: string;
  reason: string;
  legalBasis?: string | null;
  requestId?: string | null;
  limit?: number;
}) {
  await requireUserPermission(prisma, input.actorUserId, "audit.redact");
  const customerId = input.customerId?.trim();
  if (!customerId) {
    throw new PrivacyError("Indica el cliente cuya auditoría se redactará.");
  }
  return redactCustomerAuditEvents({
    customerId,
    actorUserId: input.actorUserId,
    reason: input.reason,
    legalBasis: input.legalBasis ?? null,
    requestId: input.requestId ?? null,
    limit: input.limit,
  });
}

// ---------------------------------------------------------------------------
// Panel: retención
// ---------------------------------------------------------------------------

export async function createRetentionPolicyByAdmin(input: {
  actorUserId: string;
  name: string;
  scope: string;
  retentionDays: number;
  action?: string | null;
  enabled?: boolean;
  legalHoldAware?: boolean;
}) {
  return createRetentionPolicy({
    actorUserId: input.actorUserId,
    name: input.name,
    scope: input.scope,
    retentionDays: input.retentionDays,
    action: input.action ?? "delete",
    enabled: input.enabled ?? true,
    legalHoldAware: input.legalHoldAware ?? true,
  });
}

export async function updateRetentionPolicyByAdmin(input: {
  actorUserId: string;
  policyId: string;
  name?: string;
  scope?: string;
  retentionDays?: number;
  action?: string | null;
  enabled?: boolean;
  legalHoldAware?: boolean;
}) {
  return updateRetentionPolicy({
    actorUserId: input.actorUserId,
    policyId: input.policyId,
    name: input.name,
    scope: input.scope,
    retentionDays: input.retentionDays,
    action: input.action,
    enabled: input.enabled,
    legalHoldAware: input.legalHoldAware,
  });
}

export async function deleteRetentionPolicyByAdmin(input: {
  actorUserId: string;
  policyId: string;
}) {
  return deleteRetentionPolicy({
    actorUserId: input.actorUserId,
    policyId: input.policyId,
  });
}

export async function runRetentionPolicyByAdmin(input: {
  actorUserId: string;
  policyId?: string | null;
  dryRun: boolean;
}) {
  if (typeof input.dryRun !== "boolean") {
    throw new PrivacyError(
      "Indica si la ejecución de retención es una simulación o real.",
    );
  }
  return runRetentionPolicy({
    policyId: input.policyId ?? null,
    dryRun: input.dryRun,
    actorUserId: input.actorUserId,
  });
}

export type { PrivacyRequestStatus, PrivacyRequestType };
