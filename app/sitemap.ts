import type { MetadataRoute } from "next";
import { getSitemapEntries } from "@/lib/seo/registry";

/**
 * Built on every request from the marketing catalog (78 entries, about a millisecond). A cached copy outlived a deploy on the
 * live server and kept serving an old list, so the sitemap is never cached by Next: it always matches the code that is running.
 */
export const dynamic = "force-dynamic";

export default function sitemap(): MetadataRoute.Sitemap {
  return getSitemapEntries();
}
