"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useActionState } from "react";

import {
  addCustomerContactAction,
  attachBookingBeneficiaryAction,
  recordCustomerConsentAction,
  removeCustomerContactAction,
  saveConsentDefinitionAction,
  saveCustomFieldDefinitionAction,
  saveCustomerCustomFieldValuesAction,
  setPrimaryCustomerContactAction,
  startContactVerificationAction,
  updateCustomerContactAction,
  updateCustomerPreferencesAction,
  verifyBookingBeneficiaryTokenAction,
  verifyContactCodeAction,
} from "../../app/dashboard/clientes-extensiones/actions";
import {
  INITIAL_CUSTOMER_EXTENSION_ACTION_STATE,
  type CustomerExtensionActionState,
} from "../../lib/customer-extension-action-types";
import type {
  PanelConsentDefinitionDTO,
  PanelCustomerExtensionPermissions,
  PanelFieldDefinitionDTO,
  PanelSelectedContactDTO,
  PanelSelectedCustomerDTO,
} from "../../lib/customer-extension-ui-types";

const inputClass =
  "min-h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm";
const labelClass = "flex flex-col gap-1.5 text-sm font-medium";
const buttonClass =
  "inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50";
const secondaryButtonClass =
  "inline-flex min-h-11 items-center justify-center rounded-md border border-input px-4 text-sm font-medium hover:bg-accent hover:text-accent-foreground disabled:opacity-50";
const dangerButtonClass =
  "inline-flex min-h-10 items-center justify-center rounded-md border border-destructive/40 px-3 text-sm font-medium text-destructive hover:bg-destructive/10 disabled:opacity-50";
const sectionClass = "flex flex-col gap-4 rounded-xl border p-5";

const FIELD_TYPE_KEYS = {
  text: "field.types.text",
  number: "field.types.number",
  date: "field.types.date",
  boolean: "field.types.boolean",
  select: "field.types.select",
} as const;

const CONSENT_PURPOSE_KEYS = {
  service: "consentDef.purposes.service",
  marketing: "consentDef.purposes.marketing",
  cookies: "consentDef.purposes.cookies",
} as const;

function ActionNotice({ state }: { state: CustomerExtensionActionState }) {
  if (!state.message) return null;
  const error = state.status === "error";
  return (
    <p
      role={error ? "alert" : "status"}
      className={`rounded-md border px-3 py-2 text-sm ${
        error
          ? "border-destructive/30 bg-destructive/10 text-destructive"
          : "border-primary/30 bg-primary/10"
      }`}
    >
      {state.message}
    </p>
  );
}

