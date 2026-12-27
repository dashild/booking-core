"use client";

import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useActionState } from "react";

import {
  cancelOwnPrivacyRequestAction,
  createOwnPrivacyRequestAction,
  requestOwnPrivacyExportAction,
} from "../../app/cuenta/privacidad/actions";
import {
  INITIAL_CUSTOMER_PRIVACY_ACTION_STATE,
  type CustomerPrivacyActionState,
} from "../../lib/privacy-action-types";
import {
  PRIVACY_REQUEST_TYPE_LABELS,
  privacyRequestStatusLabel,
  privacyRequestTypeLabel,
} from "../../lib/privacy-ui";
import {
  AccountNotice,
  accountCardClass,
  accountInputClass,
  accountLabelClass,
  accountSecondaryButtonClass,
} from "./account-ui";
import { SubmitButton } from "./submit-button";

export interface OwnPrivacyRequestView {
  id: string;
  type: string;
  status: string;
  reason: string;
  resolution: string | null;
  createdAt: string;
  requestedAt: string;
  executedAt: string | null;
  canCancel: boolean;
}

export interface CustomerConsentView {
  id: string;
  slug: string;
  purpose: string;
  version: string;
  granted: boolean;
  acceptedAt: string | null;
  withdrawnAt: string | null;
  createdAt: string;
}

const REQUEST_TYPES = [
  "export",
  "rectification",
  "erasure",
  "anonymization",
  "access",
  "portability",
] as const;

function formatDate(value: string | null, locale = "es-ES"): string {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  try {
    return new Intl.DateTimeFormat(locale, {
      dateStyle: "medium",
      timeStyle: "short",
    }).format(date);
  } catch {
    return value;
  }
}

function StateMessage({ state }: { state: CustomerPrivacyActionState }) {
  if (state.status === "success" && state.message) {
    return <AccountNotice>{state.message}</AccountNotice>;
  }
  if (state.status === "error" && state.message) {
    return <AccountNotice tone="error">{state.message}</AccountNotice>;
  }
  return null;
}

function CancelOwnRequestForm({ requestId }: { requestId: string }) {
  const t = useTranslations("privacy.customer");
  const [state, formAction] = useActionState(
    cancelOwnPrivacyRequestAction,
    INITIAL_CUSTOMER_PRIVACY_ACTION_STATE,
  );
  return (
    <form action={formAction} className="mt-3 flex flex-col gap-2">
      <input type="hidden" name="requestId" value={requestId} />
      <label className={accountLabelClass}>
        <span className="text-xs font-normal text-[color:var(--tpl-muted)]">
          {t("cancelReasonLabel")}
        </span>
        <input
          name="reason"
          type="text"
          maxLength={1000}
          className={accountInputClass}
        />
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" className={accountSecondaryButtonClass}>
          {t("cancelRequest")}
        </button>
        {state.status === "error" && state.message ? (
          <span role="alert" className="text-xs text-[color:var(--tpl-danger)]">
            {state.message}
          </span>
        ) : null}
      </div>
    </form>
  );
}

