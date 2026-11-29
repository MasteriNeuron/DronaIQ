"use client";

import { useCallback, useEffect, useState, type FocusEvent } from "react";
import { ChevronLeft, ChevronRight, Pause, Play } from "lucide-react";
import { PhotoView } from "./PhotoView";
import type { Scene, Tone } from "@/lib/site/school/aarohan";

type Slide = { key: string; label: string; scene: Scene; tone: Tone; src: string | null };
const AUTOPLAY_MS = 5600;

/** Cinematic school carousel with explicit pause state, keyboard controls, and reduced-motion support. */
export function HeroSlider({ slides }: { slides: Slide[] }) {
  const [index, setIndex] = useState(0);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [manuallyPaused, setManuallyPaused] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const go = useCallback((next: number) => {
    if (slides.length) setIndex((next + slides.length) % slides.length);
  }, [slides.length]);

  useEffect(() => {
    const preference = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReducedMotion(preference.matches);
    update();
    preference.addEventListener("change", update);
    return () => preference.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    if (hovered || focused || manuallyPaused || reducedMotion || slides.length < 2) return;
    const timer = window.setTimeout(() => setIndex((current) => (current + 1) % slides.length), AUTOPLAY_MS);
    return () => window.clearTimeout(timer);
  }, [focused, hovered, index, manuallyPaused, reducedMotion, slides.length]);

  if (!slides.length) return null;

  const onBlur = (event: FocusEvent<HTMLDivElement>) => {
    if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false);
  };
  const paused = hovered || focused || manuallyPaused || reducedMotion;

  return (
    <div
      className="hero-carousel"
      role="region"
      aria-label="School photographs"
      aria-roledescription="carousel"
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => setHovered(false)}
      onFocus={() => setFocused(true)}
      onBlur={onBlur}
    >
      <div className="hero-stage">
        <span className="hero-stage__corner hero-stage__corner--top" aria-hidden="true" />
        <span className="hero-stage__corner hero-stage__corner--bottom" aria-hidden="true" />
        {slides.map((slide, slideIndex) => (
          <div
            key={slide.key}
            className="hero-stage__slide"
            data-active={slideIndex === index}
            aria-hidden={slideIndex !== index}
          >
            <PhotoView
              src={slide.src}
              label={slide.label}
              scene={slide.scene}
              tone={slide.tone}
              className="hero-stage__photo"
              priority={slideIndex === 0}
              sizes="(min-width:1024px) 55vw, 100vw"
              tag={false}
            />
          </div>
        ))}
        <div className="hero-stage__scrim" aria-hidden="true" />
        <div className="hero-stage__caption">
          <div aria-live="polite" aria-atomic="true">
            <p className="hero-stage__caption-kicker">A day at Drona</p>
            <p className="hero-stage__caption-title">{slides[index]?.label}</p>
          </div>
          <p className="hero-stage__count" aria-label={`Slide ${index + 1} of ${slides.length}`}>
            <span>{String(index + 1).padStart(2, "0")}</span><span aria-hidden="true"> / </span>{String(slides.length).padStart(2, "0")}
          </p>
        </div>
        <div className="hero-stage__controls" aria-label="Carousel controls">
          <button type="button" onClick={() => go(index - 1)} aria-label="Previous slide" className="hero-stage__control"><ChevronLeft aria-hidden="true" /></button>
          <button
            type="button"
            onClick={() => setManuallyPaused((value) => !value)}
            aria-label={manuallyPaused ? "Play slideshow" : "Pause slideshow"}
            aria-pressed={manuallyPaused}
            className="hero-stage__control"
          >
            {manuallyPaused ? <Play aria-hidden="true" /> : <Pause aria-hidden="true" />}
          </button>
          <button type="button" onClick={() => go(index + 1)} aria-label="Next slide" className="hero-stage__control"><ChevronRight aria-hidden="true" /></button>
        </div>
        <div className="hero-progress" aria-hidden="true">
          <span key={index} className="hero-progress__fill" data-paused={paused} />
        </div>
      </div>
      <div className="hero-carousel__navigation" role="group" aria-label="Choose a school photograph">
        {slides.map((slide, slideIndex) => (
          <button
            key={slide.key}
            type="button"
            aria-label={`Show slide ${slideIndex + 1}: ${slide.label}`}
            aria-pressed={slideIndex === index}
            onClick={() => go(slideIndex)}
            className="hero-carousel__dot"
          >
            <span aria-hidden="true">{String(slideIndex + 1).padStart(2, "0")}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
