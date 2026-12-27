"use client";

import Link from "next/link";
import { useTranslations } from "next-intl";
import { useEffect } from "react";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const t = useTranslations("errors.pages");
  useEffect(() => {
    console.error("Error de página:", error.message);
  }, [error]);

  return (
    <div className="tpl-page flex min-h-svh items-center justify-center bg-[color:var(--tpl-background)] p-6 text-[color:var(--tpl-text)]">
      <main className="flex w-full max-w-lg flex-col gap-4 rounded-2xl border border-[color:var(--tpl-border)] bg-[color:var(--tpl-surface)] p-6">
        <p className="text-xs font-bold uppercase tracking-[0.28em] text-[color:var(--tpl-primary)]">
          {t("errorEyebrow")}
        </p>
        <h1 className="tpl-display text-5xl leading-none text-[color:var(--tpl-text)]">
          {t("errorTitle")}
        </h1>
        <p className="text-sm leading-relaxed text-[color:var(--tpl-muted)]">
          {t("errorBody")}
        </p>
        {error.digest ? (
          <p className="text-xs text-[color:var(--tpl-muted)]">
            {t("reference", { digest: error.digest })}
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={reset}
            className="inline-flex min-h-12 items-center rounded-full bg-[color:var(--tpl-primary)] px-5 text-sm font-extrabold uppercase tracking-wider text-[color:var(--tpl-on-primary)]"
          >
            {t("retry")}
          </button>
          <Link
            href="/"
            className="inline-flex min-h-12 items-center rounded-full border border-[color:var(--tpl-control-border)] px-5 text-sm font-semibold text-[color:var(--tpl-text)]"
          >
            {t("backHome")}
          </Link>
        </div>
      </main>
    </div>
  );
}
