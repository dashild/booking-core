import type { TemplateDefinition } from "../types";

/**
 * Plantilla Norte Barbería (barbería urbana).
 * Los textos ES/EN viven en `src/messages/{es,en}.json` bajo
 * `templates.norte-barberia` (única fuente de copy).
 */
export const norteBarberiaTemplate: TemplateDefinition = {
  slug: "norte-barberia",
  version: "1.0.0",
  locales: ["es", "en"],
  theme: {
    primary: "#f59e0b",
    accent: "#fbbf24",
    background: "#0b0b0c",
    surface: "#111111",
    text: "#f4efe6",
    muted: "#a8a094",
    font: "Manrope",
    danger: "#fca5a5",
    success: "#86efac",
    warning: "#fcd34d",
    info: "#7dd3fc",
  },
  publicLayout: "classic",
  heroVariant: "full-bleed",
  galleryVariant: "grid",
  assets: {
    logo: { src: "/images/barber/logo.svg", width: 96, height: 96 },
    hero: {
      src: "/images/barber/hero-1600.webp",
      srcSet: "/images/barber/hero-800.webp 800w, /images/barber/hero-1600.webp 1600w",
      sizes: "100vw",
      type: "image/webp",
      width: 1600,
      height: 1063,
    },
    gallery: [
      { src: "/images/barber/chair-1000.webp", width: 1000, height: 667, altKey: "chair" },
      { src: "/images/barber/fade-1000.webp", width: 1000, height: 667, altKey: "fade" },
      { src: "/images/barber/beard-1000.webp", width: 1000, height: 667, altKey: "beard" },
      { src: "/images/barber/tools-1000.webp", width: 1000, height: 667, altKey: "tools" },
      { src: "/images/barber/cut-1000.webp", width: 1000, height: 667, altKey: "cut" },
      { src: "/images/barber/barber-1000.webp", width: 1000, height: 667, altKey: "barber" },
    ],
    og: { src: "/images/barber/og.jpg", width: 1200, height: 630 },
    philosophy: [
      {
        src: "/images/barber/beard-1000.webp",
        width: 1000,
        height: 1500,
        altKey: "beardAlt",
      },
      {
        src: "/images/barber/shave-1000.webp",
        width: 1000,
        height: 667,
        altKey: "shaveAlt",
      },
    ],
    location: [
      {
        src: "/images/barber/hero-800.webp",
        width: 800,
        height: 532,
        altKey: "interiorAlt",
      },
      {
        src: "/images/barber/chair-1000.webp",
        width: 1000,
        height: 667,
        altKey: "chairAlt",
      },
      {
        src: "/images/barber/tools-1000.webp",
        width: 1000,
        height: 667,
        altKey: "toolsAlt",
      },
    ],
    credit: { href: "https://unsplash.com", labelKey: "footer.photos" },
  },
  seoType: "HairSalon",
  seedKey: "norte-barberia",
  features: [],
  copyNamespace: "templates.norte-barberia",
};

export default norteBarberiaTemplate;
