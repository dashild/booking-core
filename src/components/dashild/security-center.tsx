"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState, useState } from "react";

import type { OwnSessionDTO } from "../../domain/auth-security";
import type { PasskeyDTO } from "../../lib/passkey-security";
import {
  changePasswordAction,
  disableMfaAction,
  revokeAllSessionsAction,
  revokeOtherSessionsAction,
  revokeSessionAction,
  startMfaSetupAction,
  updateSecurityPolicyAction,
  verifyMfaSetupAction,
  verifyStepUpAction,
} from "../../app/dashboard/seguridad/actions";
import { INITIAL_SECURITY_ACTION_STATE } from "../../lib/security-action-types";
import { PasskeyManager } from "../auth/passkey-manager";

const inputClass =
  "min-h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm";
const labelClass = "flex flex-col gap-1.5 text-sm font-medium";
const buttonClass =
  "inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50";
const secondaryButtonClass =
  "inline-flex min-h-11 items-center justify-center rounded-md border border-input px-4 text-sm font-medium hover:bg-accent hover:text-accent-foreground disabled:opacity-50";
const dangerButtonClass =
  "inline-flex min-h-10 items-center justify-center rounded-md border border-destructive/40 px-3 text-sm font-medium text-destructive hover:bg-destructive/10 disabled:opacity-50";

function formatDate(
  value: Date | string | null | undefined,
  timeZone: string,
  locale = "es-ES",
): string {
  if (!value) return "—";
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  try {
    return new Intl.DateTimeFormat(locale, {
      dateStyle: "medium",
      timeStyle: "short",
      timeZone,
    }).format(date);
  } catch {
    return date.toISOString();
  }
}

function totpSecretFromUri(uri: string): string | null {
  try {
    return new URL(uri).searchParams.get("secret");
  } catch {
    return null;
  }
}

