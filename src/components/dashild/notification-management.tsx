"use client";

import type {
  NotificationChannel,
  NotificationPreferenceCategory,
  NotificationReminderScope,
} from "@prisma/client";
import { useTranslations } from "next-intl";
import { useActionState } from "react";

import {
  createReminderRuleAction,
  deleteReminderRuleAction,
  previewTemplateAction,
  restoreTemplateAction,
  saveTemplateAction,
  updateCustomerPreferencesAction,
  updateReminderRuleAction,
} from "../../app/dashboard/notificaciones/actions";
import {
  INITIAL_NOTIFICATION_ACTION_STATE,
  type NotificationActionState,
} from "../../lib/notification-action-types";
import {
  NOTIFICATION_PREFERENCE_CATEGORIES,
  NOTIFICATION_PREFERENCE_CHANNELS,
  notificationPreferenceFieldName,
} from "../../lib/notification-ui";

const inputClass =
  "min-h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm";
const labelClass = "flex flex-col gap-1.5 text-sm font-medium";
const buttonClass =
  "inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50";
const secondaryButtonClass =
  "inline-flex min-h-11 items-center justify-center rounded-md border border-input px-4 text-sm font-medium hover:bg-accent hover:text-accent-foreground disabled:opacity-50";
const dangerButtonClass =
  "inline-flex min-h-10 items-center justify-center rounded-md border border-destructive/40 px-3 text-sm font-medium text-destructive hover:bg-destructive/10 disabled:opacity-50";

export interface TemplateVersionDTO {
  version: number;
  createdAt: string;
}

export interface TemplateDTO {
  id: string;
  key: string;
  locale: "es" | "en";
  channel: "email" | "in_app";
  subject: string;
  bodyText: string;
  bodyHtml: string;
  version: number;
  updatedAt: string;
  versions: TemplateVersionDTO[];
}

export interface ServiceOption {
  id: string;
  name: string;
}

export interface ReminderRuleDTO {
  id: string;
  scope: NotificationReminderScope;
  serviceId: string | null;
  offsetMinutes: number;
  enabled: boolean;
  essential: boolean;
}

export interface PreferenceDTO {
  category: NotificationPreferenceCategory;
  channel: NotificationChannel;
  enabled: boolean;
}

function ActionFeedback({ state }: { state: NotificationActionState }) {
  if (state.status === "idle" || !state.message) return null;
  if (state.status === "error") {
    return (
      <p
        role="alert"
        className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
      >
        {state.message}
      </p>
    );
  }
  return (
    <p
      role="status"
      className="rounded-md border border-primary/30 bg-primary/10 px-3 py-2 text-sm"
    >
      {state.message}
    </p>
  );
}

