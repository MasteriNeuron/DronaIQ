import { PRESCHOOL_COLOURS } from "./colours";

/**
 * Colours for the contact buttons on a pre-school page, taken from the design's main colour. A light main
 * colour (sky blue, sunflower yellow) is darkened step by step until white text on it, and it as text on white, reach
 * 4.5:1, so the buttons stay readable in every design.
 */
const hex = (n: number) => Math.round(Math.max(0, Math.min(255, n))).toString(16).padStart(2, "0");
const rgb = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as [number, number, number];
const lum = ([r, g, b]: [number, number, number]) => {
  const c = (v: number) => { const s = v / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
  return 0.2126 * c(r) + 0.7152 * c(g) + 0.0722 * c(b);
};
export const contrastOnWhite = (h: string) => 1.05 / (lum(rgb(h)) + 0.05);

export function readableColour(main: string): string {
  let [r, g, b] = rgb(/^#[0-9a-f]{6}$/i.test(main) ? main : "#1D4ED8");
  for (let i = 0; i < 40 && contrastOnWhite(`#${hex(r)}${hex(g)}${hex(b)}`) < 4.5; i++) { r *= 0.93; g *= 0.93; b *= 0.93; }
  return `#${hex(r)}${hex(g)}${hex(b)}`.toUpperCase();
}

/** The page variables the pre-school contact buttons and phone bar read (public/preschool/chrome.css, Tailwind colour tokens). */
export function preschoolChromeCss(designId: string): string {
  const c = readableColour(PRESCHOOL_COLOURS[designId] ?? "#1D4ED8");
  return `.pzx{--primary:${c};--on-primary:#FFFFFF;--accent:${c};--on-accent:#FFFFFF;--bg:#FFFFFF;--fg:#1F2A44;--line:#E3E8F5}`;
}

/**
 * The site palette closest to a design's main colour, so Aira (which themes itself from the 147 site palettes) matches
 * the pre-school design. Distance in RGB, light palettes only (pre-school designs are light).
 */
export function nearestSitePalette(designId: string, palettes: readonly { id: string; primary: string; dark: boolean }[]): string | null {
  const target = rgb(PRESCHOOL_COLOURS[designId] ?? "");
  if (target.some(Number.isNaN)) return null;
  let best: string | null = null, bestD = Infinity;
  for (const p of palettes) {
    if (p.dark || !/^#[0-9a-f]{6}$/i.test(p.primary)) continue;
    const c = rgb(p.primary);
    const d = (c[0] - target[0]) ** 2 + (c[1] - target[1]) ** 2 + (c[2] - target[2]) ** 2;
    if (d < bestD) { bestD = d; best = p.id; }
  }
  return best;
}