export function SecurityCenter({
  sessions,
  passkeys,
  mfaEnabled,
  mfaRequired,
  canManagePolicy,
  policy,
  timezone,
  notice,
  warning,
}: {
  sessions: OwnSessionDTO[];
  passkeys: PasskeyDTO[];
  mfaEnabled: boolean;
  mfaRequired: boolean;
  canManagePolicy: boolean;
  policy: {
    requireMfa: boolean;
    stepUpMinutes: number;
    maxConcurrentSessions: number;
    sessionMaxAgeDays: number;
  };
  timezone: string;
  notice?: string | null;
  warning?: string | null;
}) {
  const t = useTranslations("security");
  const passwordT = useTranslations("security.password");
  const policyT = useTranslations("security.policy");
  const uiLocale = useLocale();
  const dateLocale = uiLocale === "en" ? "en-US" : "es-ES";
  const [startMfaState, startMfaAction] = useActionState(
    startMfaSetupAction,
    INITIAL_SECURITY_ACTION_STATE,
  );
  const [verifyMfaState, verifyMfaAction] = useActionState(
    verifyMfaSetupAction,
    INITIAL_SECURITY_ACTION_STATE,
  );
  const [disableMfaState, disableMfaActionState] = useActionState(
    disableMfaAction,
    INITIAL_SECURITY_ACTION_STATE,
  );
  const [passwordState, passwordAction] = useActionState(
    changePasswordAction,
    INITIAL_SECURITY_ACTION_STATE,
  );
  const [policyState, policyAction] = useActionState(
    updateSecurityPolicyAction,
    INITIAL_SECURITY_ACTION_STATE,
  );
  const [stepUpState, stepUpAction] = useActionState(
    verifyStepUpAction,
    INITIAL_SECURITY_ACTION_STATE,
  );
  const setupStarted =
    startMfaState.status === "success" &&
    Boolean(startMfaState.totpURI) &&
    Array.isArray(startMfaState.backupCodes);
  const setupSecret = setupStarted && startMfaState.totpURI
    ? totpSecretFromUri(startMfaState.totpURI)
    : null;
  const otherSessions = sessions.filter((session) => !session.current).length;
  const [confirmAll, setConfirmAll] = useState(false);

  return (
    <div className="flex max-w-3xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight">{t("title")}</h1>
        <p className="text-sm text-muted-foreground">
          {t("subtitle")}
        </p>
      </div>

      {warning ? (
        <p
          role="alert"
          className="rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {warning}
        </p>
      ) : null}
      {notice ? (
        <p
          role="status"
          className="rounded-md border border-primary/30 bg-primary/10 px-3 py-2 text-sm"
        >
          {notice}
        </p>
      ) : null}

      <section className="rounded-xl border p-5">
        <h2 className="text-base font-semibold">{t("stepUp.centerTitle")}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {mfaEnabled ? t("stepUp.reauthWithMfa") : t("stepUp.reauthWithoutMfa")}
        </p>
        <form action={stepUpAction} className="mt-4 flex flex-col gap-4">
          <label className={labelClass}>
            <span>{passwordT("currentLabel")}</span>
            <input
              name="password"
              type="password"
              autoComplete="current-password"
              required
              maxLength={128}
              className={inputClass}
            />
          </label>
          {mfaEnabled ? (
            <label className={labelClass}>
              <span>{t("mfa.codeOrRecoveryLabel")}</span>
              <input
                name="code"
                type="text"
                autoComplete="one-time-code"
                required
                maxLength={64}
                className={inputClass}
              />
            </label>
          ) : null}
          {stepUpState.status === "error" ? (
            <p role="alert" className="text-sm text-destructive">
              {stepUpState.message}
            </p>
          ) : null}
          {stepUpState.status === "success" ? (
            <p role="status" className="text-sm text-emerald-700 dark:text-emerald-300">
              {stepUpState.message}
            </p>
          ) : null}
          <div>
            <button type="submit" className={buttonClass}>
              {t("stepUp.title")}
            </button>
          </div>
        </form>
      </section>

      <section className="rounded-xl border p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">{t("mfa.totpTitle")}</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {mfaEnabled
                ? t("mfa.activeNotice")
                : mfaRequired
                  ? t("mfa.requiredByPolicy")
                  : t("mfa.addLayer")}
            </p>
          </div>
          <span
            className={`inline-flex shrink-0 rounded-full border px-2.5 py-1 text-xs font-medium ${
              mfaEnabled
                ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                : "border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300"
            }`}
          >
            {mfaEnabled ? t("mfa.statusEnabled") : t("mfa.statusDisabled")}
          </span>
        </div>

        {mfaEnabled ? (
          <form action={disableMfaActionState} className="mt-5 flex flex-col gap-4">
            <p className="text-sm text-muted-foreground">
              {t("mfa.disablePrompt")}
            </p>
            <label className={labelClass}>
              <span>{passwordT("currentLabel")}</span>
              <input
                name="password"
                type="password"
                autoComplete="current-password"
                required
                maxLength={128}
                className={inputClass}
              />
            </label>
            <label className={labelClass}>
              <span>{t("mfa.codeOrRecoveryLabel")}</span>
              <input
                name="code"
                type="text"
                autoComplete="one-time-code"
                required
                maxLength={64}
                className={inputClass}
              />
            </label>
            {disableMfaState.status === "error" ? (
              <p role="alert" className="text-sm text-destructive">
                {disableMfaState.message}
              </p>
            ) : null}
            <div>
              <button type="submit" className={dangerButtonClass}>
                {t("mfa.disable")}
              </button>
            </div>
          </form>
        ) : setupStarted && startMfaState.totpURI ? (
          <div className="mt-5 flex flex-col gap-4">
            <div className="rounded-lg border bg-muted/40 p-4 text-sm">
              <p className="font-medium">
                {t("mfa.setupStep1")}
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                {t("mfa.setupStep1Help")}
              </p>
              <code className="mt-2 block break-all rounded bg-background p-2 text-xs">
                {startMfaState.totpURI}
              </code>
              {setupSecret ? (
                <p className="mt-2 text-xs">
                  {t("mfa.secretLabel")}:{" "}
                  <code className="break-all rounded bg-background px-1.5 py-0.5">
                    {setupSecret}
                  </code>
                </p>
              ) : null}
            </div>
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-4 text-sm">
              <p className="font-medium">{t("mfa.setupStep2")}</p>
              <p className="mt-1 text-xs opacity-80">
                {t("mfa.backupCodesHelp")}
              </p>
              <ul className="mt-2 grid grid-cols-2 gap-1 font-mono text-xs sm:grid-cols-3">
                {(startMfaState.backupCodes ?? []).map((code) => (
                  <li key={code} className="rounded bg-background/60 px-2 py-1">
                    {code}
                  </li>
                ))}
              </ul>
            </div>
            <form action={verifyMfaAction} className="flex flex-col gap-3">
              <label className={labelClass}>
                <span>{t("mfa.setupStep3")}</span>
                <input
                  name="code"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  required
                  maxLength={6}
                  className={inputClass}
                />
              </label>
              {verifyMfaState.status === "error" ? (
                <p role="alert" className="text-sm text-destructive">
                  {verifyMfaState.message}
                </p>
              ) : null}
              <div>
                <button type="submit" className={buttonClass}>
                  {t("mfa.confirmEnable")}
                </button>
              </div>
            </form>
          </div>
        ) : (
          <form action={startMfaAction} className="mt-5 flex flex-col gap-4">
            <p className="text-sm text-muted-foreground">
              {t("mfa.passwordPrompt")}
            </p>
            <label className={labelClass}>
              <span>{passwordT("currentLabel")}</span>
              <input
                name="password"
                type="password"
                autoComplete="current-password"
                required
                maxLength={128}
                className={inputClass}
              />
            </label>
            {startMfaState.status === "error" ? (
              <p role="alert" className="text-sm text-destructive">
                {startMfaState.message}
              </p>
            ) : null}
            <div>
              <button type="submit" className={buttonClass}>
                {t("mfa.generate")}
              </button>
            </div>
          </form>
        )}
      </section>

      <PasskeyManager passkeys={passkeys} timezone={timezone} />

      <section className="rounded-xl border p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-base font-semibold">{t("sessions.title")}</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {t("sessions.description")}
            </p>
          </div>
          {otherSessions > 0 ? (
            <form action={revokeOtherSessionsAction}>
              <button type="submit" className={secondaryButtonClass}>
                {t("sessions.revokeOthers", { count: otherSessions })}
              </button>
            </form>
          ) : null}
        </div>
        <ul className="mt-4 flex flex-col gap-3">
          {sessions.map((session) => (
            <li
              key={session.id}
              className="flex flex-wrap items-start justify-between gap-3 rounded-lg border p-3"
            >
              <div className="min-w-0 flex-1 text-sm">
                <p className="flex flex-wrap items-center gap-2 font-medium">
                  <span className="break-words">
                    {session.userAgent?.trim() || t("sessions.unknownDevice")}
                  </span>
                  {session.current ? (
                    <span className="rounded-full border border-primary/40 bg-primary/10 px-2 py-0.5 text-xs">
                      {t("sessions.current")}
                    </span>
                  ) : null}
                </p>
                <p className="mt-1 text-xs text-muted-foreground">
                  {t("sessions.ipAddress")}: {session.ipAddress?.trim() || "—"}
                </p>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  {t("sessions.timeline", {
                    started: formatDate(session.createdAt, timezone, dateLocale),
                    verified: formatDate(session.lastActiveAt, timezone, dateLocale),
                    expires: formatDate(session.expiresAt, timezone, dateLocale),
                  })}
                </p>
              </div>
              <form action={revokeSessionAction}>
                <input type="hidden" name="sessionId" value={session.id} />
                <button type="submit" className={dangerButtonClass}>
                  {session.current
                    ? t("sessions.revokeCurrent")
                    : t("sessions.revokeOne")}
                </button>
              </form>
            </li>
          ))}
        </ul>
        {sessions.length === 0 ? (
          <p className="mt-4 text-sm text-muted-foreground">
            {t("sessions.emptyRegistered")}
          </p>
        ) : (
          <div className="mt-4 flex flex-wrap items-center gap-2 border-t pt-4">
            <label className="flex min-h-10 items-center gap-2 text-xs text-muted-foreground">
              <input
                type="checkbox"
                checked={confirmAll}
                onChange={(event) => setConfirmAll(event.target.checked)}
                className="size-4"
              />
              {t("sessions.confirmRevokeAll")}
            </label>
            <form
              action={revokeAllSessionsAction}
              onSubmit={(event) => {
                if (!confirmAll) event.preventDefault();
              }}
            >
              <button
                type="submit"
                disabled={!confirmAll}
                className={dangerButtonClass}
              >
                {t("sessions.revokeAll")}
              </button>
            </form>
          </div>
        )}
      </section>

      <section className="rounded-xl border p-5">
        <h2 className="text-base font-semibold">{passwordT("title")}</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          {passwordT("description")}
        </p>
        <form action={passwordAction} className="mt-4 flex flex-col gap-4">
          <label className={labelClass}>
            <span>{passwordT("currentLabel")}</span>
            <input
              name="currentPassword"
              type="password"
              autoComplete="current-password"
              required
              maxLength={128}
              className={inputClass}
            />
          </label>
          <label className={labelClass}>
            <span>{passwordT("newLabel")}</span>
            <input
              name="newPassword"
              type="password"
              autoComplete="new-password"
              required
              minLength={12}
              maxLength={128}
              className={inputClass}
            />
            <span className="text-xs font-normal text-muted-foreground">
              {passwordT("help")}
            </span>
          </label>
          <label className={labelClass}>
            <span>{passwordT("confirmLabel")}</span>
            <input
              name="confirmPassword"
              type="password"
              autoComplete="new-password"
              required
              minLength={12}
              maxLength={128}
              className={inputClass}
            />
          </label>
          {passwordState.status === "error" ? (
            <p role="alert" className="text-sm text-destructive">
              {passwordState.message}
            </p>
          ) : null}
          <div>
            <button type="submit" className={buttonClass}>
              {passwordT("submit")}
            </button>
          </div>
        </form>
      </section>

      {canManagePolicy ? (
        <section className="rounded-xl border p-5">
          <h2 className="text-base font-semibold">{policyT("title")}</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {policyT("centerDescription")}
          </p>
          <form action={policyAction} className="mt-4 flex flex-col gap-4">
            <label className="flex min-h-11 items-center gap-3 text-sm">
              <input
                type="checkbox"
                name="requireMfa"
                defaultChecked={policy.requireMfa}
                className="size-5"
              />
              <span>{policyT("requireMfa")}</span>
            </label>
            <div className="grid gap-4 sm:grid-cols-3">
              <label className={labelClass}>
                <span>{policyT("stepUpMinutes")}</span>
                <input
                  name="stepUpMinutes"
                  type="number"
                  min={1}
                  max={1440}
                  required
                  defaultValue={policy.stepUpMinutes}
                  className={inputClass}
                />
              </label>
              <label className={labelClass}>
                <span>{policyT("maxConcurrentSessions")}</span>
                <input
                  name="maxConcurrentSessions"
                  type="number"
                  min={1}
                  max={100}
                  required
                  defaultValue={policy.maxConcurrentSessions}
                  className={inputClass}
                />
              </label>
              <label className={labelClass}>
                <span>{policyT("sessionMaxAgeDays")}</span>
                <input
                  name="sessionMaxAgeDays"
                  type="number"
                  min={1}
                  max={365}
                  required
                  defaultValue={policy.sessionMaxAgeDays}
                  className={inputClass}
                />
              </label>
            </div>
            {policyState.status === "error" ? (
              <p role="alert" className="text-sm text-destructive">
                {policyState.message}
              </p>
            ) : null}
            <div>
              <button type="submit" className={buttonClass}>
                {policyT("save")}
              </button>
            </div>
          </form>
        </section>
      ) : null}
    </div>
  );
}
