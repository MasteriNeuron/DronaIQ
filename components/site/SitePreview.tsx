"use client";
import { useEffect, useState, type MouseEvent } from "react";
import { Palette as PaletteIcon } from "lucide-react";
import { BENTO_GRAPHICS, BENTO_KINDS, BENTO_LAYOUTS, BENTO_STYLES, BUTTON_STYLES, NAV_COUNT, NAV_LAYOUTS, NAV_STYLES, SECTION_AXES, SECTION_KEYS, STUDIOS, parseBento, parseNav, parseSection, parseStudio, parseTopbar, TOPBAR_TICKERS, TOPBAR_EFFECTS, type BentoKind, type SectionKind, type StudioKind } from "@/lib/site/sections/catalog";
import { ACCENT_COMBINATIONS, ACCENT_SETS, ACCENT_STRENGTHS, accentId, parseAccent, ALL_PALETTE_SEEDS, DESIGN_COMBINATIONS, LAB_PALETTE_SEEDS, LAYOUTS, PALETTE_COUNT, buildPalette, designStyle, layoutDef, type LayoutId } from "@/lib/site/design";
import { LOOK_AXES, LOOK_KEYS } from "@/lib/site/look/parse";
import { LOOK_PRESET_COUNT, lookPreset } from "@/lib/site/look/presets";
import { READY_HEROES } from "@/lib/site/heroes/catalog";
import { HX_BUTTONS, HX_FINISHES, HX_HIGHLIGHTS, HX_LAYOUTS, HX_OVERLAYS, parseHx } from "@/lib/site/heroes/studio";

const EVERY_SEED = [...ALL_PALETTE_SEEDS, ...LAB_PALETTE_SEEDS];

/**
 * The theme picker on sandbox schools (brand_config.allowThemePreview). Colours change instantly in the browser: the page-root
 * variables are set through the CSS object model (allowed by the Content-Security-Policy) and the address bar is updated, with
 * no page reload. Changing layout is a full page load (a plain link, never next/link): the page's colours sit in a <style>
 * carrying the request's CSP nonce, and a client-side navigation would bring a new nonce that the already-loaded page's
 * policy rejects, leaving the swatches and the school's colours blank.
 * Every swatch is also a plain link, so the picker still works without JavaScript.
 */
/** Query keys kept across every picker link, so choosing a palette never drops the hero or section designs. */
const KEEP = ["hero", ...SECTION_KEYS] as const;

/** A studio hero id with one of its options changed (each option is written out, so the choice survives defaults changing). */
function hxId(c: NonNullable<ReturnType<typeof parseHx>>, ch: Partial<{ overlay: number; button: number; highlight: number }>): string {
  const o = { overlay: c.overlay, button: c.button, highlight: c.highlight, ...ch };
  return `hx-${c.layout.n}-${c.finish}-o${o.overlay + 1}-b${o.button + 1}-h${o.highlight + 1}`;
}