function Field({
  label,
  hint,
  children,
}: {
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  return (
    <label className={labelClass}>
      <span>{label}</span>
      {children}
      {hint ? (
        <span className="text-xs font-normal text-muted-foreground">{hint}</span>
      ) : null}
    </label>
  );
}

function Toggle({
  name,
  label,
  defaultChecked,
}: {
  name: string;
  label: string;
  defaultChecked: boolean;
}) {
  return (
    <label className="flex min-h-11 items-center gap-3 text-sm">
      <input
        type="checkbox"
        name={name}
        defaultChecked={defaultChecked}
        className="size-5 shrink-0 accent-primary"
      />
      <span>{label}</span>
    </label>
  );
}

function FieldDefinitionForm({ definition }: { definition?: PanelFieldDefinitionDTO }) {
  const t = useTranslations("panel.extensions");
  const [state, action] = useActionState(
    saveCustomFieldDefinitionAction,
    INITIAL_CUSTOMER_EXTENSION_ACTION_STATE,
  );
  return (
    <form action={action} className="flex flex-col gap-4">
      {definition ? <input type="hidden" name="id" value={definition.id} /> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("field.keyLabel")} hint={t("field.keyHint")}>
          <input
            name="key"
            required
            maxLength={64}
            defaultValue={definition?.key ?? ""}
            pattern="[a-z][a-z0-9_-]{0,63}"
            className={inputClass}
          />
        </Field>
        <Field label={t("field.typeLabel")}>
          <select name="type" defaultValue={definition?.type ?? "text"} className={inputClass}>
            <option value="text">{t("field.types.text")}</option>
            <option value="number">{t("field.types.number")}</option>
            <option value="date">{t("field.types.date")}</option>
            <option value="boolean">{t("field.types.boolean")}</option>
            <option value="select">{t("field.types.select")}</option>
          </select>
        </Field>
        <Field label={t("field.labelEs")}>
          <input
            name="labelEs"
            required
            maxLength={120}
            defaultValue={definition?.labelEs ?? ""}
            className={inputClass}
          />
        </Field>
        <Field label={t("field.labelEn")}>
          <input
            name="labelEn"
            maxLength={120}
            defaultValue={definition?.labelEn ?? ""}
            className={inputClass}
          />
        </Field>
        <Field label={t("field.displayOrder")}>
          <input
            name="displayOrder"
            type="number"
            min={0}
            max={10000}
            defaultValue={String(definition?.displayOrder ?? 0)}
            className={inputClass}
          />
        </Field>
      </div>
      <Field
        label={t("field.optionsLabel")}
        hint={t("field.optionsHint")}
      >
        <textarea
          name="options"
          rows={3}
          defaultValue={definition?.optionsText ?? ""}
          className={inputClass}
        />
      </Field>
      <div className="grid gap-2 sm:grid-cols-3">
        <Toggle name="required" label={t("field.required")} defaultChecked={definition?.required ?? false} />
        <Toggle
          name="visibleToCustomer"
          label={t("field.visibleToCustomer")}
          defaultChecked={definition?.visibleToCustomer ?? false}
        />
        <Toggle name="active" label={t("field.active")} defaultChecked={definition?.active ?? true} />
      </div>
      <ActionNotice state={state} />
      <div>
        <button type="submit" className={buttonClass}>
          {definition ? t("field.saveField") : t("field.createField")}
        </button>
      </div>
    </form>
  );
}

function ConsentDefinitionForm({
  definition,
}: {
  definition?: PanelConsentDefinitionDTO;
}) {
  const t = useTranslations("panel.extensions");
  const [state, action] = useActionState(
    saveConsentDefinitionAction,
    INITIAL_CUSTOMER_EXTENSION_ACTION_STATE,
  );
  return (
    <form action={action} className="flex flex-col gap-4">
      {definition ? <input type="hidden" name="id" value={definition.id} /> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("consentDef.slug")}>
          <input
            name="slug"
            required
            maxLength={64}
            defaultValue={definition?.slug ?? ""}
            className={inputClass}
          />
        </Field>
        <Field label={t("consentDef.purpose")}>
          <select
            name="purpose"
            defaultValue={definition?.purpose ?? "marketing"}
            className={inputClass}
          >
            <option value="service">{t("consentDef.purposes.service")}</option>
            <option value="marketing">{t("consentDef.purposes.marketing")}</option>
            <option value="cookies">{t("consentDef.purposes.cookies")}</option>
          </select>
        </Field>
        <Field label={t("consentDef.version")}>
          <input
            name="version"
            required
            maxLength={32}
            defaultValue={definition?.version ?? "1.0"}
            className={inputClass}
          />
        </Field>
        <div className="grid gap-2 sm:grid-cols-2">
          <Toggle name="required" label={t("consentDef.required")} defaultChecked={definition?.required ?? false} />
          <Toggle name="active" label={t("consentDef.active")} defaultChecked={definition?.active ?? true} />
        </div>
        <Field label={t("consentDef.titleEs")}>
          <input
            name="titleEs"
            required
            maxLength={200}
            defaultValue={definition?.titleEs ?? ""}
            className={inputClass}
          />
        </Field>
        <Field label={t("consentDef.titleEn")}>
          <input
            name="titleEn"
            required
            maxLength={200}
            defaultValue={definition?.titleEn ?? ""}
            className={inputClass}
          />
        </Field>
      </div>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("consentDef.bodyEs")}>
          <textarea
            name="bodyEs"
            required
            rows={4}
            maxLength={5000}
            defaultValue={definition?.bodyEs ?? ""}
            className={inputClass}
          />
        </Field>
        <Field label={t("consentDef.bodyEn")}>
          <textarea
            name="bodyEn"
            required
            rows={4}
            maxLength={5000}
            defaultValue={definition?.bodyEn ?? ""}
            className={inputClass}
          />
        </Field>
      </div>
      <ActionNotice state={state} />
      <div>
        <button type="submit" className={buttonClass}>
          {definition ? t("consentDef.save") : t("consentDef.create")}
        </button>
      </div>
    </form>
  );
}

