"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";

import { authClient } from "../../lib/auth-client";
import {
  accountButtonClass,
  accountInputClass,
  accountLabelClass,
} from "../account/account-ui";
import { HydrationFieldset, useHydrated } from "./form-hydration";

type ChallengeResult = { error?: { message?: string } | null };

interface TwoFactorClientMethods {
  verifyTotp: (input: { code: string; trustDevice?: boolean }) => Promise<ChallengeResult>;
  verifyBackupCode: (input: { code: string; trustDevice?: boolean }) => Promise<ChallengeResult>;
}

function twoFactorMethods(): TwoFactorClientMethods {
  return (authClient as unknown as { twoFactor: TwoFactorClientMethods }).twoFactor;
}

const panelInputClass =
  "min-h-12 w-full rounded-md border border-input bg-background px-3 py-2 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm";
const panelButtonClass =
  "inline-flex min-h-12 w-full items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-60";
const panelSecondaryButtonClass =
  "inline-flex min-h-11 w-full items-center justify-center rounded-md border border-input px-4 text-sm font-medium hover:bg-accent hover:text-accent-foreground";

export function TwoFactorChallengeForm({
  onVerified,
  onCancel,
  variant = "panel",
}: {
  onVerified: () => void;
  onCancel?: () => void;
  variant?: "panel" | "customer";
}) {
  const t = useTranslations("auth.twoFactor");
  const [mode, setMode] = useState<"totp" | "backup">("totp");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const hydrated = useHydrated();
  const customer = variant === "customer";
  const inputClass = customer ? accountInputClass : panelInputClass;
  const primaryClass = customer ? accountButtonClass : panelButtonClass;
  const secondaryClass = customer
    ? "inline-flex min-h-11 w-full items-center justify-center rounded-full border border-[color:var(--tpl-control-border)] px-5 text-sm font-semibold text-[color:var(--tpl-text)] transition-colors hover:border-[color:var(--tpl-primary)] hover:text-[color:var(--tpl-primary)] disabled:opacity-60"
    : panelSecondaryButtonClass;

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!hydrated) return;
    setError(null);
    const data = new FormData(event.currentTarget);
    const code = String(data.get("code") ?? "").trim();
    if (!code) {
      setError(t("codeRequired"));
      return;
    }
    setPending(true);
    try {
      const result =
        mode === "totp"
          ? await twoFactorMethods().verifyTotp({ code })
          : await twoFactorMethods().verifyBackupCode({ code });
      if (result.error) {
        setError(
          mode === "totp" ? t("invalidTotp") : t("invalidBackup"),
        );
        return;
      }
      onVerified();
    } catch {
      setError(t("verifyError"));
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="flex flex-col gap-4">
      <div>
        <h2 className="text-base font-semibold">{t("title")}</h2>
        <p className="mt-1 text-sm">
          {mode === "totp" ? t("totpPrompt") : t("backupPrompt")}
        </p>
      </div>
      <form onSubmit={onSubmit} method="post" className="flex flex-col gap-4">
        <HydrationFieldset hydrated={hydrated} className="flex flex-col gap-4">
        <label className={customer ? accountLabelClass : "flex flex-col gap-1.5 text-sm font-medium"}>
          <span>
            {mode === "totp" ? t("codeLabelTotp") : t("codeLabelBackup")}
          </span>
          <input
            key={mode}
            name="code"
            type="text"
            inputMode={mode === "totp" ? "numeric" : "text"}
            autoComplete="one-time-code"
            autoCapitalize="none"
            spellCheck={false}
            maxLength={mode === "totp" ? 6 : 64}
            required
            autoFocus
            className={inputClass}
          />
        </label>
        {error ? (
          <p
            role="alert"
            className={
              customer
                ? "text-sm text-[color:var(--tpl-danger)]"
                : "text-sm text-destructive"
            }
          >
            {error}
          </p>
        ) : null}
        <button type="submit" disabled={!hydrated || pending} className={primaryClass}>
          {pending ? t("verifying") : t("verifyCode")}
        </button>
        <button
          type="button"
          disabled={pending}
          className={secondaryClass}
          onClick={() => {
            setMode((current) => (current === "totp" ? "backup" : "totp"));
            setError(null);
          }}
        >
          {mode === "totp" ? t("useRecovery") : t("useApp")}
        </button>
        </HydrationFieldset>
        {onCancel ? (
          <button
            type="button"
            disabled={pending}
            className={secondaryClass}
            onClick={onCancel}
          >
            {t("back")}
          </button>
        ) : null}
      </form>
    </div>
  );
}
