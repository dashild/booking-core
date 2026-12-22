"use client";

import { useActionState } from "react";

import { acceptCustomerInvitationAction } from "../../app/cuenta/actions";
import type { AccountActionState } from "../../lib/account-action-types";
import {
  AccountNotice,
  accountInputClass,
  accountLabelClass,
} from "./account-ui";
import { PasswordField } from "./password-field";
import { SubmitButton } from "./submit-button";

const initialState: AccountActionState = { status: "idle" };

export function AcceptInvitationForm({
  token,
  email,
  name,
}: {
  token: string;
  email: string;
  name: string;
}) {
  const [state, formAction] = useActionState(acceptCustomerInvitationAction, initialState);

  return (
    <form action={formAction} aria-labelledby="accept-heading" className="flex flex-col gap-5">
      <input type="hidden" name="token" value={token} />
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={accountLabelClass}>
          <span>Cuenta</span>
          <input type="text" value={email} readOnly className={`${accountInputClass} cursor-not-allowed opacity-70`} />
        </label>
        <label className={accountLabelClass}>
          <span>Titular</span>
          <input type="text" value={name} readOnly className={`${accountInputClass} cursor-not-allowed opacity-70`} />
        </label>
      </div>
      <PasswordField
        name="password"
        label="Nueva contraseña"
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
      {state.status === "error" && state.message ? (
        <AccountNotice tone="error">{state.message}</AccountNotice>
      ) : null}
      <SubmitButton pendingText="Activando cuenta…">Activar mi cuenta</SubmitButton>
    </form>
  );
}
