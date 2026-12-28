import { useLocale, useTranslations } from "next-intl";

import type { BookingDisplayStatus } from "../../domain/booking-status-view";
import { translateDomainMessage } from "../../i18n/translate-domain-error";

export const accountInputClass =
  "min-h-12 w-full min-w-0 rounded-xl border border-[color:var(--tpl-control-border)] bg-[color:var(--tpl-field-bg)] px-3 py-2 text-base text-[color:var(--tpl-text)] transition-colors placeholder:text-[color:var(--tpl-muted)] focus-visible:border-[color:var(--tpl-primary)] focus-visible:ring-2 focus-visible:ring-[color:var(--tpl-primary)]/40 aria-[invalid=true]:border-[color:var(--tpl-danger-border)]";

export const accountLabelClass = "flex flex-col gap-1.5 text-sm font-medium text-[color:var(--tpl-muted)]";

export const accountButtonClass =
  "inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-[color:var(--tpl-primary)] px-5 text-sm font-extrabold uppercase tracking-wider text-[color:var(--tpl-on-primary)] transition-colors hover:bg-[color:var(--tpl-accent)] hover:text-[color:var(--tpl-on-accent)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[color:var(--tpl-primary)] disabled:cursor-not-allowed disabled:opacity-60";

export const accountSecondaryButtonClass =
  "inline-flex min-h-12 items-center justify-center gap-2 rounded-full border border-[color:var(--tpl-control-border)] px-5 text-sm font-semibold text-[color:var(--tpl-text)] transition-colors hover:border-[color:var(--tpl-primary)] hover:text-[color:var(--tpl-primary)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[color:var(--tpl-primary)] disabled:opacity-60";

export const accountCardClass =
  "rounded-2xl border border-[color:var(--tpl-border)] bg-[color:var(--tpl-surface)] p-5 sm:p-6";

export function AccountNotice({
  tone = "success",
  children,
}: {
  tone?: "success" | "error" | "info";
  children: React.ReactNode;
}) {
  const locale = useLocale();
  const content =
    typeof children === "string" ? translateDomainMessage(locale, children) : children;
  const classes =
    tone === "error"
      ? "border-[color:var(--tpl-danger-border)] bg-[color:var(--tpl-danger-bg)] text-[color:var(--tpl-danger)]"
      : tone === "success"
        ? "border-[color:var(--tpl-primary-border)] bg-[color:var(--tpl-primary-soft)] text-[color:var(--tpl-text)]"
        : "border-[color:var(--tpl-border-strong)] bg-[color:var(--tpl-field-bg)] text-[color:var(--tpl-muted)]";
  return (
    <p
      role={tone === "error" ? "alert" : "status"}
      className={`rounded-xl border px-4 py-3 text-sm leading-relaxed ${classes}`}
    >
      {content}
    </p>
  );
}

const statusTones: Record<BookingDisplayStatus, string> = {
  pending: "border-[color:var(--tpl-warning-border)] bg-[color:var(--tpl-warning-bg)] text-[color:var(--tpl-warning)]",
  confirmed: "border-[color:var(--tpl-primary-border)] bg-[color:var(--tpl-primary-soft)] text-[color:var(--tpl-accent)]",
  in_progress: "border-[color:var(--tpl-info-border)] bg-[color:var(--tpl-info-bg)] text-[color:var(--tpl-info)]",
  completed: "border-[color:var(--tpl-success-border)] bg-[color:var(--tpl-success-bg)] text-[color:var(--tpl-success)]",
  cancelled: "border-[color:var(--tpl-danger-border)] bg-[color:var(--tpl-danger-bg)] text-[color:var(--tpl-danger)]",
  no_show: "border-[color:var(--tpl-danger-border)] bg-[color:var(--tpl-danger-bg)] text-[color:var(--tpl-danger)]",
  interrupted: "border-[color:var(--tpl-warning-border)] bg-[color:var(--tpl-warning-bg)] text-[color:var(--tpl-warning)]",
  expired: "border-[color:var(--tpl-border-strong)] bg-[color:var(--tpl-card)] text-[color:var(--tpl-muted)]",
};

export function BookingStatusPill({ status }: { status: BookingDisplayStatus }) {
  const t = useTranslations("common.bookingStatus");
  return (
    <span
      className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold ${statusTones[status]}`}
    >
      {t(status)}
    </span>
  );
}