function CustomerValuesForm({
  customerId,
  definitions,
  values,
}: {
  customerId: string;
  definitions: PanelFieldDefinitionDTO[];
  values: PanelSelectedCustomerDTO["values"];
}) {
  const t = useTranslations("panel.extensions");
  const common = useTranslations("common.actions");
  const [state, action] = useActionState(
    saveCustomerCustomFieldValuesAction,
    INITIAL_CUSTOMER_EXTENSION_ACTION_STATE,
  );
  const valueByKey = new Map(values.map((entry) => [entry.key, entry.value]));
  const activeDefinitions = definitions.filter((definition) => definition.active);
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="customerId" value={customerId} />
      {activeDefinitions.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {t("values.empty")}
        </p>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2">
          {activeDefinitions.map((definition) => {
            const stored = valueByKey.get(definition.key) ?? "";
            const fieldName = `field_${definition.key}`;
            if (definition.type === "boolean") {
              return (
                <Field key={definition.id} label={definition.labelEs || definition.key}>
                  <select
                    name={fieldName}
                    defaultValue={stored === "" ? "" : stored}
                    className={inputClass}
                  >
                    <option value="">{t("values.noValue")}</option>
                    <option value="true">{common("yes")}</option>
                    <option value="false">{common("no")}</option>
                  </select>
                </Field>
              );
            }
            if (definition.type === "select") {
              return (
                <Field key={definition.id} label={definition.labelEs || definition.key}>
                  <select name={fieldName} defaultValue={stored} className={inputClass}>
                    <option value="">{t("values.noValue")}</option>
                    {definition.options.map((option) => (
                      <option key={option.value} value={option.value}>
                        {option.labelEs || option.value}
                      </option>
                    ))}
                  </select>
                </Field>
              );
            }
            return (
              <Field key={definition.id} label={definition.labelEs || definition.key}>
                <input
                  name={fieldName}
                  type={definition.type === "date" ? "date" : definition.type === "number" ? "number" : "text"}
                  defaultValue={stored}
                  className={inputClass}
                />
              </Field>
            );
          })}
        </div>
      )}
      <ActionNotice state={state} />
      <div>
        <button type="submit" className={buttonClass}>
          {t("values.save")}
        </button>
      </div>
    </form>
  );
}

function CustomerPreferencesForm({
  customerId,
  preferences,
}: {
  customerId: string;
  preferences: PanelSelectedCustomerDTO["preferences"];
}) {
  const t = useTranslations("panel.extensions");
  const localeOptions = useTranslations("common.localeOptions");
  const [state, action] = useActionState(
    updateCustomerPreferencesAction,
    INITIAL_CUSTOMER_EXTENSION_ACTION_STATE,
  );
  return (
    <form action={action} className="flex flex-col gap-4">
      <input type="hidden" name="customerId" value={customerId} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("preferences.localeLabel")}>
          <select
            name="locale"
            defaultValue={preferences.locale ?? ""}
            className={inputClass}
          >
            <option value="">{localeOptions("unset")}</option>
            <option value="es">{localeOptions("es")}</option>
            <option value="en">{localeOptions("en")}</option>
            <option value="es-ES">{localeOptions("esES")}</option>
            <option value="en-US">{localeOptions("enUS")}</option>
          </select>
        </Field>
      </div>
      <div className="grid gap-2 sm:grid-cols-2">
        <Toggle
          name="channelEmail"
          label={t("preferences.channelEmail")}
          defaultChecked={preferences.channelEmail}
        />
        <Toggle
          name="channelInApp"
          label={t("preferences.channelInApp")}
          defaultChecked={preferences.channelInApp}
        />
        <Toggle
          name="remindersEnabled"
          label={t("preferences.reminders")}
          defaultChecked={preferences.remindersEnabled}
        />
        <Toggle
          name="securityAlerts"
          label={t("preferences.securityAlerts")}
          defaultChecked={preferences.securityAlerts}
        />
      </div>
      <ActionNotice state={state} />
      <div>
        <button type="submit" className={buttonClass}>
          {t("preferences.save")}
        </button>
      </div>
    </form>
  );
}

