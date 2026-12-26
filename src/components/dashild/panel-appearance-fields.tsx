"use client";

import { useTranslations } from "next-intl";
import type { FieldRendererProps } from "@dashild/admin";

import {
  PANEL_FONT_OPTIONS,
  PANEL_MODE_OPTIONS,
  PANEL_THEME_OPTIONS,
  isPanelFontId,
  isPanelPrimary,
  isPanelThemeMode,
} from "../../domain/panel-appearance";

const cardBase =
  "flex cursor-pointer items-start gap-3 rounded-lg border p-3 transition-colors focus-within:ring-2 focus-within:ring-ring";
const cardActive = "border-primary bg-primary/5 ring-2 ring-primary/25";
const cardIdle = "border-input hover:bg-muted/50";

const COLOR_KEYS = {
  indigo: "colors.indigo",
  amber: "colors.amber",
  blue: "colors.blue",
  emerald: "colors.emerald",
  sky: "colors.sky",
  violet: "colors.violet",
  rose: "colors.rose",
  orange: "colors.orange",
  teal: "colors.teal",
  red: "colors.red",
  green: "colors.green",
  fuchsia: "colors.fuchsia",
} as const;

export function PanelThemeModeField({
  value,
  onChange,
  name,
}: FieldRendererProps) {
  const t = useTranslations("panel.appearance");
  const current = isPanelThemeMode(value) ? value : "system";
  return (
    <div
      role="radiogroup"
      aria-label={t("modeLabel")}
      className="grid gap-3 sm:grid-cols-3"
    >
      {PANEL_MODE_OPTIONS.map((option) => {
        const checked = current === option.value;
        const label =
          option.value === "system"
            ? t("modes.system")
            : option.value === "light"
              ? t("modes.light")
              : t("modes.dark");
        const description =
          option.value === "system"
            ? t("modeDescriptions.system")
            : option.value === "light"
              ? t("modeDescriptions.light")
              : t("modeDescriptions.dark");
        return (
          <label
            key={option.value}
            className={`${cardBase} ${checked ? cardActive : cardIdle}`}
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={checked}
              onChange={() => onChange(option.value)}
              aria-label={label}
              className="mt-0.5 size-4 shrink-0 accent-primary"
            />
            <span className="flex min-w-0 flex-col gap-0.5">
              <span className="text-sm font-medium">{label}</span>
              <span className="text-xs text-muted-foreground">
                {description}
              </span>
            </span>
          </label>
        );
      })}
    </div>
  );
}

export function PanelThemePrimaryField({
  value,
  onChange,
  name,
}: FieldRendererProps) {
  const t = useTranslations("panel.appearance");
  const current = isPanelPrimary(value) ? value : "indigo";
  return (
    <div
      role="radiogroup"
      aria-label={t("primaryLabel")}
      className="grid gap-2 sm:grid-cols-3 lg:grid-cols-4"
    >
      {PANEL_THEME_OPTIONS.map((option) => {
        const checked = current === option.value;
        const label = t(COLOR_KEYS[option.value]);
        return (
          <label
            key={option.value}
            className={`${cardBase} items-center p-2.5 ${checked ? cardActive : cardIdle}`}
          >
            <input
              type="radio"
              name={name}
              value={option.value}
              checked={checked}
              onChange={() => onChange(option.value)}
              aria-label={label}
              className="size-4 shrink-0 accent-primary"
            />
            <span
              aria-hidden="true"
              className="size-6 shrink-0 rounded-full border border-border shadow-inner"
              style={{
                background: `linear-gradient(135deg, ${option.light} 50%, ${option.dark} 50%)`,
              }}
            />
            <span className="min-w-0 truncate text-sm font-medium">
              {label}
            </span>
          </label>
        );
      })}
    </div>
  );
}

export function PanelFontField({ value, onChange, name }: FieldRendererProps) {
  const t = useTranslations("panel.appearance");
  const current = isPanelFontId(value) ? value : "default";
  return (
    <div
      role="radiogroup"
      aria-label={t("fontLabel")}
      className="grid gap-2 sm:grid-cols-2"
    >
      {PANEL_FONT_OPTIONS.map((option) => {
        const checked = current === option.id;
        const label = option.id === "default" ? t("fontDefault") : option.label;
        return (
          <label
            key={option.id}
            className={`${cardBase} items-center p-3 ${checked ? cardActive : cardIdle}`}
          >
            <input
              type="radio"
              name={name}
              value={option.id}
              checked={checked}
              onChange={() => onChange(option.id)}
              aria-label={label}
              className="size-4 shrink-0 accent-primary"
            />
            <span
              className="flex min-w-0 flex-col gap-0.5"
              style={option.family ? { fontFamily: option.family } : undefined}
            >
              <span className="truncate text-sm font-medium">
                {label}
              </span>
              <span className="truncate text-xs text-muted-foreground">
                {t("fontSample")}
              </span>
            </span>
          </label>
        );
      })}
    </div>
  );
}
