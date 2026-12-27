"use client";

import { useTranslations } from "next-intl";
import { useId, useState } from "react";

import { accountInputClass, accountLabelClass } from "./account-ui";

interface PasswordFieldProps {
  name: string;
  label: string;
  autoComplete: "current-password" | "new-password";
  required?: boolean;
  minLength?: number;
  maxLength?: number;
  description?: string;
  error?: string | null;
}

export function PasswordField({
  name,
  label,
  autoComplete,
  required = true,
  minLength,
  maxLength = 128,
  description,
  error,
}: PasswordFieldProps) {
  const t = useTranslations("auth.password");
  const id = useId();
  const descriptionId = `${id}-description`;
  const errorId = `${id}-error`;
  const [visible, setVisible] = useState(false);
  const describedBy =
    [description ? descriptionId : null, error ? errorId : null]
      .filter(Boolean)
      .join(" ") || undefined;

  return (
    <div className={accountLabelClass}>
      <label htmlFor={id} className="text-sm font-medium text-[color:var(--tpl-muted)]">
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          name={name}
          type={visible ? "text" : "password"}
          autoComplete={autoComplete}
          minLength={minLength}
          maxLength={maxLength}
          required={required}
          aria-invalid={error ? "true" : undefined}
          aria-describedby={describedBy}
          className={`${accountInputClass} pr-20`}
        />
        <button
          type="button"
          aria-pressed={visible}
          onClick={() => setVisible((value) => !value)}
          className="absolute inset-y-0 right-1 my-auto inline-flex h-10 min-w-16 items-center justify-center rounded-lg px-2 text-xs font-semibold text-[color:var(--tpl-muted)] transition-colors hover:text-[color:var(--tpl-primary)] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[color:var(--tpl-primary)]"
        >
          {visible ? t("hide") : t("show")}
        </button>
      </div>
      {description ? (
        <p id={descriptionId} className="text-xs font-normal text-[color:var(--tpl-muted)]">
          {description}
        </p>
      ) : null}
      {error ? (
        <p id={errorId} className="text-xs font-normal text-[color:var(--tpl-danger)]">
          {error}
        </p>
      ) : null}
    </div>
  );
}