function CustomerConsentForm({
  customerId,
  definitions,
}: {
  customerId: string;
  definitions: PanelConsentDefinitionDTO[];
}) {
  const t = useTranslations("panel.extensions");
  const [state, action] = useActionState(
    recordCustomerConsentAction,
    INITIAL_CUSTOMER_EXTENSION_ACTION_STATE,
  );
  const active = definitions.filter((definition) => definition.active);
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="customerId" value={customerId} />
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t("consentForm.label")}>
          <select name="slug" required className={inputClass}>
            {active.map((definition) => (
              <option key={definition.id} value={definition.slug}>
                {definition.titleEs || definition.slug} (v{definition.version})
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="flex flex-wrap gap-2">
        <button type="submit" name="action" value="grant" className={buttonClass}>
          {t("consentForm.grant")}
        </button>
        <button
          type="submit"
          name="action"
          value="withdraw"
          className={secondaryButtonClass}
        >
          {t("consentForm.withdraw")}
        </button>
      </div>
      <ActionNotice state={state} />
    </form>
  );
}

function ContactItem({
  contact,
  canEdit,
}: {
  contact: PanelSelectedContactDTO;
  canEdit: boolean;
}) {
  const t = useTranslations("panel.extensions");
  const [updateState, updateAction] = useActionState(
    updateCustomerContactAction,
    INITIAL_CUSTOMER_EXTENSION_ACTION_STATE,
  );
  const [primaryState, primaryAction] = useActionState(
    setPrimaryCustomerContactAction,
    INITIAL_CUSTOMER_EXTENSION_ACTION_STATE,
  );
  const [removeState, removeAction] = useActionState(
    removeCustomerContactAction,
    INITIAL_CUSTOMER_EXTENSION_ACTION_STATE,
  );
  const [startState, startAction] = useActionState(
    startContactVerificationAction,
    INITIAL_CUSTOMER_EXTENSION_ACTION_STATE,
  );
  const [verifyState, verifyAction] = useActionState(
    verifyContactCodeAction,
    INITIAL_CUSTOMER_EXTENSION_ACTION_STATE,
  );
  return (
    <article className="flex flex-col gap-3 rounded-lg border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="font-medium">
            {contact.type === "email" ? t("contact.email") : t("contact.phone")}: {contact.value}
          </p>
          <p className="text-xs text-muted-foreground">
            {contact.isPrimary ? t("contact.primary") : t("contact.secondary")} ·{" "}
            {contact.verifiedAt ? t("contact.verified") : t("contact.unverified")}
            {contact.verificationSource ? ` (${contact.verificationSource})` : ""}
          </p>
        </div>
      </div>
      {canEdit ? (
        <>
          <form action={updateAction} className="grid gap-2 sm:grid-cols-3">
            <input type="hidden" name="contactId" value={contact.id} />
            <input
              name="value"
              type={contact.type === "email" ? "email" : "tel"}
              defaultValue={contact.value}
              aria-label={t("contact.valueLabel")}
              className={inputClass}
            />
            <input
              name="evidence"
              placeholder={t("contact.evidencePlaceholder")}
              aria-label={t("contact.evidenceLabel")}
              className={inputClass}
            />
            <button type="submit" className={secondaryButtonClass}>
              {t("contact.saveContact")}
            </button>
          </form>
          <div className="flex flex-wrap gap-2">
            {!contact.isPrimary ? (
              <form action={primaryAction}>
                <input type="hidden" name="contactId" value={contact.id} />
                <button type="submit" className={secondaryButtonClass}>
                  {t("contact.makePrimary")}
                </button>
              </form>
            ) : null}
            <form action={startAction}>
              <input type="hidden" name="contactId" value={contact.id} />
              <button type="submit" className={secondaryButtonClass}>
                {t("contact.sendVerification")}
              </button>
            </form>
            {!contact.isPrimary ? (
              <form action={removeAction}>
                <input type="hidden" name="contactId" value={contact.id} />
                <button type="submit" className={dangerButtonClass}>
                  {t("contact.removeContact")}
                </button>
              </form>
            ) : null}
          </div>
          {startState.verificationCode && verifyState.status !== "success" ? (
            <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
              <p>
                {t("contact.verificationCode")} <strong>{startState.verificationCode}</strong>
              </p>
              <p className="mt-1">
                {t("contact.linkToken")} <code className="break-all">{startState.verificationToken}</code>
              </p>
              <p className="mt-1 text-xs">
                {t("contact.shownOnce", { date: startState.expiresAt ?? "—" })}
              </p>
            </div>
          ) : null}
          <form action={verifyAction} className="grid gap-2 sm:grid-cols-3">
            <input
              key={`verification-${startState.verificationId ?? "none"}`}
              name="verificationId"
              placeholder={t("contact.verificationIdPlaceholder")}
              aria-label={t("contact.verificationIdLabel")}
              defaultValue={startState.verificationId ?? ""}
              className={inputClass}
            />
            <input
              name="code"
              inputMode="numeric"
              pattern="[0-9]{6}"
              maxLength={6}
              placeholder={t("contact.codePlaceholder")}
              aria-label={t("contact.codeLabel")}
              className={inputClass}
            />
            <button type="submit" className={secondaryButtonClass}>
              {t("contact.verifyCode")}
            </button>
          </form>
          <div className="flex flex-col gap-1">
            <ActionNotice state={updateState} />
            <ActionNotice state={primaryState} />
            <ActionNotice state={removeState} />
            <ActionNotice state={startState} />
            <ActionNotice state={verifyState} />
          </div>
        </>
      ) : null}
    </article>
  );
}

function AddContactForm({ customerId }: { customerId: string }) {
  const t = useTranslations("panel.extensions");
  const [state, action] = useActionState(
    addCustomerContactAction,
    INITIAL_CUSTOMER_EXTENSION_ACTION_STATE,
  );
  return (
    <form action={action} className="flex flex-col gap-3">
      <input type="hidden" name="customerId" value={customerId} />
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label={t("contact.addType")}>
          <select name="type" defaultValue="email" className={inputClass}>
            <option value="email">{t("contact.email")}</option>
            <option value="phone">{t("contact.phone")}</option>
          </select>
        </Field>
        <Field label={t("contact.addValue")}>
          <input name="value" required maxLength={254} className={inputClass} />
        </Field>
        <Field label={t("contact.addEvidence")}>
          <input name="evidence" maxLength={500} className={inputClass} />
        </Field>
      </div>
      <Toggle name="isPrimary" label={t("contact.makePrimaryCheckbox")} defaultChecked={false} />
      <ActionNotice state={state} />
      <div>
        <button type="submit" className={buttonClass}>
          {t("contact.addContact")}
        </button>
      </div>
    </form>
  );
}

function ThirdPartySection({
  enabled,
  canManage,
}: {
  enabled: boolean;
  canManage: boolean;
}) {
  const t = useTranslations("panel.extensions");
  const [attachState, attachAction] = useActionState(
    attachBookingBeneficiaryAction,
    INITIAL_CUSTOMER_EXTENSION_ACTION_STATE,
  );
  const [verifyState, verifyAction] = useActionState(
    verifyBookingBeneficiaryTokenAction,
    INITIAL_CUSTOMER_EXTENSION_ACTION_STATE,
  );
  if (!enabled) {
    return (
      <p
        role="status"
        className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-300"
      >
        {t("thirdParty.disabled")}
      </p>
    );
  }
  if (!canManage) {
    return (
      <p className="text-sm text-muted-foreground">
        {t("thirdParty.permission")}
      </p>
    );
  }
  return (
    <div className="flex flex-col gap-6">
      <form action={attachAction} className="flex flex-col gap-3">
        <h3 className="text-sm font-semibold">{t("thirdParty.attachTitle")}</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("thirdParty.bookingId")}>
            <input name="bookingId" required maxLength={64} className={inputClass} />
          </Field>
          <Field label={t("thirdParty.firstName")}>
            <input name="firstName" required maxLength={120} className={inputClass} />
          </Field>
          <Field label={t("thirdParty.lastName")}>
            <input name="lastName" required maxLength={120} className={inputClass} />
          </Field>
          <Field label={t("thirdParty.emailOrPhone")}>
            <input name="email" type="email" maxLength={254} className={inputClass} />
          </Field>
          <Field label={t("thirdParty.phone")}>
            <input name="phone" maxLength={32} className={inputClass} />
          </Field>
        </div>
        <ActionNotice state={attachState} />
        {attachState.beneficiaryToken ? (
          <div className="rounded-md border border-amber-500/40 bg-amber-500/10 p-3 text-sm">
            <p>
              {t("thirdParty.accessToken")}{" "}
              <code className="break-all">{attachState.beneficiaryToken}</code>
            </p>
            <p className="mt-1 text-xs">
              {t("thirdParty.shownOnce", { date: attachState.beneficiaryExpiresAt ?? "—" })}
            </p>
          </div>
        ) : null}
        <div>
          <button type="submit" className={buttonClass}>
            {t("thirdParty.attach")}
          </button>
        </div>
      </form>
      <form action={verifyAction} className="flex flex-col gap-3">
        <h3 className="text-sm font-semibold">{t("thirdParty.verifyTitle")}</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t("thirdParty.bookingId")}>
            <input name="bookingId" required maxLength={64} className={inputClass} />
          </Field>
          <Field label={t("thirdParty.tokenLabel")}>
            <input name="token" required maxLength={256} className={inputClass} />
          </Field>
        </div>
        <ActionNotice state={verifyState} />
        <div>
          <button type="submit" className={buttonClass}>
            {t("thirdParty.verifyToken")}
          </button>
        </div>
      </form>
    </div>
  );
}

