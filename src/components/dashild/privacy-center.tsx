"use client";

import { useTranslations } from "next-intl";
import { useActionState } from "react";

import {
  anonymizeCustomerPrivacyAction,
  cancelPanelPrivacyRequestAction,
  createPanelPrivacyRequestAction,
  createRetentionPolicyAction,
  decidePanelPrivacyRequestAction,
  deleteRetentionPolicyAction,
  executePanelPrivacyRequestAction,
  exportCustomerPrivacyAction,
  reapplyAnonymizationsAction,
  rectifyCustomerPrivacyAction,
  redactCustomerAuditAction,
  runRetentionPolicyAction,
  setPanelPrivacyLegalHoldAction,
  startPanelPrivacyReviewAction,
  updateRetentionPolicyAction,
} from "../../app/dashboard/privacidad/actions";
import {
  INITIAL_PANEL_PRIVACY_ACTION_STATE,
  type PanelPrivacyActionState,
} from "../../lib/privacy-action-types";
import {
  PRIVACY_REQUEST_STATUS_LABELS,
  PRIVACY_REQUEST_TYPE_LABELS,
  RETENTION_SCOPE_OPTIONS,
  privacyRequestStatusLabel,
  privacyRequestTypeLabel,
} from "../../lib/privacy-ui";

export interface PanelPrivacyRequestView {
  id: string;
  type: string;
  status: string;
  customerId: string | null;
  requesterUserId: string | null;
  reason: string;
  legalBasis: string | null;
  legalHold: boolean;
  legalHoldReason: string | null;
  reviewNote: string | null;
  resolution: string | null;
  createdAt: string;
  requestedAt: string;
  reviewedAt: string | null;
  approvedAt: string | null;
  executedAt: string | null;
}

export interface RetentionPolicyView {
  id: string;
  name: string;
  scope: string;
  retentionDays: number;
  action: string;
  enabled: boolean;
  legalHoldAware: boolean;
  createdAt: string;
}

export interface RetentionRunView {
  id: string;
  policyId: string | null;
  mode: string;
  cutoff: string | null;
  counts: Record<string, number>;
  createdAt: string;
}

const inputClass =
  "min-h-10 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring";
const labelClass = "flex flex-col gap-1 text-xs font-medium text-muted-foreground";
const buttonClass =
  "inline-flex min-h-10 items-center justify-center rounded-md bg-primary px-3.5 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50";
const secondaryButtonClass =
  "inline-flex min-h-10 items-center justify-center rounded-md border border-input px-3.5 text-sm font-medium hover:bg-accent hover:text-accent-foreground disabled:opacity-50";
const dangerButtonClass =
  "inline-flex min-h-10 items-center justify-center rounded-md border border-destructive/40 px-3.5 text-sm font-medium text-destructive hover:bg-destructive/10 disabled:opacity-50";
const cardClass = "rounded-xl border p-5";

const PRIVACY_TYPE_KEYS = {
  export: "types.export",
  rectification: "types.rectification",
  erasure: "types.erasure",
  anonymization: "types.anonymization",
  access: "types.access",
  portability: "types.portability",
  restriction: "types.restriction",
  objection: "types.objection",
} as const;

const PRIVACY_STATUS_KEYS = {
  pending: "statuses.pending",
  review: "statuses.review",
  reviewing: "statuses.reviewing",
  approved: "statuses.approved",
  rejected: "statuses.rejected",
  executing: "statuses.executing",
  executed: "statuses.executed",
  completed: "statuses.completed",
  cancelled: "statuses.cancelled",
} as const;

const RETENTION_SCOPE_KEYS = {
  notification_message: "scopes.notification_message",
  internal_notification: "scopes.internal_notification",
  privacy_request: "scopes.privacy_request",
  csv_import_job: "scopes.csv_import_job",
} as const;

function formatDate(
  value: string | null | undefined,
  timeZone: string,
): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  try {
    return new Intl.DateTimeFormat("es-ES", {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone,
    }).format(date);
  } catch {
    return value;
  }
}

function Feedback({ state }: { state: PanelPrivacyActionState }) {
  if (state.status === "success" && state.message) {
    return (
      <p
        role="status"
        className="rounded-md border border-primary/30 bg-primary/10 px-3 py-2 text-sm"
      >
        {state.message}
      </p>
    );
  }
  if (state.status === "error" && state.message) {
    return (
      <p
        role="alert"
        className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
      >
        {state.message}
      </p>
    );
  }
  return null;
}

