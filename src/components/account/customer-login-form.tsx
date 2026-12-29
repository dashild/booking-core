"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { safeRedirectPath } from "../../lib/safe-redirect";
import { authClient } from "../../lib/auth-client";
import { accountButtonClass, accountInputClass, accountLabelClass } from "./account-ui";
import { PasswordField } from "./password-field";
import { HydrationFieldset, useHydrated } from "../auth/form-hydration";
import { PasskeyLoginButton } from "../auth/passkey-login-button";
import { TwoFactorChallengeForm } from "../auth/two-factor-challenge-form";

export function CustomerLoginForm({ next }: { next?: string }) {
  const t = useTranslations("auth.customer");
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [twoFactorRequired, setTwoFactorRequired] = useState(false);
  const hydrated = useHydrated();

  function finishLogin() {
    const requested = safeRedirectPath(next, "/cuenta");
    const target = requested === "/cuenta" || requested.startsWith("/cuenta/") || requested.startsWith("/cuenta?")
      ? requested
      : "/cuenta";
    router.push(target);
    router.refresh();
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!hydrated) return;
    setError(null);
    setPending(true);
    const data = new FormData(event.currentTarget);
    try {
      const result = await authClient.signIn.email({
        email: String(data.get("email") ?? "").trim(),
        password: String(data.get("password") ?? ""),
      });
      if (result.error) {
        const code = (result.error as { code?: string }).code;
        const status = (result.error as { status?: number }).status;
        if (code === "EMAIL_NOT_VERIFIED" || status === 403) {
          setError(t("loginUnverified"));
        } else {
          setError(t("loginInvalid"));
        }
        return;
      }
      const payload = result.data as { twoFactorRedirect?: boolean } | null;
      if (payload?.twoFactorRedirect) {
        setTwoFactorRequired(true);
        return;
      }
      finishLogin();
    } catch {
      setError(t("loginNetworkError"));
    } finally {
      setPending(false);
    }
  }

  if (twoFactorRequired) {
    return (
      <div className="text-[color:var(--tpl-muted)]">
        <TwoFactorChallengeForm
          variant="customer"
          onVerified={finishLogin}
          onCancel={() => {
            setTwoFactorRequired(false);
            setError(null);
          }}
        />
      </div>
    );
  }

  return (
    <>
      <form
        onSubmit={onSubmit}
        method="post"
        action="/cuenta/login"
        aria-labelledby="login-heading"
        className="flex flex-col gap-5"
      >
        <HydrationFieldset hydrated={hydrated} className="flex flex-col gap-5">
        <label className={accountLabelClass}>
          <span>{t("emailLabel")}</span>
          <input
            name="email"
            type="email"
            autoComplete="username"
            spellCheck={false}
            required
            maxLength={254}
            className={accountInputClass}
          />
        </label>
        <PasswordField
          name="password"
          label={t("passwordLabel")}
          autoComplete="current-password"
        />
        {error ? (
          <p role="alert" className="rounded-xl border border-[color:var(--tpl-danger-border)] bg-[color:var(--tpl-danger-bg)] px-3 py-2 text-sm text-[color:var(--tpl-danger)]">
            {error}
          </p>
        ) : null}
        <button type="submit" disabled={!hydrated || pending} aria-busy={pending} className={accountButtonClass}>
          {pending ? t("loginPending") : t("loginSubmit")}
        </button>
        <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <Link
            href="/cuenta/recuperar"
            className="inline-flex min-h-11 items-center text-[color:var(--tpl-muted)] underline underline-offset-4 hover:text-[color:var(--tpl-primary)]"
          >
            {t("forgotPassword")}
          </Link>
          <Link
            href="/cuenta/registro"
            className="inline-flex min-h-11 items-center font-semibold text-[color:var(--tpl-primary)] underline underline-offset-4 hover:text-[color:var(--tpl-accent)]"
          >
            {t("createAccount")}
          </Link>
        </div>
        </HydrationFieldset>
      </form>
      <PasskeyLoginButton variant="customer" onVerified={finishLogin} />
    </>
  );
}
