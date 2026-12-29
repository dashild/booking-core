"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { Button } from "@dashild/admin/ui/button";
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@dashild/admin/ui/field";
import { Input } from "@dashild/admin/ui/input";
import { Spinner } from "@dashild/admin/ui/spinner";

import { authClient } from "../../lib/auth-client";
import { safeRedirectPath } from "../../lib/safe-redirect";
import { HydrationFieldset, useHydrated } from "../auth/form-hydration";
import { PasskeyLoginButton } from "../auth/passkey-login-button";
import { TwoFactorChallengeForm } from "../auth/two-factor-challenge-form";

export function LoginForm({
  next,
  demo,
  demoResetLabel,
}: {
  next?: string;
  demo?: { email: string; password: string } | null;
  demoResetLabel?: string;
}) {
  const t = useTranslations("auth.login");
  const resetLabel = demoResetLabel ?? t("demoResetDefault");
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [twoFactorRequired, setTwoFactorRequired] = useState(false);
  const hydrated = useHydrated();

  function finishLogin() {
    router.push(safeRedirectPath(next, "/dashboard"));
    router.refresh();
  }

  async function signIn(email: string, password: string) {
    setError(null);
    setPending(true);
    try {
      const result = await authClient.signIn.email({
        email: email.trim(),
        password,
      });

      if (result.error) {
        setError(t("invalid"));
        return;
      }

      const data = result.data as { twoFactorRedirect?: boolean } | null;
      if (data?.twoFactorRedirect) {
        setTwoFactorRequired(true);
        return;
      }

      finishLogin();
    } catch {
      setError(t("networkError"));
    } finally {
      setPending(false);
    }
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!hydrated) return;
    const data = new FormData(event.currentTarget);
    await signIn(String(data.get("email") ?? ""), String(data.get("password") ?? ""));
  }

  if (twoFactorRequired) {
    return (
      <TwoFactorChallengeForm
        variant="panel"
        onVerified={finishLogin}
        onCancel={() => {
          setTwoFactorRequired(false);
          setError(null);
        }}
      />
    );
  }

  return (
    <>
      {demo ? (
        <div className="mb-5 flex flex-col gap-3 rounded-lg border border-primary/30 bg-primary/10 p-3 text-sm">
          <div>
            <p className="font-medium">{t("demoTitle")}</p>
            <p className="text-xs text-muted-foreground">
              {t("demoDescription", { reset: resetLabel })}
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            className="min-h-11 w-full"
            onClick={() => signIn(demo.email, demo.password)}
          >
            {pending ? <Spinner data-icon="inline-start" /> : null}
            {t("demoEnter")}
          </Button>
          <p className="break-all text-xs text-muted-foreground">
            {t("demoUserLabel")} <code>{demo.email}</code>
            <br />
            {t("demoPasswordLabel")} <code>{demo.password}</code>
          </p>
        </div>
      ) : null}
      <form onSubmit={onSubmit} method="post" action="/login" className="flex flex-col gap-6">
        <HydrationFieldset hydrated={hydrated} className="flex flex-col gap-6">
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="email">{t("emailLabel")}</FieldLabel>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="username"
            spellCheck={false}
            className="min-h-12 text-base"
            required
          />
        </Field>
        <Field>
          <FieldLabel htmlFor="password">{t("passwordLabel")}</FieldLabel>
          <Input
            id="password"
            name="password"
            type="password"
            autoComplete="current-password"
            enterKeyHint="done"
            className="min-h-12 text-base"
            required
          />
        </Field>
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <Field>
          <Button type="submit" disabled={!hydrated || pending} className="min-h-12 w-full">
            {pending ? <Spinner data-icon="inline-start" /> : null}
            {pending ? t("submitting") : t("submit")}
          </Button>
          <FieldDescription className="text-center">
            <Link href="/forgot-password" className="inline-flex min-h-11 items-center">
              {t("forgot")}
            </Link>
          </FieldDescription>
        </Field>
      </FieldGroup>
        </HydrationFieldset>
    </form>
      <PasskeyLoginButton variant="panel" onVerified={finishLogin} />
    </>
  );
}
