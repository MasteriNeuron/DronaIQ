"use client";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";

/**
 * The one slider behind every hero design. The photos are rendered on the server (children: <li class="hd-slide">); this
 * component only moves an index and writes it onto the slides as data attributes, so the stylesheet of each design decides
 * how a photo enters (fade, zoom, slide, wipe, curtain) or where it sits (coverflow, stacks, tiles):
 *   data-pos : signed offset from the active photo (0 = active, -1 = previous, 1 = next)
 *   data-k   : unsigned offset (0 .. n-1), used by grid designs to place photos in tiles
 * Without JavaScript the first photo shows and nothing moves.
 *
 * Accessibility: previous/next buttons, dots, arrow keys, swipe, a pause switch (WCAG 2.2.2), pause on hover and focus, no
 * autoplay when the visitor prefers reduced motion or the tab is hidden, and a polite announcement when a visitor changes slide.
 */
export function HeroSlider({ count, interval = 6000, label, hindi, controls = true, children }: {
  count: number; interval?: number; label: string; hindi?: boolean; controls?: boolean; children: ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [held, setHeld] = useState(false);
  const [announce, setAnnounce] = useState("");
  const start = useRef<{ x: number; y: number } | null>(null);

  const go = useCallback((to: number, byUser: boolean) => {
    const next = ((to % count) + count) % count;
    setIndex(next);
    if (byUser) setAnnounce(hindi ? `तस्वीर ${next + 1} / ${count}` : `Photo ${next + 1} of ${count}`);
  }, [count, hindi]);

  // Write positions onto the server-rendered slides.
  useEffect(() => {
    const slides = root.current?.querySelectorAll<HTMLElement>(":scope .hd-slide");
    if (!slides) return;
    const half = Math.floor(count / 2);
    slides.forEach((el, i) => {
      const k = (i - index + count) % count;
      const pos = k > half ? k - count : k;
      el.dataset.k = String(k);
      el.dataset.pos = String(pos);
      el.setAttribute("aria-hidden", pos === 0 ? "false" : "true");
    });
    root.current?.setAttribute("data-ready", "true");
    // Category buttons elsewhere in the hero (data-hd-go) show which photo is up.
    root.current?.closest(".hd")?.querySelectorAll<HTMLElement>("[data-hd-go]").forEach((b) => b.setAttribute("aria-pressed", String(Number(b.dataset.hdGo) === index)));
  }, [index, count]);

  // Category buttons rendered on the server outside the slider: a click shows their photo and stops autoplay taking it away.
  useEffect(() => {
    const hero = root.current?.closest(".hd");
    if (!hero) return;
    const onClick = (e: Event) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>("[data-hd-go]");
      if (!b || !hero.contains(b)) return;
      setPaused(true);
      go(Number(b.dataset.hdGo), true);
    };
    hero.addEventListener("click", onClick);
    return () => hero.removeEventListener("click", onClick);
  }, [go]);

  // Autoplay: never with reduced motion, never in a hidden tab, never while held (hover/focus) or switched off.
  useEffect(() => {
    if (count < 2 || paused || held) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = window.setInterval(() => { if (!document.hidden) setIndex((i) => (i + 1) % count); }, Math.max(3000, interval));
    return () => window.clearInterval(t);
  }, [count, paused, held, interval]);

  const onKey = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key === "ArrowRight") { e.preventDefault(); go(index + 1, true); }
    else if (e.key === "ArrowLeft") { e.preventDefault(); go(index - 1, true); }
  };
  const onDown = (e: PointerEvent<HTMLDivElement>) => { if (e.pointerType !== "mouse") start.current = { x: e.clientX, y: e.clientY }; };
  const onUp = (e: PointerEvent<HTMLDivElement>) => {
    const s = start.current; start.current = null;
    if (!s) return;
    const dx = e.clientX - s.x, dy = e.clientY - s.y;
    if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(dy)) go(index + (dx < 0 ? 1 : -1), true);
  };

  const t = hindi
    ? { prev: "पिछली तस्वीर", next: "अगली तस्वीर", pause: "तस्वीरें रोकें", play: "तस्वीरें चलाएँ", dot: (i: number) => `तस्वीर ${i + 1} दिखाएँ` }
    : { prev: "Previous photo", next: "Next photo", pause: "Pause photos", play: "Play photos", dot: (i: number) => `Show photo ${i + 1}` };

  return (
    <div ref={root} className="hd-media" role="region" aria-roledescription="carousel" aria-label={label} tabIndex={0} onKeyDown={onKey}
      onPointerDown={onDown} onPointerUp={onUp} onMouseEnter={() => setHeld(true)} onMouseLeave={() => setHeld(false)}
      onFocus={() => setHeld(true)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setHeld(false); }}>
      {children}
      {controls && count > 1 ? (
        <div className="hd-ctl">
          <button type="button" className="hd-arrow hd-prev" aria-label={t.prev} onClick={() => go(index - 1, true)}><ChevronLeft aria-hidden /></button>
          <ol className="hd-dots">
            {Array.from({ length: count }, (_, i) => (
              <li key={i}><button type="button" aria-label={t.dot(i)} aria-current={i === index || undefined} onClick={() => go(i, true)} /></li>
            ))}
          </ol>
          <button type="button" className="hd-pause" aria-label={paused ? t.play : t.pause} aria-pressed={paused} onClick={() => setPaused((p) => !p)}>
            {paused ? <Play aria-hidden /> : <Pause aria-hidden />}
          </button>
          <button type="button" className="hd-arrow hd-next" aria-label={t.next} onClick={() => go(index + 1, true)}><ChevronRight aria-hidden /></button>
        </div>
      ) : null}
      <p className="sr-only" aria-live="polite">{announce}</p>
    </div>
  );
}
