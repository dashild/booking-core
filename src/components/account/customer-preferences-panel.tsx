"use client";

import { useTranslations } from "next-intl";
import { useActionState } from "react";

import {
  recordMyConsentAction,
  updateMyPreferencesAction,
} from "../../app/cuenta/preferencias-actions";
import {
  INITIAL_CUSTOMER_EXTENSION_ACTION_STATE,
  type CustomerExtensionActionState,
} from "../../lib/customer-extension-action-types";
import {
  AccountNotice,
  accountInputClass,
  accountLabelClass,
  accountSecondaryButtonClass,
} from "./account-ui";
import { SubmitButton } from "./submit-button";

export type AccountPreferenceValues = {
  locale: string | null;
  channelEmail: boolean;
  channelInApp: boolean;
  remindersEnabled: boolean;
  securityAlerts: boolean;
};

export type AccountConsentDefinition = {
  id: string;
  slug: string;
  purpose: string;
  version: string;
  title: string;
  body: string;
  required: boolean;
};

export type AccountConsentRecord = {
  id: string;
  slug: string;
  version: string;
  granted: boolean;
  acceptedAt: string | null;
  withdrawnAt: string | null;
  source: string;
};

export type AccountVisibleField = {
  key: string;
  label: string;
  type: string;
  value: string;
};

function ActionFeedback({ state }: { state: CustomerExtensionActionState }) {
  if (!state.message) return null;
  return (
    <AccountNotice tone={state.status === "error" ? "error" : "success"}>
      {state.message}
    </AccountNotice>
  );
}

function ConsentCard({
  definition,
  current,
}: {
  definition: AccountConsentDefinition;
  current: AccountConsentRecord | null;
}) {
  const t = useTranslations("account.preferences");
  const [state, action] = useActionState(
    recordMyConsentAction,
    INITIAL_CUSTOMER_EXTENSION_ACTION_STATE,
  );
  const accepted =
    current?.granted === true && current.withdrawnAt === null;
  return (
    <article className="rounded-xl border border-white/10 bg-white/[0.03] p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-semibold text-[#f8f3ea]">{definition.title}</h3>
          <p className="mt-0.5 text-xs text-[#e7e1d6]/60">
            {t("version", { version: definition.version })}
            {definition.required ? t("requiredSuffix") : t("optionalSuffix")}
          </p>
        </div>
        <span
          className={`inline-flex rounded-full border px-2.5 py-1 text-xs font-semibold ${
            accepted
              ? "border-emerald-400/40 bg-emerald-400/10 text-emerald-200"
              : "border-amber-400/40 bg-amber-400/10 text-amber-200"
          }`}
        >
          {accepted
            ? t("accepted")
            : current?.withdrawnAt
              ? t("withdrawn")
              : t("notAccepted")}
        </span>
      </div>
      <p className="mt-3 text-sm leading-relaxed text-[#e7e1d6]/80">{definition.body}</p>
      <form action={action} className="mt-4 flex flex-wrap gap-2">
        <input type="hidden" name="slug" value={definition.slug} />
        <input type="hidden" name="version" value={definition.version} />
        <button
          type="submit"
          name="action"
          value="grant"
          className={accountSecondaryButtonClass}
        >
          {t("accept")}
        </button>
        <button
          type="submit"
          name="action"
          value="withdraw"
          className={accountSecondaryButtonClass}
        >
          {t("withdraw")}
        </button>
      </form>
      <div className="mt-3">
        <ActionFeedback state={state} />
      </div>
    </article>
  );
}

