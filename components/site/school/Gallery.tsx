"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { GALLERY, GALLERY_CATS } from "@/lib/site/school/aarohan";
import { PhotoView } from "./PhotoView";

const ASPECT = { tall: "aspect-[3/4]", wide: "aspect-[4/3]", square: "aspect-square" } as const;

/** Masonry gallery with category filters and a keyboard-friendly lightbox. `photos` maps item ids to real photographs when present. */
export function Gallery({ photos }: { photos: Record<string, string | null> }) {
  const [cat, setCat] = useState<string>("All");
  const [open, setOpen] = useState<number | null>(null);
  const items = GALLERY.filter((g) => cat === "All" || g.cat === cat);
  const closeRef = useRef<HTMLButtonElement>(null);
  const openerRef = useRef<HTMLButtonElement>(null);
  const wasOpenRef = useRef(false);
  const step = useCallback((d: number) => setOpen((v) => (v === null ? v : (v + d + items.length) % items.length)), [items.length]);
  useEffect(() => {
    if (open === null) {
      if (wasOpenRef.current) {
        wasOpenRef.current = false;
        openerRef.current?.focus();
      }
      return;
    }
    wasOpenRef.current = true;
    closeRef.current?.focus();
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = prev; };
  }, [open]);
  const handleDialogKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "Escape") {
      event.preventDefault();
      setOpen(null);
    } else if (event.key === "ArrowRight") {
      step(1);
    } else if (event.key === "ArrowLeft") {
      step(-1);
    } else if (event.key === "Tab") {
      const focusable = Array.from(event.currentTarget.querySelectorAll<HTMLElement>("button:not([disabled]), a[href], [tabindex]:not([tabindex='-1'])"));
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    }
  };
  const cur = open !== null ? items[open] : undefined;
  return (
    <div>
      <div role="tablist" aria-label="Gallery categories" className="flex flex-wrap gap-2">
        {["All", ...GALLERY_CATS].map((c) => (
          <button key={c} type="button" role="tab" aria-selected={cat === c} onClick={() => { setCat(c); setOpen(null); }} className={`rounded-full border px-4 py-1.5 text-sm font-medium transition-colors ${cat === c ? "border-primary bg-primary text-on-primary" : "border-line bg-surface hover:border-accent"}`}>{c}</button>
        ))}
      </div>
      <ul className="mt-8 columns-2 gap-4 md:columns-3 lg:columns-4">
        {items.map((g, k) => (
          <li key={g.id} className="mb-4 break-inside-avoid">
            <button type="button" onClick={(event) => { openerRef.current = event.currentTarget; setOpen(k); }} className="group relative block w-full overflow-hidden rounded-2xl text-left shadow-md" aria-label={`Open photo: ${g.caption}`}>
              <PhotoView src={photos[g.id] ?? null} label={g.caption} scene={g.scene} tone={g.tone} className={`${ASPECT[g.aspect]} w-full transition-transform duration-500 group-hover:scale-105`} sizes="(min-width:1024px) 33vw, 50vw" />
              <span className="absolute inset-x-0 bottom-0 z-10 bg-gradient-to-t from-black/70 to-transparent p-3 text-xs font-medium text-white opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100">{g.caption}</span>
            </button>
          </li>
        ))}
      </ul>
      {cur ? (
        <div role="dialog" aria-modal="true" aria-label="Photo viewer" className="fixed inset-0 z-[90] flex items-center justify-center bg-black/85 p-4 backdrop-blur" onKeyDown={handleDialogKeyDown} onClick={(e) => { if (e.target === e.currentTarget) setOpen(null); }}>
          <button ref={closeRef} type="button" onClick={() => setOpen(null)} aria-label="Close" className="absolute right-4 top-4 grid h-11 w-11 place-items-center rounded-full bg-white/15 text-white hover:bg-white/30"><X className="h-5 w-5" /></button>
          <button type="button" onClick={() => step(-1)} aria-label="Previous photo" className="absolute left-3 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full bg-white/15 text-white hover:bg-white/30"><ChevronLeft className="h-6 w-6" /></button>
          <button type="button" onClick={() => step(1)} aria-label="Next photo" className="absolute right-3 top-1/2 grid h-11 w-11 -translate-y-1/2 place-items-center rounded-full bg-white/15 text-white hover:bg-white/30"><ChevronRight className="h-6 w-6" /></button>
          <figure className="w-full max-w-3xl">
            <PhotoView src={photos[cur.id] ?? null} label={cur.caption} scene={cur.scene} tone={cur.tone} className="aspect-[4/3] w-full rounded-2xl" sizes="100vw" />
            <figcaption className="mt-3 flex items-center justify-between text-white"><span className="font-semibold">{cur.caption}</span><span className="text-sm text-white/70">{cur.cat} · {(open ?? 0) + 1} / {items.length}</span></figcaption>
          </figure>
        </div>
      ) : null}
    </div>
  );
}
