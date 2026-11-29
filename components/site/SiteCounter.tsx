"use client";
import { useEffect, useRef, useState } from "react";

const SPLIT = /^([^\d]*)(\d[\d,]*(?:\.\d+)?)(.*)$/;

/** Counts a figure such as "1,200+" or "98%" up from zero once it scrolls into view. Shows the final text without JS or with reduced motion. */
export function SiteCounter({ value }: { value: string }) {
  const m = SPLIT.exec(value);
  const ref = useRef<HTMLSpanElement>(null);
  const target = m ? Number(m[2]!.replace(/,/g, "")) : NaN;
  const decimals = m && m[2]!.includes(".") ? m[2]!.split(".")[1]!.length : 0;
  const grouped = m ? m[2]!.includes(",") : false;
  const [n, setN] = useState(target);
  useEffect(() => {
    const el = ref.current;
    if (!el || !m || Number.isNaN(target) || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    let raf = 0;
    const io = new IntersectionObserver(([e]) => {
      if (!e?.isIntersecting) return;
      io.disconnect();
      const t0 = performance.now();
      const tick = (t: number) => {
        const k = Math.min(1, (t - t0) / 1400);
        setN(target * (1 - Math.pow(1 - k, 3)));
        if (k < 1) raf = requestAnimationFrame(tick);
      };
      raf = requestAnimationFrame(tick);
    }, { threshold: 0.5 });
    io.observe(el);
    return () => { io.disconnect(); if (raf) cancelAnimationFrame(raf); };
  }, [m, target]);
  if (!m) return <>{value}</>;
  const text = grouped ? n.toLocaleString("en-IN", { minimumFractionDigits: decimals, maximumFractionDigits: decimals }) : n.toFixed(decimals);
  return <span ref={ref} className="tabular-nums">{m[1]}{text}{m[3]}</span>;
}
