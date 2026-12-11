"use client";
import { useEffect, useRef, useState } from "react";

/**
 * Tabs for the faculty and admissions designs: one panel of the section shows at a time. The panel to show is the
 * data-tab attribute on the nearest ancestor that carries one (the owner's CSS reads it), so the content itself stays
 * server-rendered and complete for search engines and for visitors without scripts.
 */
export function TabBar({ tabs }: { tabs: { id: string; label: string }[] }) {
  const [cur, setCur] = useState(tabs[0]?.id ?? "");
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => { ref.current?.closest("[data-tab]")?.setAttribute("data-tab", cur); }, [cur]);
  return (
    <div className="tabbar" role="tablist" ref={ref}>
      {tabs.map((t) => <button key={t.id} type="button" role="tab" aria-selected={t.id === cur} onClick={() => setCur(t.id)}>{t.label}</button>)}
    </div>
  );
}

/** A photo viewer for the gallery designs: any tile in the same section opens it; arrow keys and Escape work. */
export function Lightbox({ label, prev, next, close }: { label: string; prev: string; next: string; close: string }) {
  const [shot, setShot] = useState<{ i: number; src: string; alt: string; cap: string } | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const tiles = () => Array.from(root.current?.closest(".dq-gal")?.querySelectorAll<HTMLElement>(".stage li:not([aria-hidden]) .tile") ?? []);
  const read = (t: HTMLElement | undefined, i: number) => {
    const img = t?.querySelector("img");
    if (!t || !img) return null;
    return { i, src: img.currentSrc || img.src, alt: img.alt, cap: t.querySelector(".cap")?.textContent ?? "" };
  };
  const go = (d: number) => setShot((cur) => { if (!cur) return cur; const all = tiles(); return all.length ? read(all[(cur.i + d + all.length) % all.length], (cur.i + d + all.length) % all.length) : cur; });
  useEffect(() => {
    const host = root.current?.closest(".dq-gal");
    if (!host) return;
    const click = (e: Event) => {
      const t = (e.target as HTMLElement).closest<HTMLElement>(".stage .tile");
      if (!t) return;
      const all = tiles();
      const i = all.findIndex((x) => x.dataset.i === t.dataset.i);
      if (i >= 0) setShot(read(all[i], i));
    };
    host.addEventListener("click", click);
    return () => host.removeEventListener("click", click);
  }, []);
  const open = shot !== null;
  useEffect(() => {
    if (!open) return;
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setShot(null);
      else if (e.key === "ArrowRight") go(1);
      else if (e.key === "ArrowLeft") go(-1);
    };
    addEventListener("keydown", key);
    return () => removeEventListener("keydown", key);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- go only uses state setters and the page
  }, [open]);
  return (
    <div ref={root} className={open ? "lb on" : "lb"} role="dialog" aria-modal="true" aria-label={label} onClick={(e) => { if (e.target === e.currentTarget) setShot(null); }}>
      <button type="button" className="x" aria-label={close} onClick={() => setShot(null)}>×</button>
      <button type="button" className="pv" aria-label={prev} onClick={() => go(-1)}>‹</button>
      <figure>
        {/* eslint-disable-next-line @next/next/no-img-element -- the tile's own, already-optimised photo address */}
        {shot ? <img src={shot.src} alt={shot.alt} /> : null}
        {shot?.cap ? <span className="cap">{shot.cap}</span> : null}
      </figure>
      <button type="button" className="nx" aria-label={next} onClick={() => go(1)}>›</button>
    </div>
  );
}

/**
 * The top bar's ticker modes from the owner's file (1 fade rotate, 2 vertical slide, 3 typewriter, 4 manual arrows; the
 * marquee is CSS only). It finds its own bar, marks the visible notice with class "on" (and "out" for the one leaving),
 * and respects the pause switch and "reduce motion". Without JavaScript every notice stays readable as a list.
 */
export function TopbarTicker({ mode }: { mode: number }) {
  const ref = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    const bar = ref.current?.closest(".dq-topbar");
    const list = bar?.querySelector<HTMLUListElement>(".trk");
    if (!bar || !list) return;
    const items = Array.from(list.children) as HTMLLIElement[];
    const texts = items.map((li) => li.textContent ?? "");
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const paused = () => bar.querySelector<HTMLInputElement>("#tb-pause")?.checked || list.matches(":hover") || reduce;
    let idx = 0, prev = 0, timer = 0, k = 0;
    const mark = () => items.forEach((li, i) => { li.className = i === idx ? "on" : mode === 2 && i === prev ? "out" : ""; li.setAttribute("aria-hidden", i === idx ? "false" : "true"); });
    const go = (d: number) => { prev = idx; idx = (idx + d + items.length) % items.length; mark(); };
    const onClick = (e: Event) => { const b = (e.target as Element).closest(".tp,.tn"); if (b) go(b.classList.contains("tp") ? -1 : 1); };
    bar.addEventListener("click", onClick);
    if (mode === 3) {
      // Typewriter: one line at a time; the full text is set first so it is never blank.
      items.forEach((li, i) => { if (i !== 0) li.setAttribute("data-off", ""); });
      const span = items[0]?.querySelector("span");
      const tick = () => {
        if (!span) return;
        if (paused()) { span.textContent = texts[idx] ?? ""; timer = window.setTimeout(tick, 400); return; }
        k++; span.textContent = (texts[idx] ?? "").slice(0, k);
        if (k < (texts[idx] ?? "").length) timer = window.setTimeout(tick, 55);
        else timer = window.setTimeout(() => { idx = (idx + 1) % texts.length; k = 0; tick(); }, 2200);
      };
      if (span) span.textContent = texts[0] ?? "";
      timer = window.setTimeout(() => { k = 0; tick(); }, 1800);
      return () => { window.clearTimeout(timer); bar.removeEventListener("click", onClick); items.forEach((li) => li.removeAttribute("data-off")); if (span) span.textContent = texts[0] ?? ""; };
    }
    mark();
    const iv = mode === 4 ? 0 : window.setInterval(() => { if (!paused()) go(1); }, 3200);
    return () => { window.clearInterval(iv); bar.removeEventListener("click", onClick); };
  }, [mode]);
  return <span ref={ref} hidden />;
}
