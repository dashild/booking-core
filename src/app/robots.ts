import type { MetadataRoute } from "next";

import { isDemoMode } from "../lib/demo";
import { siteUrl } from "../lib/site";

export default function robots(): MetadataRoute.Robots {
  if (isDemoMode()) {
    return {
      rules: [
        {
          userAgent: "*",
          disallow: "/",
        },
      ],
    };
  }
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        disallow: ["/dashboard", "/cuenta", "/api/"],
      },
    ],
    sitemap: siteUrl("/sitemap.xml"),
    host: siteUrl("/"),
  };
}
