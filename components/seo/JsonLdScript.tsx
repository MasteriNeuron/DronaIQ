import { jsonLdString } from "@/lib/seo/site";

export function JsonLdScript({ data }: { data: unknown | unknown[] }) {
  const items = Array.isArray(data) ? data : [data];
  if (items.length === 0) return null;
  const payload = items.length === 1 ? items[0] : items;
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdString(payload) }} />;
}
