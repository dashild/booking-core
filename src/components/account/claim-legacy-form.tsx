"use client";

import { useActionState } from "react";

import {
  startCustomerClaimAction,
  verifyCustomerClaimCodeAction,
} from "../../app/cuenta/actions";
import type { AccountActionState } from "../../lib/account-action-types";
import {
  AccountNotice,
  accountInputClass,
  accountLabelClass,
} from "./account-ui";
import { SubmitButton } from "./submit-button";

const initialState: AccountActionState = { status: "idle" };

export function ClaimLegacyForm() {
  const [startState, startAction] = useActionState(
    startCustomerClaimAction,
    initialState,
  );
  const [verifyState, verifyAction] = useActionState(
    verifyCustomerClaimCodeAction,
    initialState,
  );
  const verificationId = startState.verificationId;

  if (!verificationId) {
    return (
      <form action={startAction} className="flex flex-col gap-5">
        <label className={accountLabelClass}>
          <span>Correo o identificador de tu ficha</span>
          <input
            name="identifier"
            type="text"
            autoComplete="off"
            required
            maxLength={254}
            placeholder="tu-correo@ejemplo.com o ID de ficha"
            className={accountInputClass}
          />
          <span className="text-xs font-normal text-[#e7e1d6]/65">
            Te enviaremos un código de 6 dígitos al correo de la ficha. Si hay varias
            fichas con los mismos datos, el negocio revisará la solicitud antes de
            vincular el historial.
          </span>
        </label>
        {startState.status === "error" && startState.message ? (
          <AccountNotice tone="error">{startState.message}</AccountNotice>
        ) : null}
        <div>
          <SubmitButton pendingText="Enviando código…">Enviar código</SubmitButton>
        </div>
      </form>
    );
  }

  return (
    <div className="flex flex-col gap-5">
      {startState.message ? <AccountNotice>{startState.message}</AccountNotice> : null}
      <form action={verifyAction} className="flex flex-col gap-5">
        <input type="hidden" name="verificationId" value={verificationId} />
        <label className={accountLabelClass}>
          <span>Código de verificación</span>
          <input
            name="code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="\d{6}"
            required
            maxLength={6}
            className={accountInputClass}
          />
        </label>
        {verifyState.status === "success" && verifyState.message ? (
          <AccountNotice>{verifyState.message}</AccountNotice>
        ) : null}
        {verifyState.status === "error" && verifyState.message ? (
          <AccountNotice tone="error">{verifyState.message}</AccountNotice>
        ) : null}
        <div>
          <SubmitButton pendingText="Verificando…">Verificar código</SubmitButton>
        </div>
      </form>
    </div>
  );
}
