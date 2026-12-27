"use client";

import { useTranslations } from "next-intl";
import { useState, useSyncExternalStore } from "react";

import { authClient } from "../../lib/auth-client";
import { isWebAuthnSupported } from "../../lib/webauthn";
import { accountSecondaryButtonClass } from "../account/account-ui";

function subscribe() {
  return () => undefined;
}

function getPasskeySignInSupport(): boolean {
  return isWebAuthnSupported("get");
}

function getServerSupport(): boolean | null {
  return null;
}

const panelSecondaryButtonClass =
  "inline-flex min-h-12 w-full items-center justify-center rounded-md border border-input px-4 text-sm font-medium hover:bg-accent hover:text-accent-foreground disabled:opacity-60";

function passkeySignIn(): () => Promise<{
  error?: { code?: string; message?: string } | null;
}> {
  return (authClient as unknown as {
    signIn: {
      passkey: () => Promise<{
        error?: { code?: string; message?: string } | null;
      }>;
    };
  }).signIn.passkey;
}

export function PasskeyLoginButton({
  onVerified,
  variant = "panel",
}: {
  onVerified: () => void;
  variant?: "panel" | "customer";
}) {
  const t = useTranslations("auth.passkey");
  const supported = useSyncExternalStore(
    subscribe,
    getPasskeySignInSupport,
    getServerSupport,
  );
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const customer = variant === "customer";

  async function signInWithPasskey() {
    setError(null);
    setPending(true);
    try {
      const result = await passkeySignIn()();
      if (result.error) {
        const code = result.error.code ?? "";
        setError(/CANCEL|ABORT/i.test(code) ? t("cancelled") : t("error"));
        return;
      }
      onVerified();
    } catch {
      setError(t("error"));
    } finally {
      setPending(false);
    }
  }

  if (supported === null) return null;
  if (!supported) {
    return (
      <p
        role="status"
        className={
          customer
            ? "mt-4 text-center text-xs text-[color:var(--tpl-muted)]"
            : "mt-4 text-center text-xs text-muted-foreground"
        }
      >
        {t("unsupported")}
      </p>
    );
  }

  return (
    <div className="mt-4 flex flex-col gap-2">
      <button
        type="button"
        disabled={pending}
        onClick={signInWithPasskey}
        className={`${customer ? accountSecondaryButtonClass : panelSecondaryButtonClass} w-full`}
      >
        {pending ? t("pending") : t("button")}
      </button>
      {error ? (
        <p
          role="alert"
          className={
            customer
              ? "rounded-xl border border-[color:var(--tpl-danger-border)] bg-[color:var(--tpl-danger-bg)] px-3 py-2 text-sm text-[color:var(--tpl-danger)]"
              : "text-sm text-destructive"
          }
        >
          {error}
        </p>
      ) : null}
    </div>
  );
}