function DownloadLink({
  state,
  timeZone,
}: {
  state: PanelPrivacyActionState;
  timeZone: string;
}) {
  const t = useTranslations("privacy.panel");
  if (state.status !== "success" || !state.downloadUrl) return null;
  return (
    <div className="flex flex-col gap-1 rounded-md border border-primary/30 bg-primary/10 p-3 text-sm">
      <a
        href={state.downloadUrl}
        className="font-medium underline underline-offset-4"
      >
        {t("downloadJson")}
      </a>
      {state.expiresAt ? (
        <span className="text-xs text-muted-foreground">
          {t("expiresAt", { date: formatDate(state.expiresAt, timeZone) })}
        </span>
      ) : null}
    </div>
  );
}

function RequestCard({
  request,
  timeZone,
  canReview,
  canExecute,
}: {
  request: PanelPrivacyRequestView;
  timeZone: string;
  canReview: boolean;
  canExecute: boolean;
}) {
  const t = useTranslations("privacy.panel");
  const requestsT = useTranslations("privacy.requests");
  const typeKey = PRIVACY_TYPE_KEYS[request.type as keyof typeof PRIVACY_TYPE_KEYS];
  const typeLabel = typeKey ? requestsT(typeKey) : privacyRequestTypeLabel(request.type);
  const statusKey = PRIVACY_STATUS_KEYS[request.status as keyof typeof PRIVACY_STATUS_KEYS];
  const statusLabel = statusKey
    ? requestsT(statusKey)
    : privacyRequestStatusLabel(request.status);
  const [startState, startAction] = useActionState(
    startPanelPrivacyReviewAction,
    INITIAL_PANEL_PRIVACY_ACTION_STATE,
  );
  const [decideState, decideAction] = useActionState(
    decidePanelPrivacyRequestAction,
    INITIAL_PANEL_PRIVACY_ACTION_STATE,
  );
  const [cancelState, cancelAction] = useActionState(
    cancelPanelPrivacyRequestAction,
    INITIAL_PANEL_PRIVACY_ACTION_STATE,
  );
  const [holdState, holdAction] = useActionState(
    setPanelPrivacyLegalHoldAction,
    INITIAL_PANEL_PRIVACY_ACTION_STATE,
  );
  const [executeState, executeAction] = useActionState(
    executePanelPrivacyRequestAction,
    INITIAL_PANEL_PRIVACY_ACTION_STATE,
  );

  const canCancel =
    request.status === "pending" ||
    request.status === "review" ||
    request.status === "approved";
  const needsAnonymizationConfirm =
    request.type === "anonymization" || request.type === "erasure";

  return (
    <li className={cardClass}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2">
          <span className="rounded-full border px-2.5 py-1 text-xs font-medium">
            {typeLabel}
          </span>
          <span className="rounded-full border border-primary/30 bg-primary/10 px-2.5 py-1 text-xs font-medium">
            {statusLabel}
          </span>
          {request.legalHold ? (
            <span className="rounded-full border border-destructive/40 bg-destructive/10 px-2.5 py-1 text-xs font-medium text-destructive">
              {t("legalHoldActive")}
            </span>
          ) : null}
        </div>
        <span className="text-xs text-muted-foreground">
          {formatDate(request.createdAt, timeZone)}
        </span>
      </div>

      <dl className="mt-3 grid gap-2 text-xs sm:grid-cols-2">
        <div>
          <dt className="text-muted-foreground">{t("id")}</dt>
          <dd className="break-all font-mono">{request.id}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{t("customer")}</dt>
          <dd className="break-all font-mono">{request.customerId ?? "—"}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{t("requester")}</dt>
          <dd className="break-all font-mono">
            {request.requesterUserId ?? "—"}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">{t("legalBasis")}</dt>
          <dd>{request.legalBasis ?? "—"}</dd>
        </div>
      </dl>

      <p className="mt-3 whitespace-pre-wrap text-sm">
        {t("reason", { reason: request.reason })}
      </p>
      {request.reviewNote ? (
        <p className="mt-2 whitespace-pre-wrap text-sm">
          {t("reviewNote", { note: request.reviewNote })}
        </p>
      ) : null}
      {request.resolution ? (
        <p className="mt-2 whitespace-pre-wrap text-sm">
          {t("resolution", { resolution: request.resolution })}
        </p>
      ) : null}
      {request.legalHoldReason ? (
        <p className="mt-2 whitespace-pre-wrap text-sm text-destructive">
          {t("legalHoldReason", { reason: request.legalHoldReason })}
        </p>
      ) : null}

      <div className="mt-4 flex flex-col gap-4">
        {canReview && request.status === "pending" ? (
          <form action={startAction} className="flex flex-col gap-2 rounded-lg border p-3">
            <input type="hidden" name="requestId" value={request.id} />
            <label className={labelClass}>
              <span>{t("startReviewNoteLabel")}</span>
              <input name="note" maxLength={1000} className={inputClass} />
            </label>
            <div>
              <button type="submit" className={secondaryButtonClass}>
                {t("startReview")}
              </button>
            </div>
            <Feedback state={startState} />
          </form>
        ) : null}

        {canReview && request.status === "review" ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <form action={decideAction} className="flex flex-col gap-2 rounded-lg border p-3">
              <input type="hidden" name="requestId" value={request.id} />
              <input type="hidden" name="decision" value="approve" />
              <label className={labelClass}>
                <span>{t("approveNoteLabel")}</span>
                <input name="note" required maxLength={1000} className={inputClass} />
              </label>
              <label className={labelClass}>
                <span>{t("legalBasisOptionalLabel")}</span>
                <input name="legalBasis" maxLength={500} className={inputClass} />
              </label>
              <div>
                <button type="submit" className={buttonClass}>
                  {t("approve")}
                </button>
              </div>
            </form>
            <form action={decideAction} className="flex flex-col gap-2 rounded-lg border p-3">
              <input type="hidden" name="requestId" value={request.id} />
              <input type="hidden" name="decision" value="reject" />
              <label className={labelClass}>
                <span>{t("rejectNoteLabel")}</span>
                <input name="note" required maxLength={1000} className={inputClass} />
              </label>
              <label className={labelClass}>
                <span>{t("resolutionOptionalLabel")}</span>
                <input name="resolution" maxLength={1000} className={inputClass} />
              </label>
              <div>
                <button type="submit" className={dangerButtonClass}>
                  {t("reject")}
                </button>
              </div>
            </form>
            <div className="sm:col-span-2">
              <Feedback state={decideState} />
            </div>
          </div>
        ) : null}

        {canExecute && request.status === "approved" ? (
          <form action={executeAction} className="flex flex-col gap-3 rounded-lg border p-3">
            <input type="hidden" name="requestId" value={request.id} />
            <p className="text-sm font-medium">{t("executeRequest")}</p>
            {request.type === "rectification" ? (
              <div className="grid gap-2 sm:grid-cols-2">
                <label className={labelClass}>
                  <span>{t("firstName")}</span>
                  <input name="firstName" maxLength={120} className={inputClass} />
                </label>
                <label className={labelClass}>
                  <span>{t("lastName")}</span>
                  <input name="lastName" maxLength={120} className={inputClass} />
                </label>
                <label className={labelClass}>
                  <span>{t("phone")}</span>
                  <input name="phone" maxLength={32} className={inputClass} />
                </label>
                <label className={labelClass}>
                  <span>{t("email")}</span>
                  <input name="email" type="email" maxLength={254} className={inputClass} />
                </label>
                <label className={labelClass}>
                  <span>{t("locale")}</span>
                  <input name="locale" maxLength={20} className={inputClass} />
                </label>
                <div className="flex flex-col justify-end gap-1 text-xs">
                  <label className="flex items-center gap-2">
                    <input type="checkbox" name="clearEmail" /> {t("clearEmail")}
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" name="clearLocale" /> {t("clearLocale")}
                  </label>
                </div>
              </div>
            ) : null}
            {needsAnonymizationConfirm ? (
              <label className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm">
                <input type="checkbox" name="confirm" required className="mt-1" />
                <span>
                  {request.type === "erasure"
                    ? t("confirmErasure")
                    : t("confirmAnonymization")}
                </span>
              </label>
            ) : null}
            <div>
              <button
                type="submit"
                className={
                  needsAnonymizationConfirm ? dangerButtonClass : buttonClass
                }
              >
                {t("executeRequest")}
              </button>
            </div>
            <Feedback state={executeState} />
            <DownloadLink state={executeState} timeZone={timeZone} />
          </form>
        ) : null}

        {canReview && canCancel ? (
          <form action={cancelAction} className="flex flex-col gap-2 rounded-lg border p-3">
            <input type="hidden" name="requestId" value={request.id} />
            <label className={labelClass}>
              <span>{t("cancelReasonLabel")}</span>
              <input name="reason" maxLength={1000} className={inputClass} />
            </label>
            <div>
              <button type="submit" className={secondaryButtonClass}>
                {t("cancelRequest")}
              </button>
            </div>
            <Feedback state={cancelState} />
          </form>
        ) : null}

        {canReview ? (
          <div className="rounded-lg border p-3">
            {request.legalHold ? (
              <form action={holdAction} className="flex flex-col gap-2">
                <input type="hidden" name="requestId" value={request.id} />
                <input type="hidden" name="legalHold" value="false" />
                <p className="text-sm">
                  {t("legalHoldActiveNotice")}
                </p>
                <div>
                  <button type="submit" className={secondaryButtonClass}>
                    {t("releaseLegalHold")}
                  </button>
                </div>
                <Feedback state={holdState} />
              </form>
            ) : (
              <form action={holdAction} className="flex flex-col gap-2">
                <input type="hidden" name="requestId" value={request.id} />
                <input type="hidden" name="legalHold" value="true" />
                <label className={labelClass}>
                  <span>{t("legalHoldReasonLabel")}</span>
                  <input name="reason" required maxLength={500} className={inputClass} />
                </label>
                <div>
                  <button type="submit" className={secondaryButtonClass}>
                    {t("activateLegalHold")}
                  </button>
                </div>
                <Feedback state={holdState} />
              </form>
            )}
          </div>
        ) : null}

        <p className="text-xs text-muted-foreground">
          {t("timeline", {
            requested: formatDate(request.requestedAt, timeZone),
            reviewed: formatDate(request.reviewedAt, timeZone),
            approved: formatDate(request.approvedAt, timeZone),
            executed: formatDate(request.executedAt, timeZone),
          })}
        </p>
      </div>
    </li>
  );
}

