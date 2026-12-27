import type { CSSProperties } from "react";

import type { TemplateDefinition, TemplateTheme } from "../templates/types";

export type TemplateCssVariable =
  | "--tpl-primary"
  | "--tpl-accent"
  | "--tpl-background"
  | "--tpl-surface"
  | "--tpl-text"
  | "--tpl-muted"
  | "--tpl-font"
  | "--tpl-on-primary"
  | "--tpl-on-accent"
  | "--tpl-danger"
  | "--tpl-success"
  | "--tpl-warning"
  | "--tpl-info";

export type TemplateThemeStyle = CSSProperties &
  Record<TemplateCssVariable, string>;

function parseHexColor(hex: string): [number, number, number] | null {
  const match = /^#([0-9a-fA-F]{6})$/.exec(hex.trim());
  if (!match) return null;
  const int = Number.parseInt(match[1], 16);
  return [(int >> 16) & 255, (int >> 8) & 255, int & 255];
}

function channelLuminance(channel: number): number {
  const value = channel / 255;
  return value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
}

export function relativeLuminance(hex: string): number {
  const rgb = parseHexColor(hex);
  if (!rgb) return 0;
  const [r, g, b] = rgb.map(channelLuminance);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(first: string, second: string): number {
  const a = relativeLuminance(first);
  const b = relativeLuminance(second);
  const lighter = Math.max(a, b);
  const darker = Math.min(a, b);
  return (lighter + 0.05) / (darker + 0.05);
}

/** Elige texto oscuro o blanco según el mayor contraste WCAG sobre `background`. */
export function readableOnColor(background: string): "#0b0b0c" | "#ffffff" {
  const dark = "#0b0b0c";
  const light = "#ffffff";
  return contrastRatio(background, dark) >= contrastRatio(background, light)
    ? dark
    : light;
}

export function isDarkColor(hex: string): boolean {
  return relativeLuminance(hex) < 0.4;
}

/**
 * Variables CSS `--tpl-*` para aplicar los tokens permitidos del manifest.
 * El contraste de texto sobre primary/accent se deriva del propio color.
 * Los estados (`danger`, `success`, `warning`, `info`) se declaran en cada
 * plantilla; `globals.css` deriva sus variantes `-bg` y `-border` y valida
 * el contraste AA en ambos temas con `tests/unit/accessibility-tokens.test.ts`.
 */
export function templateThemeStyle(
  template: Pick<TemplateDefinition, "theme"> | Pick<TemplateDefinition, "theme">["theme"],
): TemplateThemeStyle {
  const theme: TemplateTheme = "theme" in template ? template.theme : template;
  return {
    "--tpl-primary": theme.primary,
    "--tpl-accent": theme.accent,
    "--tpl-background": theme.background,
    "--tpl-surface": theme.surface,
    "--tpl-text": theme.text,
    "--tpl-muted": theme.muted,
    "--tpl-font": theme.font,
    "--tpl-on-primary": readableOnColor(theme.primary),
    "--tpl-on-accent": readableOnColor(theme.accent),
    "--tpl-danger": theme.danger,
    "--tpl-success": theme.success,
    "--tpl-warning": theme.warning,
    "--tpl-info": theme.info,
  };
}
