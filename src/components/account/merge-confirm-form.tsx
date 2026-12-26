"use client";

import { useTranslations } from "next-intl";
import { useActionState } from "react";

import { confirmAccountMergeAction } from "../../app/cuenta/actions";
import type { AccountActionState } from "../../lib/account-action-types";
import {
  AccountNotice,
  accountInputClass,
  accountLabelClass,
} from "./account-ui";
import { SubmitButton } from "./submit-button";

const initialState: AccountActionState = { status: "idle" };

export function MergeConfirmForm({ verificationId }: { verificationId: string }) {
  const t = useTranslations("account.merge");
  const [state, formAction] = useActionState(confirmAccountMergeAction, initialState);

  return (
    <form action={formAction} className="flex flex-col gap-5">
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
      {state.status === "success" && state.message ? (
        <AccountNotice>{state.message}</AccountNotice>
      ) : null}
      {state.status === "error" && state.message ? (
        <AccountNotice tone="error">{state.message}</AccountNotice>
      ) : null}
      <div>
        <SubmitButton pendingText={t("confirming")}>{t("confirm")}</SubmitButton>
      </div>
    </form>
  );
}
