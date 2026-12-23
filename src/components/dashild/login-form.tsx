"use client";

import Link from "next/link";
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

export function LoginForm({
  next,
  demo,
  demoResetLabel = "cada 6 horas",
}: {
  next?: string;
  demo?: { email: string; password: string } | null;
  demoResetLabel?: string;
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function signIn(email: string, password: string) {
    setError(null);
    setPending(true);
    try {
      const result = await authClient.signIn.email({
        email: email.trim(),
        password,
      });

      if (result.error) {
        setError("No se pudo iniciar sesión. Revisa tus credenciales.");
        return;
      }

      router.push(safeRedirectPath(next, "/dashboard"));
      router.refresh();
    } catch {
      setError("No se pudo conectar. Inténtalo de nuevo.");
    } finally {
      setPending(false);
    }
  }

  async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    await signIn(String(data.get("email") ?? ""), String(data.get("password") ?? ""));
  }

  return (
    <>
      {demo ? (
        <div className="mb-5 flex flex-col gap-3 rounded-lg border border-primary/30 bg-primary/10 p-3 text-sm">
          <div>
            <p className="font-medium">Acceso de demostración</p>
            <p className="text-xs text-muted-foreground">
              Cuenta compartida de administrador para probar el panel. Los datos
              y cambios se reinician automáticamente {demoResetLabel}.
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
            Entrar en la demo
          </Button>
          <p className="break-all text-xs text-muted-foreground">
            Usuario: <code>{demo.email}</code>
            <br />
            Contraseña: <code>{demo.password}</code>
          </p>
        </div>
      ) : null}
      <form onSubmit={onSubmit} method="post" action="/login" className="flex flex-col gap-6">
      <FieldGroup>
        <Field>
          <FieldLabel htmlFor="email">Email</FieldLabel>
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
          <FieldLabel htmlFor="password">Contraseña</FieldLabel>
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
          <Button type="submit" disabled={pending} className="min-h-12 w-full">
            {pending ? <Spinner data-icon="inline-start" /> : null}
            {pending ? "Iniciando sesión…" : "Iniciar sesión"}
          </Button>
          <FieldDescription className="text-center">
            <Link href="/forgot-password" className="inline-flex min-h-11 items-center">
              ¿Olvidaste la contraseña?
            </Link>
          </FieldDescription>
        </Field>
      </FieldGroup>
    </form>
    </>
  );
}
