export type LocalizedTextInput = { es: string; en?: string };

export type FieldOptionInput = {
  value: string;
  label: LocalizedTextInput;
};

export type FieldOptionDisplay = {
  value: string;
  labelEs: string;
  labelEn: string;
};

export function readLocalizedText(value: unknown): { es: string; en: string } {
  if (typeof value === "string") return { es: value, en: "" };
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return { es: "", en: "" };
  }
  const record = value as Record<string, unknown>;
  const read = (key: string) =>
    typeof record[key] === "string" ? (record[key] as string) : "";
  return { es: read("es"), en: read("en") };
}

export function readFieldOptions(value: unknown): FieldOptionDisplay[] {
  if (!Array.isArray(value)) return [];
  const options: FieldOptionDisplay[] = [];
  for (const entry of value) {
    if (typeof entry === "string") {
      options.push({ value: entry, labelEs: entry, labelEn: "" });
      continue;
    }
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) continue;
    const record = entry as Record<string, unknown>;
    const optionValue =
      typeof record.value === "string" ? record.value : "";
    if (!optionValue) continue;
    const label = readLocalizedText(record.label ?? optionValue);
    options.push({
      value: optionValue,
      labelEs: label.es || optionValue,
      labelEn: label.en,
    });
  }
  return options;
}

export function isEnglishLocale(locale: string | null | undefined): boolean {
  return (
    typeof locale === "string" &&
    locale.trim().toLowerCase().startsWith("en")
  );
}

/**
 * Etiqueta visible de una opción según el idioma del usuario:
 * `labelEn` si el locale es inglés y no está vacío; si no `labelEs`; si no
 * el `value` crudo. Así un usuario en inglés no recibe siempre el fallback ES.
 */
export function resolveFieldOptionLabel(
  value: string,
  options: readonly FieldOptionDisplay[],
  locale?: string | null,
): string {
  const option = options.find((entry) => entry.value === value);
  if (!option) return value;
  if (isEnglishLocale(locale) && option.labelEn.trim()) {
    return option.labelEn;
  }
  if (option.labelEs.trim()) return option.labelEs;
  return value;
}

export function formatFieldOptionsInput(value: unknown): string {
  return readFieldOptions(value)
    .map((option) => {
      if (option.labelEn) return `${option.value}|${option.labelEs}|${option.labelEn}`;
      if (option.labelEs && option.labelEs !== option.value) {
        return `${option.value}|${option.labelEs}`;
      }
      return option.value;
    })
    .join("\n");
}

/**
 * Formato simple de una opción por línea: `valor|Etiqueta ES|Label EN`.
 * También acepta `valor|Etiqueta ES` o solo `valor`.
 */
export function parseFieldOptionsInput(raw: string): FieldOptionInput[] {
  const lines = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  return lines.map((line) => {
    const parts = line.split("|").map((part) => part.trim());
    if (parts.length === 1) {
      return { value: parts[0], label: { es: parts[0] } };
    }
    const value = parts[0];
    const es = parts[1] || value;
    const en = parts.slice(2).join("|").trim();
    return {
      value,
      label: en ? { es, en } : { es },
    };
  });
}

/**
 * Convierte el valor de un input HTML al tipo esperado por
 * `validateCustomFieldValue`. Los vacíos se envían como `null`.
 */
export function parseFieldValueInput(
  type: string,
  raw: FormDataEntryValue | null,
): unknown {
  const text = typeof raw === "string" ? raw.trim() : "";
  if (text === "") return null;
  switch (type) {
    case "number":
      return Number(text);
    case "boolean":
      if (text === "true") return true;
      if (text === "false") return false;
      return text;
    default:
      return text;
  }
}
