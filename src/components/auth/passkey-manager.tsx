"use client";

import { useLocale, useTranslations } from "next-intl";
import { useRouter } from "next/navigation";
import { useState, useSyncExternalStore } from "react";

import type { PasskeyDTO } from "../../lib/passkey-security";
import {
  deletePasskeyAction,
  renamePasskeyAction,
} from "../../app/dashboard/seguridad/actions";
import { INITIAL_SECURITY_ACTION_STATE } from "../../lib/security-action-types";
import { isWebAuthnSupported } from "../../lib/webauthn";
import { authClient } from "../../lib/auth-client";

const inputClass =
  "min-h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 py-2 text-base outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm";
const buttonClass =
  "inline-flex min-h-11 items-center justify-center rounded-md bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90 disabled:opacity-50";
const secondaryButtonClass =
  "inline-flex min-h-10 items-center justify-center rounded-md border border-input px-3 text-sm font-medium hover:bg-accent hover:text-accent-foreground disabled:opacity-50";
const dangerButtonClass =
  "inline-flex min-h-10 items-center justify-center rounded-md border border-destructive/40 px-3 text-sm font-medium text-destructive hover:bg-destructive/10 disabled:opacity-50";

function passkeyMethods(): {
  addPasskey: (input?: { name?: string }) => Promise<{
    error?: { code?: string; message?: string } | null;
  }>;
} {
  return (authClient as unknown as {
    passkey: {
      addPasskey: (input?: { name?: string }) => Promise<{
        error?: { code?: string; message?: string } | null;
      }>;
    };
  }).passkey;
}

function subscribe() {
  return () => undefined;
}

function getPasskeyCreateSupport(): boolean {
  return isWebAuthnSupported("create");
}

function getServerSupport(): boolean | null {
  return null;
}

