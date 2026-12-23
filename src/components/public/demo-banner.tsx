"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

import { DEMO_RESET_HOURS, nextDemoResetAt } from "../../domain/demo-schedule";

/**
 * Persistent demo notice shown on every page only when DEMO_MODE=true.
 * The next reset time follows the same 6h UTC schedule as the Netlify cron.
 */
export function DemoBanner() {
  const [nextReset, setNextReset] = useState<string | null>(null);

  useEffect(() => {
    const update = () => {
      try {
        setNextReset(
          new Intl.DateTimeFormat("es-ES", {
            weekday: "short",
            day: "numeric",
            hour: "2-digit",
            minute: "2-digit",
            timeZone: "Europe/Madrid",
          }).format(nextDemoResetAt(new Date())),
        );
      } catch {
        setNextReset(null);
      }
    };
    update();
    const timer = window.setInterval(update, 60_000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <aside
      role="region"
      aria-label="Aviso de demo pública"
      data-slot="demo-banner"
      className="fixed inset-x-0 bottom-0 z-[100] flex min-h-11 items-center justify-center border-t border-amber-400/40 bg-[#111111]/95 px-3 py-2 text-center text-[11px] leading-snug text-[#f8f3ea] shadow-[0_-4px_18px_rgba(0,0,0,0.4)] backdrop-blur sm:text-xs"
    >
      <p className="max-w-5xl">
        <strong className="font-semibold text-amber-300">Demo pública</strong>{" "}
        · Datos ficticios · Reinicio automático cada {DEMO_RESET_HOURS} h
        {nextReset ? (
          <>
            {" "}
            · Próximo reinicio: <time dateTime={nextDemoResetAt().toISOString()}>{nextReset}</time>{" "}
            (hora de Madrid)
          </>
        ) : (
          " · Próximo reinicio: cada pocas horas"
        )}{" "}
        ·{" "}
        <Link
          href="/login"
          className="font-semibold text-amber-300 underline underline-offset-2 hover:text-amber-200"
        >
          Entrar en la demo
        </Link>
      </p>
    </aside>
  );
}
