"use server";

import { revalidatePath } from "next/cache";
import { getLocale, getTranslations } from "next-intl/server";
import { redirect } from "next/navigation";

import {
  MfaEnrollmentRequiredError,
  StepUpRequiredError,
} from "../../../domain/auth-security";
import { currentUserCan } from "../../../domain/rbac";
import {
  assertMfaEnrollmentReady,
  assertStepUpFromHeaders,
} from "../../../lib/auth-security";
import {
  anonymizeCustomerByAdmin,
  cancelPanelPrivacyRequest,
  createPanelPrivacyRequest,
  createRetentionPolicyByAdmin,
  decidePanelPrivacyRequest,
  deleteRetentionPolicyByAdmin,
  executePanelPrivacyRequest,
  exportCustomerByAdmin,
  privacyActionErrorMessage,
  reapplyAnonymizationsByAdmin,
  rectifyCustomerByAdmin,
  redactCustomerAuditByAdmin,
  runRetentionPolicyByAdmin,
  setPanelPrivacyLegalHold,
  startPanelPrivacyReview,
  updateRetentionPolicyByAdmin,
} from "../../../lib/privacy-actions-core";
import { translateDomainMessage } from "../../../i18n/translate-domain-error";
import type { PanelPrivacyActionState } from "../../../lib/privacy-action-types";
import {
  hasRectificationChanges,
  parsePrivacyRectificationForm,
} from "../../../lib/privacy-ui";
import { getCurrentUser } from "../../../lib/session";

const PRIVACY_PATH = "/dashboard/privacidad";

async function requirePanelUser() {
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  if (!currentUserCan(user, "panel.access")) redirect("/dashboard");
  try {
    await assertMfaEnrollmentReady(user);
  } catch (error) {
    if (error instanceof MfaEnrollmentRequiredError) {
      redirect("/dashboard/seguridad?mfa=required");
    }
    throw error;
  }
  return user;
}

async function denied(): Promise<PanelPrivacyActionState> {
  const t = await getTranslations("privacy.actions");
  return { status: "error", message: t("permissionDenied") };
}

async function localizedPrivacyError(error: unknown): Promise<string> {
  return translateDomainMessage(
    await getLocale(),
    privacyActionErrorMessage(error),
  );
}

async function requireStepUp(): Promise<PanelPrivacyActionState | null> {
  try {
    await assertStepUpFromHeaders();
    return null;
  } catch (error) {
    if (error instanceof StepUpRequiredError) {
      return {
        status: "error",
        message: translateDomainMessage(await getLocale(), error.message),
      };
    }
    throw error;
  }
}

function field(formData: FormData, name: string): string {
  return String(formData.get(name) ?? "").trim();
}

function checked(formData: FormData, name: string): boolean {
  const value = formData.get(name);
  return value === "on" || value === "true" || value === "1";
}

function parseDays(value: string): number {
  return Number.parseInt(value, 10);
}

export async function createPanelPrivacyRequestAction(
  _previous: PanelPrivacyActionState,
  formData: FormData,
): Promise<PanelPrivacyActionState> {
  const user = await requirePanelUser();
  if (
    !currentUserCan(user, "privacy.review") &&
    !currentUserCan(user, "privacy.execute")
  ) {
    return denied();
  }
  try {
    await createPanelPrivacyRequest({
      actorUserId: user.id,
      customerId: field(formData, "customerId"),
      type: field(formData, "type"),
      reason: field(formData, "reason"),
      legalBasis: field(formData, "legalBasis") || null,
      legalHold: checked(formData, "legalHold"),
      legalHoldReason: field(formData, "legalHoldReason") || null,
    });
  } catch (error) {
    return { status: "error", message: await localizedPrivacyError(error) };
  }
  revalidatePath(PRIVACY_PATH);
  return {
    status: "success",
    message: (await getTranslations("privacy.actions"))("requestCreatedAdmin"),
  };
}

export async function startPanelPrivacyReviewAction(
  _previous: PanelPrivacyActionState,
  formData: FormData,
): Promise<PanelPrivacyActionState> {
  const user = await requirePanelUser();
  if (!currentUserCan(user, "privacy.review")) return denied();
  try {
    await startPanelPrivacyReview({
      actorUserId: user.id,
      requestId: field(formData, "requestId"),
      note: field(formData, "note") || null,
    });
  } catch (error) {
    return { status: "error", message: await localizedPrivacyError(error) };
  }
  revalidatePath(PRIVACY_PATH);
  return {
    status: "success",
    message: (await getTranslations("privacy.actions"))("requestInReview"),
  };
}

