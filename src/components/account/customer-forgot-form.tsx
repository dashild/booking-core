"use client";

import Link from "next/link";
import { useState } from "react";

import { authClient } from "../../lib/auth-client";
import {
  AccountNotice,
  accountButtonClass,
  accountInputClass,
  accountLabelClass,
} from "./account-ui";

export function CustomerForgotForm() {
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    setPending(true);
    const data = new FormData(event.currentTarget);
    try {
      const result = await authClient.requestPasswordReset({
        email: String(data.get("email") ?? "").trim(),
        redirectTo: `${window.location.origin}/cuenta/restablecer`,
      });
      if (result.error) {
        setError("No se pudo enviar el correo. Inténtalo de nuevo en unos minutos.");
        return;
      }
      setSent(true);
    } catch {
      setError("No se pudo conectar. Inténtalo de nuevo.");
    } finally {
      setPending(false);
    }
  }

  if (sent) {
    return (
      <div className="flex flex-col gap-4">
        <AccountNotice>
          Si ese correo está registrado, recibirás un enlace para restablecer tu
          contraseña en unos minutos. Revisa también la carpeta de spam.
        </AccountNotice>
        <Link
          href="/cuenta/login"
          className="inline-flex min-h-12 items-center justify-center rounded-full border border-white/15 px-5 text-sm font-semibold text-[#f4efe6] transition-colors hover:border-[#f59e0b] hover:text-[#f59e0b]"
        >
          Volver a iniciar sesión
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
      <label className={accountLabelClass}>
        <span>Correo electrónico</span>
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
      <button type="submit" disabled={pending} aria-busy={pending} className={accountButtonClass}>
        {pending ? "Enviando…" : "Enviar enlace de recuperación"}
      </button>
      <p className="text-center text-sm text-[#e7e1d6]/65">
        <Link href="/cuenta/login" className="inline-flex min-h-11 items-center underline underline-offset-4 hover:text-[#f59e0b]">
          Volver a iniciar sesión
        </Link>
      </p>
    </form>
  );
}
