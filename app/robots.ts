import type { MetadataRoute } from "next";
import { SITE_URL } from "@/lib/marketing/site";

export default function robots(): MetadataRoute.Robots {
  return { rules: [{ userAgent: "*", allow: "/", disallow: ["/api/", "/colleges"] }], sitemap: `${SITE_URL}/sitemap.xml` };
}
