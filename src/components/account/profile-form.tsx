"use client";

import { useActionState } from "react";

import { updateCustomerProfileAction } from "../../app/cuenta/actions";
import type { AccountActionState } from "../../lib/account-action-types";
import {
  AccountNotice,
  accountInputClass,
  accountLabelClass,
} from "./account-ui";
import { SubmitButton } from "./submit-button";

const initialState: AccountActionState = { status: "idle" };

export function ProfileForm({
  firstName,
  lastName,
  phone,
  email,
  completeProfile,
}: {
  firstName: string;
  lastName: string;
  phone: string;
  email: string;
  completeProfile?: boolean;
}) {
  const [state, formAction] = useActionState(updateCustomerProfileAction, initialState);

  return (
    <form action={formAction} aria-labelledby="profile-heading" className="flex flex-col gap-5">
      {completeProfile ? (
        <AccountNotice tone="info">
          Completa tu perfil de cliente con tu teléfono para poder gestionar tus citas.
        </AccountNotice>
      ) : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <label className={accountLabelClass}>
          <span>Nombre</span>
          <input
            name="firstName"
            type="text"
            autoComplete="given-name"
            required
            maxLength={120}
            defaultValue={firstName}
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
            defaultValue={lastName}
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
          defaultValue={phone}
          className={accountInputClass}
        />
      </label>
      <label className={accountLabelClass}>
        <span>Correo electrónico</span>
        <input
          type="email"
          value={email}
          readOnly
          aria-describedby="profile-email-help"
          className={`${accountInputClass} cursor-not-allowed opacity-70`}
        />
        <span id="profile-email-help" className="text-xs font-normal text-[#e7e1d6]/55">
          El correo de acceso no se puede cambiar aquí. Contacta con el negocio si necesitas actualizarlo.
        </span>
      </label>
      {state.status === "success" && state.message ? (
        <AccountNotice>{state.message}</AccountNotice>
      ) : null}
      {state.status === "error" && state.message ? (
        <AccountNotice tone="error">{state.message}</AccountNotice>
      ) : null}
      <div>
        <SubmitButton pendingText="Guardando…">Guardar cambios</SubmitButton>
      </div>
    </form>
  );
}
