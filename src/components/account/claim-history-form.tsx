"use client";

import { useActionState } from "react";

import { claimCustomerHistoryAction } from "../../app/cuenta/actions";
import type { AccountActionState } from "../../lib/account-action-types";
import {
  AccountNotice,
  accountInputClass,
  accountLabelClass,
} from "./account-ui";
import { SubmitButton } from "./submit-button";

const initialState: AccountActionState = { status: "idle" };

export function ClaimHistoryForm() {
  const [state, formAction] = useActionState(claimCustomerHistoryAction, initialState);

  return (
    <form action={formAction} aria-labelledby="claim-heading" className="flex flex-col gap-5">
      <label className={accountLabelClass}>
        <span>Referencia de la reserva</span>
        <input
          name="reference"
          type="text"
          autoComplete="off"
          required
          maxLength={64}
          placeholder="Ej. NB-XXXXXX"
          className={accountInputClass}
        />
        <span className="text-xs font-normal text-[#e7e1d6]/65">
          Solo se vinculan reservas con el correo ya verificado y que coincidan con el
          correo de tu cuenta. Si hay varias fichas con los mismos datos, el negocio
          revisará la solicitud.
        </span>
      </label>
      {state.status === "success" && state.message ? (
        <AccountNotice>{state.message}</AccountNotice>
      ) : null}
      {state.status === "error" && state.message ? (
        <AccountNotice tone="error">{state.message}</AccountNotice>
      ) : null}
      <div>
        <SubmitButton pendingText="Reclamando…">Reclamar historial</SubmitButton>
      </div>
    </form>
  );
}
