"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useState } from "react";

import { authClient } from "../../lib/auth-client";
import {
  AccountNotice,
  accountButtonClass,
  accountInputClass,
  accountLabelClass,
} from "./account-ui";
import { HydrationFieldset, useHydrated } from "../auth/form-hydration";

export function CustomerForgotForm() {
  const t = useTranslations("auth.customer");
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [pending, setPending] = useState(false);
  const hydrated = useHydrated();

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!hydrated) return;
    setError(null);
    setPending(true);
    const data = new FormData(event.currentTarget);
    try {
      const result = await authClient.requestPasswordReset({
        email: String(data.get("email") ?? "").trim(),
        redirectTo: `${window.location.origin}/cuenta/restablecer`,
      });
      if (result.error) {
        setError(t("forgotError"));
        return;
      }
      setSent(true);
    } catch {
      setError(t("forgotNetworkError"));
    } finally {
      setPending(false);
    }
  }

  if (sent) {
    return (
      <div className="flex flex-col gap-4">
        <AccountNotice>
          {t("forgotSent")}
        </AccountNotice>
        <Link
          href="/cuenta/login"
          className="inline-flex min-h-12 items-center justify-center rounded-full border border-[color:var(--tpl-control-border)] px-5 text-sm font-semibold text-[color:var(--tpl-text)] transition-colors hover:border-[color:var(--tpl-primary)] hover:text-[color:var(--tpl-primary)]"
        >
          {t("forgotBackToLogin")}
        </Link>
      </div>
    );
  }

  return (
    <form
      onSubmit={onSubmit}
      method="post"
      action="/cuenta/recuperar"
      aria-labelledby="forgot-heading"
      className="flex flex-col gap-5"
    >
      <HydrationFieldset hydrated={hydrated} className="flex flex-col gap-5">
      <label className={accountLabelClass}>
        <span>{t("emailLabel")}</span>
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
      {error ? <AccountNotice tone="error">{error}</AccountNotice> : null}
      <button type="submit" disabled={!hydrated || pending} aria-busy={pending} className={accountButtonClass}>
        {pending ? t("forgotSending") : t("forgotSubmit")}
      </button>
      <p className="text-center text-sm text-[color:var(--tpl-muted)]">
        <Link href="/cuenta/login" className="inline-flex min-h-11 items-center underline underline-offset-4 hover:text-[color:var(--tpl-primary)]">
          {t("forgotBackToLogin")}
        </Link>
      </p>
      </HydrationFieldset>
    </form>
  );
}
