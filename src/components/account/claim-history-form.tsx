"use client";

import { useTranslations } from "next-intl";
import { useActionState } from "react";

import { claimCustomerHistoryAction } from "../../app/cuenta/actions";
import type { AccountActionState } from "../../lib/account-action-types";
import {
  AccountNotice,
  accountInputClass,
  accountLabelClass,
} from "./account-ui";
import { SubmitButton } from "./submit-button";

const initialState: AccountActionState = { status: "idle" };

export function ClaimHistoryForm() {
  const t = useTranslations("account.claim");
  const [state, formAction] = useActionState(claimCustomerHistoryAction, initialState);

  return (
    <form action={formAction} aria-labelledby="claim-heading" className="flex flex-col gap-5">
      <label className={accountLabelClass}>
        <span>{t("referenceLabel")}</span>
        <input
          name="reference"
          type="text"
          autoComplete="off"
          required
          maxLength={64}
          placeholder={t("referencePlaceholder")}
          className={accountInputClass}
        />
        <span className="text-xs font-normal text-[color:var(--tpl-muted)]">
          {t("referenceHelp")}
        </span>
      </label>
      {state.status === "success" && state.message ? (
        <AccountNotice>{state.message}</AccountNotice>
      ) : null}
      {state.status === "error" && state.message ? (
        <AccountNotice tone="error">{state.message}</AccountNotice>
      ) : null}
      <div>
        <SubmitButton pendingText={t("pending")}>{t("submit")}</SubmitButton>
      </div>
    </form>
  );
}
