import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  contrastRatio,
  templateThemeStyle,
} from "../../src/lib/template";
import { centroEsteticaTemplate } from "../../src/templates/centro-estetica";
import { norteBarberiaTemplate } from "../../src/templates/norte-barberia";
import type { TemplateDefinition } from "../../src/templates/types";

type Rgb = [number, number, number];
interface ResolvedColor {
  rgb: Rgb;
  alpha: number;
}

const templates: readonly TemplateDefinition[] = [
  norteBarberiaTemplate,
  centroEsteticaTemplate,
];

const globalsCss = readFileSync(
  path.join(process.cwd(), "src", "app", "globals.css"),
  "utf8",
);

function parseHex(hex: string): Rgb {
  const match = /^#([0-9a-fA-F]{6})$/.exec(hex.trim());
  assert.ok(match, `Color hex inválido: ${hex}`);
  const value = Number.parseInt(match[1], 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
}

function rgbToHex(rgb: Rgb): string {
  return `#${rgb
    .map((channel) => Math.round(Math.max(0, Math.min(255, channel))).toString(16).padStart(2, "0"))
    .join("")}`;
}

function composite(fg: Rgb, alpha: number, bg: Rgb): Rgb {
  return fg.map((channel, index) =>
    Math.round(channel * alpha + bg[index] * (1 - alpha)),
  ) as Rgb;
}

function rootDeclarations(css: string): Map<string, string> {
  const start = css.indexOf("\n:root {");
  assert.ok(start >= 0, "No se encontró :root en globals.css");
  const end = css.indexOf("\n}", start);
  assert.ok(end > start, "No se cerró :root en globals.css");
  const block = css
    .slice(start, end)
    .replace(/\/\*[\s\S]*?\*\//g, "");
  const map = new Map<string, string>();
  for (const match of block.matchAll(/--tpl-([a-z0-9-]+)\s*:\s*([^;]+);/g)) {
    map.set(match[1], match[2].trim());
  }
  return map;
}

const declarations = rootDeclarations(globalsCss);

function makeResolver(template: TemplateDefinition) {
  const style = templateThemeStyle(template);
  const base = new Map<string, string>();
  for (const [key, value] of Object.entries(style)) {
    if (key.startsWith("--tpl-")) base.set(key.slice("--tpl-".length), value);
  }
  const cache = new Map<string, ResolvedColor>();

  const varName = (part: string): string | null => {
    const match = /^var\(--tpl-([a-z0-9-]+)\)$/.exec(part.trim());
    return match ? match[1] : null;
  };

  const parsedPart = (part: string): { token: string | "transparent"; pct?: number } => {
    const trimmed = part.trim();
    const match = /^(transparent|var\(--tpl-[a-z0-9-]+\))(?:\s+([0-9.]+)%)?$/.exec(
      trimmed,
    );
    assert.ok(match, `Componente color-mix no reconocido: ${part}`);
    const token = match[1] === "transparent" ? "transparent" : varName(match[1]);
    assert.ok(token, `Variable no reconocida: ${match[1]}`);
    return {
      token,
      pct: match[2] === undefined ? undefined : Number.parseFloat(match[2]),
    };
  };

  const resolve = (name: string, seen = new Set<string>()): ResolvedColor => {
    const cached = cache.get(name);
    if (cached) return cached;
    assert.equal(seen.has(name), false, `Ciclo de variables --tpl-${name}`);
    seen.add(name);

    const baseHex = base.get(name);
    if (baseHex) {
      const result = { rgb: parseHex(baseHex), alpha: 1 };
      cache.set(name, result);
      return result;
    }

    const raw = declarations.get(name);
    assert.ok(raw, `Falta token --tpl-${name} en globals.css`);

    if (/^#[0-9a-fA-F]{6}$/.test(raw)) {
      const result = { rgb: parseHex(raw), alpha: 1 };
      cache.set(name, result);
      return result;
    }

    const alias = varName(raw);
    if (alias) {
      const result = resolve(alias, seen);
      cache.set(name, result);
      return result;
    }

    const mix = /^color-mix\(\s*in srgb\s*,\s*([^,]+),\s*(.+?)\s*\)$/i.exec(raw);
    assert.ok(mix, `Expresión CSS no soportada para --tpl-${name}: ${raw}`);
    const first = parsedPart(mix[1]);
    const second = parsedPart(mix[2]);
    const pctFirst = first.pct ?? 100;
    const pctSecond = second.pct ?? (first.pct === undefined ? 100 : 100 - first.pct);
    const total = pctFirst + pctSecond;
    assert.ok(total > 0, `Mezcla sin porcentaje en --tpl-${name}`);
    const weightFirst = pctFirst / total;
    const weightSecond = pctSecond / total;

    let result: ResolvedColor;
    if (first.token === "transparent" && second.token === "transparent") {
      result = { rgb: [0, 0, 0], alpha: 0 };
    } else if (first.token === "transparent") {
      const opaque = resolve(second.token, seen);
      result = { rgb: opaque.rgb, alpha: opaque.alpha * weightSecond };
    } else if (second.token === "transparent") {
      const opaque = resolve(first.token, seen);
      result = { rgb: opaque.rgb, alpha: opaque.alpha * weightFirst };
    } else {
      const a = resolve(first.token, seen);
      const b = resolve(second.token, seen);
      assert.equal(a.alpha, 1, `Mezcla sólida con alfa inesperado en ${name}`);
      assert.equal(b.alpha, 1, `Mezcla sólida con alfa inesperado en ${name}`);
      result = {
        rgb: [
          a.rgb[0] * weightFirst + b.rgb[0] * weightSecond,
          a.rgb[1] * weightFirst + b.rgb[1] * weightSecond,
          a.rgb[2] * weightFirst + b.rgb[2] * weightSecond,
        ],
        alpha: 1,
      };
    }
    cache.set(name, result);
    return result;
  };

  const over = (token: string, backdrop: string): string => {
    const bg = resolve(backdrop);
    assert.equal(bg.alpha, 1, `El fondo ${backdrop} debe ser opaco`);
    const fg = resolve(token);
    return rgbToHex(composite(fg.rgb, fg.alpha, bg.rgb));
  };

  const color = (token: string): string => {
    const resolved = resolve(token);
    assert.equal(resolved.alpha, 1, `El token ${token} debe ser opaco para usarse como color`);
    return rgbToHex(resolved.rgb);
  };

  return { over, color, style };
}

function assertMin(
  label: string,
  value: number,
  min: number,
): void {
  assert.ok(
    value >= min,
    `${label}: contraste ${value.toFixed(2)} < ${min.toFixed(1)}`,
  );
}

test("tokens de accesibilidad: todos los textos y estados cumplen WCAG AA en ambos temas", () => {
  for (const template of templates) {
    const resolver = makeResolver(template);
    const slug = template.slug;
    const backgrounds = ["background", "surface", "card", "card-strong"] as const;
    const textNormalBackgrounds = ["background", "surface", "card"] as const;

    // Base del tema.
    for (const bg of textNormalBackgrounds) {
      assertMin(
        `${slug}: text sobre ${bg}`,
        contrastRatio(resolver.over("text", bg), resolver.color(bg)),
        4.5,
      );
      assertMin(
        `${slug}: muted sobre ${bg}`,
        contrastRatio(resolver.over("muted", bg), resolver.color(bg)),
        4.5,
      );
      assertMin(
        `${slug}: primary sobre ${bg}`,
        contrastRatio(resolver.over("primary", bg), resolver.color(bg)),
        4.5,
      );
      assertMin(
        `${slug}: accent sobre ${bg}`,
        contrastRatio(resolver.over("accent", bg), resolver.color(bg)),
        4.5,
      );
    }
    assertMin(
      `${slug}: text sobre card-strong`,
      contrastRatio(resolver.over("text", "card-strong"), resolver.color("card-strong")),
      4.5,
    );
    assertMin(
      `${slug}: on-primary sobre primary`,
      contrastRatio(resolver.color("on-primary"), resolver.color("primary")),
      4.5,
    );
    assertMin(
      `${slug}: on-accent sobre accent`,
      contrastRatio(resolver.color("on-accent"), resolver.color("accent")),
      4.5,
    );

    // Variantes de texto con opacidad.
    for (const token of ["text-85", "text-75", "text-70", "text-65"] as const) {
      for (const bg of backgrounds) {
        assertMin(
          `${slug}: ${token} sobre ${bg}`,
          contrastRatio(resolver.over(token, bg), resolver.color(bg)),
          4.5,
        );
      }
    }

    // Campos y fondos suaves.
    for (const bg of ["field-bg", "primary-soft"] as const) {
      assertMin(
        `${slug}: text sobre ${bg}`,
        contrastRatio(resolver.over("text", bg), resolver.color(bg)),
        4.5,
      );
      assertMin(
        `${slug}: muted sobre ${bg}`,
        contrastRatio(resolver.over("muted", bg), resolver.color(bg)),
        4.5,
      );
    }
    assertMin(
      `${slug}: primary sobre primary-soft`,
      contrastRatio(resolver.over("primary", "primary-soft"), resolver.color("primary-soft")),
      4.5,
    );
    assertMin(
      `${slug}: accent sobre primary-soft`,
      contrastRatio(resolver.over("accent", "primary-soft"), resolver.color("primary-soft")),
      4.5,
    );

    // Textos grandes / decorativos de la plantilla.
    for (const token of ["primary-70", "primary-85"] as const) {
      for (const bg of backgrounds) {
        assertMin(
          `${slug}: ${token} (texto grande) sobre ${bg}`,
          contrastRatio(resolver.over(token, bg), resolver.color(bg)),
          3,
        );
      }
    }

    // Bordes de controles y de foco (UI >=3:1).
    for (const token of ["border-strong", "control-border", "primary-border"] as const) {
      for (const bg of backgrounds) {
        assertMin(
          `${slug}: ${token} (UI) sobre ${bg}`,
          contrastRatio(resolver.over(token, bg), resolver.color(bg)),
          3,
        );
      }
    }
    for (const bg of backgrounds) {
      assertMin(
        `${slug}: foco primary (UI) sobre ${bg}`,
        contrastRatio(resolver.color("primary"), resolver.color(bg)),
        3,
      );
    }

    // Estados semánticos: texto/borde sobre fondos y sobre su propio tinte.
    for (const status of ["danger", "success", "warning", "info"] as const) {
      for (const bg of backgrounds) {
        assertMin(
          `${slug}: ${status} (texto) sobre ${bg}`,
          contrastRatio(resolver.color(status), resolver.color(bg)),
          4.5,
        );
        assertMin(
          `${slug}: ${status}-border (UI) sobre ${bg}`,
          contrastRatio(resolver.color(`${status}-border`), resolver.color(bg)),
          3,
        );
      }
      assertMin(
        `${slug}: ${status} sobre ${status}-bg`,
        contrastRatio(resolver.color(status), resolver.color(`${status}-bg`)),
        4.5,
      );
      assertMin(
        `${slug}: ${status}-border sobre ${status}-bg`,
        contrastRatio(resolver.color(`${status}-border`), resolver.color(`${status}-bg`)),
        3,
      );
    }
    assertMin(
      `${slug}: danger (error de campo) sobre field-bg`,
      contrastRatio(resolver.color("danger"), resolver.color("field-bg")),
      4.5,
    );
  }
});

test("tokens de accesibilidad: foco visible global y tokens documentados en globals.css", () => {
  assert.match(
    globalsCss,
    /:where\([\s\S]*?\):focus-visible\s*\{[\s\S]*?outline:\s*2px solid var\(--tpl-primary\);[\s\S]*?outline-offset:\s*2px;/,
  );
  for (const token of [
    "--tpl-danger-bg",
    "--tpl-danger-border",
    "--tpl-success-bg",
    "--tpl-success-border",
    "--tpl-warning-bg",
    "--tpl-warning-border",
    "--tpl-info-bg",
    "--tpl-info-border",
    "--tpl-control-border",
    "--tpl-field-bg",
  ]) {
    assert.ok(globalsCss.includes(token), `Falta ${token} en globals.css`);
  }
  for (const template of templates) {
    const style = templateThemeStyle(template);
    for (const key of [
      "--tpl-danger",
      "--tpl-success",
      "--tpl-warning",
      "--tpl-info",
    ] as const) {
      assert.match(style[key], /^#[0-9a-f]{6}$/i, `${template.slug}: ${key}`);
    }
  }
});

function collectSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...collectSourceFiles(full));
    else if (entry.endsWith(".ts") || entry.endsWith(".tsx")) out.push(full);
  }
  return out;
}

const sharedFiles = [
  ...[
    "src/app/cuenta",
    "src/app/reservar",
    "src/app/reserva",
    "src/components/account",
    "src/components/i18n",
    "src/components/auth",
    "src/components/public",
  ].flatMap((dir) => collectSourceFiles(path.join(process.cwd(), dir))),
  ...[
    "src/app/error.tsx",
    "src/app/global-error.tsx",
    "src/app/not-found.tsx",
    "src/app/page.tsx",
    "src/app/creditos/page.tsx",
  ].map((file) => path.join(process.cwd(), file)),
].filter(
  // El panel Dashild conserva sus propios tokens semánticos (fuera de H6).
  (file) => path.basename(file) !== "passkey-manager.tsx",
);

test("rutas compartidas: sin muted con opacidad, colores de estado hardcodeados, white/* ni barber-*", () => {
  const checks: Array<{ name: string; pattern: RegExp }> = [
    { name: "muted con opacidad", pattern: /var\(--tpl-muted\)\]\/\d+/ },
    { name: "colores de estado Tailwind", pattern: /\b(?:text|bg|border|outline|ring)-(?:red|amber|emerald|sky|slate|green|blue|rose|pink|yellow|orange)-\d+/ },
    { name: "utilidades white/black", pattern: /\b(?:border|bg|text|ring|outline|divide)-(?:white|black)\b/ },
    { name: "colores hex en clases", pattern: /\b(?:bg|text|border|from|via|to|ring|outline)-\[#[0-9a-fA-F]{3,8}\]/ },
    { name: "clases barber-page/barber-display", pattern: /\bbarber-(?:page|display)\b/ },
  ];

  for (const file of sharedFiles) {
    const relative = path.relative(process.cwd(), file);
    let source = readFileSync(file, "utf8");
    // El overlay modal `backdrop:bg-black/70` es una capa de fondo legítima.
    source = source.replace(/backdrop:bg-black\/\d+/g, "backdrop-overlay");
    // La variante panel de auth conserva utilidades semánticas de Dashild.
    source = source.replace(/^.*border-input bg-background.*$/gm, "");
    for (const check of checks) {
      assert.equal(
        check.pattern.test(source),
        false,
        `${relative}: ${check.name}`,
      );
    }
    assert.equal(
      /outline-none/.test(source),
      false,
      `${relative}: outline-none anula el foco visible global`,
    );
  }
});

test("rutas compartidas: los bordes de controles y estados usan tokens de plantilla", () => {
  const sources = sharedFiles
    .map((file) => readFileSync(file, "utf8"))
    .join("\n");
  assert.ok(sources.includes("var(--tpl-control-border)"));
  assert.ok(sources.includes("var(--tpl-field-bg)"));
  assert.ok(sources.includes("var(--tpl-danger)"));
  assert.ok(sources.includes("var(--tpl-success)"));
  assert.ok(sources.includes("var(--tpl-warning)"));
  assert.ok(sources.includes("var(--tpl-info)"));
  assert.ok(sources.includes("hover:text-[color:var(--tpl-on-accent)]"));
});
