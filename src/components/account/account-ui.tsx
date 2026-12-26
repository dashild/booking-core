import type { BookingStatus } from "@prisma/client";
import { useLocale, useTranslations } from "next-intl";

import { translateDomainMessage } from "../../i18n/translate-domain-error";

export const accountInputClass =
  "min-h-12 w-full min-w-0 rounded-xl border border-white/15 bg-white/[0.04] px-3 py-2 text-base text-[#f4efe6] outline-none transition-colors placeholder:text-[#e7e1d6]/35 focus-visible:border-[#f59e0b] focus-visible:ring-2 focus-visible:ring-[#f59e0b]/40 aria-[invalid=true]:border-red-400";

export const accountLabelClass = "flex flex-col gap-1.5 text-sm font-medium text-[#e7e1d6]";

export const accountButtonClass =
  "inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-[#f59e0b] px-5 text-sm font-extrabold uppercase tracking-wider text-[#0b0b0c] transition-colors hover:bg-[#fbbf24] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f59e0b] disabled:cursor-not-allowed disabled:opacity-60";

export const accountSecondaryButtonClass =
  "inline-flex min-h-12 items-center justify-center gap-2 rounded-full border border-white/15 px-5 text-sm font-semibold text-[#f4efe6] transition-colors hover:border-[#f59e0b] hover:text-[#f59e0b] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f59e0b] disabled:opacity-60";

export const accountCardClass =
  "rounded-2xl border border-white/10 bg-[#171717] p-5 sm:p-6";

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
      ? "border-red-500/30 bg-red-500/10 text-red-200"
      : tone === "success"
        ? "border-[#f59e0b]/40 bg-[#f59e0b]/10 text-[#f8f3ea]"
        : "border-white/10 bg-white/[0.04] text-[#e7e1d6]/80";
  return (
    <p
      role={tone === "error" ? "alert" : "status"}
      className={`rounded-xl border px-4 py-3 text-sm leading-relaxed ${classes}`}
    >
      {content}
    </p>
  );
}

const statusTones: Record<BookingStatus, string> = {
  pending: "border-amber-400/40 bg-amber-400/10 text-amber-200",
  confirmed: "border-[#f59e0b]/50 bg-[#f59e0b]/10 text-[#fbbf24]",
  in_progress: "border-sky-400/40 bg-sky-400/10 text-sky-200",
  completed: "border-emerald-400/40 bg-emerald-400/10 text-emerald-200",
  cancelled: "border-red-500/40 bg-red-500/10 text-red-300",
  no_show: "border-red-500/40 bg-red-500/10 text-red-300",
  interrupted: "border-amber-400/40 bg-amber-400/10 text-amber-200",
  expired: "border-slate-400/30 bg-slate-400/10 text-slate-300",
};

export function BookingStatusPill({ status }: { status: BookingStatus }) {
  const t = useTranslations("common.bookingStatus");
  return (
    <span
      className={`inline-flex items-center rounded-full border px-3 py-1 text-xs font-semibold ${statusTones[status]}`}
    >
      {t(status)}
    </span>
  );
}