export async function decidePanelPrivacyRequestAction(
  _previous: PanelPrivacyActionState,
  formData: FormData,
): Promise<PanelPrivacyActionState> {
  const user = await requirePanelUser();
  if (!currentUserCan(user, "privacy.review")) return denied();
  const decision = field(formData, "decision");
  const note = field(formData, "note");
  try {
    await decidePanelPrivacyRequest({
      actorUserId: user.id,
      requestId: field(formData, "requestId"),
      decision,
      note: note || null,
      legalBasis: field(formData, "legalBasis") || null,
      resolution: field(formData, "resolution") || note || null,
    });
  } catch (error) {
    return { status: "error", message: await localizedPrivacyError(error) };
  }
  revalidatePath(PRIVACY_PATH);
  const t = await getTranslations("privacy.actions");
  return {
    status: "success",
    message: decision === "approve" ? t("requestApproved") : t("requestRejected"),
  };
}

export async function cancelPanelPrivacyRequestAction(
  _previous: PanelPrivacyActionState,
  formData: FormData,
): Promise<PanelPrivacyActionState> {
  const user = await requirePanelUser();
  if (!currentUserCan(user, "privacy.review")) return denied();
  try {
    await cancelPanelPrivacyRequest({
      actorUserId: user.id,
      requestId: field(formData, "requestId"),
      reason: field(formData, "reason") || null,
    });
  } catch (error) {
    return { status: "error", message: await localizedPrivacyError(error) };
  }
  revalidatePath(PRIVACY_PATH);
  return {
    status: "success",
    message: (await getTranslations("privacy.actions"))("requestCancelled"),
  };
}

export async function setPanelPrivacyLegalHoldAction(
  _previous: PanelPrivacyActionState,
  formData: FormData,
): Promise<PanelPrivacyActionState> {
  const user = await requirePanelUser();
  if (!currentUserCan(user, "privacy.review")) return denied();
  const stepUp = await requireStepUp();
  if (stepUp) return stepUp;
  const legalHold = field(formData, "legalHold") !== "false";
  try {
    await setPanelPrivacyLegalHold({
      actorUserId: user.id,
      requestId: field(formData, "requestId"),
      legalHold,
      reason: field(formData, "reason") || null,
    });
  } catch (error) {
    return { status: "error", message: await localizedPrivacyError(error) };
  }
  revalidatePath(PRIVACY_PATH);
  const t = await getTranslations("privacy.actions");
  return {
    status: "success",
    message: legalHold ? t("legalHoldEnabled") : t("legalHoldDisabled"),
  };
}

export async function executePanelPrivacyRequestAction(
  _previous: PanelPrivacyActionState,
  formData: FormData,
): Promise<PanelPrivacyActionState> {
  const user = await requirePanelUser();
  if (!currentUserCan(user, "privacy.execute")) return denied();
  const stepUp = await requireStepUp();
  if (stepUp) return stepUp;
  const changes = parsePrivacyRectificationForm({
    firstName: field(formData, "firstName"),
    lastName: field(formData, "lastName"),
    phone: field(formData, "phone"),
    email: field(formData, "email"),
    locale: field(formData, "locale"),
    clearEmail: checked(formData, "clearEmail"),
    clearLocale: checked(formData, "clearLocale"),
  });
  try {
    const result = await executePanelPrivacyRequest({
      actorUserId: user.id,
      requestId: field(formData, "requestId"),
      confirm: checked(formData, "confirm"),
      ...(hasRectificationChanges(changes) ? { rectification: changes } : {}),
    });
    const downloadUrl = result.export?.downloadUrl;
    const expiresAt = result.export?.expiresAt.toISOString();
    revalidatePath(PRIVACY_PATH);
    return {
      status: "success",
      message: (await getTranslations("privacy.actions"))("requestExecuted"),
      ...(downloadUrl ? { downloadUrl } : {}),
      ...(expiresAt ? { expiresAt } : {}),
    };
  } catch (error) {
    return { status: "error", message: await localizedPrivacyError(error) };
  }
}

