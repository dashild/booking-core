import type { MetadataRoute } from "next";

import { isDemoMode } from "../lib/demo";
import { siteUrl } from "../lib/site";

export default function sitemap(): MetadataRoute.Sitemap {
  if (isDemoMode()) return [];
  const now = new Date();
  const pages = [
    { path: "/", priority: 1, changeFrequency: "weekly" as const },
    { path: "/reservar", priority: 0.9, changeFrequency: "daily" as const },
    { path: "/reservar/avanzada", priority: 0.8, changeFrequency: "weekly" as const },
    { path: "/sesiones", priority: 0.8, changeFrequency: "daily" as const },
    { path: "/lista-espera", priority: 0.6, changeFrequency: "weekly" as const },
    { path: "/privacidad", priority: 0.2, changeFrequency: "yearly" as const },
    { path: "/terminos", priority: 0.2, changeFrequency: "yearly" as const },
    { path: "/cookies", priority: 0.2, changeFrequency: "yearly" as const },
    { path: "/aviso-legal", priority: 0.2, changeFrequency: "yearly" as const },
    { path: "/creditos", priority: 0.2, changeFrequency: "yearly" as const },
  ];
  return pages.map((page) => ({
    url: siteUrl(page.path),
    lastModified: now,
    changeFrequency: page.changeFrequency,
    priority: page.priority,
  }));
}
