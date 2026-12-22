"use client";

import Link from "next/link";
import { useActionState } from "react";

import { registerCustomerAction } from "../../app/cuenta/actions";
import type { AccountActionState } from "../../lib/account-action-types";
import {
  AccountNotice,
  accountInputClass,
  accountLabelClass,
} from "./account-ui";
import { PasswordField } from "./password-field";
import { SubmitButton } from "./submit-button";

const initialState: AccountActionState = { status: "idle" };

export function CustomerRegisterForm() {
  const [state, formAction] = useActionState(registerCustomerAction, initialState);

  if (state.status === "success") {
    return (
      <div className="flex flex-col gap-4">
        <AccountNotice>{state.message}</AccountNotice>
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
      action={formAction}
      aria-labelledby="register-heading"
      className="flex flex-col gap-5"
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={accountLabelClass}>
          <span>Nombre</span>
          <input
            name="firstName"
            type="text"
            autoComplete="given-name"
            required
            maxLength={120}
            className={accountInputClass}
          />
        </label>
        <label className={accountLabelClass}>
          <span>Apellidos</span>
          <input
            name="lastName"
            type="text"
            autoComplete="family-name"
            required
            maxLength={120}
            className={accountInputClass}
          />
        </label>
      </div>
      <label className={accountLabelClass}>
        <span>Teléfono</span>
        <input
          name="phone"
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          required
          maxLength={32}
          className={accountInputClass}
        />
      </label>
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
      <input
        type="text"
        name="website"
        tabIndex={-1}
        aria-hidden="true"
        autoComplete="off"
        className="visually-hidden"
      />
      <PasswordField
        name="password"
        label="Contraseña"
        autoComplete="new-password"
        minLength={12}
        description="Mínimo 12 caracteres. Puedes usar una contraseña generada por tu navegador."
      />
      <PasswordField
        name="confirmPassword"
        label="Repetir contraseña"
        autoComplete="new-password"
        minLength={12}
      />
      <label className="flex min-h-11 items-start gap-3 text-sm leading-relaxed text-[#e7e1d6]/85">
        <input
          type="checkbox"
          name="privacyAccepted"
          required
          className="mt-0.5 size-5 shrink-0 accent-[#f59e0b]"
        />
        <span>
          Acepto la{" "}
          <Link href="/privacidad" className="text-[#f59e0b] underline underline-offset-4">
            política de privacidad
          </Link>{" "}
          y las{" "}
          <Link href="/terminos" className="text-[#f59e0b] underline underline-offset-4">
            condiciones de reserva
          </Link>
          .
        </span>
      </label>
      {state.status === "error" && state.message ? (
        <AccountNotice tone="error">{state.message}</AccountNotice>
      ) : null}
      <SubmitButton pendingText="Creando cuenta…">Crear cuenta</SubmitButton>
      <p className="text-center text-sm text-[#e7e1d6]/65">
        ¿Ya tienes cuenta?{" "}
        <Link href="/cuenta/login" className="font-semibold text-[#f59e0b] underline underline-offset-4">
          Inicia sesión
        </Link>
      </p>
    </form>
  );
}
