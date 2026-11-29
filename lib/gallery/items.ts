import { isPubliclyRenderable, type MediaRecord } from "./guard";
import { publicMediaUrl } from "@/lib/site/mediaUrl";

/** What the public gallery may show: consent-guarded, images only, tenant-scoped URLs only. */
export function selectGalleryItems(media: MediaRecord[], tenantId: string, base?: string) {
  return media
    .filter(isPubliclyRenderable)
    .filter((m) => m.kind === "image")
    .map((m) => ({ m, url: publicMediaUrl(tenantId, m.storageKey, base ?? process.env.S3_PUBLIC_BASE_URL) }))
    .filter((x): x is { m: MediaRecord; url: string } => x.url !== null);
}
