import { isPaletteId } from "@/lib/site/design";
import { LOOK_COLOUR_ORDER, LOOK_PRESETS } from "./names";

export const LOOK_PRESET_COUNT = LOOK_PRESETS.length;

/**
 * One of the Look Lab's 1,000 ready-made looks as picker values: card style, background, motion, fonts and colours.
 * A look whose colours fail the site's contrast check takes the next Look Lab colours in the file's order that pass.
 */
export function lookPreset(n: number): { lks: string; lkb: string; lka: string; lkh: string; lkt: string; palette: string } | undefined {
  const p = LOOK_PRESETS[n - 1];
  if (!p) return undefined;
  const [s, b, a, h, t, colour] = p;
  let palette = `lab-${colour}`;
  if (!isPaletteId(palette)) {
    const at = Math.max(0, LOOK_COLOUR_ORDER.indexOf(colour));
    for (let i = 1; i <= LOOK_COLOUR_ORDER.length; i++) { const c = `lab-${LOOK_COLOUR_ORDER[(at + i) % LOOK_COLOUR_ORDER.length]}`; if (isPaletteId(c)) { palette = c; break; } }
  }
  return { lks: String(s), lkb: String(b), lka: a ? String(a) : "", lkh: String(h), lkt: String(t), palette };
}
