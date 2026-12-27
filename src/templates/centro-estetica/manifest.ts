import type { TemplateDefinition } from "../types";

/**
 * Plantilla Centro de estética (cuidado facial, uñas y bienestar).
 * Assets propios (SVG/WebP) creados para BookingCore en
 * `public/images/estetica/`; sin fotografías de terceros.
 * Los textos ES/EN viven en `src/messages/{es,en}.json` bajo
 * `templates.centro-estetica` (única fuente de copy).
 */
export const centroEsteticaTemplate: TemplateDefinition = {
  slug: "centro-estetica",
  version: "1.0.0",
  locales: ["es", "en"],
  theme: {
    primary: "#0f766e",
    accent: "#be185d",
    background: "#fbf6f0",
    surface: "#ffffff",
    text: "#1d2b2a",
    muted: "#566b67",
    font: "Manrope",
    danger: "#b91c1c",
    success: "#065f46",
    warning: "#92400e",
    info: "#075985",
  },
  publicLayout: "editorial",
  heroVariant: "split",
  galleryVariant: "collage",
  assets: {
    logo: { src: "/images/estetica/logo.svg", width: 96, height: 96 },
    hero: {
      src: "/images/estetica/hero-1600.webp",
      srcSet: "/images/estetica/hero-800.webp 800w, /images/estetica/hero-1600.webp 1600w",
      sizes: "(min-width: 1024px) 50vw, 100vw",
      type: "image/webp",
      width: 1600,
      height: 1000,
    },
    gallery: [
      { src: "/images/estetica/facial-1000.webp", width: 1000, height: 750, altKey: "facial" },
      { src: "/images/estetica/nails-1000.webp", width: 1000, height: 750, altKey: "nails" },
      { src: "/images/estetica/makeup-1000.webp", width: 1000, height: 750, altKey: "makeup" },
      { src: "/images/estetica/massage-1000.webp", width: 1000, height: 750, altKey: "massage" },
      { src: "/images/estetica/hair-1000.webp", width: 1000, height: 750, altKey: "hair" },
      { src: "/images/estetica/lounge-1000.webp", width: 1000, height: 750, altKey: "lounge" },
    ],
    og: { src: "/images/estetica/og.jpg", width: 1200, height: 630 },
    philosophy: [
      {
        src: "/images/estetica/ritual-1000.webp",
        width: 1000,
        height: 1400,
        altKey: "ritualAlt",
      },
      {
        src: "/images/estetica/calm-1000.webp",
        width: 1000,
        height: 667,
        altKey: "calmAlt",
      },
    ],
    location: [
      {
        src: "/images/estetica/interior-800.webp",
        width: 800,
        height: 532,
        altKey: "interiorAlt",
      },
      {
        src: "/images/estetica/detail-1000.webp",
        width: 1000,
        height: 667,
        altKey: "detailAlt",
      },
      {
        src: "/images/estetica/products-1000.webp",
        width: 1000,
        height: 667,
        altKey: "productsAlt",
      },
    ],
    credit: { href: "/creditos", labelKey: "footer.photos" },
  },
  seoType: "BeautySalon",
  seedKey: "centro-estetica",
  features: ["sharedResources", "groupSessions"],
  copyNamespace: "templates.centro-estetica",
};

export default centroEsteticaTemplate;
