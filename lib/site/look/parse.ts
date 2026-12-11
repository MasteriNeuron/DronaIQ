import { LOOK_ANIM_NAMES, LOOK_BG_NAMES, LOOK_STYLE_NAMES } from "./names";
import { LOOK_HEAD_FONTS, LOOK_TEXT_FONTS } from "./fonts";

/**
 * The "Look" layer, from the owner's Look Lab v2 file: card style, page background, motion, heading font and text font.
 * It is kept apart from the section designs. A school's choice is five numbers (1-based positions in the lists below)
 * saved in brand_config.design as lks, lkb, lka, lkh and lkt; colours are ordinary palettes (ids lab-<n>).
 */
export const LOOK_KEYS = ["lks", "lkb", "lka", "lkh", "lkt"] as const;
export type LookKey = (typeof LOOK_KEYS)[number];
export interface LookChoice { style?: number; bg?: number; anim?: number; head?: number; text?: number }

export const LOOK_AXES: Record<LookKey, { name: string; field: keyof LookChoice; names: readonly string[] }> = {
  lks: { name: "Card style", field: "style", names: LOOK_STYLE_NAMES },
  lkb: { name: "Page background", field: "bg", names: LOOK_BG_NAMES },
  lka: { name: "Motion", field: "anim", names: LOOK_ANIM_NAMES },
  lkh: { name: "Heading font", field: "head", names: LOOK_HEAD_FONTS.map((f) => f.name) },
  lkt: { name: "Text font", field: "text", names: LOOK_TEXT_FONTS.map((f) => f.name) },
};

export function parseLookValue(key: LookKey, v: unknown): number | undefined {
  if (typeof v !== "string" || !/^\d{1,3}$/.test(v)) return undefined;
  const n = Number(v);
  return n >= 1 && n <= LOOK_AXES[key].names.length ? n : undefined;
}
export function parseLook(pick: (k: LookKey) => unknown): LookChoice | undefined {
  const out: LookChoice = {};
  for (const k of LOOK_KEYS) { const n = parseLookValue(k, pick(k)); if (n) (out as Record<string, number>)[LOOK_AXES[k].field] = n; }
  return Object.keys(out).length ? out : undefined;
}
