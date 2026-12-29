"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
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
import { HydrationFieldset, useHydrated } from "../auth/form-hydration";

export function ForgotPasswordForm() {
  const t = useTranslations("auth.forgot");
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
    const result = await authClient.requestPasswordReset({
      email: String(data.get("email") ?? "").trim(),
      redirectTo: window.location.origin + "/reset-password",
    });

    setPending(false);
    if (result.error) {
      setError(result.error.message ?? t("errorFallback"));
      return;
    }
    setSent(true);
  }

  if (sent) {
    return (
      <div className="flex flex-col gap-4">
        <p className="text-sm text-muted-foreground">
          {t("sentNotice")}
        </p>
        <Link className="text-sm underline underline-offset-4" href="/login">
          {t("backToLogin")}
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} method="post" action="/forgot-password" className="flex flex-col gap-6">
      <HydrationFieldset hydrated={hydrated} className="flex flex-col gap-6">
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="email">{t("emailLabel")}</FieldLabel>
          <Input
            id="email"
            name="email"
            type="email"
            autoComplete="email"
            required
          />
          <FieldDescription>
            {t("emailHelp")}
          </FieldDescription>
        </Field>
        {error ? (
          <p role="alert" className="text-sm text-destructive">
            {error}
          </p>
        ) : null}
        <Field>
          <Button type="submit" disabled={!hydrated || pending} className="w-full">
            {pending ? <Spinner data-icon="inline-start" /> : null}
            {pending ? t("submitting") : t("submit")}
          </Button>
          <FieldDescription className="text-center">
            <Link href="/login">{t("backToLogin")}</Link>
          </FieldDescription>
        </Field>
      </FieldGroup>
      </HydrationFieldset>
    </form>
  );
}