function CreateRequestForm() {
  const t = useTranslations("privacy.panel");
  const requestsT = useTranslations("privacy.requests");
  const [state, action] = useActionState(
    createPanelPrivacyRequestAction,
    INITIAL_PANEL_PRIVACY_ACTION_STATE,
  );
  return (
    <form action={action} className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={labelClass}>
          <span>{t("customerIdField")}</span>
          <input name="customerId" required className={inputClass} />
        </label>
        <label className={labelClass}>
          <span>{t("requestTypeLabel")}</span>
          <select name="type" defaultValue="access" className={inputClass}>
            {Object.entries(PRIVACY_REQUEST_TYPE_LABELS).map(([value, fallback]) => {
              const key = PRIVACY_TYPE_KEYS[value as keyof typeof PRIVACY_TYPE_KEYS];
              return (
                <option key={value} value={value}>
                  {key ? requestsT(key) : fallback}
                </option>
              );
            })}
          </select>
        </label>
      </div>
      <label className={labelClass}>
        <span>{t("reasonLabel")}</span>
        <textarea name="reason" required maxLength={1000} rows={3} className={inputClass} />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={labelClass}>
          <span>{t("legalBasisOptionalLabel")}</span>
          <input name="legalBasis" maxLength={500} className={inputClass} />
        </label>
        <label className={labelClass}>
          <span>{t("legalHoldReasonField")}</span>
          <input name="legalHoldReason" maxLength={500} className={inputClass} />
        </label>
      </div>
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="legalHold" /> {t("activateLegalHoldCheckbox")}
      </label>
      <Feedback state={state} />
      <div>
        <button type="submit" className={buttonClass}>
          {t("createAdminRequest")}
        </button>
      </div>
    </form>
  );
}