export async function exportCustomerPrivacyAction(
  _previous: PanelPrivacyActionState,
  formData: FormData,
): Promise<PanelPrivacyActionState> {
  const user = await requirePanelUser();
  if (!currentUserCan(user, "privacy.execute")) return denied();
  const stepUp = await requireStepUp();
  if (stepUp) return stepUp;
  try {
    const grant = await exportCustomerByAdmin({
      actorUserId: user.id,
      customerId: field(formData, "customerId"),
      requestId: field(formData, "requestId") || null,
    });
    return {
      status: "success",
      message: (await getTranslations("privacy.actions"))("exportPreparedAdmin"),
      downloadUrl: grant.downloadUrl,
      expiresAt: grant.expiresAt.toISOString(),
    };
  } catch (error) {
    return { status: "error", message: await localizedPrivacyError(error) };
  }
}

export async function rectifyCustomerPrivacyAction(
  _previous: PanelPrivacyActionState,
  formData: FormData,
): Promise<PanelPrivacyActionState> {
  const user = await requirePanelUser();
  if (!currentUserCan(user, "privacy.execute")) return denied();
  const stepUp = await requireStepUp();
  if (stepUp) return stepUp;
  const changes = parsePrivacyRectificationForm({
    firstName: field(formData, "firstName"),
    lastName: field(formData, "lastName"),
    phone: field(formData, "phone"),
    email: field(formData, "email"),
    locale: field(formData, "locale"),
    clearEmail: checked(formData, "clearEmail"),
    clearLocale: checked(formData, "clearLocale"),
  });
  try {
    const result = await rectifyCustomerByAdmin({
      actorUserId: user.id,
      customerId: field(formData, "customerId"),
      changes,
      reason: field(formData, "reason"),
      requestId: field(formData, "requestId") || null,
    });
    revalidatePath(PRIVACY_PATH);
    return {
      status: "success",
      message: (await getTranslations("privacy.actions"))("rectified", {
        fields: result.changedFields.join(", "),
      }),
    };
  } catch (error) {
    return { status: "error", message: await localizedPrivacyError(error) };
  }
}

export async function anonymizeCustomerPrivacyAction(
  _previous: PanelPrivacyActionState,
  formData: FormData,
): Promise<PanelPrivacyActionState> {
  const user = await requirePanelUser();
  if (!currentUserCan(user, "privacy.execute")) return denied();
  const stepUp = await requireStepUp();
  if (stepUp) return stepUp;
  if (field(formData, "confirmText").toUpperCase() !== "ANONIMIZAR") {
    return {
      status: "error",
      message: (await getTranslations("privacy.actions"))("anonymizeConfirmRequired"),
    };
  }
  try {
    const result = await anonymizeCustomerByAdmin({
      actorUserId: user.id,
      customerId: field(formData, "customerId"),
      reason: field(formData, "reason"),
      confirm: checked(formData, "confirm"),
      requestId: field(formData, "requestId") || null,
    });
    revalidatePath(PRIVACY_PATH);
    const t = await getTranslations("privacy.actions");
    return {
      status: "success",
      message: result.alreadyAnonymized
        ? t("alreadyAnonymized")
        : t("anonymized"),
    };
  } catch (error) {
    return { status: "error", message: await localizedPrivacyError(error) };
  }
}

export async function reapplyAnonymizationsAction(
  _previous: PanelPrivacyActionState,
  _formData: FormData,
): Promise<PanelPrivacyActionState> {
  void _previous;
  void _formData;
  const user = await requirePanelUser();
  if (!currentUserCan(user, "privacy.execute")) return denied();
  const stepUp = await requireStepUp();
  if (stepUp) return stepUp;
  try {
    const result = await reapplyAnonymizationsByAdmin({ actorUserId: user.id });
    revalidatePath(PRIVACY_PATH);
    return {
      status: "success",
      message: (await getTranslations("privacy.actions"))("reapplyResult", {
        checked: result.checked,
        reapplied: result.reapplied,
      }),
    };
  } catch (error) {
    return { status: "error", message: await localizedPrivacyError(error) };
  }
}

export async function redactCustomerAuditAction(
  _previous: PanelPrivacyActionState,
  formData: FormData,
): Promise<PanelPrivacyActionState> {
  const user = await requirePanelUser();
  if (!currentUserCan(user, "audit.redact")) return denied();
  const stepUp = await requireStepUp();
  if (stepUp) return stepUp;
  try {
    const result = await redactCustomerAuditByAdmin({
      actorUserId: user.id,
      customerId: field(formData, "customerId"),
      reason: field(formData, "reason"),
      legalBasis: field(formData, "legalBasis") || null,
      requestId: field(formData, "requestId") || null,
    });
    revalidatePath(PRIVACY_PATH);
    return {
      status: "success",
      message: (await getTranslations("privacy.actions"))("auditRedacted", {
        events: result.redactedEventIds.length,
        skipped: result.skipped,
      }),
    };
  } catch (error) {
    return { status: "error", message: await localizedPrivacyError(error) };
  }
}

