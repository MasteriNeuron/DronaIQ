"use client";
import { ExternalLink } from "lucide-react";
import { LOOK_AXES, LOOK_KEYS } from "@/lib/site/look/parse";
import { ACCENT_COMBINATIONS, ACCENT_SETS, ACCENT_STRENGTHS, accentId, parseAccent } from "@/lib/site/design";
import { LOOK_PRESET_COUNT, lookPreset } from "@/lib/site/look/presets";
import { BENTO_GRAPHICS, BENTO_KINDS, BENTO_LAYOUTS, BENTO_STYLES, BUTTON_STYLES, NAV_LAYOUTS, NAV_STYLES, SECTION_AXES, SECTION_KEYS, STUDIOS, parseBento, parseNav, parseSection, parseStudio, parseTopbar, TOPBAR_TICKERS, TOPBAR_EFFECTS, type BentoKind, type SectionKind, type StudioKind } from "@/lib/site/sections/catalog";

export type SectionChoices = Record<(typeof SECTION_KEYS)[number], string>;
export const NO_SECTIONS = Object.fromEntries(SECTION_KEYS.map((k) => [k, ""])) as SectionChoices;

/**
 * Sign-up, step 2: every part of the school website the owner's design files cover, each with all its designs: nav bar,
 * buttons, numbers, why choose us, facilities, admissions, events, clubs, FAQ, campus tour, accreditations, news and
 * alumni, contact and map, footer. "Layout default" leaves the part as the layout draws it. Sections show only what
 * the school fills in later; nothing is shown with sample text. The demo link opens the chosen look on the demo school.
 */
