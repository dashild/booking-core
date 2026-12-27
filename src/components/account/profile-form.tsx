"use client";

import { useTranslations } from "next-intl";
import { useActionState } from "react";

import { updateCustomerProfileAction } from "../../app/cuenta/actions";
import type { AccountActionState } from "../../lib/account-action-types";
import {
  AccountNotice,
  accountInputClass,
  accountLabelClass,
} from "./account-ui";
import { SubmitButton } from "./submit-button";

const initialState: AccountActionState = { status: "idle" };

export function ProfileForm({
  firstName,
  lastName,
  phone,
  email,
  completeProfile,
}: {
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  completeProfile?: boolean;
}) {
  const t = useTranslations("account.profile");
  const [state, formAction] = useActionState(updateCustomerProfileAction, initialState);

  return (
    <form action={formAction} aria-labelledby="profile-heading" className="flex flex-col gap-5">
      {completeProfile ? (
        <AccountNotice tone="info">
          {t("completeNotice")}
        </AccountNotice>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={accountLabelClass}>
          <span>{t("firstName")}</span>
          <input
            name="firstName"
            type="text"
            autoComplete="given-name"
            required
            maxLength={120}
            defaultValue={firstName}
            className={accountInputClass}
          />
        </label>
        <label className={accountLabelClass}>
          <span>{t("lastName")}</span>
          <input
            name="lastName"
            type="text"
            autoComplete="family-name"
            required
            maxLength={120}
            defaultValue={lastName}
            className={accountInputClass}
          />
        </label>
      </div>
      <label className={accountLabelClass}>
        <span>{t("phone")}</span>
        <input
          name="phone"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          required
          maxLength={32}
          defaultValue={phone}
          className={accountInputClass}
        />
      </label>
      <label className={accountLabelClass}>
        <span>{t("email")}</span>
        <input
          type="email"
          value={email}
          readOnly
          aria-describedby="profile-email-help"
          className={`${accountInputClass} cursor-not-allowed opacity-70`}
        />
        <span id="profile-email-help" className="text-xs font-normal text-[color:var(--tpl-muted)]">
          {t("emailHelp")}
        </span>
      </label>
      {state.status === "success" && state.message ? (
        <AccountNotice>{state.message}</AccountNotice>
      ) : null}
      {state.status === "error" && state.message ? (
        <AccountNotice tone="error">{state.message}</AccountNotice>
      ) : null}
      <div>
        <SubmitButton pendingText={t("saving")}>{t("save")}</SubmitButton>
      </div>
    </form>
  );
}
