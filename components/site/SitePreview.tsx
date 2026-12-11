"use client";
import { useEffect, useState, type MouseEvent } from "react";
import { Palette as PaletteIcon } from "lucide-react";
import { ALL_PALETTE_SEEDS, DESIGN_COMBINATIONS, LAYOUTS, buildPalette, designStyle, layoutDef, type LayoutId } from "@/lib/site/design";

/**
 * The theme picker on sandbox schools (brand_config.allowThemePreview). Colours change instantly in the browser: the page-root
 * variables are set through the CSS object model (allowed by the Content-Security-Policy) and the address bar is updated, with
 * no page reload. Changing layout is a full page load (a plain link, never next/link): the page's colours sit in a <style>
 * carrying the request's CSP nonce, and a client-side navigation would bring a new nonce that the already-loaded page's
 * policy rejects, leaving the swatches and the school's colours blank.
 * Every swatch is also a plain link, so the picker still works without JavaScript.
 */
export function SitePreview({ layoutId, paletteId, hindi }: { layoutId: LayoutId; paletteId: string; hindi: boolean }) {
  const [current, setCurrent] = useState(paletteId);
  // A new palette from the server (after a layout change) becomes the current one.
  const [served, setServed] = useState(paletteId);
  if (served !== paletteId) { setServed(paletteId); setCurrent(paletteId); }
  const layout = layoutDef(layoutId);
  const name = ALL_PALETTE_SEEDS.find((s) => s[0] === current)?.[1] ?? current;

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
    return `?${q.toString()}`;
  };

  const pick = (e: MouseEvent<HTMLAnchorElement>, id: string) => {
    const seed = ALL_PALETTE_SEEDS.find((s) => s[0] === id);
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

  return (
    <nav aria-label="Theme preview" className="fixed bottom-16 right-3 z-50 md:bottom-5 md:left-5 md:right-auto">
      <details className="site-preview group rounded-2xl border border-line bg-bg shadow-lg">
        <summary className="dq-press flex cursor-pointer list-none items-center gap-2 rounded-2xl p-3 text-sm font-semibold text-primary md:px-4 md:py-2">
          <PaletteIcon className="h-5 w-5 text-accent md:h-4 md:w-4" aria-hidden /><span className="sr-only md:not-sr-only">{layout.name} · {name}</span>
        </summary>
        <div className="max-h-[70vh] w-80 overflow-y-auto border-t border-line p-3">
          <p className="text-xs text-muted">{LAYOUTS.length} layouts × {ALL_PALETTE_SEEDS.length} colour palettes = {DESIGN_COMBINATIONS.toLocaleString("en-IN")} designs</p>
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
