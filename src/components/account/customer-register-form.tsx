"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useActionState } from "react";

import { registerCustomerAction } from "../../app/cuenta/actions";
import type { AccountActionState } from "../../lib/account-action-types";
import {
  AccountNotice,
  accountInputClass,
  accountLabelClass,
} from "./account-ui";
import { PasswordField } from "./password-field";
import { SubmitButton } from "./submit-button";

const initialState: AccountActionState = { status: "idle" };

export function CustomerRegisterForm() {
  const t = useTranslations("auth.customer");
  const [state, formAction] = useActionState(registerCustomerAction, initialState);

  if (state.status === "success") {
    return (
      <div className="flex flex-col gap-4">
        <AccountNotice>{state.message}</AccountNotice>
        <Link
          href="/cuenta/login"
          className="inline-flex min-h-12 items-center justify-center rounded-full border border-white/15 px-5 text-sm font-semibold text-[#f4efe6] transition-colors hover:border-[#f59e0b] hover:text-[#f59e0b]"
        >
          {t("backToLogin")}
        </Link>
      </div>
    );
  }

  return (
    <form
      action={formAction}
      aria-labelledby="register-heading"
      className="flex flex-col gap-5"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={accountLabelClass}>
          <span>{t("firstName")}</span>
          <input
            name="firstName"
            type="text"
            autoComplete="given-name"
            required
            maxLength={120}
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
          className={accountInputClass}
        />
      </label>
      <label className={accountLabelClass}>
        <span>{t("email")}</span>
        <input
          name="email"
          type="email"
          autoComplete="email"
          spellCheck={false}
          required
          maxLength={254}
          className={accountInputClass}
        />
      </label>
      <input
        type="text"
        name="website"
        tabIndex={-1}
        aria-hidden="true"
        autoComplete="off"
        className="visually-hidden"
      />
      <PasswordField
        name="password"
        label={t("password")}
        autoComplete="new-password"
        minLength={12}
        description={t("passwordDescription")}
      />
      <PasswordField
        name="confirmPassword"
        label={t("repeatPassword")}
        autoComplete="new-password"
        minLength={12}
      />
      <label className="flex min-h-11 items-start gap-3 text-sm leading-relaxed text-[#e7e1d6]/85">
        <input
          type="checkbox"
          name="privacyAccepted"
          required
          className="mt-0.5 size-5 shrink-0 accent-[#f59e0b]"
        />
        <span>
          {t.rich("privacyAccepted", {
            privacy: (chunks) => (
              <Link href="/privacidad" className="text-[#f59e0b] underline underline-offset-4">
                {chunks}
              </Link>
            ),
            terms: (chunks) => (
              <Link href="/terminos" className="text-[#f59e0b] underline underline-offset-4">
                {chunks}
              </Link>
            ),
          })}
        </span>
      </label>
      {state.status === "error" && state.message ? (
        <AccountNotice tone="error">{state.message}</AccountNotice>
      ) : null}
      <SubmitButton pendingText={t("registerPending")}>{t("registerSubmit")}</SubmitButton>
      <p className="text-center text-sm text-[#e7e1d6]/65">
        {t("alreadyHaveAccount")}{" "}
        <Link href="/cuenta/login" className="font-semibold text-[#f59e0b] underline underline-offset-4">
          {t("loginLink")}
        </Link>
      </p>
    </form>
  );
}
