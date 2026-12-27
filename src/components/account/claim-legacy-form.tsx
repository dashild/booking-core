"use client";

import { useTranslations } from "next-intl";
import { useActionState } from "react";

import {
  startCustomerClaimAction,
  verifyCustomerClaimCodeAction,
} from "../../app/cuenta/actions";
import type { AccountActionState } from "../../lib/account-action-types";
import {
  AccountNotice,
  accountInputClass,
  accountLabelClass,
} from "./account-ui";
import { SubmitButton } from "./submit-button";

const initialState: AccountActionState = { status: "idle" };

export function ClaimLegacyForm() {
  const t = useTranslations("account.claim");
  const [startState, startAction] = useActionState(
    startCustomerClaimAction,
    initialState,
  );
  const [verifyState, verifyAction] = useActionState(
    verifyCustomerClaimCodeAction,
    initialState,
  );
  const verificationId = startState.verificationId;

  if (!verificationId) {
    return (
      <form action={startAction} className="flex flex-col gap-5">
        <label className={accountLabelClass}>
          <span>{t("identifierLabel")}</span>
          <input
            name="identifier"
            type="text"
            autoComplete="off"
            required
            maxLength={254}
            placeholder={t("identifierPlaceholder")}
            className={accountInputClass}
          />
          <span className="text-xs font-normal text-[color:var(--tpl-muted)]">
            {t("identifierHelp")}
          </span>
        </label>
        {startState.status === "error" && startState.message ? (
          <AccountNotice tone="error">{startState.message}</AccountNotice>
        ) : null}
        <div>
          <SubmitButton pendingText={t("sendPending")}>{t("send")}</SubmitButton>
        </div>
      </form>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {startState.message ? <AccountNotice>{startState.message}</AccountNotice> : null}
      <form action={verifyAction} className="flex flex-col gap-5">
        <input type="hidden" name="verificationId" value={verificationId} />
        <label className={accountLabelClass}>
          <span>{t("codeLabel")}</span>
          <input
            name="code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="\d{6}"
            required
            maxLength={6}
            className={accountInputClass}
          />
        </label>
        {verifyState.status === "success" && verifyState.message ? (
          <AccountNotice>{verifyState.message}</AccountNotice>
        ) : null}
        {verifyState.status === "error" && verifyState.message ? (
          <AccountNotice tone="error">{verifyState.message}</AccountNotice>
        ) : null}
        <div>
          <SubmitButton pendingText={t("verifying")}>{t("verify")}</SubmitButton>
        </div>
      </form>
    </div>
  );
}
