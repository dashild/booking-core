"use client";

import { useTranslations } from "next-intl";
import { useActionState } from "react";

import { rescheduleCustomerBookingAction } from "../../app/cuenta/actions";
import type { AccountActionState } from "../../lib/account-action-types";
import { AccountNotice } from "./account-ui";
import { SubmitButton } from "./submit-button";

const initialState: AccountActionState = { status: "idle" };

export function RescheduleBookingForm({
  bookingId,
  date,
  slots,
}: {
  bookingId: string;
  date: string;
  slots: Array<{ value: string; label: string }>;
}) {
  const t = useTranslations("account.bookings.reschedule");
  const [state, formAction] = useActionState(rescheduleCustomerBookingAction, initialState);

  if (slots.length === 0) {
    return (
      <p className="rounded-xl border border-dashed border-[color:var(--tpl-control-border)] p-4 text-sm text-[color:var(--tpl-muted)]">
        {t("empty")}
      </p>
    );
  }

  return (
    <form action={formAction} aria-labelledby="reschedule-submit-heading" className="flex flex-col gap-4">
      <input type="hidden" name="bookingId" value={bookingId} />
      <input type="hidden" name="date" value={date} />
      <fieldset className="flex flex-col gap-2">
        <legend id="reschedule-submit-heading" className="mb-2 text-sm font-medium text-[color:var(--tpl-muted)]">
          {t("legend")}
        </legend>
        <div className="grid max-h-72 grid-cols-2 gap-2 overflow-y-auto pr-1 sm:grid-cols-4">
          {slots.map((slot) => (
            <label
              key={slot.value}
              className="flex min-h-12 cursor-pointer items-center justify-center rounded-xl border border-[color:var(--tpl-control-border)] px-2 text-sm font-medium text-[color:var(--tpl-text)] transition-colors hover:border-[color:var(--tpl-primary-border)] has-[:checked]:border-[color:var(--tpl-primary)] has-[:checked]:bg-[color:var(--tpl-primary-soft)] has-[:checked]:text-[color:var(--tpl-text)] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[color:var(--tpl-primary)]"
            >
              <input type="radio" name="slot" value={slot.value} required className="sr-only" />
              {slot.label}
            </label>
          ))}
        </div>
      </fieldset>
      {state.status === "error" && state.message ? (
        <AccountNotice tone="error">{state.message}</AccountNotice>
      ) : null}
      <div>
        <SubmitButton pendingText={t("pending")}>{t("confirm")}</SubmitButton>
      </div>
    </form>
  );
}
