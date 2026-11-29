"use client";
import { useEffect, useRef, useState, type ElementType, type ReactNode } from "react";

/** Adds data-visible="true" the first time the block scrolls into view. `delay` 1-4 staggers siblings. */
export function Reveal({ children, delay, as: Tag = "div", className = "" }: { children: ReactNode; delay?: 1 | 2 | 3 | 4; as?: ElementType; className?: string }) {
  const ref = useRef<HTMLElement>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => { if (e?.isIntersecting) { setSeen(true); io.disconnect(); } }, { threshold: 0.12, rootMargin: "0px 0px -6% 0px" });
    io.observe(el);
    return () => io.disconnect();
  }, []);
  return <Tag ref={ref} data-visible={seen ? "true" : "false"} className={`dq-reveal ${delay ? `dq-delay-${delay}` : ""} ${className}`}>{children}</Tag>;
}
