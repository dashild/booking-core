import { normalizeUrl, type PanelColor } from "@dashild/core";

export type PanelThemeMode = "system" | "light" | "dark";

export const PANEL_MODE_OPTIONS = [
  { value: "system", label: "Sistema", description: "Sigue el tema del dispositivo" },
  { value: "light", label: "Claro", description: "Interfaz clara siempre" },
  { value: "dark", label: "Oscuro", description: "Interfaz oscura siempre" },
] as const satisfies ReadonlyArray<{
  value: PanelThemeMode;
  label: string;
  description: string;
}>;

export const PANEL_THEME_OPTIONS = [
  { value: "indigo", label: "Índigo", light: "#4f46e5", dark: "#818cf8" },
  { value: "amber", label: "Ámbar", light: "#d97706", dark: "#fbbf24" },
  { value: "blue", label: "Azul", light: "#2563eb", dark: "#60a5fa" },
  { value: "emerald", label: "Esmeralda", light: "#059669", dark: "#34d399" },
  { value: "sky", label: "Cielo", light: "#0284c7", dark: "#38bdf8" },
  { value: "violet", label: "Violeta", light: "#7c3aed", dark: "#a78bfa" },
  { value: "rose", label: "Rosa", light: "#e11d48", dark: "#fb7185" },
  { value: "orange", label: "Naranja", light: "#ea580c", dark: "#fb923c" },
  { value: "teal", label: "Verde azulado", light: "#0d9488", dark: "#2dd4bf" },
  { value: "red", label: "Rojo", light: "#dc2626", dark: "#f87171" },
  { value: "green", label: "Verde", light: "#16a34a", dark: "#4ade80" },
  { value: "fuchsia", label: "Fucsia", light: "#c026d3", dark: "#e879f9" },
] as const satisfies ReadonlyArray<{
  value: PanelColor;
  label: string;
  light: string;
  dark: string;
}>;

export const PANEL_FONT_OPTIONS = [
  {
    id: "default",
    label: "Sistema (por defecto)",
    family: null,
  },
  {
    id: "inter",
    label: "Inter",
    family: '"Inter", ui-sans-serif, system-ui, sans-serif',
  },
  {
    id: "roboto",
    label: "Roboto",
    family: '"Roboto", ui-sans-serif, system-ui, sans-serif',
  },
  {
    id: "open-sans",
    label: "Open Sans",
    family: '"Open Sans", ui-sans-serif, system-ui, sans-serif',
  },
  {
    id: "lato",
    label: "Lato",
    family: '"Lato", ui-sans-serif, system-ui, sans-serif',
  },
  {
    id: "montserrat",
    label: "Montserrat",
    family: '"Montserrat", ui-sans-serif, system-ui, sans-serif',
  },
  {
    id: "poppins",
    label: "Poppins",
    family: '"Poppins", ui-sans-serif, system-ui, sans-serif',
  },
  {
    id: "raleway",
    label: "Raleway",
    family: '"Raleway", ui-sans-serif, system-ui, sans-serif',
  },
  {
    id: "nunito",
    label: "Nunito",
    family: '"Nunito", ui-sans-serif, system-ui, sans-serif',
  },
  {
    id: "oswald",
    label: "Oswald",
    family: '"Oswald", ui-sans-serif, system-ui, sans-serif',
  },
  {
    id: "playfair-display",
    label: "Playfair Display",
    family: '"Playfair Display", Georgia, serif',
  },
] as const;

export type PanelFontOption = (typeof PANEL_FONT_OPTIONS)[number];
export type PanelFontId = PanelFontOption["id"];

export interface PanelAppearance {
  mode: PanelThemeMode;
  primary: PanelColor;
  font: PanelFontId;
  logoUrl: string | null;
}

export const DEFAULT_PANEL_APPEARANCE: PanelAppearance = {
  mode: "system",
  primary: "indigo",
  font: "default",
  logoUrl: null,
};

export function isPanelThemeMode(value: unknown): value is PanelThemeMode {
  return PANEL_MODE_OPTIONS.some((option) => option.value === value);
}

export function isPanelPrimary(value: unknown): value is PanelColor {
  return PANEL_THEME_OPTIONS.some((option) => option.value === value);
}

export function isPanelFontId(value: unknown): value is PanelFontId {
  return PANEL_FONT_OPTIONS.some((option) => option.id === value);
}

export function isPanelLogoUrl(value: string): boolean {
  const result = normalizeUrl(value, { allowRelative: true }, "es");
  return result.ok && Boolean(result.value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Reads the `appearance.panel` block stored in BusinessSettings.appearance. */
export function readPanelAppearance(value: unknown): PanelAppearance {
  const root = isRecord(value) ? value : {};
  const panel = isRecord(root.panel) ? root.panel : {};
  return {
    mode: isPanelThemeMode(panel.mode) ? panel.mode : DEFAULT_PANEL_APPEARANCE.mode,
    primary: isPanelPrimary(panel.primary)
      ? panel.primary
      : DEFAULT_PANEL_APPEARANCE.primary,
    font: isPanelFontId(panel.font) ? panel.font : DEFAULT_PANEL_APPEARANCE.font,
    logoUrl:
      typeof panel.logoUrl === "string" && isPanelLogoUrl(panel.logoUrl)
        ? panel.logoUrl
        : null,
  };
}

/** Preserves other appearance keys while replacing the panel block. */
export function mergePanelAppearance(
  current: unknown,
  panel: PanelAppearance,
): Record<string, unknown> {
  const root = isRecord(current) ? { ...current } : {};
  return { ...root, panel };
}

export function getPanelFontOption(id: PanelFontId): PanelFontOption {
  return (
    PANEL_FONT_OPTIONS.find((option) => option.id === id) ??
    PANEL_FONT_OPTIONS[0]
  );
}