export function SitePreview({ layoutId, paletteId, hindi, options = {} }: { layoutId: LayoutId; paletteId: string; hindi: boolean; options?: Record<string, string | undefined> }) {
  const [current, setCurrent] = useState(paletteId);
  // A new palette from the server (after a layout change) becomes the current one.
  const [served, setServed] = useState(paletteId);
  if (served !== paletteId) { setServed(paletteId); setCurrent(paletteId); }
  const layout = layoutDef(layoutId);
  const name = EVERY_SEED.find((s) => s[0] === current)?.[1] ?? current;

  // After the server renders a new layout or palette, its <style> already matches: drop any colours set here.
  useEffect(() => {
    const root = document.querySelector<HTMLElement>(".site-root");
    if (root) for (let i = root.style.length - 1; i >= 0; i--) { const k = root.style.item(i); if (k.startsWith("--")) root.style.removeProperty(k); }
  }, [layoutId, paletteId]);

  const href = (layout: string, palette: string) => {
    const q = new URLSearchParams();
    if (hindi) q.set("lang", "hi");
    q.set("layout", layout);
    q.set("palette", palette);
    for (const k of KEEP) if (options[k]) q.set(k, options[k]!);
    return `?${q.toString()}`;
  };
  /** A design option change is a full page load (the server draws it). An empty value removes the option. */
  const setOption = (k: (typeof KEEP)[number], v: string) => {
    const q = new URLSearchParams(href(layoutId, current).slice(1));
    if (v) q.set(k, v); else q.delete(k);
    window.location.assign(`?${q.toString()}`);
  };
  const nav = parseNav(options.nav);
  const hx = parseHx(options.hero);
  const bento = (k: BentoKind) => {
    const d = parseBento(options[k]), id = (l: number, s: number, g: number) => `L${l}-S${s}-G${g}`;
    return (
      <div key={k} className="mt-3">
        <p className="text-[11px] font-semibold text-muted">{BENTO_KINDS[k]} ({BENTO_LAYOUTS.length} layouts × {BENTO_STYLES.length} styles × {BENTO_GRAPHICS.length} backgrounds)</p>
        <select className={sel} aria-label={`${BENTO_KINDS[k]} layout`} value={d?.layout ?? ""} onChange={(e) => setOption(k, e.target.value ? id(Number(e.target.value), d?.style ?? 1, d?.graphic ?? 1) : "")}>
          <option value="">Off</option>{BENTO_LAYOUTS.map((n, i) => <option key={n} value={i + 1}>{i + 1}. {n}</option>)}
        </select>
        {d ? <><select className={sel} aria-label={`${BENTO_KINDS[k]} style`} value={d.style} onChange={(e) => setOption(k, id(d.layout, Number(e.target.value), d.graphic))}>{BENTO_STYLES.map((n, i) => <option key={n} value={i + 1}>{n}</option>)}</select>
          <select className={sel} aria-label={`${BENTO_KINDS[k]} background`} value={d.graphic} onChange={(e) => setOption(k, id(d.layout, d.style, Number(e.target.value)))}>{BENTO_GRAPHICS.map((n, i) => <option key={n} value={i + 1}>{n}</option>)}</select></> : null}
      </div>
    );
  };
  const tbId = (n: number, a: number, e: number) => (a === 1 && e === 1 ? `D${n}` : `D${n}-A${a}-E${e}`);
  const studio = (k: StudioKind) => {
    const st = STUDIOS[k], d = k === "topbar" ? parseTopbar(options[k]) : parseStudio(options[k]);
    return (
      <div key={k} className="mt-3">
        <p className="text-[11px] font-semibold text-muted">{st.name} (60 designs)</p>
        <select className={sel} aria-label={st.name} value={d?.n ?? ""} onChange={(e) => setOption(k, e.target.value ? (k === "topbar" ? tbId(Number(e.target.value), d?.ticker ?? 1, d?.effect ?? 1) : `D${e.target.value}`) : "")}>
          <option value="">Off</option>{st.layouts.flatMap((l, i) => st.finishes.map((f, j) => <option key={`${i}-${j}`} value={i * 6 + j + 1}>{i * 6 + j + 1}. {l}, {f.toLowerCase()}</option>))}
        </select>
        {k === "topbar" && d ? <><select className={sel} aria-label="Top bar ticker" value={d.ticker ?? 1} onChange={(e) => setOption(k, tbId(d.n, Number(e.target.value), d.effect ?? 1))}>{TOPBAR_TICKERS.map((n, i) => <option key={n} value={i + 1}>{n}</option>)}</select>
          <select className={sel} aria-label="Top bar effect" value={d.effect ?? 1} onChange={(e) => setOption(k, tbId(d.n, d.ticker ?? 1, Number(e.target.value)))}>{TOPBAR_EFFECTS.map((n, i) => <option key={n} value={i + 1}>{n}</option>)}</select></> : null}
      </div>
    );
  };
  const sel = "mt-1 w-full rounded-lg border border-line bg-bg px-2 py-1.5 text-sm text-fg";
  const section = (k: SectionKind) => {
    const ax = SECTION_AXES[k], d = parseSection(k, options[k]);
    return (
      <div key={k} className="mt-3">
        <p className="text-[11px] font-semibold text-muted">{ax.name} ({ax.layouts.length} layouts × {ax.visuals.length} visuals)</p>
        <select className={sel} aria-label={`${ax.name} layout`} value={d?.layout ?? ""} onChange={(e) => setOption(k, e.target.value ? `L${e.target.value}-V${d?.visual ?? 1}` : "")}>
          <option value="">Off</option>{ax.layouts.map((n, i) => <option key={n} value={i + 1}>{i + 1}. {n}</option>)}
        </select>
        {d ? <select className={sel} aria-label={`${ax.name} visual`} value={d.visual} onChange={(e) => setOption(k, `L${d.layout}-V${e.target.value}`)}>
          {ax.visuals.map((n, i) => <option key={n} value={i + 1}>{i + 1}. {n}</option>)}
        </select> : null}
      </div>
    );
  };

  const pick = (e: MouseEvent<HTMLAnchorElement>, id: string) => {
    const seed = EVERY_SEED.find((s) => s[0] === id);
    const root = document.querySelector<HTMLElement>(".site-root");
    if (!seed || !root || e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    const vars = designStyle({ layout, palette: buildPalette(seed) });
    for (const [k, v] of Object.entries(vars)) if (k.startsWith("--")) root.style.setProperty(k, v);
    setCurrent(id);
    window.history.replaceState(null, "", href(layoutId, id));
  };

  const swatch = (id: string, label: string) => (
    <li key={id}>
      <a href={href(layoutId, id)} onClick={(e) => pick(e, id)} title={label} aria-label={label} aria-current={id === current || undefined}
        className={`sw-${id} block h-9 w-9 rounded-full ${id === current ? "ring-2 ring-accent ring-offset-2" : ""}`} />
    </li>
  );
  /** Look Lab colours: drawn as SVG fills, so the page needs no swatch rule for each of them. */
  const labSwatch = (seed: (typeof LAB_PALETTE_SEEDS)[number]) => {
    const p = buildPalette(seed), id = seed[0];
    return (
      <li key={id}>
        <a href={href(layoutId, id)} onClick={(e) => pick(e, id)} title={seed[1]} aria-label={seed[1]} aria-current={id === current || undefined} className={`block h-9 w-9 rounded-full ${id === current ? "ring-2 ring-accent ring-offset-2" : ""}`}>
          <svg viewBox="0 0 20 20" className="h-9 w-9" aria-hidden><circle cx="10" cy="10" r="9.5" fill={p.primary} /><path d="M10 .5a9.5 9.5 0 0 1 0 19z" fill={p.accent} /><circle cx="10" cy="10" r="9.5" fill="none" stroke={p.line} /></svg>
        </a>
      </li>
    );
  };

  return (
    <nav aria-label="Theme preview" className="fixed bottom-16 right-3 z-50 md:bottom-5 md:left-5 md:right-auto">
      <details className="site-preview group rounded-2xl border border-line bg-bg shadow-lg">
        <summary className="dq-press flex cursor-pointer list-none items-center gap-2 rounded-2xl p-3 text-sm font-semibold text-primary md:px-4 md:py-2">
          <PaletteIcon className="h-5 w-5 text-accent md:h-4 md:w-4" aria-hidden /><span className="sr-only md:not-sr-only">{layout.name} · {name}</span>
        </summary>
        <div className="max-h-[70vh] w-80 overflow-y-auto border-t border-line p-3">
          <p className="text-xs text-muted">{LAYOUTS.length} layouts × {PALETTE_COUNT} colour palettes = {DESIGN_COMBINATIONS.toLocaleString("en-IN")} designs</p>
          <p className="mt-3 text-xs font-semibold text-muted">Made for {layout.name}</p>
          <ul className="mt-2 grid grid-cols-5 gap-2">{layout.palettes.map((p) => swatch(p[0], p[1]))}</ul>
          <details className="mt-3">
            <summary className="cursor-pointer text-xs font-semibold text-primary">All {ALL_PALETTE_SEEDS.length} palettes</summary>
            {LAYOUTS.filter((l) => l.id !== layoutId).map((l) => (
              <div key={l.id} className="mt-2">
                <p className="text-[11px] text-muted">From {l.name}</p>
                <ul className="mt-1 grid grid-cols-5 gap-2">{l.palettes.map((p) => swatch(p[0], p[1]))}</ul>
              </div>
            ))}
          </details>
          <details className="mt-3">
            <summary className="cursor-pointer text-xs font-semibold text-primary">{LAB_PALETTE_SEEDS.length} more colour combinations</summary>
            <ul className="mt-2 grid grid-cols-5 gap-2">{LAB_PALETTE_SEEDS.map(labSwatch)}</ul>
          </details>
          <details className="mt-4" open={Boolean(options.hero)}>
            <summary className="cursor-pointer text-xs font-semibold text-primary">Hero design ({HX_LAYOUTS.length * HX_FINISHES.length + READY_HEROES.length} designs)</summary>
            <select className={sel} aria-label="Hero design" value={hx ? `hx-${hx.layout.n}-${hx.finish}` : options.hero ?? ""} onChange={(e) => setOption("hero", e.target.value)}>
              <option value="">Layout default</option>
              {HX_LAYOUTS.map((l) => (
                <optgroup key={l.n} label={`${l.n}. ${l.name}`}>
                  {HX_FINISHES.map((f, i) => <option key={i} value={`hx-${l.n}-${i}`}>{(l.n - 1) * HX_FINISHES.length + i + 1}. {l.name}, {f.toLowerCase()}</option>)}
                </optgroup>
              ))}
              <optgroup label="More hero designs">{READY_HEROES.map((d) => <option key={d.id} value={d.id}>{d.name}</option>)}</optgroup>
            </select>
            {hx ? <>
              <select className={sel} aria-label="Photo overlay" value={hx.overlay} onChange={(e) => setOption("hero", hxId(hx, { overlay: Number(e.target.value) }))}>{HX_OVERLAYS.map((n, i) => <option key={n} value={i}>Overlay: {n}</option>)}</select>
              <select className={sel} aria-label="Hero buttons" value={hx.button} onChange={(e) => setOption("hero", hxId(hx, { button: Number(e.target.value) }))}>{HX_BUTTONS.map((n, i) => <option key={n} value={i}>Buttons: {n}</option>)}</select>
              <select className={sel} aria-label="Headline highlight" value={hx.highlight} onChange={(e) => setOption("hero", hxId(hx, { highlight: Number(e.target.value) }))}>{HX_HIGHLIGHTS.map((n, i) => <option key={n} value={i}>Highlight: {n}</option>)}</select>
            </> : null}
          </details>
          <details className="mt-4">
            <summary className="cursor-pointer text-xs font-semibold text-primary">Look: card style, background, motion, fonts</summary>
            <div className="mt-2">
              <p className="text-[11px] font-semibold text-muted">Ready-made looks ({LOOK_PRESET_COUNT}): style, colours, background, motion and fonts in one go</p>
              <select className={sel} aria-label="Ready-made look" defaultValue="" onChange={(e) => {
                const l = lookPreset(Number(e.target.value)); if (!l) return;
                const q = new URLSearchParams(href(layoutId, l.palette).slice(1));
                for (const k of LOOK_KEYS) { if (l[k]) q.set(k, l[k]); else q.delete(k); }
                window.location.assign(`?${q.toString()}`);
              }}>
                <option value="">Choose a look…</option>{Array.from({ length: LOOK_PRESET_COUNT }, (_, i) => <option key={i} value={i + 1}>Look {i + 1}</option>)}
              </select>
              {LOOK_KEYS.map((k) => (
                <div key={k} className="mt-3 first:mt-0">
                  <p className="text-[11px] font-semibold text-muted">{LOOK_AXES[k].name} ({LOOK_AXES[k].names.length})</p>
                  <select className={sel} aria-label={LOOK_AXES[k].name} value={options[k] ?? ""} onChange={(e) => setOption(k, e.target.value)}>
                    <option value="">Layout default</option>{LOOK_AXES[k].names.map((n, i) => <option key={`${i}-${n}`} value={i + 1}>{i + 1}. {n}</option>)}
                  </select>
                </div>
              ))}
            </div>
          </details>
          <p className="mt-4 text-[11px] font-semibold text-muted">Accent colours ({ACCENT_COMBINATIONS} sets)</p>
          {accentSelects(options.acc ?? "", (v) => setOption("acc", v), sel)}
          <details className="mt-4">
            <summary className="cursor-pointer text-xs font-semibold text-primary">Nav bar, buttons and sections</summary>
            <div className="mt-2">
              <p className="text-[11px] font-semibold text-muted">Nav bar ({NAV_COUNT} designs)</p>
              <select className={sel} aria-label="Nav bar layout" value={nav?.layout ?? ""} onChange={(e) => setOption("nav", e.target.value ? `a${e.target.value}-s${nav?.style ?? 1}` : "")}>
                <option value="">Layout default</option>{NAV_LAYOUTS.map((n, i) => <option key={n} value={i + 1}>{i + 1}. {n}</option>)}
              </select>
              {nav ? <select className={sel} aria-label="Nav bar colours" value={nav.style} onChange={(e) => setOption("nav", `a${nav.layout}-s${e.target.value}`)}>
                {NAV_STYLES.map((n, i) => <option key={n} value={i + 1}>{n}</option>)}
              </select> : null}
              <p className="mt-3 text-[11px] font-semibold text-muted">Buttons ({BUTTON_STYLES.length} designs)</p>
              <select className={sel} aria-label="Button design" value={options.btn ?? ""} onChange={(e) => setOption("btn", e.target.value)}>
                <option value="">Layout default</option>{BUTTON_STYLES.map(([id, n, g]) => <option key={id} value={id}>{g}: {n}</option>)}
              </select>
              {(["nums", "why", "fac"] as const).map(section)}
              {(Object.keys(BENTO_KINDS) as BentoKind[]).map(bento)}
              {(Object.keys(STUDIOS) as StudioKind[]).map(studio)}
            </div>
          </details>
          <p className="mt-4 text-xs font-semibold text-muted">Layouts</p>
          <ul className="mt-2 space-y-1">
            {LAYOUTS.map((l) => (
              <li key={l.id}>
                <a href={href(l.id, current)} aria-current={l.id === layoutId || undefined}
                  className={`dq-press block rounded-lg px-3 py-1.5 text-sm ${l.id === layoutId ? "bg-primary text-on-primary" : "hover:bg-surface"}`}>{l.name}</a>
              </li>
            ))}
          </ul>
        </div>
      </details>
    </nav>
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
