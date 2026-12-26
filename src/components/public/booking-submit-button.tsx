"use client";

import { useTranslations } from "next-intl";
import { useFormStatus } from "react-dom";

/**
 * Submit button for the public booking form. Shows immediate feedback while
 * the Server Action creates the booking and sends the confirmation email.
 */
export function BookingSubmitButton() {
  const t = useTranslations("public.booking");
  const { pending } = useFormStatus();

  return (
    <button
      type="submit"
      disabled={pending}
      aria-disabled={pending}
      className="inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-[#f59e0b] px-5 text-sm font-extrabold uppercase tracking-wider text-[#0b0b0c] transition-colors hover:bg-[#fbbf24] disabled:cursor-wait disabled:opacity-75 sm:w-auto"
    >
      {pending ? (
        <>
          <svg
            className="size-4 animate-spin"
            viewBox="0 0 24 24"
            fill="none"
            aria-hidden="true"
          >
            <circle
              cx="12"
              cy="12"
              r="9"
              stroke="currentColor"
              strokeWidth="3"
              className="opacity-25"
            />
            <path
              d="M21 12a9 9 0 0 0-9-9"
              stroke="currentColor"
              strokeWidth="3"
              strokeLinecap="round"
            />
          </svg>
          {t("confirmPending")}
        </>
      ) : (
        t("confirm")
      )}
    </button>
  );
}
