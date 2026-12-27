import type { TemplateDefinition } from "../templates/types";

export interface ResolvedTemplateCredits {
  /** `third-party` cuando la plantilla declara un crédito externo (p. ej. Unsplash). */
  mode: "third-party" | "own";
  /** Rutas públicas de assets propios usadas por la plantilla, sin duplicados. */
  assetPaths: string[];
  /** Norte usa Bebas Neue como display; Centro usa solo la familia base. */
  showBebasFont: boolean;
}

export function templateUsesThirdPartyAssets(
  template: Pick<TemplateDefinition, "assets">,
): boolean {
  const href = template.assets.credit?.href;
  return typeof href === "string" && /^https?:\/\//i.test(href);
}

export function templateAssetPaths(
  template: Pick<TemplateDefinition, "assets">,
): string[] {
  const assets = template.assets;
  const seen = new Set<string>();
  const paths: string[] = [];
  const add = (asset: { src: string }) => {
    if (asset.src && !seen.has(asset.src)) {
      seen.add(asset.src);
      paths.push(asset.src);
    }
  };
  add(assets.logo);
  add(assets.hero);
  add(assets.og);
  for (const asset of assets.gallery) add(asset);
  for (const asset of assets.philosophy) add(asset);
  for (const asset of assets.location) add(asset);
  return paths;
}

export function resolveTemplateCredits(
  template: TemplateDefinition,
): ResolvedTemplateCredits {
  return {
    mode: templateUsesThirdPartyAssets(template) ? "third-party" : "own",
    assetPaths: templateAssetPaths(template),
    showBebasFont: template.slug === "norte-barberia",
  };
}
