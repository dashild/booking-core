"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { authClient } from "../../lib/auth-client";
import { AccountNotice, accountButtonClass } from "./account-ui";
import { HydrationFieldset, useHydrated } from "../auth/form-hydration";
import { PasswordField } from "./password-field";

export function CustomerResetForm({ token }: { token: string }) {
  const t = useTranslations("auth.customer");
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const hydrated = useHydrated();

  if (!token) {
    return (
      <div className="flex flex-col gap-4">
        <AccountNotice tone="error">
          {t("resetInvalidLink")}
        </AccountNotice>
        <Link
          href="/cuenta/recuperar"
          className="inline-flex min-h-12 items-center justify-center rounded-full border border-[color:var(--tpl-control-border)] px-5 text-sm font-semibold text-[color:var(--tpl-text)] transition-colors hover:border-[color:var(--tpl-primary)] hover:text-[color:var(--tpl-primary)]"
        >
          {t("resetRequestNew")}
        </Link>
      </div>
    );
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!hydrated) return;
    setError(null);
    const data = new FormData(event.currentTarget);
    const password = String(data.get("password") ?? "");
    const confirm = String(data.get("confirmPassword") ?? "");
    if (password.length < 12) {
      setError(t("resetMinLength"));
      return;
    }
    if (password !== confirm) {
      setError(t("resetMismatch"));
      return;
    }
    setPending(true);
    try {
      const result = await authClient.resetPassword({
        newPassword: password,
        token,
      });
      if (result.error) {
        setError(t("resetExpired"));
        return;
      }
      router.push("/cuenta/login?restablecida=1");
      router.refresh();
    } catch {
      setError(t("resetNetworkError"));
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      onSubmit={onSubmit}
      method="post"
      action="/cuenta/restablecer"
      aria-labelledby="reset-heading"
      className="flex flex-col gap-5"
    >
      <HydrationFieldset hydrated={hydrated} className="flex flex-col gap-5">
      <PasswordField
        name="password"
        label={t("resetNewPassword")}
        autoComplete="new-password"
        minLength={12}
        description={t("resetPasswordHelp")}
      />
      <PasswordField
        name="confirmPassword"
        label={t("resetRepeatPassword")}
        autoComplete="new-password"
        minLength={12}
        error={error}
      />
      {error ? <AccountNotice tone="error">{error}</AccountNotice> : null}
      <button type="submit" disabled={!hydrated || pending} aria-busy={pending} className={accountButtonClass}>
        {pending ? t("resetSaving") : t("resetSubmit")}
      </button>
      </HydrationFieldset>
    </form>
  );
}