function ExportCustomerForm({ timeZone }: { timeZone: string }) {
  const t = useTranslations("privacy.panel");
  const [state, action] = useActionState(
    exportCustomerPrivacyAction,
    INITIAL_PANEL_PRIVACY_ACTION_STATE,
  );
  return (
    <form action={action} className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={labelClass}>
          <span>{t("customerIdField")}</span>
          <input name="customerId" required className={inputClass} />
        </label>
        <label className={labelClass}>
          <span>{t("associatedRequestLabel")}</span>
          <input name="requestId" className={inputClass} />
        </label>
      </div>
      <Feedback state={state} />
      <DownloadLink state={state} timeZone={timeZone} />
      <div>
        <button type="submit" className={secondaryButtonClass}>
          {t("generateExport")}
        </button>
      </div>
    </form>
  );
}

function RectifyCustomerForm() {
  const t = useTranslations("privacy.panel");
  const [state, action] = useActionState(
    rectifyCustomerPrivacyAction,
    INITIAL_PANEL_PRIVACY_ACTION_STATE,
  );
  return (
    <form action={action} className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={labelClass}>
          <span>{t("customerIdField")}</span>
          <input name="customerId" required className={inputClass} />
        </label>
        <label className={labelClass}>
          <span>{t("associatedRequestLabel")}</span>
          <input name="requestId" className={inputClass} />
        </label>
        <label className={labelClass}>
          <span>{t("firstName")}</span>
          <input name="firstName" maxLength={120} className={inputClass} />
        </label>
        <label className={labelClass}>
          <span>{t("lastName")}</span>
          <input name="lastName" maxLength={120} className={inputClass} />
        </label>
        <label className={labelClass}>
          <span>{t("phone")}</span>
          <input name="phone" maxLength={32} className={inputClass} />
        </label>
        <label className={labelClass}>
          <span>{t("email")}</span>
          <input name="email" type="email" maxLength={254} className={inputClass} />
        </label>
        <label className={labelClass}>
          <span>{t("locale")}</span>
          <input name="locale" maxLength={20} className={inputClass} />
        </label>
        <div className="flex flex-col justify-end gap-1 text-xs">
          <label className="flex items-center gap-2">
            <input type="checkbox" name="clearEmail" /> {t("clearEmail")}
          </label>
          <label className="flex items-center gap-2">
            <input type="checkbox" name="clearLocale" /> {t("clearLocale")}
          </label>
        </div>
      </div>
      <label className={labelClass}>
        <span>{t("rectificationReasonLabel")}</span>
        <input name="reason" required maxLength={1000} className={inputClass} />
      </label>
      <Feedback state={state} />
      <div>
        <button type="submit" className={buttonClass}>
          {t("applyRectification")}
        </button>
      </div>
    </form>
  );
}

