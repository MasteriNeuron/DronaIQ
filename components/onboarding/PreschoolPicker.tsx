"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import { ExternalLink } from "lucide-react";
import { PRESCHOOL_DESIGNS, PRESCHOOL_SHOWCASE } from "@/lib/site/preschool/catalog";

/**
 * Pick one of the pre-school designs. Each card opens the full design on the sample pre-school in a new tab. A design
 * another pre-school in the district already uses is shown faded and cannot be picked.
 */
export function PreschoolPicker({ value, district, state, onChange }: { value: string; district: string; state: string; onChange: (id: string) => void }) {
  const [set, setSet] = useState<"all" | "themed" | "kit">("all");
  const [taken, setTaken] = useState<string[]>([]);
  useEffect(() => {
    if (!district || !state) return;
    const ctl = new AbortController();
    fetch(`/api/onboarding/designs-taken?district=${encodeURIComponent(district)}&state=${encodeURIComponent(state)}`, { signal: ctl.signal })
      .then((r) => (r.ok ? r.json() : { taken: [] }))
      .then((j: { taken: string[] }) => setTaken(j.taken.filter((k) => k.startsWith("preschool:")).map((k) => k.slice(10))))
      .catch(() => {});
    return () => ctl.abort();
  }, [district, state]);
  const list = PRESCHOOL_DESIGNS.filter((d) => set === "all" || d.set === set);
  const tab = (id: typeof set, label: string) => (
    <button type="button" onClick={() => setSet(id)} aria-pressed={set === id} className={`rounded-full px-4 py-1.5 text-sm font-semibold ${set === id ? "bg-adm-navy text-white" : "bg-white text-adm-navy ring-1 ring-adm-line"}`}>{label}</button>
  );
  return (
    <div className="mt-4">
      <div className="flex flex-wrap gap-2">
        {tab("all", `All ${PRESCHOOL_DESIGNS.length}`)}{tab("themed", "Themed")}{tab("kit", "Classic")}
      </div>
      <p className="mt-2 text-xs text-adm-mute">★ Premium designs come with Foundation and above, and with your free trial. The Website + Admissions plan includes three of them.</p>
      <ul role="radiogroup" aria-label="Pre-school designs" className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {list.map((d) => {
          const off = taken.includes(d.id), on = value === d.id;
          return (
            <li key={d.id} className="relative">
              <button type="button" role="radio" aria-checked={on} disabled={off} onClick={() => onChange(d.id)}
                className={`block w-full overflow-hidden rounded-xl bg-white text-left ring-1 transition ${on ? "ring-2 ring-adm-gold" : "ring-adm-line hover:ring-adm-navy"} ${off ? "cursor-not-allowed opacity-40" : ""}`}>
                <span className="relative block aspect-[16/10] bg-slate-100">
                  <Image src={`/photos/preschool-designs/${d.id}.webp`} alt="" fill sizes="(min-width: 1024px) 30vw, (min-width: 640px) 45vw, 90vw" className="object-cover object-top" />
                </span>
                <span className="flex items-center justify-between gap-2 px-3 py-2 text-sm">
                  <span className="font-semibold text-adm-navy">{d.n}. {d.name}{PRESCHOOL_SHOWCASE.includes(d.id) ? "" : " ★"}</span>
                  {off ? <span className="text-xs text-adm-mute">Used nearby</span> : null}
                </span>
              </button>
              <a href={`/demo/preschool?design=${d.id}`} target="_blank" rel="noopener" className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-full bg-white/95 px-2.5 py-1 text-xs font-semibold text-adm-navy shadow">
                Open <ExternalLink className="h-3 w-3" aria-hidden /><span className="sr-only">{d.name} as a full page (opens in a new tab)</span>
              </a>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
