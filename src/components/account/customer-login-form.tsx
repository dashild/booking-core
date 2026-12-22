"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { safeRedirectPath } from "../../lib/safe-redirect";
import { authClient } from "../../lib/auth-client";
import {
  accountButtonClass,
  accountInputClass,
  accountLabelClass,
} from "./account-ui";
import { PasswordField } from "./password-field";

export function CustomerLoginForm({ next }: { next?: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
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
          setError(
            "Tu correo aún no está verificado. Te hemos reenviado el enlace de verificación; revisa tu bandeja de entrada y spam.",
          );
        } else {
          setError("No se pudo iniciar sesión. Revisa tu correo y contraseña.");
        }
        return;
      }
      const requested = safeRedirectPath(next, "/cuenta");
      const target = requested === "/cuenta" || requested.startsWith("/cuenta/") || requested.startsWith("/cuenta?")
        ? requested
        : "/cuenta";
      router.push(target);
      router.refresh();
    } catch {
      setError("No se pudo conectar. Inténtalo de nuevo.");
    } finally {
      setPending(false);
    }
  }

  return (
    <form
      onSubmit={onSubmit}
      method="post"
      action="/cuenta/login"
      aria-labelledby="login-heading"
      className="flex flex-col gap-5"
    >
      <label className={accountLabelClass}>
        <span>Correo electrónico</span>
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
        label="Contraseña"
        autoComplete="current-password"
      />
      {error ? (
        <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-200">
          {error}
        </p>
      ) : null}
      <button type="submit" disabled={pending} aria-busy={pending} className={accountButtonClass}>
        {pending ? "Iniciando sesión…" : "Iniciar sesión"}
      </button>
      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <Link
          href="/cuenta/recuperar"
          className="inline-flex min-h-11 items-center text-[#e7e1d6]/75 underline underline-offset-4 hover:text-[#f59e0b]"
        >
          ¿Olvidaste tu contraseña?
        </Link>
        <Link
          href="/cuenta/registro"
          className="inline-flex min-h-11 items-center font-semibold text-[#f59e0b] underline underline-offset-4 hover:text-[#fbbf24]"
        >
          Crear una cuenta
        </Link>
      </div>
    </form>
  );
}