export function SectionPicker({ value, layout, palette, onChange, onPalette }: { value: SectionChoices; layout: string; palette: string; onChange: (v: SectionChoices) => void; /** A ready-made look also sets the colours. */ onPalette?: (id: string) => void }) {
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
  const tbId = (n: number, a: number, e: number) => (a === 1 && e === 1 ? `D${n}` : `D${n}-A${a}-E${e}`);
  const studio = (k: StudioKind) => { const st = STUDIOS[k], d = k === "topbar" ? parseTopbar(value[k]) : parseStudio(value[k]); return box(st.name, k === "topbar" ? `60 designs × ${TOPBAR_TICKERS.length} tickers × ${TOPBAR_EFFECTS.length} effects` : "60 designs", <>
    <select className={sel} aria-label={st.name} value={d?.n ?? ""} onChange={(e) => set(k, e.target.value ? (k === "topbar" ? tbId(Number(e.target.value), d?.ticker ?? 1, d?.effect ?? 1) : `D${e.target.value}`) : "")}><option value="">Layout default</option>{st.layouts.flatMap((l, i) => st.finishes.map((f, j) => <option key={`${i}-${j}`} value={i * 6 + j + 1}>{i * 6 + j + 1}. {l}, {f.toLowerCase()}</option>))}</select>
    {k === "topbar" && d ? <div className="grid grid-cols-2 gap-2"><select className={sel} aria-label="Top bar ticker" value={d.ticker ?? 1} onChange={(e) => set(k, tbId(d.n, Number(e.target.value), d.effect ?? 1))}>{TOPBAR_TICKERS.map((n, i) => <option key={n} value={i + 1}>{n}</option>)}</select>
      <select className={sel} aria-label="Top bar effect" value={d.effect ?? 1} onChange={(e) => set(k, tbId(d.n, d.ticker ?? 1, Number(e.target.value)))}>{TOPBAR_EFFECTS.map((n, i) => <option key={n} value={i + 1}>{n}</option>)}</select></div> : null}</>); };
  const lookBox = () => box("Look: card style, background, motion and fonts", `${LOOK_AXES.lks.names.length} card styles · ${LOOK_AXES.lkb.names.length} backgrounds · ${LOOK_AXES.lka.names.length} motions · ${LOOK_AXES.lkh.names.length} heading and ${LOOK_AXES.lkt.names.length} text fonts. Colours are chosen above.`, <>
    {onPalette ? <select className={sel} aria-label="Ready-made look" defaultValue="" onChange={(e) => { const l = lookPreset(Number(e.target.value)); if (!l) return; onPalette(l.palette); onChange({ ...value, lks: l.lks, lkb: l.lkb, lka: l.lka, lkh: l.lkh, lkt: l.lkt }); }}><option value="">Ready-made look ({LOOK_PRESET_COUNT}): sets everything below and the colours</option>{Array.from({ length: LOOK_PRESET_COUNT }, (_, i) => <option key={i} value={i + 1}>Look {i + 1}</option>)}</select> : null}
    {LOOK_KEYS.map((k) => <select key={k} className={sel} aria-label={LOOK_AXES[k].name} value={value[k]} onChange={(e) => set(k, e.target.value)}><option value="">{LOOK_AXES[k].name}: layout default</option>{LOOK_AXES[k].names.map((n, i) => <option key={`${i}-${n}`} value={i + 1}>{LOOK_AXES[k].name}: {i + 1}. {n}</option>)}</select>)}</>);
  return (
    <details className="mt-6 rounded-2xl border border-adm-line bg-adm-canvas p-4">
      <summary className="cursor-pointer text-sm font-semibold text-adm-navy">Choose every part of your website (optional): nav bar, buttons, 13 sections and the overall look</summary>
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {box("Nav bar", `${NAV_LAYOUTS.length} layouts × ${NAV_STYLES.length} colour styles`, <>
          <select className={sel} aria-label="Nav bar layout" value={nav?.layout ?? ""} onChange={(e) => set("nav", e.target.value ? `a${e.target.value}-s${nav?.style ?? 1}` : "")}><option value="">Layout default</option>{NAV_LAYOUTS.map((n, i) => <option key={n} value={i + 1}>{i + 1}. {n}</option>)}</select>
          {nav ? <select className={sel} aria-label="Nav bar colours" value={nav.style} onChange={(e) => set("nav", `a${nav.layout}-s${e.target.value}`)}>{NAV_STYLES.map((n, i) => <option key={n} value={i + 1}>{n}</option>)}</select> : null}</>)}
        {box("Buttons", `${BUTTON_STYLES.length} designs`, <select className={sel} aria-label="Button design" value={value.btn} onChange={(e) => set("btn", e.target.value)}><option value="">Layout default</option>{BUTTON_STYLES.map(([id, n, g]) => <option key={id} value={id}>{g}: {n}</option>)}</select>)}
        {(["nums", "why", "fac"] as const).map((k) => <div key={k}>{section(k)}</div>)}
        {(Object.keys(BENTO_KINDS) as BentoKind[]).map((k) => <div key={k}>{bento(k)}</div>)}
        {(Object.keys(STUDIOS) as StudioKind[]).map((k) => <div key={k}>{studio(k)}</div>)}
        <div className="sm:col-span-2">{lookBox()}</div>
        <div className="sm:col-span-2">{box("Accent colours", `${ACCENT_SETS.length} colour families × ${ACCENT_STRENGTHS.length} strengths = ${ACCENT_COMBINATIONS} soft colour sets made from your colours: notice categories, academic stages, admission steps, vision and mission, faculty, photo albums.`, accentSelects(value.acc, (v) => set("acc", v), sel))}</div>
      </div>
      <a href={`/demo?${q.toString()}`} target="_blank" rel="noopener" className="mt-3 inline-flex items-center gap-1.5 text-sm font-semibold text-adm-navy underline decoration-adm-gold underline-offset-4">See these choices on the demo school<ExternalLink className="h-3.5 w-3.5" aria-hidden /></a>
    </details>
  );
}

/** Accent colours: a family (or off) and a strength. "" = the default (Classic pastels, Subtle). */
function accentSelects(value: string, onChange: (v: string) => void, sel: string) {
  const a = parseAccent(value || "subtle");
  const fam = a === "off" ? "off" : a ? String(a.set) : "0", str = a && a !== "off" ? a.strength : 2;
  const put = (f: string, st: number) => onChange(f === "off" ? "off" : f === "0" && st === 2 ? "" : accentId({ set: Number(f), strength: st }));
  return <>
    <select className={sel} aria-label="Accent colour family" value={fam} onChange={(e) => put(e.target.value, str)}>
      <option value="off">Off: palette colours only</option>{ACCENT_SETS.map((x, i) => <option key={x[0]} value={String(i)}>{i + 1}. {x[1]}{i === 0 ? " (default)" : ""}</option>)}
    </select>
    {fam !== "off" ? <select className={sel} aria-label="Accent strength" value={str} onChange={(e) => put(fam, Number(e.target.value))}>{ACCENT_STRENGTHS.map((n, i) => <option key={n} value={i + 1}>{n}</option>)}</select> : null}
  </>;
}
