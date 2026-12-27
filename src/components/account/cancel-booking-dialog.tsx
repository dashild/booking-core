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
        className="inline-flex min-h-12 items-center justify-center rounded-full border border-[color:var(--tpl-danger-border)] px-5 text-sm font-semibold text-[color:var(--tpl-danger)] transition-colors hover:border-[color:var(--tpl-danger-border)] hover:bg-[color:var(--tpl-danger-bg)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[color:var(--tpl-danger)]"
      >
        {t("trigger")}
      </button>
      <dialog
        ref={dialogRef}
        aria-labelledby={titleId}
        className="account-dialog w-[min(92vw,32rem)] rounded-2xl border border-[color:var(--tpl-control-border)] bg-[color:var(--tpl-surface)] p-0 text-[color:var(--tpl-text)] shadow-2xl backdrop:bg-black/70"
      >
        <form action={formAction} className="flex flex-col gap-4 p-5 sm:p-6">
          <h2 id={titleId} className="tpl-display text-4xl leading-none text-[color:var(--tpl-text)]">
            {t("title")}
          </h2>
          <p className="text-sm leading-relaxed text-[color:var(--tpl-muted)]">
            {t("description")}
          </p>
          <input type="hidden" name="bookingId" value={bookingId} />
          <label className="flex flex-col gap-1.5 text-sm font-medium text-[color:var(--tpl-muted)]">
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
            <p role="alert" className="rounded-xl border border-[color:var(--tpl-danger-border)] bg-[color:var(--tpl-danger-bg)] px-3 py-2 text-sm text-[color:var(--tpl-danger)]">
              {translateDomainMessage(locale, state.message)}
            </p>
          ) : null}
          <div className="flex flex-wrap justify-end gap-2">
            <button
              type="button"
              autoFocus
              onClick={() => dialogRef.current?.close()}
              className="inline-flex min-h-12 items-center justify-center rounded-full border border-[color:var(--tpl-control-border)] px-5 text-sm font-semibold text-[color:var(--tpl-text)] transition-colors hover:border-[color:var(--tpl-primary)] hover:text-[color:var(--tpl-primary)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[color:var(--tpl-primary)]"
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