function AnonymizeCustomerForm() {
  const t = useTranslations("privacy.panel");
  const [state, action] = useActionState(
    anonymizeCustomerPrivacyAction,
    INITIAL_PANEL_PRIVACY_ACTION_STATE,
  );
  return (
    <form action={action} className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={labelClass}>
          <span>{t("customerIdField")}</span>
          <input name="customerId" required className={inputClass} />
        </label>
        <label className={labelClass}>
          <span>{t("associatedRequestLabel")}</span>
          <input name="requestId" className={inputClass} />
        </label>
      </div>
      <label className={labelClass}>
        <span>{t("anonymizationReasonLabel")}</span>
        <input name="reason" required maxLength={1000} className={inputClass} />
      </label>
      <label className="flex items-start gap-2 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm">
        <input type="checkbox" name="confirm" required className="mt-1" />
        <span>{t("anonymizationConfirmLabel")}</span>
      </label>
      <label className={labelClass}>
        <span>{t("anonymizationConfirmTextLabel")}</span>
        <input name="confirmText" required autoComplete="off" className={inputClass} />
      </label>
      <Feedback state={state} />
      <div>
        <button type="submit" className={dangerButtonClass}>
          {t("anonymizeCustomer")}
        </button>
      </div>
    </form>
  );
}

function ReapplyAnonymizationsForm() {
  const t = useTranslations("privacy.panel");
  const [state, action] = useActionState(
    reapplyAnonymizationsAction,
    INITIAL_PANEL_PRIVACY_ACTION_STATE,
  );
  return (
    <form action={action} className="flex flex-col gap-2">
      <p className="text-sm text-muted-foreground">
        {t("reapplyDescription")}
      </p>
      <Feedback state={state} />
      <div>
        <button type="submit" className={secondaryButtonClass}>
          {t("reapply")}
        </button>
      </div>
    </form>
  );
}