export function CustomerPreferencesPanel({
  preferences,
  consentDefinitions,
  consents,
  visibleFields,
}: {
  preferences: AccountPreferenceValues;
  consentDefinitions: AccountConsentDefinition[];
  consents: AccountConsentRecord[];
  visibleFields: AccountVisibleField[];
}) {
  const t = useTranslations("account.preferences");
  const localeOptions = useTranslations("common.localeOptions");
  const actions = useTranslations("common.actions");
  const [preferencesState, preferencesAction] = useActionState(
    updateMyPreferencesAction,
    INITIAL_CUSTOMER_EXTENSION_ACTION_STATE,
  );
  return (
    <div className="flex flex-col gap-8">
      <section aria-labelledby="preferences-heading" className="rounded-2xl border border-white/10 bg-[#171717] p-5 sm:p-6">
        <h2 id="preferences-heading" className="text-lg font-semibold text-[#f8f3ea]">
          {t("title")}
        </h2>
        <p className="mt-1 text-sm text-[#e7e1d6]/65">
          {t("description")}
        </p>
        <form action={preferencesAction} className="mt-5 flex flex-col gap-4">
          <label className={accountLabelClass}>
            <span>{t("localeLabel")}</span>
            <select
              name="locale"
              defaultValue={preferences.locale ?? ""}
              className={accountInputClass}
            >
              <option value="">{localeOptions("unset")}</option>
              <option value="es">{localeOptions("es")}</option>
              <option value="en">{localeOptions("en")}</option>
              <option value="es-ES">{localeOptions("esES")}</option>
              <option value="en-US">{localeOptions("enUS")}</option>
            </select>
          </label>
          <div className="grid gap-2 sm:grid-cols-2">
            {[
              { name: "channelEmail", label: t("channelEmail"), checked: preferences.channelEmail },
              { name: "channelInApp", label: t("channelInApp"), checked: preferences.channelInApp },
              { name: "remindersEnabled", label: t("reminders"), checked: preferences.remindersEnabled },
              { name: "securityAlerts", label: t("securityAlerts"), checked: preferences.securityAlerts },
            ].map((option) => (
              <label key={option.name} className="flex min-h-11 items-center gap-3 text-sm text-[#e7e1d6]">
                <input
                  type="checkbox"
                  name={option.name}
                  defaultChecked={option.checked}
                  className="size-5 shrink-0 accent-[#f59e0b]"
                />
                <span>{option.label}</span>
              </label>
            ))}
          </div>
          <ActionFeedback state={preferencesState} />
          <div>
            <SubmitButton pendingText={actions("saving")}>{t("save")}</SubmitButton>
          </div>
        </form>
      </section>

      <section aria-labelledby="consents-heading" className="rounded-2xl border border-white/10 bg-[#171717] p-5 sm:p-6">
        <h2 id="consents-heading" className="text-lg font-semibold text-[#f8f3ea]">
          {t("consentsTitle")}
        </h2>
        <p className="mt-1 text-sm text-[#e7e1d6]/65">
          {t("consentsDescription")}
        </p>
        <div className="mt-5 flex flex-col gap-3">
          {consentDefinitions.length === 0 ? (
            <p className="text-sm text-[#e7e1d6]/65">{t("consentsEmpty")}</p>
          ) : (
            consentDefinitions.map((definition) => {
              const current =
                consents.find(
                  (record) =>
                    record.slug === definition.slug &&
                    record.version === definition.version,
                ) ?? null;
              return (
                <ConsentCard
                  key={`${definition.slug}-${definition.version}`}
                  definition={definition}
                  current={current}
                />
              );
            })
          )}
        </div>
      </section>

      {consents.length > 0 ? (
        <section aria-labelledby="consent-history-heading" className="rounded-2xl border border-white/10 bg-[#171717] p-5 sm:p-6">
          <h2 id="consent-history-heading" className="text-lg font-semibold text-[#f8f3ea]">
            {t("historyTitle")}
          </h2>
          <ul className="mt-4 flex flex-col gap-2 text-sm text-[#e7e1d6]/80">
            {consents.map((record) => (
              <li key={record.id} className="flex flex-wrap justify-between gap-2 border-b border-white/10 pb-2 last:border-b-0">
                <span>
                  {t("historyEntry", {
                    slug: record.slug,
                    version: record.version,
                    status: record.granted ? t("accepted") : t("withdrawn"),
                  })}
                </span>
                <span className="text-xs text-[#e7e1d6]/55">
                  {(record.withdrawnAt ?? record.acceptedAt ?? "").slice(0, 10)}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section aria-labelledby="visible-fields-heading" className="rounded-2xl border border-white/10 bg-[#171717] p-5 sm:p-6">
        <h2 id="visible-fields-heading" className="text-lg font-semibold text-[#f8f3ea]">
          {t("visibleTitle")}
        </h2>
        <p className="mt-1 text-sm text-[#e7e1d6]/65">
          {t("visibleDescription")}
        </p>
        {visibleFields.length === 0 ? (
          <p className="mt-4 text-sm text-[#e7e1d6]/65">
            {t("visibleEmpty")}
          </p>
        ) : (
          <dl className="mt-4 grid gap-3 sm:grid-cols-2">
            {visibleFields.map((field) => (
              <div key={field.key} className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <dt className="text-xs uppercase tracking-wide text-[#e7e1d6]/55">
                  {field.label}
                </dt>
                <dd className="mt-1 text-sm text-[#f8f3ea]">{field.value}</dd>
              </div>
            ))}
          </dl>
        )}
      </section>
    </div>
  );
}
