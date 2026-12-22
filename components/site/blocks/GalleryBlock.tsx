import Image from "next/image";
import { Pause, Play } from "lucide-react";
import type { BlockContent } from "@/lib/site/blocks";
import { tr } from "@/lib/site/blocks";
import { selectGalleryItems } from "@/lib/gallery/items";
import { siteImageUrl } from "@/lib/site/mediaUrl";
import { iconFor } from "../icons";
import type { BlockEnv } from "../types";

type Photo = { id: string; url: string; alt: string; caption?: string };

/** DPDP-safe: library items that fail the consent guard are dropped here even if a bad row reached this component. */
export function GalleryBlock({ c, env, withoutPhotos = false }: { c: BlockContent<"gallery">; env: BlockEnv; withoutPhotos?: boolean }) {
  const library: Photo[] = selectGalleryItems(env.media, env.tenantId).map(({ m, url }) => ({ id: m.id, url, alt: m.altText, caption: m.caption ?? undefined }));
  const picked: Photo[] = c.photos.flatMap((p, i) => { const url = siteImageUrl(env.tenantId, p.key); return url ? [{ id: `p${i}`, url, alt: p.alt, caption: p.caption ? tr(p.caption, env.lang) : undefined }] : []; });
  const photos = [...picked, ...library].slice(0, 16);
  if (photos.length === 0 && c.facilities.length === 0) return null;
  // a gallery design draws the photos itself (components/site/sections/Studio2.tsx); keep only the video link and the facilities
  if (withoutPhotos && photos.length >= 3 && !c.videoUrl && (c.facilities.length === 0 || (env.sections?.fac && c.facilities.length >= 3))) return null;
  const hi = env.lang === "hi";
  const tile = (p: Photo, hidden: boolean) => (
    <li key={(hidden ? "d" : "") + p.id} className="site-reel-tile" aria-hidden={hidden || undefined}>
      <Image src={p.url} alt={hidden ? "" : p.alt} width={360} height={240} loading="lazy" sizes="360px" className="site-reel-img" />
      {p.caption && <span className="site-reel-cap">{p.caption}</span>}
    </li>
  );
  return (
    <section id={withoutPhotos && photos.length >= 3 ? "gallery-extras" : "gallery"} className="site-life" aria-labelledby="gal-h">
      {withoutPhotos && photos.length >= 3 ? null : <div className="site-section-head">
        <p className="site-kicker">{hi ? "हमारा परिसर" : "Our campus"}</p>
        <h2 id="gal-h">{tr(c.heading, env.lang) || (hi ? "विद्यालय जीवन" : "Life at school")}</h2>
        {photos.length > 2 && (
          <label className="site-pause site-pause-reel">
            <input type="checkbox" role="switch" aria-label={hi ? "तस्वीरों की पट्टी रोकें" : "Pause the photo strip"} />
            <Pause className="site-pause-off" aria-hidden /><Play className="site-pause-on" aria-hidden />
          </label>
        )}
      </div>}
      {c.videoUrl && (
        <a href={c.videoUrl} target="_blank" rel="noopener noreferrer" className="site-video">
          {photos[0] ? <Image src={photos[0].url} alt="" fill loading="lazy" sizes="(min-width:768px) 72rem, 100vw" className="site-video-img" /> : null}
          <span className="site-video-play" aria-hidden><Play /></span>
          <span className="site-video-text"><b>{tr(c.videoTitle, env.lang) || (hi ? "विद्यालय का वीडियो भ्रमण" : "Take a video tour of our campus")}</b><small>{hi ? "YouTube पर देखें" : "Watch on YouTube"}</small></span>
        </a>
      )}
      {photos.length > 2 && !withoutPhotos && (
        <div className="site-reel" role="region" aria-label={hi ? "विद्यालय की तस्वीरें" : "School photos"} tabIndex={0}>
          <ul className="site-reel-track">{photos.map((p) => tile(p, false))}{photos.map((p) => tile(p, true))}</ul>
        </div>
      )}
      {photos.length > 0 && photos.length <= 2 && !withoutPhotos && <ul className="site-reel-static">{photos.map((p) => tile(p, false))}</ul>}
      {c.facilities.length > 0 && !(env.sections?.fac && c.facilities.length >= 3) && (
        <ul className="site-facilities" aria-label={hi ? "सुविधाएँ" : "Facilities"}>
          {c.facilities.map((f) => { const label = tr(f.label, env.lang); const Icon = iconFor(label); return (
            <li key={f.id} className="surface-spotlight"><Icon aria-hidden className="site-fac-icon" /><p className="site-fac-title">{label}</p><p className="site-fac-text">{tr(f.summary, env.lang)}</p></li>
          ); })}
        </ul>
      )}
    </section>
  );
}
