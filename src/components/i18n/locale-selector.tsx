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
      className={`flex flex-wrap items-center gap-2 text-xs text-[color:var(--tpl-muted)] ${className}`.trim()}
    >
      <label htmlFor={selectId} className="font-medium text-[color:var(--tpl-muted)]">
        {t("label")}
      </label>
      <select
        id={selectId}
        name="locale"
        defaultValue={activeLocale}
        aria-label={t("selectLabel")}
        className="min-h-11 rounded-full border border-[color:var(--tpl-control-border)] bg-[color:var(--tpl-surface)] px-3 text-base text-[color:var(--tpl-text)] sm:text-sm transition-colors hover:border-[color:var(--tpl-primary)] focus-visible:border-[color:var(--tpl-primary)] focus-visible:ring-2 focus-visible:ring-[color:var(--tpl-primary)]/40"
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
        className="inline-flex min-h-11 items-center rounded-full border border-[color:var(--tpl-control-border)] px-3.5 text-sm font-semibold text-[color:var(--tpl-text)] transition-colors hover:border-[color:var(--tpl-primary)] hover:text-[color:var(--tpl-primary)] focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[color:var(--tpl-primary)] disabled:cursor-not-allowed disabled:opacity-60"
      >
        {pending ? t("saving") : t("save")}
      </button>
      {state.status === "error" ? (
        <span role="alert" className="w-full text-xs text-[color:var(--tpl-danger)] sm:w-auto">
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
