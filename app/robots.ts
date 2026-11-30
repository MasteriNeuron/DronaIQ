import type { MetadataRoute } from "next";
import { canonicalUrl } from "@/lib/seo/platform";

export default function robots(): MetadataRoute.Robots {
  return {
    rules: [
      {
        userAgent: "*",
        allow: "/",
        // Disallow non-HTML API and auth callback endpoints only; noindex pages stay crawlable so
        // search engines can inspect their noindex meta / X-Robots-Tag directives directly.
        disallow: ["/api/", "/auth/"],
      },
    ],
    sitemap: canonicalUrl("/sitemap.xml"),
  };
}
