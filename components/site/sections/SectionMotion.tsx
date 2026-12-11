"use client";
import { useEffect } from "react";

/**
 * Brings the website sections to life without inline style attributes (the CSP blocks them): per-item CSS values come
 * in data-vars ("--w:98%;--o:3.2") and are set through the CSS object model; panels get "on" when they scroll into
 * view, and numbers count up. Visitors who prefer reduced motion see the final state at once.
 */
export function SectionMotion() {
  useEffect(() => {
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    for (const el of document.querySelectorAll<HTMLElement | SVGElement>(".site-root [data-vars]")) {
      for (const decl of (el.getAttribute("data-vars") ?? "").split(";")) {
        const i = decl.indexOf(":");
        if (i > 0) el.style.setProperty(decl.slice(0, i).trim(), decl.slice(i + 1).trim());
      }
    }
    const fmt = (v: number, d: number) => (d ? v.toFixed(d) : Math.round(v).toLocaleString("en-IN"));
    const play = (box: Element) => {
      box.classList.add("on");
      const nums = [...box.querySelectorAll<HTMLElement>("[data-to]")];
      if (reduce || !nums.length) return;
      const t0 = performance.now();
      const step = (t: number) => {
        const p = Math.min((t - t0) / 1400, 1), e = 1 - Math.pow(1 - p, 4);
        for (const n of nums) n.textContent = fmt(Number(n.dataset.to) * e, Number(n.dataset.dec ?? 0));
        if (p < 1) requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    };
    const boxes = document.querySelectorAll(".dqn .panel, .dqw .grid, .dqf .grid");
    if (!("IntersectionObserver" in window)) { boxes.forEach(play); return; }
    const io = new IntersectionObserver((entries) => { for (const e of entries) if (e.isIntersecting) { play(e.target); io.unobserve(e.target); } }, { threshold: 0.25 });
    boxes.forEach((b) => io.observe(b));
    return () => io.disconnect();
  }, []);
  return null;
}