export function TemplateEditor({
  template,
  variables,
}: {
  template: TemplateDTO;
  variables: readonly string[];
}) {
  const t = useTranslations("notifications.management");
  const templatesT = useTranslations("notifications.templates");
  const channelsT = useTranslations("notifications.channels");
  const [saveState, saveAction] = useActionState(
    saveTemplateAction,
    INITIAL_NOTIFICATION_ACTION_STATE,
  );
  const [previewState, previewAction] = useActionState(
    previewTemplateAction,
    INITIAL_NOTIFICATION_ACTION_STATE,
  );
  const [restoreState, restoreAction] = useActionState(
    restoreTemplateAction,
    INITIAL_NOTIFICATION_ACTION_STATE,
  );
  const preview = previewState.preview;

  return (
    <section className="rounded-xl border p-5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold">
            {template.key} · {template.locale.toUpperCase()}
          </h3>
          <p className="mt-1 text-xs text-muted-foreground">
            {t("channelAndVersion", {
              channel: channelsT(template.channel === "in_app" ? "inApp" : "email"),
              version: template.version,
            })}
          </p>
        </div>
        <span className="rounded-full border px-2.5 py-0.5 text-xs text-muted-foreground">
          {template.locale === "es" ? t("localeEs") : t("localeEn")}
        </span>
      </div>

      <div className="mt-4 flex flex-wrap gap-1.5">
        <span className="text-xs font-medium text-muted-foreground">
          {t("variablesAllowed")}
        </span>
        {variables.map((variable) => (
          <code key={variable} className="rounded bg-muted px-1.5 py-0.5 text-xs">
            {`{{${variable}}}`}
          </code>
        ))}
      </div>

      <form action={saveAction} className="mt-4 flex flex-col gap-4">
        <input type="hidden" name="key" value={template.key} />
        <input type="hidden" name="locale" value={template.locale} />
        <input type="hidden" name="channel" value={template.channel} />
        <label className={labelClass}>
          <span>{templatesT("subject")}</span>
          <input
            name="subject"
            type="text"
            required
            maxLength={300}
            defaultValue={template.subject}
            className={inputClass}
          />
        </label>
        <label className={labelClass}>
          <span>{templatesT("bodyText")}</span>
          <textarea
            name="bodyText"
            rows={7}
            required
            maxLength={20_000}
            defaultValue={template.bodyText}
            className={inputClass}
          />
        </label>
        <label className={labelClass}>
          <span>{t("bodyHtmlLabel")}</span>
          <textarea
            name="bodyHtml"
            rows={5}
            maxLength={50_000}
            defaultValue={template.bodyHtml}
            className={inputClass}
          />
          <span className="text-xs font-normal text-muted-foreground">
            {t("bodyHtmlHint")}
          </span>
        </label>
        <ActionFeedback state={saveState} />
        <ActionFeedback state={previewState} />
        <div className="flex flex-wrap gap-2">
          <button type="submit" className={buttonClass}>
            {t("saveNewVersion")}
          </button>
          <button
            type="submit"
            formAction={previewAction}
            className={secondaryButtonClass}
          >
            {t("previewButton")}
          </button>
        </div>
      </form>

      {preview ? (
        <div className="mt-5 rounded-lg border bg-muted/30 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h4 className="text-sm font-semibold">{templatesT("preview")}</h4>
            <span className="text-xs text-muted-foreground">
              {preview.locale.toUpperCase()} · {preview.source}
            </span>
          </div>
          <p className="mt-3 text-sm">
            <strong>{t("previewSubject")}</strong> {preview.subject}
          </p>
          <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap rounded bg-background p-3 text-xs">
            {preview.text}
          </pre>
          <iframe
            title={t("previewHtmlTitle", { key: template.key })}
            sandbox=""
            srcDoc={preview.html}
            className="mt-3 h-64 w-full rounded border bg-white"
          />
          <details className="mt-2 text-xs">
            <summary className="cursor-pointer text-muted-foreground">
              {t("generatedHtml")}
            </summary>
            <pre className="mt-2 max-h-48 overflow-auto whitespace-pre-wrap rounded bg-background p-3">
              {preview.html}
            </pre>
          </details>
        </div>
      ) : null}

      <form action={restoreAction} className="mt-4 flex flex-wrap items-end gap-3 border-t pt-4">
        <input type="hidden" name="key" value={template.key} />
        <input type="hidden" name="locale" value={template.locale} />
        <input type="hidden" name="channel" value={template.channel} />
        <label className={`${labelClass} min-w-48 flex-1`}>
          <span>{t("restoreLabel")}</span>
          <select name="version" defaultValue="default" className={inputClass}>
            <option value="default">{t("defaultTemplate")}</option>
            {template.versions.map((version) => (
              <option key={version.version} value={String(version.version)}>
                {templatesT("version", { version: version.version })}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className={secondaryButtonClass}>
          {t("restoreVersion")}
        </button>
        <div className="w-full">
          <ActionFeedback state={restoreState} />
        </div>
      </form>
    </section>
  );
}

function ReminderRuleFields({
  rule,
  services,
}: {
  rule?: ReminderRuleDTO;
  services: readonly ServiceOption[];
}) {
  const t = useTranslations("notifications.management");
  const remindersT = useTranslations("notifications.reminders");
  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <label className={labelClass}>
        <span>{remindersT("scope")}</span>
        <select
          name="scope"
          defaultValue={rule?.scope ?? "business"}
          className={inputClass}
        >
          <option value="business">{remindersT("scopeBusiness")}</option>
          <option value="service">{remindersT("scopeService")}</option>
        </select>
      </label>
      <label className={labelClass}>
        <span>{t("serviceOptional")}</span>
        <select
          name="serviceId"
          defaultValue={rule?.serviceId ?? ""}
          className={inputClass}
        >
          <option value="">{t("noService")}</option>
          {services.map((service) => (
            <option key={service.id} value={service.id}>
              {service.name}
            </option>
          ))}
        </select>
      </label>
      <label className={labelClass}>
        <span>{remindersT("offsetMinutes")}</span>
        <input
          name="offsetMinutes"
          type="number"
          min={1}
          max={43_200}
          required
          defaultValue={rule?.offsetMinutes ?? 1440}
          className={inputClass}
        />
      </label>
      <div className="flex flex-wrap items-center gap-4 pt-5 text-sm">
        <label className="flex items-center gap-2">
          <input type="hidden" name="enabled" value="false" />
          <input
            name="enabled"
            type="checkbox"
            value="true"
            defaultChecked={rule?.enabled ?? true}
            className="size-4"
          />
          <span>{remindersT("enabled")}</span>
        </label>
        <label className="flex items-center gap-2">
          <input type="hidden" name="essential" value="false" />
          <input
            name="essential"
            type="checkbox"
            value="true"
            defaultChecked={rule?.essential ?? false}
            className="size-4"
          />
          <span>{remindersT("essential")}</span>
        </label>
      </div>
    </div>
  );
}

export function ReminderRuleCreateForm({
  services,
}: {
  services: readonly ServiceOption[];
}) {
  const t = useTranslations("notifications.management");
  const [state, action] = useActionState(
    createReminderRuleAction,
    INITIAL_NOTIFICATION_ACTION_STATE,
  );
  return (
    <form action={action} className="flex flex-col gap-4 rounded-xl border p-5">
      <h3 className="text-base font-semibold">{t("newRuleTitle")}</h3>
      <ReminderRuleFields services={services} />
      <ActionFeedback state={state} />
      <div>
        <button type="submit" className={buttonClass}>
          {t("createRule")}
        </button>
      </div>
    </form>
  );
}

export function ReminderRuleRow({
  rule,
  services,
}: {
  rule: ReminderRuleDTO;
  services: readonly ServiceOption[];
}) {
  const t = useTranslations("notifications.management");
  const [updateState, updateAction] = useActionState(
    updateReminderRuleAction,
    INITIAL_NOTIFICATION_ACTION_STATE,
  );
  const [deleteState, deleteAction] = useActionState(
    deleteReminderRuleAction,
    INITIAL_NOTIFICATION_ACTION_STATE,
  );
  return (
    <li className="flex flex-col gap-3 rounded-lg border p-4">
      <form action={updateAction} className="flex flex-col gap-3">
        <input type="hidden" name="id" value={rule.id} />
        <ReminderRuleFields rule={rule} services={services} />
        <ActionFeedback state={updateState} />
        <div className="flex flex-wrap gap-2">
          <button type="submit" className={secondaryButtonClass}>
            {t("saveRule")}
          </button>
        </div>
      </form>
      <form action={deleteAction}>
        <input type="hidden" name="id" value={rule.id} />
        <button type="submit" className={dangerButtonClass}>
          {t("deleteRule")}
        </button>
      </form>
      <ActionFeedback state={deleteState} />
    </li>
  );
}

const CATEGORY_KEYS = {
  service: "categories.service",
  security: "categories.security",
  marketing: "categories.marketing",
} as const;

export function CustomerPreferencesForm({
  customerId,
  preferences,
}: {
  customerId: string;
  preferences: readonly PreferenceDTO[];
}) {
  const t = useTranslations("notifications.management");
  const channelsT = useTranslations("notifications.channels");
  const [state, action] = useActionState(
    updateCustomerPreferencesAction,
    INITIAL_NOTIFICATION_ACTION_STATE,
  );
  const byKey = new Map(
    preferences.map((preference) => [
      `${preference.category}:${preference.channel}`,
      preference.enabled,
    ]),
  );
  return (
    <form action={action} className="flex flex-col gap-4 rounded-xl border p-5">
      <input type="hidden" name="customerId" value={customerId} />
      <div>
        <h3 className="text-base font-semibold">{t("customerPreferencesTitle")}</h3>
        <p className="mt-1 text-xs text-muted-foreground">
          {t.rich("customerIdInfo", {
            customerId,
            code: (chunks) => <code>{chunks}</code>,
          })}
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        {NOTIFICATION_PREFERENCE_CATEGORIES.map((category) =>
          NOTIFICATION_PREFERENCE_CHANNELS.map((channel) => {
            const field = notificationPreferenceFieldName(category, channel);
            const enabled = byKey.get(`${category}:${channel}`) ?? false;
            return (
              <label
                key={field}
                className="flex min-h-11 items-center gap-3 rounded-md border px-3 text-sm"
              >
                <input type="hidden" name={field} value="false" />
                <input
                  type="checkbox"
                  name={field}
                  value="true"
                  defaultChecked={enabled}
                  className="size-4"
                />
                <span>
                  {t(CATEGORY_KEYS[category])} ·{" "}
                  {channelsT(channel === "in_app" ? "inApp" : "email")}
                </span>
              </label>
            );
          }),
        )}
      </div>
      <ActionFeedback state={state} />
      <div>
        <button type="submit" className={buttonClass}>
          {t("savePreferences")}
        </button>
      </div>
    </form>
  );
}