function RedactAuditForm() {
  const t = useTranslations("privacy.panel");
  const [state, action] = useActionState(
    redactCustomerAuditAction,
    INITIAL_PANEL_PRIVACY_ACTION_STATE,
  );
  return (
    <form action={action} className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={labelClass}>
          <span>{t("customerIdField")}</span>
          <input name="customerId" required className={inputClass} />
        </label>
        <label className={labelClass}>
          <span>{t("legalBasisOptionalLabel")}</span>
          <input name="legalBasis" maxLength={500} className={inputClass} />
        </label>
      </div>
      <label className={labelClass}>
        <span>{t("auditReasonLabel")}</span>
        <input name="reason" required maxLength={1000} className={inputClass} />
      </label>
      <Feedback state={state} />
      <div>
        <button type="submit" className={dangerButtonClass}>
          {t("redactAudit")}
        </button>
      </div>
    </form>
  );
}

function CreatePolicyForm() {
  const t = useTranslations("privacy.panel");
  const retentionT = useTranslations("privacy.retention");
  const [state, action] = useActionState(
    createRetentionPolicyAction,
    INITIAL_PANEL_PRIVACY_ACTION_STATE,
  );
  return (
    <form action={action} className="flex flex-col gap-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={labelClass}>
          <span>{t("nameLabel")}</span>
          <input name="name" required maxLength={120} className={inputClass} />
        </label>
        <label className={labelClass}>
          <span>{t("scopeLabel")}</span>
          <select name="scope" defaultValue="notification_message" className={inputClass}>
            {RETENTION_SCOPE_OPTIONS.map((option) => {
              const key = RETENTION_SCOPE_KEYS[option.value];
              return (
                <option key={option.value} value={option.value}>
                  {key ? retentionT(key) : option.label}
                </option>
              );
            })}
          </select>
        </label>
        <label className={labelClass}>
          <span>{t("retentionDaysLabel")}</span>
          <input
            name="retentionDays"
            type="number"
            min={1}
            max={3650}
            required
            defaultValue={30}
            className={inputClass}
          />
        </label>
        <label className={labelClass}>
          <span>{t("statusLabel2")}</span>
          <select name="enabled" defaultValue="true" className={inputClass}>
            <option value="true">{t("enabled")}</option>
            <option value="false">{t("disabled")}</option>
          </select>
        </label>
      </div>
      <input type="hidden" name="action" value="delete" />
      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" name="legalHoldAware" defaultChecked /> {t("legalHoldAware")}
      </label>
      <Feedback state={state} />
      <div>
        <button type="submit" className={buttonClass}>
          {t("createPolicy")}
        </button>
      </div>
    </form>
  );
}

function RunRetentionForm({
  policyId,
  timeZone,
}: {
  policyId?: string;
  timeZone: string;
}) {
  const t = useTranslations("privacy.panel");
  const [state, action] = useActionState(
    runRetentionPolicyAction,
    INITIAL_PANEL_PRIVACY_ACTION_STATE,
  );
  return (
    <form action={action} className="flex flex-col gap-2">
      {policyId ? <input type="hidden" name="policyId" value={policyId} /> : null}
      <div className="flex flex-wrap gap-2">
        <button
          type="submit"
          name="mode"
          value="dry_run"
          className={secondaryButtonClass}
        >
          {t("dryRun")}
        </button>
        <button
          type="submit"
          name="mode"
          value="execute"
          className={dangerButtonClass}
        >
          {t("executeRetention")}
        </button>
      </div>
      <Feedback state={state} />
      {state.status === "success" ? (
        <span className="text-xs text-muted-foreground">
          {t("lastOperation", {
            date: formatDate(new Date().toISOString(), timeZone),
          })}
        </span>
      ) : null}
    </form>
  );
}

