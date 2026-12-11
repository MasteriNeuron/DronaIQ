"use client";
import { useEffect } from "react";

/**
 * Motion for the Look layer: scroll reveal, pointer tilt and spotlight. It only adds classes and sets custom properties
 * through the CSS object model (allowed by the Content-Security-Policy). Without JavaScript, or with "reduce motion" on,
 * nothing is hidden and nothing moves. Studios (class dq-*) and the header are left alone.
 */
export function LookMotion() {
  useEffect(() => {
    const root = document.querySelector<HTMLElement>(".site-root");
    if (!root || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const cardSel = ".surface-paper,.surface-glass,.surface-spotlight";
    const free = (e: Element) => !e.closest('[class^="dq-"]') && !e.closest("header");
    const cleanups: Array<() => void> = [];

    if (root.dataset.lkRv || root.dataset.lkA === "1" || root.dataset.lkA === "8") {
      const els = Array.from(document.querySelectorAll<HTMLElement>(`main :is(${cardSel},h1,h2)`)).filter(free);
      els.forEach((e) => { e.classList.add("lk-rv"); e.style.setProperty("--i", String(Array.prototype.indexOf.call(e.parentElement?.children ?? [], e) % 6)); });
      const show = (t: HTMLElement) => { t.style.transitionDelay = `${Number(t.style.getPropertyValue("--i")) * 70}ms`; t.classList.add("lk-in"); };
      const io = new IntersectionObserver((es) => es.forEach((x) => { if (x.isIntersecting) { show(x.target as HTMLElement); io.unobserve(x.target); } }), { rootMargin: "0px 0px -5% 0px" });
      els.forEach((e) => io.observe(e));
      // Safety net: anything still hidden after a moment is shown, so a missed observer never leaves a blank section.
      const t = window.setTimeout(() => els.forEach((e) => { if (!e.classList.contains("lk-in")) show(e); }), 6000);
      cleanups.push(() => { io.disconnect(); window.clearTimeout(t); els.forEach((e) => e.classList.remove("lk-rv", "lk-in")); });
    }

    const tilt = root.dataset.lkA === "4", spot = root.dataset.lkA === "6" || root.dataset.lkS === "16";
    if (tilt || spot) {
      const move = (e: MouseEvent) => {
        const c = (e.target as Element | null)?.closest?.(cardSel) as HTMLElement | null;
        if (!c || !free(c)) return;
        const r = c.getBoundingClientRect();
        if (spot) { c.style.setProperty("--lk-mx", `${e.clientX - r.left}px`); c.style.setProperty("--lk-my", `${e.clientY - r.top}px`); }
        if (tilt) { c.style.setProperty("--lk-ry", `${((e.clientX - r.left) / r.width - 0.5) * 12}deg`); c.style.setProperty("--lk-rx", `${(0.5 - (e.clientY - r.top) / r.height) * 10}deg`); }
      };
      const out = (e: MouseEvent) => { const c = (e.target as Element | null)?.closest?.(cardSel) as HTMLElement | null; if (c) { c.style.setProperty("--lk-rx", "0deg"); c.style.setProperty("--lk-ry", "0deg"); } };
      document.addEventListener("mousemove", move); document.addEventListener("mouseout", out);
      cleanups.push(() => { document.removeEventListener("mousemove", move); document.removeEventListener("mouseout", out); });
    }
    return () => cleanups.forEach((f) => f());
  }, []);
  return null;
}
