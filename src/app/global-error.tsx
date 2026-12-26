"use client";

import Link from "next/link";
import { NextIntlClientProvider, useTranslations } from "next-intl";
import { useSyncExternalStore } from "react";

import enMessages from "../messages/en.json";
import esMessages from "../messages/es.json";

function GlobalErrorContent({
  digest,
  reset,
}: {
  digest?: string;
  reset: () => void;
}) {
  const t = useTranslations("errors.pages");
  return (
    <main className="flex w-full max-w-lg flex-col gap-4 rounded-2xl border border-white/10 bg-[#171717] p-6">
      <p className="text-xs font-bold uppercase tracking-[0.28em] text-[#f59e0b]">
        {t("errorEyebrow")}
      </p>
      <h1 className="barber-display text-5xl leading-none text-[#f8f3ea]">
        {t("errorTitle")}
      </h1>
      <p className="text-sm leading-relaxed text-[#e7e1d6]/70">
        {t("errorBody")}
      </p>
      {digest ? (
        <p className="text-xs text-[#e7e1d6]/45">
          {t("reference", { digest })}
        </p>
      ) : null}
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          onClick={reset}
          className="inline-flex min-h-12 items-center rounded-full bg-[#f59e0b] px-5 text-sm font-extrabold uppercase tracking-wider text-[#0b0b0c]"
        >
          {t("retry")}
        </button>
        <Link
          href="/"
          className="inline-flex min-h-12 items-center rounded-full border border-white/15 px-5 text-sm font-semibold text-[#f4efe6]"
        >
          {t("backHome")}
        </Link>
      </div>
    </main>
  );
}

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  const locale = useSyncExternalStore<"es" | "en">(
    () => () => {},
    () => {
      const language = (
        document.documentElement.lang ||
        navigator.language ||
        "es"
      ).toLowerCase();
      return language.startsWith("en") ? "en" : "es";
    },
    () => "es",
  );

  return (
    <html lang={locale}>
      <body className="barber-page flex min-h-svh items-center justify-center bg-[#0b0b0c] p-6 text-[#f4efe6]">
        <NextIntlClientProvider
          locale={locale}
          messages={locale === "en" ? enMessages : esMessages}
        >
          <GlobalErrorContent digest={error.digest} reset={reset} />
        </NextIntlClientProvider>
      </body>
    </html>
  );
}