function PolicyCard({
  policy,
  timeZone,
}: {
  policy: RetentionPolicyView;
  timeZone: string;
}) {
  const t = useTranslations("privacy.panel");
  const retentionT = useTranslations("privacy.retention");
  const [updateState, updateAction] = useActionState(
    updateRetentionPolicyAction,
    INITIAL_PANEL_PRIVACY_ACTION_STATE,
  );
  const [deleteState, deleteAction] = useActionState(
    deleteRetentionPolicyAction,
    INITIAL_PANEL_PRIVACY_ACTION_STATE,
  );
  return (
    <li className={cardClass}>
      <form action={updateAction} className="flex flex-col gap-3">
        <input type="hidden" name="policyId" value={policy.id} />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <label className={labelClass}>
            <span>{t("nameLabel")}</span>
            <input
              name="name"
              required
              maxLength={120}
              defaultValue={policy.name}
              className={inputClass}
            />
          </label>
          <label className={labelClass}>
            <span>{t("scopeLabel")}</span>
            <select name="scope" defaultValue={policy.scope} className={inputClass}>
              {RETENTION_SCOPE_OPTIONS.map((option) => {
                const key = RETENTION_SCOPE_KEYS[option.value];
                return (
                  <option key={option.value} value={option.value}>
                    {key ? retentionT(key) : option.label}
                  </option>
                );
              })}
            </select>
          </label>
          <label className={labelClass}>
            <span>{t("days")}</span>
            <input
              name="retentionDays"
              type="number"
              min={1}
              max={3650}
              required
              defaultValue={policy.retentionDays}
              className={inputClass}
            />
          </label>
          <label className={labelClass}>
            <span>{t("statusLabel2")}</span>
            <select
              name="enabled"
              defaultValue={policy.enabled ? "true" : "false"}
              className={inputClass}
            >
              <option value="true">{t("enabled")}</option>
              <option value="false">{t("disabled")}</option>
            </select>
          </label>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            name="legalHoldAware"
            defaultChecked={policy.legalHoldAware}
          />{" "}
          {t("legalHoldAware")}
        </label>
        <div className="flex flex-wrap items-center gap-2">
          <button type="submit" className={secondaryButtonClass}>
            {t("savePolicy")}
          </button>
          <span className="text-xs text-muted-foreground">
            {t("createdAt", { date: formatDate(policy.createdAt, timeZone) })}
          </span>
        </div>
        <Feedback state={updateState} />
      </form>

      <div className="mt-4 flex flex-col gap-3 border-t pt-4">
        <RunRetentionForm policyId={policy.id} timeZone={timeZone} />
        <form action={deleteAction} className="flex flex-col gap-2">
          <input type="hidden" name="policyId" value={policy.id} />
          <div>
            <button type="submit" className={dangerButtonClass}>
              {t("deletePolicy")}
            </button>
          </div>
          <Feedback state={deleteState} />
        </form>
      </div>
    </li>
  );
}

