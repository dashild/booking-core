import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import test from "node:test";

import {
  buildTemplateManifest,
  manifestShortName,
} from "../../src/lib/template-manifest";
import {
  resolveTemplateCredits,
  templateAssetPaths,
  templateUsesThirdPartyAssets,
} from "../../src/lib/template-credits";
import { centroEsteticaTemplate } from "../../src/templates/centro-estetica";
import { norteBarberiaTemplate } from "../../src/templates/norte-barberia";

function collectSourceFiles(dir: string): string[] {
  const out: string[] = [];
  for (const entry of readdirSync(dir)) {
    const full = path.join(dir, entry);
    if (statSync(full).isDirectory()) out.push(...collectSourceFiles(full));
    else if (entry.endsWith(".ts") || entry.endsWith(".tsx")) out.push(full);
  }
  return out;
}

test("manifest de plantilla: Norte por defecto conserva marca, colores PWA e iconos", () => {
  const manifest = buildTemplateManifest({
    template: norteBarberiaTemplate,
    copy: {
      siteName: "Norte Barbería",
      defaultDescription:
        "Barbería urbana. Cortes de precisión, afeitado clásico y reserva online.",
    },
  });
  assert.equal(manifest.name, "Norte Barbería");
  assert.equal(manifest.short_name, "Norte");
  assert.equal(manifest.background_color, "#0b0b0c");
  assert.equal(manifest.theme_color, "#0b0b0c");
  assert.equal(manifest.lang, "es");
  assert.equal(manifest.start_url, "/");
  assert.equal(manifest.scope, "/");
  assert.ok(Array.isArray(manifest.icons));
  assert.ok(manifest.icons.length >= 3);
});

test("manifest de plantilla: negocio y Centro de estética usan marca/colores activos", () => {
  const manifest = buildTemplateManifest({
    template: centroEsteticaTemplate,
    copy: {
      siteName: "Lumbre Estética",
      defaultDescription: "Centro de estética con reserva online.",
    },
    businessName: "Lumbre Estética Madrid",
    businessDescription: "Cuidado facial y uñas.",
    locale: "en-US",
  });
  assert.equal(manifest.name, "Lumbre Estética Madrid");
  assert.equal(manifest.short_name, "Lumbre");
  assert.equal(manifest.description, "Cuidado facial y uñas.");
  assert.equal(manifest.background_color, centroEsteticaTemplate.theme.background);
  assert.equal(manifest.theme_color, centroEsteticaTemplate.theme.background);
  assert.equal(manifest.lang, "en");

  const fallback = buildTemplateManifest({
    template: centroEsteticaTemplate,
    copy: { siteName: "Lumbre Estética", defaultDescription: "Descripción" },
    locale: "fr-FR",
  });
  assert.equal(fallback.name, "Lumbre Estética");
  assert.equal(fallback.short_name, "Lumbre");
  assert.equal(fallback.lang, "es");

  const empty = buildTemplateManifest({ template: centroEsteticaTemplate });
  assert.equal(empty.name, centroEsteticaTemplate.slug);
  assert.equal(empty.description, "");
  assert.equal(manifestShortName("  "), "Booking Core");
});

test("créditos de plantilla: Norte y Centro usan assets propios y sin terceros", () => {
  const norte = resolveTemplateCredits(norteBarberiaTemplate);
  assert.equal(norte.mode, "own");
  assert.equal(norte.showBebasFont, true);
  assert.equal(templateUsesThirdPartyAssets(norteBarberiaTemplate), false);
  assert.ok(norte.assetPaths.some((src) => src.startsWith("/images/barber/")));
  assert.ok(norte.assetPaths.includes("/images/barber/logo.svg"));
  assert.ok(norte.assetPaths.some((src) => src.includes("beard-tall-1000.webp")));
  assert.equal(/unsplash/i.test(JSON.stringify(norteBarberiaTemplate.assets)), false);

  const centro = resolveTemplateCredits(centroEsteticaTemplate);
  assert.equal(centro.mode, "own");
  assert.equal(centro.showBebasFont, false);
  assert.equal(templateUsesThirdPartyAssets(centroEsteticaTemplate), false);
  assert.ok(centro.assetPaths.length >= 6);
  assert.ok(centro.assetPaths.every((src) => src.startsWith("/images/estetica/")));
  assert.equal(/unsplash/i.test(centro.assetPaths.join(" ")), false);
  assert.equal(new Set(centro.assetPaths).size, centro.assetPaths.length);
  assert.deepEqual(templateAssetPaths(centroEsteticaTemplate), centro.assetPaths);
});

test("rutas compartidas: usan tokens de plantilla y no colores ámbar/Norte hardcodeados", () => {
  const targets = [
    "src/app/cuenta",
    "src/app/reservar",
    "src/app/reserva",
    "src/components/account",
    "src/components/i18n",
    "src/components/auth",
  ].map((dir) => path.join(process.cwd(), dir));
  const files = [
    ...targets.flatMap((dir) => collectSourceFiles(dir)),
    ...["src/app/error.tsx", "src/app/global-error.tsx", "src/app/not-found.tsx"].map(
      (file) => path.join(process.cwd(), file),
    ),
  ];
  const forbidden = /#(?:f59e0b|fbbf24|f8f3ea|f4efe6|e7e1d6|171717|0b0b0c|111111)/i;
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    assert.equal(
      forbidden.test(source),
      false,
      `Color hardcodeado en ${path.relative(process.cwd(), file)}`,
    );
  }
  const sources = files.map((file) => readFileSync(file, "utf8")).join("\n");
  assert.ok(sources.includes("var(--tpl-primary)"));
  assert.ok(sources.includes("var(--tpl-background)"));

  const css = readFileSync(
    path.join(process.cwd(), "src", "app", "globals.css"),
    "utf8",
  );
  for (const token of [
    "--tpl-primary",
    "--tpl-accent",
    "--tpl-background",
    "--tpl-surface",
    "--tpl-text",
    "--tpl-muted",
    "--tpl-on-primary",
    "--tpl-on-accent",
    "--tpl-border",
    "--tpl-border-strong",
    "--tpl-text-85",
    "--tpl-text-75",
    "--tpl-text-70",
    "--tpl-text-65",
    "--tpl-card",
    "--tpl-primary-soft",
    "--tpl-primary-border",
  ]) {
    assert.ok(css.includes(token), `Falta token ${token} en globals.css`);
  }
});

test("créditos página: usa helper de plantilla y conserva secciones legales", () => {
  const source = readFileSync(
    path.join(process.cwd(), "src", "app", "creditos", "page.tsx"),
    "utf8",
  );
  assert.ok(source.includes("resolveTemplateCredits"));
  assert.ok(source.includes("getActiveTemplate"));
  assert.ok(source.includes("templateAssets"));
  assert.ok(source.includes("sections.software.notices"));
  assert.equal(source.includes("unsplash.com"), false);
  assert.equal(source.includes("sections.photos"), false);
});