export async function createRetentionPolicyAction(
  _previous: PanelPrivacyActionState,
  formData: FormData,
): Promise<PanelPrivacyActionState> {
  const user = await requirePanelUser();
  if (!currentUserCan(user, "privacy.retention")) return denied();
  const stepUp = await requireStepUp();
  if (stepUp) return stepUp;
  try {
    await createRetentionPolicyByAdmin({
      actorUserId: user.id,
      name: field(formData, "name"),
      scope: field(formData, "scope"),
      retentionDays: parseDays(field(formData, "retentionDays")),
      action: field(formData, "action") || "delete",
      enabled: field(formData, "enabled") !== "false",
      legalHoldAware: checked(formData, "legalHoldAware"),
    });
  } catch (error) {
    return { status: "error", message: await localizedPrivacyError(error) };
  }
  revalidatePath(PRIVACY_PATH);
  return {
    status: "success",
    message: (await getTranslations("privacy.actions"))("policyCreated"),
  };
}

export async function updateRetentionPolicyAction(
  _previous: PanelPrivacyActionState,
  formData: FormData,
): Promise<PanelPrivacyActionState> {
  const user = await requirePanelUser();
  if (!currentUserCan(user, "privacy.retention")) return denied();
  const stepUp = await requireStepUp();
  if (stepUp) return stepUp;
  try {
    await updateRetentionPolicyByAdmin({
      actorUserId: user.id,
      policyId: field(formData, "policyId"),
      name: field(formData, "name"),
      scope: field(formData, "scope"),
      retentionDays: parseDays(field(formData, "retentionDays")),
      enabled: field(formData, "enabled") !== "false",
      legalHoldAware: checked(formData, "legalHoldAware"),
    });
  } catch (error) {
    return { status: "error", message: await localizedPrivacyError(error) };
  }
  revalidatePath(PRIVACY_PATH);
  return {
    status: "success",
    message: (await getTranslations("privacy.actions"))("policyUpdated"),
  };
}

export async function deleteRetentionPolicyAction(
  _previous: PanelPrivacyActionState,
  formData: FormData,
): Promise<PanelPrivacyActionState> {
  const user = await requirePanelUser();
  if (!currentUserCan(user, "privacy.retention")) return denied();
  const stepUp = await requireStepUp();
  if (stepUp) return stepUp;
  try {
    await deleteRetentionPolicyByAdmin({
      actorUserId: user.id,
      policyId: field(formData, "policyId"),
    });
  } catch (error) {
    return { status: "error", message: await localizedPrivacyError(error) };
  }
  revalidatePath(PRIVACY_PATH);
  return {
    status: "success",
    message: (await getTranslations("privacy.actions"))("policyDeleted"),
  };
}

export async function runRetentionPolicyAction(
  _previous: PanelPrivacyActionState,
  formData: FormData,
): Promise<PanelPrivacyActionState> {
  const user = await requirePanelUser();
  if (!currentUserCan(user, "privacy.retention")) return denied();
  const mode = field(formData, "mode");
  if (mode !== "dry_run" && mode !== "execute") {
    return {
      status: "error",
      message: (await getTranslations("privacy.actions"))("invalidRetentionMode"),
    };
  }
  const dryRun = mode === "dry_run";
  if (!dryRun) {
    const stepUp = await requireStepUp();
    if (stepUp) return stepUp;
  }
  try {
    const run = await runRetentionPolicyByAdmin({
      actorUserId: user.id,
      policyId: field(formData, "policyId") || null,
      dryRun,
    });
    revalidatePath(PRIVACY_PATH);
    const counts = run.counts as Record<string, unknown> | null;
    const total =
      counts && typeof counts === "object"
        ? Object.values(counts).reduce<number>(
            (sum, value) =>
              sum + (typeof value === "number" ? value : 0),
            0,
          )
        : 0;
    const t = await getTranslations("privacy.actions");
    return {
      status: "success",
      message: dryRun
        ? t("retentionDryRun", { total })
        : t("retentionExecuted", { total }),
    };
  } catch (error) {
    return { status: "error", message: await localizedPrivacyError(error) };
  }
}