export function PasskeyManager({
  passkeys,
  timezone,
}: {
  passkeys: PasskeyDTO[];
  timezone: string;
}) {
  const t = useTranslations("security.passkeys");
  const uiLocale = useLocale();
  const dateLocale = uiLocale === "en" ? "en-US" : "es-ES";
  const router = useRouter();
  const supported = useSyncExternalStore(
    subscribe,
    getPasskeyCreateSupport,
    getServerSupport,
  );
  const hydrated = supported !== null;
  const [adding, setAdding] = useState(false);
  const [pendingId, setPendingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  function formatDate(value: Date | string): string {
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return "—";
    try {
      return new Intl.DateTimeFormat(dateLocale, {
        dateStyle: "medium",
        timeStyle: "short",
        timeZone: timezone,
      }).format(date);
    } catch {
      return date.toISOString();
    }
  }

  async function onAdd(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    if (supported === false) {
      setError(t("unsupported"));
      return;
    }
    const form = event.currentTarget;
    const data = new FormData(form);
    const name = String(data.get("name") ?? "").trim();
    setAdding(true);
    try {
      const result = await passkeyMethods().addPasskey({
        ...(name ? { name } : {}),
      });
      if (result.error) {
        const code = result.error.code ?? "";
        const message = result.error.message ?? "";
        if (/CANCEL|ABORT/i.test(code)) {
          setError(t("cancelled"));
        } else if (/PREVIOUSLY_REGISTERED/i.test(code)) {
          setError(t("previouslyRegistered"));
        } else if (/SESSION|FRESH/i.test(code) || /fresh/i.test(message)) {
          setError(t("sessionFreshRequired"));
        } else {
          setError(t("registerError"));
        }
        return;
      }
      form.reset();
      setNotice(t("added"));
      router.refresh();
    } catch {
      setError(t("registerError"));
    } finally {
      setAdding(false);
    }
  }

  async function onRename(
    event: React.FormEvent<HTMLFormElement>,
    passkeyId: string,
  ) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    const formData = new FormData(event.currentTarget);
    formData.set("passkeyId", passkeyId);
    setPendingId(passkeyId);
    try {
      const result = await renamePasskeyAction(
        INITIAL_SECURITY_ACTION_STATE,
        formData,
      );
      if (result.status === "error") {
        setError(result.message ?? t("renameError"));
        return;
      }
      setNotice(result.message ?? t("renamed"));
      router.refresh();
    } catch {
      setError(t("renameError"));
    } finally {
      setPendingId(null);
    }
  }

  async function onDelete(passkey: PasskeyDTO) {
    setError(null);
    setNotice(null);
    const label = passkey.name?.trim() || t("unnamed");
    if (!window.confirm(t("confirmDelete", { name: label }))) return;
    const formData = new FormData();
    formData.set("passkeyId", passkey.id);
    setPendingId(passkey.id);
    try {
      const result = await deletePasskeyAction(
        INITIAL_SECURITY_ACTION_STATE,
        formData,
      );
      if (result.status === "error") {
        setError(result.message ?? t("deleteError"));
        return;
      }
      setNotice(result.message ?? t("deleted"));
      router.refresh();
    } catch {
      setError(t("deleteError"));
    } finally {
      setPendingId(null);
    }
  }

  return (
    <section className="rounded-xl border p-5">
      <h2 className="text-base font-semibold">{t("title")}</h2>
      <p className="mt-1 text-sm text-muted-foreground">{t("description")}</p>

      {notice ? (
        <p
          role="status"
          className="mt-4 rounded-md border border-primary/30 bg-primary/10 px-3 py-2 text-sm"
        >
          {notice}
        </p>
      ) : null}
      {error ? (
        <p
          role="alert"
          className="mt-4 rounded-md border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive"
        >
          {error}
        </p>
      ) : null}

      <form onSubmit={onAdd} method="post" className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
        <label className="flex flex-1 flex-col gap-1.5 text-sm font-medium">
          <span>{t("nameLabel")}</span>
          <input
            name="name"
            type="text"
            maxLength={100}
            placeholder={t("namePlaceholder")}
            disabled={adding || !hydrated}
            className={inputClass}
          />
        </label>
        <button
          type="submit"
          disabled={adding || supported !== true}
          className={buttonClass}
        >
          {adding ? t("adding") : t("add")}
        </button>
      </form>
      {supported === false ? (
        <p role="status" className="mt-3 text-sm text-amber-700 dark:text-amber-300">
          {t("unsupported")}
        </p>
      ) : null}

      <ul className="mt-4 flex flex-col gap-3">
        {passkeys.map((passkey) => {
          const label = passkey.name?.trim() || t("unnamed");
          const busy = pendingId === passkey.id;
          return (
            <li
              key={passkey.id}
              className="flex flex-col gap-3 rounded-lg border p-3"
            >
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 text-sm">
                  <p className="flex flex-wrap items-center gap-2 font-medium">
                    <span className="break-words">{label}</span>
                    <span className="rounded-full border px-2 py-0.5 text-xs font-normal">
                      {passkey.backedUp ? t("backedUp") : t("deviceBound")}
                    </span>
                  </p>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {t("createdAt", { date: formatDate(passkey.createdAt) })}
                    {" · "}
                    {t("deviceType", { type: passkey.deviceType })}
                  </p>
                </div>
                <button
                  type="button"
                  disabled={busy || !hydrated}
                  onClick={() => onDelete(passkey)}
                  className={dangerButtonClass}
                >
                  {busy ? t("deleting") : t("delete")}
                </button>
              </div>
              <form
                onSubmit={(event) => onRename(event, passkey.id)}
                method="post"
                className="flex flex-wrap items-end gap-2"
              >
                <label className="flex min-w-[12rem] flex-1 flex-col gap-1.5 text-xs font-medium">
                  <span>{t("renameLabel")}</span>
                  <input
                    name="name"
                    type="text"
                    maxLength={100}
                    defaultValue={passkey.name ?? ""}
                    disabled={busy || !hydrated}
                    className={inputClass}
                  />
                </label>
                <button
                  type="submit"
                  disabled={busy || !hydrated}
                  className={secondaryButtonClass}
                >
                  {busy ? t("saving") : t("saveName")}
                </button>
              </form>
            </li>
          );
        })}
      </ul>
      {passkeys.length === 0 ? (
        <p className="mt-4 text-sm text-muted-foreground">{t("empty")}</p>
      ) : null}
    </section>
  );
}
