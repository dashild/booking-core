"use client";

import Link from "next/link";
import { useLocale, useTranslations } from "next-intl";
import { useEffect, useState } from "react";

import { DEMO_RESET_HOURS, nextDemoResetAt } from "../../domain/demo-schedule";

/**
 * Persistent demo notice shown on every page only when DEMO_MODE=true.
 * The next reset time follows the same 6h UTC schedule as the Netlify cron.
 */
export function DemoBanner() {
  const t = useTranslations("public.demoBanner");
  const locale = useLocale();
  const dateLocale = locale === "en" ? "en-US" : "es-ES";
  const [nextReset, setNextReset] = useState<{ label: string; iso: string } | null>(null);

  useEffect(() => {
    const update = () => {
      try {
        const target = nextDemoResetAt(new Date());
        setNextReset({
          label: new Intl.DateTimeFormat(dateLocale, {
            weekday: "short",
            day: "numeric",
            hour: "2-digit",
            minute: "2-digit",
            timeZone: "Europe/Madrid",
          }).format(target),
          iso: target.toISOString(),
        });
      } catch {
        setNextReset(null);
      }
    };
    update();
    const timer = window.setInterval(update, 60_000);
    return () => window.clearInterval(timer);
  }, [dateLocale]);

  return (
    <aside
      role="region"
      aria-label={t("ariaLabel")}
      data-slot="demo-banner"
      className="tpl-demo-banner fixed inset-x-0 bottom-0 z-[100] flex min-h-11 items-center justify-center border-t px-3 py-2 text-center text-[11px] leading-snug shadow-[0_-4px_18px_rgba(0,0,0,0.25)] backdrop-blur sm:text-xs"
    >
      <p className="max-w-5xl">
        <strong className="font-semibold text-[color:var(--tpl-primary)]">{t("title")}</strong>{" "}
        {t("facts", { hours: DEMO_RESET_HOURS })}
        {nextReset ? (
          <>
            {" "}
            {t.rich("nextReset", {
              date: nextReset.label,
              time: (chunks) => <time dateTime={nextReset.iso}>{chunks}</time>,
            })}
          </>
        ) : (
          <> {t("nextResetPending")}</>
        )}{" "}
        ·{" "}
        <Link
          href="/login"
          className="font-semibold text-[color:var(--tpl-primary)] underline underline-offset-2 hover:text-[color:var(--tpl-accent)]"
        >
          {t("enter")}
        </Link>
      </p>
    </aside>
  );
}