export function PrivacyCenter({
  timeZone,
  requests,
  filterStatus,
  filterCustomerId,
  canView,
  canReview,
  canExecute,
  canRetention,
  canRedactAudit,
  retentionPolicies,
  retentionRuns,
}: {
  timeZone: string;
  requests: PanelPrivacyRequestView[];
  filterStatus: string;
  filterCustomerId: string;
  canView: boolean;
  canReview: boolean;
  canExecute: boolean;
  canRetention: boolean;
  canRedactAudit: boolean;
  retentionPolicies: RetentionPolicyView[];
  retentionRuns: RetentionRunView[];
}) {
  const t = useTranslations("privacy.panel");
  const requestsT = useTranslations("privacy.requests");
  return (
    <div className="flex max-w-5xl flex-col gap-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("title")}</h1>
        <p className="text-sm text-muted-foreground">
          {t("subtitle")}
        </p>
      </div>

      <section className="flex flex-col gap-4">
        <h2 className="text-lg font-semibold">{t("requestsTitle")}</h2>
        {!canView ? (
          <p
            role="alert"
            className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
          >
            {t("noViewPermission")}
          </p>
        ) : (
          <>
            <form method="get" className="flex flex-wrap items-end gap-3 rounded-xl border p-4">
              <label className={labelClass}>
                <span>{t("statusLabel")}</span>
                <select name="status" defaultValue={filterStatus} className={inputClass}>
                  <option value="">{t("all")}</option>
                  {Object.entries(PRIVACY_REQUEST_STATUS_LABELS).map(
                    ([value, fallback]) => {
                      const key = PRIVACY_STATUS_KEYS[value as keyof typeof PRIVACY_STATUS_KEYS];
                      return (
                        <option key={value} value={value}>
                          {key ? requestsT(key) : fallback}
                        </option>
                      );
                    },
                  )}
                </select>
              </label>
              <label className={labelClass}>
                <span>{t("customerIdLabel")}</span>
                <input
                  name="customerId"
                  defaultValue={filterCustomerId}
                  className={inputClass}
                />
              </label>
              <button type="submit" className={secondaryButtonClass}>
                {t("filter")}
              </button>
            </form>

            {requests.length === 0 ? (
              <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
                {t("requestsEmpty")}
              </p>
            ) : (
              <ul className="flex flex-col gap-4">
                {requests.map((request) => (
                  <RequestCard
                    key={request.id}
                    request={request}
                    timeZone={timeZone}
                    canReview={canReview}
                    canExecute={canExecute}
                  />
                ))}
              </ul>
            )}
          </>
        )}

        {canReview || canExecute ? (
          <div className={cardClass}>
            <h3 className="text-base font-semibold">{t("createAdminTitle")}</h3>
            <div className="mt-3">
              <CreateRequestForm />
            </div>
          </div>
        ) : null}
      </section>

      {canExecute ? (
        <section className="flex flex-col gap-4">
          <h2 className="text-lg font-semibold">{t("executionTitle")}</h2>
          <div className={cardClass}>
            <h3 className="text-base font-semibold">{t("exportAdminTitle")}</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              {t("exportAdminDescription")}
            </p>
            <div className="mt-3">
              <ExportCustomerForm timeZone={timeZone} />
            </div>
          </div>
          <div className={cardClass}>
            <h3 className="text-base font-semibold">{t("rectifyTitle")}</h3>
            <div className="mt-3">
              <RectifyCustomerForm />
            </div>
          </div>
          <div className={cardClass}>
            <h3 className="text-base font-semibold">{t("anonymizationTitle")}</h3>
            <div className="mt-3">
              <AnonymizeCustomerForm />
            </div>
          </div>
          <div className={cardClass}>
            <h3 className="text-base font-semibold">{t("reapplyTitle")}</h3>
            <div className="mt-3">
              <ReapplyAnonymizationsForm />
            </div>
          </div>
        </section>
      ) : null}

      {canRedactAudit ? (
        <section className="flex flex-col gap-4">
          <h2 className="text-lg font-semibold">{t("auditTitle")}</h2>
          <div className={cardClass}>
            <h3 className="text-base font-semibold">{t("redactAuditTitle")}</h3>
            <div className="mt-3">
              <RedactAuditForm />
            </div>
          </div>
        </section>
      ) : null}

      {canRetention ? (
        <section className="flex flex-col gap-4">
          <h2 className="text-lg font-semibold">{t("retentionTitle")}</h2>
          <div className={cardClass}>
            <h3 className="text-base font-semibold">{t("runRetentionTitle")}</h3>
            <p className="mt-1 text-sm text-muted-foreground">
              {t("retentionDescription")}
            </p>
            <div className="mt-3">
              <RunRetentionForm timeZone={timeZone} />
            </div>
          </div>
          <div className={cardClass}>
            <h3 className="text-base font-semibold">{t("newPolicyTitle")}</h3>
            <div className="mt-3">
              <CreatePolicyForm />
            </div>
          </div>
          {retentionPolicies.length === 0 ? (
            <p className="rounded-xl border border-dashed p-4 text-sm text-muted-foreground">
              {t("policiesEmpty")}
            </p>
          ) : (
            <ul className="flex flex-col gap-4">
              {retentionPolicies.map((policy) => (
                <PolicyCard key={policy.id} policy={policy} timeZone={timeZone} />
              ))}
            </ul>
          )}
          <div className={cardClass}>
            <h3 className="text-base font-semibold">{t("runsTitle")}</h3>
            {retentionRuns.length === 0 ? (
              <p className="mt-2 text-sm text-muted-foreground">
                {t("runsEmpty")}
              </p>
            ) : (
              <div className="mt-3 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead className="text-xs text-muted-foreground">
                    <tr>
                      <th className="pr-3 pb-2">{t("columns.date")}</th>
                      <th className="pr-3 pb-2">{t("columns.mode")}</th>
                      <th className="pr-3 pb-2">{t("columns.policy")}</th>
                      <th className="pr-3 pb-2">{t("columns.cutoff")}</th>
                      <th className="pb-2">{t("columns.counts")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {retentionRuns.map((run) => (
                      <tr key={run.id} className="border-t">
                        <td className="py-2 pr-3">
                          {formatDate(run.createdAt, timeZone)}
                        </td>
                        <td className="py-2 pr-3">
                          {run.mode === "dry_run"
                            ? t("modes.dryRun")
                            : t("modes.execute")}
                        </td>
                        <td className="py-2 pr-3 font-mono text-xs">
                          {run.policyId ?? t("allPolicies")}
                        </td>
                        <td className="py-2 pr-3">
                          {formatDate(run.cutoff, timeZone)}
                        </td>
                        <td className="py-2 font-mono text-xs">
                          {Object.entries(run.counts)
                            .map(([scope, count]) => `${scope}:${count}`)
                            .join(", ") || "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </section>
      ) : null}
    </div>
  );
}
