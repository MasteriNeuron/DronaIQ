"use client";
import { useCallback, useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { PhotoView } from "./PhotoView";
import type { Scene, Tone } from "@/lib/site/school/aarohan";

type Slide = { key: string; label: string; scene: Scene; tone: Tone; src: string | null };

/** Auto-advancing hero image slider with arrows, dots and a pause control. Autoplay is off for reduced-motion visitors. */
export function HeroSlider({ slides }: { slides: Slide[] }) {
  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const go = useCallback((n: number) => setI((n + slides.length) % slides.length), [slides.length]);
  useEffect(() => {
    if (paused || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const t = setInterval(() => setI((v) => (v + 1) % slides.length), 5500);
    return () => clearInterval(t);
  }, [paused, slides.length]);
  return (
    <div className="relative" onMouseEnter={() => setPaused(true)} onMouseLeave={() => setPaused(false)} onFocus={() => setPaused(true)} onBlur={() => setPaused(false)} aria-roledescription="carousel" aria-label="School photographs">
      <div className="site-frame relative aspect-[4/5] sm:aspect-[5/6]">
        {slides.map((s, k) => (
          <div key={s.key} aria-hidden={k !== i} className={`absolute inset-0 transition-opacity duration-700 ${k === i ? "opacity-100" : "pointer-events-none opacity-0"}`}>
            <PhotoView src={s.src} label={s.label} scene={s.scene} tone={s.tone} className="h-full w-full" priority={k === 0} sizes="(min-width:1024px) 60vw, 100vw" />
          </div>
        ))}
        <div className="absolute inset-x-0 bottom-0 z-10 flex items-end justify-between gap-3 bg-gradient-to-t from-black/60 to-transparent p-5 text-white">
          <p className="text-sm font-medium" aria-live="polite">{slides[i]?.label}</p>
          <div className="flex items-center gap-1.5">
            <button type="button" onClick={() => go(i - 1)} aria-label="Previous slide" className="grid h-9 w-9 place-items-center rounded-full bg-white/20 backdrop-blur hover:bg-white/35"><ChevronLeft className="h-5 w-5" /></button>
            <button type="button" onClick={() => setPaused((v) => !v)} aria-label={paused ? "Play slideshow" : "Pause slideshow"} className="grid h-9 w-9 place-items-center rounded-full bg-white/20 backdrop-blur hover:bg-white/35">{paused ? <Play className="h-4 w-4" /> : <Pause className="h-4 w-4" />}</button>
            <button type="button" onClick={() => go(i + 1)} aria-label="Next slide" className="grid h-9 w-9 place-items-center rounded-full bg-white/20 backdrop-blur hover:bg-white/35"><ChevronRight className="h-5 w-5" /></button>
          </div>
        </div>
      </div>
      <div className="mt-4 flex justify-center gap-2" role="tablist" aria-label="Choose slide">
        {slides.map((s, k) => (<button key={s.key} type="button" role="tab" aria-selected={k === i} aria-label={`Slide ${k + 1}`} onClick={() => go(k)} className={`h-2 rounded-full transition-all ${k === i ? "w-8 bg-accent" : "w-2 bg-primary/25 hover:bg-primary/45"}`} />))}
      </div>
    </div>
  );
}
