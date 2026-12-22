"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { authClient } from "../../lib/auth-client";
import { AccountNotice, accountButtonClass } from "./account-ui";
import { PasswordField } from "./password-field";

export function CustomerResetForm({ token }: { token: string }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  if (!token) {
    return (
      <div className="flex flex-col gap-4">
        <AccountNotice tone="error">
          El enlace no es válido o ha caducado. Solicita uno nuevo.
        </AccountNotice>
        <Link
          href="/cuenta/recuperar"
          className="inline-flex min-h-12 items-center justify-center rounded-full border border-white/15 px-5 text-sm font-semibold text-[#f4efe6] transition-colors hover:border-[#f59e0b] hover:text-[#f59e0b]"
        >
          Pedir otro enlace
        </Link>
      </div>
    );
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError(null);
    const data = new FormData(event.currentTarget);
    const password = String(data.get("password") ?? "");
    const confirm = String(data.get("confirmPassword") ?? "");
    if (password.length < 12) {
      setError("La contraseña debe tener al menos 12 caracteres.");
      return;
    }
    if (password !== confirm) {
      setError("Las contraseñas no coinciden.");
      return;
    }
    setPending(true);
    try {
      const result = await authClient.resetPassword({
        newPassword: password,
        token,
      });
      if (result.error) {
        setError(
          "El enlace ha caducado o no es válido. Solicita uno nuevo para cambiar la contraseña.",
        );
        return;
      }
      router.push("/cuenta/login?restablecida=1");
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
      action="/cuenta/restablecer"
      aria-labelledby="reset-heading"
      className="flex flex-col gap-5"
    >
      <PasswordField
        name="password"
        label="Nueva contraseña"
        autoComplete="new-password"
        minLength={12}
        description="Mínimo 12 caracteres."
      />
      <PasswordField
        name="confirmPassword"
        label="Repetir contraseña"
        autoComplete="new-password"
        minLength={12}
        error={error}
      />
      {error ? <AccountNotice tone="error">{error}</AccountNotice> : null}
      <button type="submit" disabled={pending} aria-busy={pending} className={accountButtonClass}>
        {pending ? "Guardando…" : "Guardar contraseña"}
      </button>
    </form>
  );
}
