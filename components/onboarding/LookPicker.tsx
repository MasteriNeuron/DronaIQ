"use client";
import { isPremiumPalette } from "@/lib/site/premium";
import { useEffect, useState } from "react";
import Image from "next/image";
import { ExternalLink } from "lucide-react";
import { ALL_PALETTE_SEEDS, LAB_PALETTE_SEEDS, LAYOUTS, PALETTE_COUNT, buildPalette, layoutDef, type LayoutId } from "@/lib/site/design";

const EVERY_SEED = [...ALL_PALETTE_SEEDS, ...LAB_PALETTE_SEEDS];

const key = (l: string, p: string) => `${l}:${p}`;

/**
 * Step 2 of sign-up: pick a layout, then a colour palette, and open any combination as a full live site before deciding.
 * Designs already used by a school in the same district are shown but cannot be picked, so neighbouring schools never look alike.
 * Swatches are SVG fills (the Content-Security-Policy blocks style attributes).
 */
export function LookPicker({ layout, palette, district, state, onChange }: {
  layout: string; palette: string; district: string; state: string;
  onChange: (next: { layout: string; palette: string }) => void;
}) {
  const [taken, setTaken] = useState<string[]>([]);
  const [more, setMore] = useState(false);
  const def = layoutDef(layout as LayoutId);

  useEffect(() => {
    if (!district || !state) return;
    const ctl = new AbortController();
    fetch(`/api/onboarding/designs-taken?district=${encodeURIComponent(district)}&state=${encodeURIComponent(state)}`, { signal: ctl.signal })
      .then((r) => (r.ok ? r.json() : { taken: [] }))
      .then((j: { taken: string[] }) => setTaken(j.taken))
      .catch(() => { /* offline or aborted: the server re-checks on submit */ });
    return () => ctl.abort();
  }, [district, state]);

  const isTaken = (l: string, p: string) => taken.includes(key(l, p));
  const firstFree = (l: string) => layoutDef(l as LayoutId).palettes.find((p) => !isTaken(l, p[0]))?.[0] ?? layoutDef(l as LayoutId).palettes[0]![0];
  const pickLayout = (l: string) => onChange({ layout: l, palette: isTaken(l, palette) || !layoutDef(l as LayoutId).palettes.some((p) => p[0] === palette) ? firstFree(l) : palette });
  const paletteName = EVERY_SEED.find((s) => s[0] === palette)?.[1] ?? palette;
  const chosenTaken = isTaken(layout, palette);

  const swatch = (id: string, name: string) => {
    const p = buildPalette(EVERY_SEED.find((s) => s[0] === id)!);
    const off = isTaken(layout, id);
    const premium = isPremiumPalette(id);
    const label = `${name}${premium ? " (premium)" : ""}`;
    return (
      <li key={id} className="relative">
        <button type="button" role="radio" aria-checked={palette === id} disabled={off} onClick={() => onChange({ layout, palette: id })}
          title={off ? `${label}: used by a school in your district` : label} aria-label={off ? `${label}, used by a school in your district` : label}
          className={`grid h-10 w-10 place-items-center rounded-full ${palette === id ? "ring-2 ring-adm-gold ring-offset-2" : ""} ${off ? "cursor-not-allowed opacity-40" : ""}`}>
          <svg viewBox="0 0 20 20" className="h-9 w-9" aria-hidden>
            <circle cx="10" cy="10" r="9.5" fill={p.primary} />
            <path d="M10 .5a9.5 9.5 0 0 1 0 19z" fill={p.accent} />
            <circle cx="10" cy="10" r="9.5" fill="none" stroke={p.line} />
            {off ? <path d="M4 16 16 4" stroke="#fff" strokeWidth="2" /> : null}
          </svg>
        </button>
        {premium ? <span aria-hidden className="pointer-events-none absolute -right-0.5 -top-0.5 grid h-4 w-4 place-items-center rounded-full bg-adm-gold text-[0.55rem] font-bold text-white ring-2 ring-white">★</span> : null}
      </li>
    );
  };

  return (
    <div>
      <h2 className="mt-6 text-sm font-semibold text-adm-navy">1. Choose a layout</h2>
      <div role="radiogroup" aria-label="Layout" className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {LAYOUTS.map((l) => (
          <button key={l.id} type="button" role="radio" aria-checked={layout === l.id} onClick={() => pickLayout(l.id)}
            className={`overflow-hidden rounded-xl border-2 bg-white text-left transition-colors ${layout === l.id ? "border-adm-gold ring-2 ring-adm-gold/40" : "border-adm-line hover:border-adm-navy/40"}`}>
            <Image src={`/photos/site-designs/${l.id}.webp`} alt="" width={480} height={300} sizes="(min-width:1024px) 18rem, (min-width:640px) 45vw, 100vw" className="aspect-[16/10] w-full object-cover object-top" />
            <span className="block p-3"><span className="block text-sm font-semibold text-adm-navy">{l.name}</span><span className="mt-0.5 block text-xs text-adm-mute">{l.blurb}</span></span>
          </button>
        ))}
      </div>

      <h2 className="mt-8 text-sm font-semibold text-adm-navy">2. Choose colours for {def.name}</h2>
      <ul role="radiogroup" aria-label={`Colours for ${def.name}`} className="mt-3 flex flex-wrap gap-2">{def.palettes.map((p) => swatch(p[0], p[1]))}</ul>
      <button type="button" onClick={() => setMore((m) => !m)} aria-expanded={more} className="mt-3 text-sm font-medium text-adm-navy underline underline-offset-4">
        {more ? "Show fewer colours" : `See all ${PALETTE_COUNT} colour palettes`}
      </button>
      {more ? (
        <div className="mt-3 space-y-3 rounded-xl border border-adm-line bg-white p-4">
          {LAYOUTS.filter((l) => l.id !== layout).map((l) => (
            <div key={l.id}>
              <p className="text-xs text-adm-mute">Made for {l.name}</p>
              <ul role="radiogroup" aria-label={`Colours made for ${l.name}`} className="mt-1.5 flex flex-wrap gap-2">{l.palettes.map((p) => swatch(p[0], p[1]))}</ul>
            </div>
          ))}
          <div>
            <p className="text-xs text-adm-mute">{LAB_PALETTE_SEEDS.length} more colour combinations</p>
            <ul role="radiogroup" aria-label="More colour combinations" className="mt-1.5 flex flex-wrap gap-2">{LAB_PALETTE_SEEDS.map((p) => swatch(p[0], p[1]))}</ul>
          </div>
        </div>
      ) : null}

      <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-adm-line bg-white px-4 py-3">
        <p className="text-sm"><span className="text-adm-mute">Your design: </span><b className="text-adm-navy">{def.name}</b> with <b className="text-adm-navy">{paletteName}</b></p>
        <a href={`/demo?layout=${layout}&palette=${palette}`} target="_blank" rel="noopener" className="inline-flex items-center gap-1.5 text-sm font-semibold text-adm-navy underline underline-offset-4">
          Open it as a full website<ExternalLink className="h-4 w-4" aria-hidden />
        </a>
      </div>
      <p className="mt-2 text-xs text-adm-mute">★ Premium colours come with Foundation and above, and with your free trial. The Website + Admissions plan includes three of them.</p>
      {taken.length > 0 ? <p className="mt-2 text-xs text-adm-mute">Faded colours are already used by a school in your district, so yours stays unique.</p> : null}
      {chosenTaken ? <p role="alert" className="mt-2 text-sm text-red-700">A school in your district already uses this exact design. Pick another colour.</p> : null}
    </div>
  );
}