export function CustomerExtensionsCenter({
  permissions,
  settings,
  definitions,
  consentDefinitions,
  selectedCustomer,
  selectedCustomerId,
  lookupError,
  editField,
  editConsent,
}: {
  permissions: PanelCustomerExtensionPermissions;
  settings: { publicBookingMode: string; allowThirdPartyBookings: boolean };
  definitions: PanelFieldDefinitionDTO[];
  consentDefinitions: PanelConsentDefinitionDTO[];
  selectedCustomer: PanelSelectedCustomerDTO | null;
  selectedCustomerId?: string;
  lookupError?: string | null;
  editField?: PanelFieldDefinitionDTO | null;
  editConsent?: PanelConsentDefinitionDTO | null;
}) {
  const t = useTranslations("panel.extensions");
  const common = useTranslations("common.actions");
  const typeLabel = (value: string) => {
    const key = FIELD_TYPE_KEYS[value as keyof typeof FIELD_TYPE_KEYS];
    return key ? t(key) : value;
  };
  const purposeLabel = (value: string) => {
    const key = CONSENT_PURPOSE_KEYS[value as keyof typeof CONSENT_PURPOSE_KEYS];
    return key ? t(key) : value;
  };
  const baseHref = "/dashboard/clientes-extensiones";
  const customerQuery = selectedCustomerId
    ? `?cliente=${encodeURIComponent(selectedCustomerId)}`
    : "";
  return (
    <div className="flex max-w-5xl flex-col gap-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("title")}</h1>
        <p className="text-sm text-muted-foreground">
          {t("subtitle")}
        </p>
      </div>

      <section className={sectionClass} aria-labelledby="public-mode-heading">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 id="public-mode-heading" className="text-base font-semibold">
              {t("publicModeTitle")}
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {t.rich("publicModeSummary", {
                mode:
                  settings.publicBookingMode === "guests"
                    ? t("modes.guests")
                    : settings.publicBookingMode === "registered"
                      ? t("modes.registered")
                      : t("modes.both"),
                thirdParty: settings.allowThirdPartyBookings
                  ? t("thirdPartyEnabled")
                  : t("thirdPartyDisabled"),
                strong: (chunks) => <strong>{chunks}</strong>,
              })}
            </p>
          </div>
          <Link
            href="/dashboard/settings?tab=booking"
            className={secondaryButtonClass}
          >
            {t("configureButton")}
          </Link>
        </div>
      </section>

      <section className={sectionClass} aria-labelledby="lookup-heading">
        <h2 id="lookup-heading" className="text-base font-semibold">
          {t("lookupTitle")}
        </h2>
        {permissions.viewCustomer ? (
          <form method="get" action={baseHref} className="flex flex-wrap items-end gap-2">
            <Field label={t("customerIdLabel")}>
              <input
                name="cliente"
                defaultValue={selectedCustomerId ?? ""}
                maxLength={64}
                className={inputClass}
              />
            </Field>
            <button type="submit" className={secondaryButtonClass}>
              {t("consult")}
            </button>
          </form>
        ) : (
          <p className="text-sm text-muted-foreground">
            {t("lookupPermission")}
          </p>
        )}
        {lookupError ? (
          <p role="alert" className="text-sm text-destructive">
            {lookupError}
          </p>
        ) : null}
        {selectedCustomer ? (
          <p className="text-sm">
            {t("customerLabel")} <strong>{selectedCustomer.firstName} {selectedCustomer.lastName}</strong>{" "}
            <span className="text-muted-foreground">({selectedCustomer.id})</span>
            {selectedCustomer.merged ? t("merged") : ""}
            {!selectedCustomer.active ? t("inactive") : ""}
          </p>
        ) : null}
      </section>

      {selectedCustomer ? (
        <>
          {permissions.editFieldValues ? (
            <section className={sectionClass} aria-labelledby="customer-values-heading">
              <h2 id="customer-values-heading" className="text-base font-semibold">
                {t("customerValuesTitle")}
              </h2>
              <CustomerValuesForm
                customerId={selectedCustomer.id}
                definitions={definitions}
                values={selectedCustomer.values}
              />
            </section>
          ) : null}

          {permissions.editCustomer ? (
            <section className={sectionClass} aria-labelledby="customer-prefs-heading">
              <h2 id="customer-prefs-heading" className="text-base font-semibold">
                {t("customerPrefsTitle")}
              </h2>
              <CustomerPreferencesForm
                customerId={selectedCustomer.id}
                preferences={selectedCustomer.preferences}
              />
            </section>
          ) : null}

          <section className={sectionClass} aria-labelledby="customer-consents-heading">
            <h2 id="customer-consents-heading" className="text-base font-semibold">
              {t("customerConsentsTitle")}
            </h2>
            {permissions.editCustomer ? (
              <CustomerConsentForm
                customerId={selectedCustomer.id}
                definitions={consentDefinitions}
              />
            ) : null}
            {selectedCustomer.consents.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                {t("noConsents")}
              </p>
            ) : (
              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full text-left text-sm">
                  <thead className="border-b text-xs text-muted-foreground">
                    <tr>
                      <th className="p-2">{t("table.consent")}</th>
                      <th className="p-2">{t("table.version")}</th>
                      <th className="p-2">{t("table.status")}</th>
                      <th className="p-2">{t("table.accepted")}</th>
                      <th className="p-2">{t("table.withdrawn")}</th>
                      <th className="p-2">{t("table.source")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {selectedCustomer.consents.map((consent) => (
                      <tr key={consent.id} className="border-b last:border-b-0">
                        <td className="p-2">{consent.title || consent.slug}</td>
                        <td className="p-2">{consent.version}</td>
                        <td className="p-2">
                          {consent.granted ? t("table.accepted") : t("table.withdrawn")}
                        </td>
                        <td className="p-2">{consent.acceptedAt?.slice(0, 10) ?? "—"}</td>
                        <td className="p-2">{consent.withdrawnAt?.slice(0, 10) ?? "—"}</td>
                        <td className="p-2">{consent.source}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          <section className={sectionClass} aria-labelledby="customer-contacts-heading">
            <h2 id="customer-contacts-heading" className="text-base font-semibold">
              {t("contactsTitle")}
            </h2>
            {!permissions.viewContacts || selectedCustomer.contacts === null ? (
              <p className="text-sm text-muted-foreground">
                {t("contactsPermission")}
              </p>
            ) : (
              <>
                {selectedCustomer.contacts.length === 0 ? (
                  <p className="text-sm text-muted-foreground">{t("contactsEmpty")}</p>
                ) : (
                  selectedCustomer.contacts.map((contact) => (
                    <ContactItem
                      key={contact.id}
                      contact={contact}
                      canEdit={permissions.editContacts}
                    />
                  ))
                )}
                {permissions.editContacts ? (
                  <div className="border-t pt-4">
                    <h3 className="mb-2 text-sm font-semibold">{t("addContactTitle")}</h3>
                    <AddContactForm customerId={selectedCustomer.id} />
                  </div>
                ) : null}
              </>
            )}
          </section>
        </>
      ) : null}

      <section className={sectionClass} aria-labelledby="third-party-heading">
        <h2 id="third-party-heading" className="text-base font-semibold">
          {t("thirdPartyTitle")}
        </h2>
        <ThirdPartySection
          enabled={settings.allowThirdPartyBookings}
          canManage={permissions.manageThirdParty}
        />
      </section>

      <section className={sectionClass} aria-labelledby="field-definitions-heading">
        <h2 id="field-definitions-heading" className="text-base font-semibold">
          {t("fieldDefsTitle")}
        </h2>
        {definitions.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("fieldDefsEmpty")}</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs text-muted-foreground">
                <tr>
                  <th className="p-2">{t("table.key")}</th>
                  <th className="p-2">{t("table.label")}</th>
                  <th className="p-2">{t("table.type")}</th>
                  <th className="p-2">{t("table.required")}</th>
                  <th className="p-2">{t("table.visibleCustomer")}</th>
                  <th className="p-2">{t("table.active")}</th>
                  {permissions.manageFields ? <th className="p-2">{t("table.actions")}</th> : null}
                </tr>
              </thead>
              <tbody>
                {definitions.map((definition) => (
                  <tr key={definition.id} className="border-b last:border-b-0">
                    <td className="p-2 font-mono text-xs">{definition.key}</td>
                    <td className="p-2">
                      {definition.labelEs}
                      {definition.labelEn ? ` / ${definition.labelEn}` : ""}
                    </td>
                    <td className="p-2">{typeLabel(definition.type)}</td>
                    <td className="p-2">{definition.required ? common("yes") : common("no")}</td>
                    <td className="p-2">{definition.visibleToCustomer ? common("yes") : common("no")}</td>
                    <td className="p-2">{definition.active ? common("yes") : common("no")}</td>
                    {permissions.manageFields ? (
                      <td className="p-2">
                        <Link
                          href={`${baseHref}?editarCampo=${encodeURIComponent(definition.id)}${selectedCustomerId ? `&cliente=${encodeURIComponent(selectedCustomerId)}` : ""}#campos`}
                          className="text-sm underline underline-offset-4"
                        >
                          {t("edit")}
                        </Link>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {permissions.manageFields ? (
          <div id="campos" className="border-t pt-4">
            <h3 className="mb-2 text-sm font-semibold">
              {editField ? t("editFieldTitle", { key: editField.key }) : t("newFieldTitle")}
            </h3>
            <FieldDefinitionForm key={editField?.id ?? "new-field"} definition={editField ?? undefined} />
            {editField ? (
              <Link href={`${baseHref}${customerQuery}#campos`} className="mt-3 inline-flex text-sm underline underline-offset-4">
                {t("cancelEdit")}
              </Link>
            ) : null}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            {t("manageFieldsPermission")}
          </p>
        )}
      </section>

      <section className={sectionClass} aria-labelledby="consent-definitions-heading">
        <h2 id="consent-definitions-heading" className="text-base font-semibold">
          {t("consentDefsTitle")}
        </h2>
        {consentDefinitions.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t("consentDefsEmpty")}</p>
        ) : (
          <div className="overflow-x-auto rounded-lg border">
            <table className="w-full text-left text-sm">
              <thead className="border-b text-xs text-muted-foreground">
                <tr>
                  <th className="p-2">{t("table.slug")}</th>
                  <th className="p-2">{t("table.purpose")}</th>
                  <th className="p-2">{t("table.version")}</th>
                  <th className="p-2">{t("table.titleEs")}</th>
                  <th className="p-2">{t("table.required")}</th>
                  <th className="p-2">{t("table.active")}</th>
                  {permissions.manageConsents ? <th className="p-2">{t("table.actions")}</th> : null}
                </tr>
              </thead>
              <tbody>
                {consentDefinitions.map((definition) => (
                  <tr key={definition.id} className="border-b last:border-b-0">
                    <td className="p-2 font-mono text-xs">{definition.slug}</td>
                    <td className="p-2">{purposeLabel(definition.purpose)}</td>
                    <td className="p-2">{definition.version}</td>
                    <td className="p-2">{definition.titleEs}</td>
                    <td className="p-2">{definition.required ? common("yes") : common("no")}</td>
                    <td className="p-2">{definition.active ? common("yes") : common("no")}</td>
                    {permissions.manageConsents ? (
                      <td className="p-2">
                        <Link
                          href={`${baseHref}?editarConsentimiento=${encodeURIComponent(definition.id)}${selectedCustomerId ? `&cliente=${encodeURIComponent(selectedCustomerId)}` : ""}#consentimientos`}
                          className="text-sm underline underline-offset-4"
                        >
                          {t("edit")}
                        </Link>
                      </td>
                    ) : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {permissions.manageConsents ? (
          <div id="consentimientos" className="border-t pt-4">
            <h3 className="mb-2 text-sm font-semibold">
              {editConsent
                ? t("editConsentTitle", { slug: editConsent.slug })
                : t("newConsentTitle")}
            </h3>
            <ConsentDefinitionForm
              key={editConsent?.id ?? "new-consent"}
              definition={editConsent ?? undefined}
            />
            {editConsent ? (
              <Link href={`${baseHref}${customerQuery}#consentimientos`} className="mt-3 inline-flex text-sm underline underline-offset-4">
                {t("cancelEdit")}
              </Link>
            ) : null}
          </div>
        ) : (
          <p className="text-sm text-muted-foreground">
            {t("manageConsentsPermission")}
          </p>
        )}
      </section>
    </div>
  );
}