export function PrivacyCenter({
  requests,
  consents,
  hasCustomer,
}: {
  requests: OwnPrivacyRequestView[];
  consents: CustomerConsentView[];
  hasCustomer: boolean;
}) {
  const t = useTranslations("privacy.customer");
  const privacyT = useTranslations("privacy");
  const requestsT = useTranslations("privacy.requests");
  const consentsT = useTranslations("privacy.consents");
  const locale = useLocale();
  const dateLocale = locale === "en" ? "en-US" : "es-ES";
  const [createState, createAction] = useActionState(
    createOwnPrivacyRequestAction,
    INITIAL_CUSTOMER_PRIVACY_ACTION_STATE,
  );
  const [exportState, exportAction] = useActionState(
    requestOwnPrivacyExportAction,
    INITIAL_CUSTOMER_PRIVACY_ACTION_STATE,
  );
  const TYPE_KEYS = {
    export: "types.export",
    rectification: "types.rectification",
    erasure: "types.erasure",
    anonymization: "types.anonymization",
    access: "types.access",
    portability: "types.portability",
    restriction: "types.restriction",
    objection: "types.objection",
  } as const;
  const STATUS_KEYS = {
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
  const PURPOSE_KEYS = {
    service: "purposes.service",
    reminders: "purposes.reminders",
    marketing: "purposes.marketing",
    cookies: "purposes.cookies",
  } as const;
  const typeLabel = (value: string) => {
    const key = TYPE_KEYS[value as keyof typeof TYPE_KEYS];
    return key ? requestsT(key) : privacyRequestTypeLabel(value);
  };
  const statusLabel = (value: string) => {
    const key = STATUS_KEYS[value as keyof typeof STATUS_KEYS];
    return key ? requestsT(key) : privacyRequestStatusLabel(value);
  };
  const purposeLabel = (value: string) => {
    const key = PURPOSE_KEYS[value as keyof typeof PURPOSE_KEYS];
    return key ? consentsT(key) : value;
  };

  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="privacy-export-heading" className={accountCardClass}>
        <h2
          id="privacy-export-heading"
          className="tpl-display text-3xl leading-none text-[color:var(--tpl-text)]"
        >
          {privacyT("export.title")}
        </h2>
        <p className="mt-2 text-sm text-[color:var(--tpl-muted)]">
          {t("exportDescription")}
        </p>
        <form action={exportAction} className="mt-4 flex flex-col gap-3">
          <div>
            <SubmitButton variant="secondary" pendingText={t("preparing")}>
              {privacyT("export.request")}
            </SubmitButton>
          </div>
          <StateMessage state={exportState} />
          {exportState.status === "success" && exportState.downloadUrl ? (
            <div className="flex flex-col gap-1 rounded-xl border border-[color:var(--tpl-primary-border)] bg-[color:var(--tpl-primary-soft)] p-4 text-sm">
              <a
                href={exportState.downloadUrl}
                className="font-semibold text-[color:var(--tpl-accent)] underline underline-offset-4 hover:text-[color:var(--tpl-primary)]"
              >
                {t("downloadJson")}
              </a>
              {exportState.expiresAt ? (
                <span className="text-xs text-[color:var(--tpl-muted)]">
                  {t("expiresAt", { date: formatDate(exportState.expiresAt, dateLocale) })}
                </span>
              ) : null}
            </div>
          ) : null}
        </form>
      </section>

      <section aria-labelledby="privacy-new-request-heading" className={accountCardClass}>
        <h2
          id="privacy-new-request-heading"
          className="tpl-display text-3xl leading-none text-[color:var(--tpl-text)]"
        >
          {requestsT("create")}
        </h2>
        <p className="mt-2 text-sm text-[color:var(--tpl-muted)]">
          {t("newRequestDescription")}
        </p>
        {hasCustomer ? (
          <form action={createAction} className="mt-4 flex flex-col gap-4">
            <label className={accountLabelClass}>
              <span>{requestsT("typeLabel")}</span>
              <select
                name="type"
                defaultValue="access"
                required
                className={accountInputClass}
              >
                {REQUEST_TYPES.map((type) => (
                  <option key={type} value={type} className="bg-[color:var(--tpl-surface)]">
                    {PRIVACY_REQUEST_TYPE_LABELS[type]}
                  </option>
                ))}
              </select>
            </label>
            <label className={accountLabelClass}>
              <span>{requestsT("reasonLabel")}</span>
              <textarea
                name="reason"
                required
                maxLength={1000}
                rows={4}
                className={accountInputClass}
              />
            </label>
            <StateMessage state={createState} />
            <div>
              <SubmitButton pendingText={t("sending")}>
                {requestsT("submit")}
              </SubmitButton>
            </div>
          </form>
        ) : (
          <AccountNotice tone="info">
            {t("noCustomer")}
          </AccountNotice>
        )}
      </section>

      <section aria-labelledby="privacy-requests-heading" className={accountCardClass}>
        <h2
          id="privacy-requests-heading"
          className="tpl-display text-3xl leading-none text-[color:var(--tpl-text)]"
        >
          {t("myRequestsTitle")}
        </h2>
        {requests.length === 0 ? (
          <p className="mt-3 rounded-xl border border-dashed border-[color:var(--tpl-control-border)] bg-[color:var(--tpl-card)] p-4 text-sm text-[color:var(--tpl-muted)]">
            {requestsT("empty")}
          </p>
        ) : (
          <ul className="mt-4 flex flex-col gap-4">
            {requests.map((request) => (
              <li
                key={request.id}
                className="rounded-xl border border-[color:var(--tpl-border)] bg-[color:var(--tpl-card)] p-4"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="rounded-full border border-[color:var(--tpl-primary-border)] bg-[color:var(--tpl-primary-soft)] px-2.5 py-1 text-xs font-semibold text-[color:var(--tpl-accent)]">
                      {typeLabel(request.type)}
                    </span>
                    <span className="rounded-full border border-[color:var(--tpl-control-border)] px-2.5 py-1 text-xs font-medium text-[color:var(--tpl-muted)]">
                      {statusLabel(request.status)}
                    </span>
                  </div>
                  <span className="text-xs text-[color:var(--tpl-muted)]">
                    {t("createdAt", { date: formatDate(request.createdAt, dateLocale) })}
                  </span>
                </div>
                <p className="mt-2 whitespace-pre-wrap text-sm text-[color:var(--tpl-text)]">
                  {request.reason}
                </p>
                {request.resolution ? (
                  <p className="mt-2 text-sm text-[color:var(--tpl-muted)]">
                    {t("resolution", { resolution: request.resolution })}
                  </p>
                ) : null}
                {request.executedAt ? (
                  <p className="mt-1 text-xs text-[color:var(--tpl-muted)]">
                    {t("executedAt", { date: formatDate(request.executedAt, dateLocale) })}
                  </p>
                ) : null}
                {request.canCancel ? (
                  <CancelOwnRequestForm requestId={request.id} />
                ) : null}
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="privacy-consents-heading" className={accountCardClass}>
        <h2
          id="privacy-consents-heading"
          className="tpl-display text-3xl leading-none text-[color:var(--tpl-text)]"
        >
          {t("consentsTitle")}
        </h2>
        {consents.length === 0 ? (
          <p className="mt-3 text-sm text-[color:var(--tpl-muted)]">
            {t("consentsEmpty")}
          </p>
        ) : (
          <ul className="mt-4 flex flex-col gap-3">
            {consents.map((consent) => (
              <li
                key={consent.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-[color:var(--tpl-border)] bg-[color:var(--tpl-card)] p-3 text-sm"
              >
                <div>
                  <p className="font-medium text-[color:var(--tpl-text)]">
                    {consent.slug}
                    {consent.version ? ` · v${consent.version}` : ""}
                  </p>
                  <p className="text-xs text-[color:var(--tpl-muted)]">
                    {t("purpose", { purpose: purposeLabel(consent.purpose) })}
                  </p>
                </div>
                <span
                  className={`rounded-full border px-2.5 py-1 text-xs font-medium ${
                    consent.granted
                      ? "border-[color:var(--tpl-success-border)] bg-[color:var(--tpl-success-bg)] text-[color:var(--tpl-success)]"
                      : "border-[color:var(--tpl-control-border)] bg-[color:var(--tpl-field-bg)] text-[color:var(--tpl-muted)]"
                  }`}
                >
                  {consent.granted ? consentsT("granted") : consentsT("withdrawn")}
                </span>
              </li>
            ))}
          </ul>
        )}
        <p className="mt-4 text-xs text-[color:var(--tpl-muted)]">
          {t.rich("legalLinks", {
            privacy: (chunks) => (
              <Link
                href="/privacidad"
                className="font-medium text-[color:var(--tpl-primary)] underline underline-offset-4 hover:text-[color:var(--tpl-accent)]"
              >
                {chunks}
              </Link>
            ),
            terms: (chunks) => (
              <Link
                href="/terminos"
                className="font-medium text-[color:var(--tpl-primary)] underline underline-offset-4 hover:text-[color:var(--tpl-accent)]"
              >
                {chunks}
              </Link>
            ),
            cookies: (chunks) => (
              <Link
                href="/cookies"
                className="font-medium text-[color:var(--tpl-primary)] underline underline-offset-4 hover:text-[color:var(--tpl-accent)]"
              >
                {chunks}
              </Link>
            ),
          })}
        </p>
      </section>
    </div>
  );
}
