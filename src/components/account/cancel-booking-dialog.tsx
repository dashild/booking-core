"use client";

import { useLocale, useTranslations } from "next-intl";
import { useActionState, useId, useRef } from "react";

import { translateDomainMessage } from "../../i18n/translate-domain-error";

import { cancelCustomerBookingAction } from "../../app/cuenta/actions";
import type { AccountActionState } from "../../lib/account-action-types";
import { accountInputClass } from "./account-ui";
import { SubmitButton } from "./submit-button";

const initialState: AccountActionState = { status: "idle" };

export function CancelBookingDialog({ bookingId }: { bookingId: string }) {
  const t = useTranslations("account.bookings.cancelDialog");
  const locale = useLocale();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const [state, formAction] = useActionState(cancelCustomerBookingAction, initialState);

  return (
    <>
      <button
        type="button"
        onClick={() => dialogRef.current?.showModal()}
        className="inline-flex min-h-12 items-center justify-center rounded-full border border-red-500/50 px-5 text-sm font-semibold text-red-200 transition-colors hover:border-red-400 hover:bg-red-500/10 focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-red-400"
      >
        {t("trigger")}
      </button>
      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        className="account-dialog w-[min(92vw,32rem)] rounded-2xl border border-white/15 bg-[#171717] p-0 text-[#f4efe6] shadow-2xl backdrop:bg-black/70"
      >
        <form action={formAction} className="flex flex-col gap-4 p-5 sm:p-6">
          <h2 id={titleId} className="barber-display text-4xl leading-none text-[#f8f3ea]">
            {t("title")}
          </h2>
          <p className="text-sm leading-relaxed text-[#e7e1d6]/75">
            {t("description")}
          </p>
          <input type="hidden" name="bookingId" value={bookingId} />
          <label className="flex flex-col gap-1.5 text-sm font-medium text-[#e7e1d6]">
            <span>{t("reasonLabel")}</span>
            <textarea
              name="reason"
              rows={3}
              maxLength={1000}
              className={accountInputClass}
              placeholder={t("reasonPlaceholder")}
            />
          </label>
          {state.status === "error" && state.message ? (
            <p role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-3 py-2 text-sm text-red-200">
              {translateDomainMessage(locale, state.message)}
            </p>
          ) : null}
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              autoFocus
              onClick={() => dialogRef.current?.close()}
              className="inline-flex min-h-12 items-center justify-center rounded-full border border-white/15 px-5 text-sm font-semibold text-[#f4efe6] transition-colors hover:border-[#f59e0b] hover:text-[#f59e0b] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f59e0b]"
            >
              {t("back")}
            </button>
            <SubmitButton pendingText={t("pending")}>{t("confirm")}</SubmitButton>
          </div>
        </form>
      </dialog>
    </>
  );
}
