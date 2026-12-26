"use client";

import { useTranslations } from "next-intl";
import { useFormStatus } from "react-dom";

import { accountButtonClass, accountSecondaryButtonClass } from "./account-ui";

export function SubmitButton({
  children,
  pendingText,
  variant = "primary",
}: {
  children: React.ReactNode;
  pendingText?: string;
  variant?: "primary" | "secondary";
}) {
  const t = useTranslations("common.actions");
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      aria-busy={pending}
      className={variant === "primary" ? accountButtonClass : accountSecondaryButtonClass}
    >
      {pending ? (pendingText ?? t("saving")) : children}
    </button>
  );
}
