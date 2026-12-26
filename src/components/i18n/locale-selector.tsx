"use client";

import { useActionState, useId } from "react";
import { useLocale, useTranslations } from "next-intl";

import { setLocaleAction } from "../../app/cuenta/idioma-actions";
import { localeLabels, locales } from "../../i18n/config";
import type { LocaleActionState } from "../../lib/i18n-action-types";

const initialState: LocaleActionState = { status: "idle" };

/**
 * Selector de idioma de interfaz (ES/EN). Envía el formulario a una server
 * action que persiste la preferencia del usuario y actualiza la cookie
 * `NEXT_LOCALE`, sin alterar timezone, moneda ni formato regional del negocio.
 */
export function LocaleSelector({ className = "" }: { className?: string }) {
  const t = useTranslations("common.language");
  const activeLocale = useLocale();
  const selectId = useId();
  const [state, formAction, pending] = useActionState(setLocaleAction, initialState);

  return (
    <form
      action={formAction}
      className={`flex flex-wrap items-center gap-2 text-xs text-[#e7e1d6]/70 ${className}`.trim()}
    >
      <label htmlFor={selectId} className="font-medium text-[#e7e1d6]/80">
        {t("label")}
      </label>
      <select
        id={selectId}
        name="locale"
        defaultValue={activeLocale}
        aria-label={t("selectLabel")}
        className="min-h-11 rounded-full border border-white/15 bg-[#171717] px-3 text-sm text-[#f4efe6] outline-none transition-colors hover:border-[#f59e0b] focus-visible:border-[#f59e0b] focus-visible:ring-2 focus-visible:ring-[#f59e0b]/40"
      >
        {locales.map((locale) => (
          <option key={locale} value={locale}>
            {localeLabels[locale]}
          </option>
        ))}
      </select>
      <button
        type="submit"
        disabled={pending}
        className="inline-flex min-h-11 items-center rounded-full border border-white/15 px-3.5 text-sm font-semibold text-[#f4efe6] transition-colors hover:border-[#f59e0b] hover:text-[#f59e0b] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#f59e0b] disabled:cursor-not-allowed disabled:opacity-60"
      >
        {pending ? t("saving") : t("save")}
      </button>
      {state.status === "error" ? (
        <span role="alert" className="w-full text-xs text-red-300 sm:w-auto">
          {t("error")}
        </span>
      ) : state.status === "success" ? (
        <span role="status" className="sr-only">
          {t("updated")}
        </span>
      ) : null}
    </form>
  );
}
