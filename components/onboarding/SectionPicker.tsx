"use client";
import { ExternalLink } from "lucide-react";
import { BENTO_GRAPHICS, BENTO_KINDS, BENTO_LAYOUTS, BENTO_STYLES, BUTTON_STYLES, NAV_LAYOUTS, NAV_STYLES, SECTION_AXES, SECTION_KEYS, STUDIOS, parseBento, parseNav, parseSection, parseStudio, type BentoKind, type SectionKind, type StudioKind } from "@/lib/site/sections/catalog";

export type SectionChoices = Record<(typeof SECTION_KEYS)[number], string>;
export const NO_SECTIONS = Object.fromEntries(SECTION_KEYS.map((k) => [k, ""])) as SectionChoices;

/**
 * Sign-up, step 2: every part of the school website the owner's design files cover, each with all its designs: nav bar,
 * buttons, numbers, why choose us, facilities, admissions, events, clubs, FAQ, campus tour, accreditations, news and
 * alumni, contact and map, footer. "Layout default" leaves the part as the layout draws it. Sections show only what
 * the school fills in later; nothing is shown with sample text. The demo link opens the chosen look on the demo school.
 */
export function SectionPicker({ value, layout, palette, onChange }: { value: SectionChoices; layout: string; palette: string; onChange: (v: SectionChoices) => void }) {
  const set = (k: keyof SectionChoices, v: string) => onChange({ ...value, [k]: v });
  const sel = "mt-1 w-full rounded-lg border border-adm-line bg-white px-2 py-1.5 text-sm";
  const nav = parseNav(value.nav);
  const q = new URLSearchParams({ layout, palette, ...Object.fromEntries(Object.entries(value).filter(([, v]) => v)) });
  const box = (title: string, note: string, kids: React.ReactNode) => (
    <div className="rounded-xl border border-adm-line bg-white/70 p-3"><p className="text-sm font-semibold text-adm-navy">{title}</p><p className="text-xs text-adm-mute">{note}</p>{kids}</div>
  );
  const section = (k: SectionKind) => { const ax = SECTION_AXES[k], d = parseSection(k, value[k]); return box(ax.name, `${ax.layouts.length} layouts × ${ax.visuals.length} visuals`, <>
    <select className={sel} aria-label={`${ax.name} layout`} value={d?.layout ?? ""} onChange={(e) => set(k, e.target.value ? `L${e.target.value}-V${d?.visual ?? 1}` : "")}><option value="">Layout default</option>{ax.layouts.map((n, i) => <option key={n} value={i + 1}>{i + 1}. {n}</option>)}</select>
    {d ? <select className={sel} aria-label={`${ax.name} visual`} value={d.visual} onChange={(e) => set(k, `L${d.layout}-V${e.target.value}`)}>{ax.visuals.map((n, i) => <option key={n} value={i + 1}>{i + 1}. {n}</option>)}</select> : null}</>); };
  const bento = (k: BentoKind) => { const d = parseBento(value[k]), id = (l: number, s: number, g: number) => `L${l}-S${s}-G${g}`; return box(BENTO_KINDS[k], `${BENTO_LAYOUTS.length} layouts × ${BENTO_STYLES.length} styles × ${BENTO_GRAPHICS.length} backgrounds`, <>
    <select className={sel} aria-label={`${BENTO_KINDS[k]} layout`} value={d?.layout ?? ""} onChange={(e) => set(k, e.target.value ? id(Number(e.target.value), d?.style ?? 1, d?.graphic ?? 1) : "")}><option value="">Layout default</option>{BENTO_LAYOUTS.map((n, i) => <option key={n} value={i + 1}>{i + 1}. {n}</option>)}</select>
    {d ? <div className="grid grid-cols-2 gap-2"><select className={sel} aria-label={`${BENTO_KINDS[k]} style`} value={d.style} onChange={(e) => set(k, id(d.layout, Number(e.target.value), d.graphic))}>{BENTO_STYLES.map((n, i) => <option key={n} value={i + 1}>{n}</option>)}</select>
      <select className={sel} aria-label={`${BENTO_KINDS[k]} background`} value={d.graphic} onChange={(e) => set(k, id(d.layout, d.style, Number(e.target.value)))}>{BENTO_GRAPHICS.map((n, i) => <option key={n} value={i + 1}>{n}</option>)}</select></div> : null}</>); };
  const studio = (k: StudioKind) => { const d = parseStudio(value[k]), st = STUDIOS[k]; return box(st.name, "60 designs", (
    <select className={sel} aria-label={st.name} value={d?.n ?? ""} onChange={(e) => set(k, e.target.value ? `D${e.target.value}` : "")}><option value="">Layout default</option>{st.layouts.flatMap((l, i) => st.finishes.map((f, j) => <option key={`${i}-${j}`} value={i * 6 + j + 1}>{i * 6 + j + 1}. {l}, {f.toLowerCase()}</option>))}</select>)); };
  return (
    <details className="mt-6 rounded-2xl border border-adm-line bg-adm-canvas p-4">
      <summary className="cursor-pointer text-sm font-semibold text-adm-navy">Choose every part of your website (optional): nav bar, buttons and 12 sections</summary>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {box("Nav bar", `${NAV_LAYOUTS.length} layouts × ${NAV_STYLES.length} colour styles`, <>
          <select className={sel} aria-label="Nav bar layout" value={nav?.layout ?? ""} onChange={(e) => set("nav", e.target.value ? `a${e.target.value}-s${nav?.style ?? 1}` : "")}><option value="">Layout default</option>{NAV_LAYOUTS.map((n, i) => <option key={n} value={i + 1}>{i + 1}. {n}</option>)}</select>
          {nav ? <select className={sel} aria-label="Nav bar colours" value={nav.style} onChange={(e) => set("nav", `a${nav.layout}-s${e.target.value}`)}>{NAV_STYLES.map((n, i) => <option key={n} value={i + 1}>{n}</option>)}</select> : null}</>)}
        {box("Buttons", `${BUTTON_STYLES.length} designs`, <select className={sel} aria-label="Button design" value={value.btn} onChange={(e) => set("btn", e.target.value)}><option value="">Layout default</option>{BUTTON_STYLES.map(([id, n, g]) => <option key={id} value={id}>{g}: {n}</option>)}</select>)}
        {(["nums", "why", "fac"] as const).map((k) => <div key={k}>{section(k)}</div>)}
        {(Object.keys(BENTO_KINDS) as BentoKind[]).map((k) => <div key={k}>{bento(k)}</div>)}
        {(Object.keys(STUDIOS) as StudioKind[]).map((k) => <div key={k}>{studio(k)}</div>)}
      </div>
      <a href={`/demo?${q.toString()}`} target="_blank" rel="noopener" className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-adm-navy underline decoration-adm-gold underline-offset-4">See these choices on the demo school<ExternalLink className="h-3.5 w-3.5" aria-hidden /></a>
    </details>
  );
}
