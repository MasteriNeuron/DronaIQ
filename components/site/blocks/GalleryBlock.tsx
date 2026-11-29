import Image from "next/image";
import type { BlockContent } from "@/lib/site/blocks";
import { tr } from "@/lib/site/blocks";
import { selectGalleryItems } from "@/lib/gallery/items";
import type { BlockEnv } from "../types";

/** DPDP-safe: items that fail the consent guard are dropped here even if a bad row reached this component. */
export function GalleryBlock({ c, env }: { c: BlockContent<"gallery">; env: BlockEnv }) {
  const items = selectGalleryItems(env.media, env.tenantId);
  if (items.length === 0 && c.facilities.length === 0) return null;
  return (
    <section id="gallery" className="mx-auto max-w-6xl px-4 py-14" aria-labelledby="gal-h">
      <h2 id="gal-h" className="text-2xl font-semibold text-primary">{tr(c.heading, env.lang) || (env.lang === "hi" ? "कैंपस गैलरी" : "Campus Gallery")}</h2>
      {c.facilities.length > 0 && (
        <ul className="mt-5 grid gap-3 sm:grid-cols-2 lg:grid-cols-4" aria-label="Facilities">
          {c.facilities.map((f) => <li key={f.id} className="surface-spotlight p-5"><p className="font-medium text-primary">{tr(f.label, env.lang)}</p><p className="mt-1 text-sm text-muted">{tr(f.summary, env.lang)}</p></li>)}
        </ul>
      )}
      {items.length > 0 && <ul className="mt-5 grid grid-cols-2 gap-3 md:grid-cols-4">
        {items.map(({ m, url }) => (
          <li key={m.id} className="surface-paper overflow-hidden">
            <Image src={url} alt={m.altText} width={400} height={300} loading="lazy" sizes="(min-width:768px) 25vw, 50vw" className="aspect-[4/3] w-full object-cover" />
            {m.caption && <p className="p-2 text-xs text-muted">{m.caption}</p>}
          </li>
        ))}
      </ul>}
    </section>
  );
}
