/**
 * School-website design system: 12 layouts, each with 10 hand-picked colour palettes (120 looks).
 *
 * A layout is the shape and character of the site (type, hero, cards, buttons, motion); its CSS lives in
 * public/site-layouts/<id>.css and only that one file is loaded on a page. A palette is just colours, applied as
 * CSS variables on the page root, so 120 palettes cost no CSS at all. Every derived colour is contrast-checked
 * (tests/site-design.test.ts): body text, headings, muted text, button labels and accent text all meet WCAG AA.
 */
import { contrast, fillWithLabel, inkOn, isDark, mix, withAlpha } from "./color";

export type LayoutId =
  | "aurora" | "heritage" | "bloom" | "clarity" | "prestige" | "campus"
  | "spectrum" | "achiever" | "gurukul" | "nova" | "serene" | "bento";

/** [id, name, primary, accent, secondary, background] */
type PaletteSeed = readonly [string, string, string, string, string, string];

export interface LayoutDef {
  id: LayoutId;
  name: string;
  /** One line for the picker: who it suits and how it feels. */
  blurb: string;
  /** CSS font-family values (variables defined in app/layout.tsx). */
  display: string;
  body: string;
  /** The hero arrangement this layout is drawn for. */
  hero: "split" | "full-bleed" | "stat-card";
  palettes: readonly PaletteSeed[];
}

const F = {
  fraunces: "var(--font-fraunces), Georgia, serif",
  cormorant: "var(--font-cormorant), Georgia, serif",
  dmserif: "var(--font-dmserif), Georgia, serif",
  poppins: "var(--font-poppins), var(--font-devanagari-sans), system-ui, sans-serif",
  manrope: "var(--font-manrope), var(--font-devanagari-sans), system-ui, sans-serif",
  inter: "var(--font-inter), var(--font-devanagari-sans), system-ui, sans-serif",
  outfit: "var(--font-outfit), var(--font-devanagari-sans), system-ui, sans-serif",
  jakarta: "var(--font-jakarta), var(--font-devanagari-sans), system-ui, sans-serif",
  space: "var(--font-space), var(--font-devanagari-sans), ui-monospace, sans-serif",
  baloo: "var(--font-baloo), var(--font-devanagari-sans), system-ui, sans-serif",
  devanagari: "var(--font-devanagari), var(--font-fraunces), Georgia, serif",
} as const;

export const LAYOUTS: readonly LayoutDef[] = [
  {
    id: "aurora", name: "Aurora", blurb: "Frosted glass over a slowly moving colour glow. Modern, bright, premium.",
    display: F.outfit, body: F.inter, hero: "split",
    palettes: [
      ["indigo-dawn", "Indigo Dawn", "#2B2A7A", "#7C5CFF", "#22C3E6", "#F5F4FF"],
      ["lagoon", "Lagoon", "#0B3D4F", "#0E9F8E", "#60A5FA", "#F1FBFA"],
      ["emerald-mist", "Emerald Mist", "#064E3B", "#10B981", "#A3E635", "#F2FBF6"],
      ["sapphire-sun", "Sapphire Sun", "#13306B", "#2563EB", "#F59E0B", "#F4F7FF"],
      ["plum-peach", "Plum & Peach", "#4A1D5C", "#C026D3", "#FB923C", "#FBF5FC"],
      ["coral-night", "Coral Night", "#1E2A4A", "#F43F5E", "#F59E0B", "#FFF6F5"],
      ["ocean-glass", "Ocean Glass", "#0C3A6B", "#0EA5E9", "#22D3EE", "#F0F8FF"],
      ["lime-forest", "Lime Forest", "#1F3B1D", "#65A30D", "#14B8A6", "#F6FBEF"],
      ["rose-indigo", "Rose Indigo", "#312E81", "#E11D74", "#6366F1", "#FFF5F9"],
      ["saffron-navy", "Saffron Navy", "#12264F", "#F97316", "#FBBF24", "#FFF8F1"],
    ],
  },
  {
    id: "heritage", name: "Heritage", blurb: "Ivory paper, fine rules and a classic serif. For schools with a long history.",
    display: F.cormorant, body: F.inter, hero: "split",
    palettes: [
      ["oxford-maroon", "Oxford Maroon", "#5C1A1B", "#9C7A2E", "#2F4A3A", "#FBF7EE"],
      ["bottle-brass", "Bottle Green & Brass", "#1E3A2F", "#9A7228", "#6B2D2D", "#F8F5EC"],
      ["navy-gilt", "Navy & Gilt", "#14254A", "#A88326", "#7A1F2B", "#FAF7F0"],
      ["oxblood-cream", "Oxblood & Cream", "#4A1414", "#8F6230", "#1F3B4D", "#FCF8F1"],
      ["slate-bronze", "Slate & Bronze", "#2E3A46", "#8F6335", "#5B6B4A", "#F7F5F0"],
      ["ink-vermilion", "Ink & Vermilion", "#1C1F2A", "#B53A26", "#8A6A1F", "#FAF6EF"],
      ["forest-copper", "Forest & Copper", "#23402E", "#A85E2B", "#2E3F5C", "#F7F4EC"],
      ["burgundy-sage", "Burgundy & Sage", "#5A1E33", "#5E7A59", "#A07B2F", "#FAF7F2"],
      ["charcoal-mustard", "Charcoal & Mustard", "#2A2A2A", "#A9861F", "#6B3A2A", "#F8F6F0"],
      ["royal-gold", "Royal Blue & Gold", "#1F3A8A", "#A8851C", "#8B1E3F", "#FBF9F3"],
    ],
  },
  {
    id: "bloom", name: "Bloom", blurb: "Round, bouncy and full of colour. Made for pre-schools and junior wings.",
    display: F.baloo, body: F.baloo, hero: "split",
    palettes: [
      ["sunshine", "Sunshine", "#1E3A8A", "#F59E0B", "#EC4899", "#FFFBEB"],
      ["bubblegum", "Bubblegum", "#6D28D9", "#EC4899", "#22D3EE", "#FFF5FA"],
      ["sky-grass", "Sky & Grass", "#075985", "#22C55E", "#F59E0B", "#F0F9FF"],
      ["orange-pop", "Orange Pop", "#7C2D12", "#F97316", "#3B82F6", "#FFF7ED"],
      ["lavender", "Lavender", "#4C1D95", "#A78BFA", "#F472B6", "#FAF5FF"],
      ["mint", "Mint", "#134E4A", "#2DD4BF", "#FB7185", "#F0FDFA"],
      ["coral-reef", "Coral Reef", "#1E3A5F", "#FB7185", "#FBBF24", "#FFF5F3"],
      ["berry", "Berry", "#701A75", "#D946EF", "#84CC16", "#FDF4FF"],
      ["ocean-candy", "Ocean Candy", "#0C4A6E", "#38BDF8", "#F472B6", "#F0F9FF"],
      ["crayon", "Crayon Box", "#1F2937", "#EF4444", "#3B82F6", "#FFFDF5"],
    ],
  },
  {
    id: "clarity", name: "Clarity", blurb: "White space, big type and one strong colour. Calm, confident, modern.",
    display: F.manrope, body: F.manrope, hero: "stat-card",
    palettes: [
      ["cobalt", "Cobalt", "#0A0A0A", "#2D5BFF", "#475569", "#FFFFFF"],
      ["verde", "Verde", "#0B0F0E", "#0F9D58", "#4B5563", "#FFFFFF"],
      ["signal", "Signal Red", "#111111", "#E5322D", "#52525B", "#FFFFFF"],
      ["tangerine", "Tangerine", "#121212", "#FF6A13", "#57534E", "#FFFFFF"],
      ["violet", "Violet", "#0F0D1A", "#6D4AFF", "#4B5563", "#FFFFFF"],
      ["teal", "Teal", "#0A1414", "#0E8F8A", "#475569", "#FFFFFF"],
      ["magenta", "Magenta", "#140A12", "#D6246E", "#52525B", "#FFFFFF"],
      ["amber", "Amber", "#1A1408", "#E0A100", "#57534E", "#FFFFFF"],
      ["indigo", "Indigo", "#0B1020", "#4F46E5", "#475569", "#FFFFFF"],
      ["olive", "Olive", "#12140C", "#6B7F1A", "#57534E", "#FFFFFF"],
    ],
  },
  {
    id: "prestige", name: "Prestige", blurb: "Dark, glossy and gold-edged. For international and premium schools.",
    display: F.dmserif, body: F.manrope, hero: "full-bleed",
    palettes: [
      ["onyx-gold", "Onyx & Gold", "#E9D9A6", "#D4AF37", "#8C7A4F", "#0E0E10"],
      ["midnight-champagne", "Midnight Champagne", "#F1E3C4", "#CDAF7D", "#5B6B8C", "#0B1220"],
      ["emerald-gold", "Emerald & Gold", "#EAD8A2", "#C9A227", "#3FA47E", "#07261D"],
      ["navy-platinum", "Navy & Platinum", "#E5E7EB", "#A7B4C8", "#C9A227", "#0A1630"],
      ["aubergine-gold", "Aubergine & Gold", "#F0DDB0", "#D4A64A", "#B07FE8", "#1C0F24"],
      ["charcoal-copper", "Charcoal & Copper", "#F2D7C4", "#C97B4A", "#7F95A8", "#141414"],
      ["black-teal", "Black & Teal", "#CFF5F2", "#2EC4B6", "#E9C46A", "#0A0F0F"],
      ["oxford-rose", "Oxford & Rose Gold", "#F4D6D1", "#D4927F", "#C9A227", "#0D1B2E"],
      ["graphite-sky", "Graphite & Sky", "#E0EEFF", "#6CB4FF", "#FFD166", "#121417"],
      ["maroon-gold", "Maroon & Gold", "#F3DEB0", "#D9A93C", "#C25A6A", "#1A0B0E"],
    ],
  },
  {
    id: "campus", name: "Campus", blurb: "Your campus photo, edge to edge, with cards that sit over it.",
    display: F.jakarta, body: F.jakarta, hero: "full-bleed",
    palettes: [
      ["terracotta-sand", "Terracotta & Sand", "#3D2216", "#C2562F", "#2F6B5E", "#FBF7F2"],
      ["pine-stone", "Pine & Stone", "#1C3328", "#2F8F5B", "#B8941F", "#F6F7F3"],
      ["harbor", "Harbor", "#10294A", "#1F7AE0", "#E08A4E", "#F5F8FC"],
      ["clay-olive", "Clay & Olive", "#3A2E20", "#75852E", "#C2562F", "#F9F6EF"],
      ["brick-ivory", "Brick & Ivory", "#4A1F1A", "#B23A2B", "#2F5D62", "#FBF8F2"],
      ["dusk", "Dusk", "#2A2347", "#D9652F", "#4F95C2", "#FAF7FB"],
      ["monsoon", "Monsoon", "#183B4A", "#22877B", "#D4A93A", "#F3F8F8"],
      ["mustard-ink", "Mustard & Ink", "#1F2430", "#C08E14", "#3C6E71", "#FBF9F1"],
      ["laterite", "Laterite", "#3B1E14", "#C45D16", "#4A7C59", "#FCF6F0"],
      ["aravalli", "Aravalli", "#2C2A24", "#A0522D", "#5F7F1F", "#F8F5EF"],
    ],
  },
  {
    id: "spectrum", name: "Spectrum", blurb: "Bold blocks of colour, sharp angles and heavy type. Energetic and young.",
    display: F.outfit, body: F.inter, hero: "split",
    palettes: [
      ["primary-pop", "Primary Pop", "#111827", "#2563EB", "#F59E0B", "#FFFFFF"],
      ["electric", "Electric", "#0F0A2E", "#7C3AED", "#22D3EE", "#FAFAFF"],
      ["citrus", "Citrus", "#1A2E05", "#4D7C0F", "#F97316", "#FFFFF5"],
      ["flamingo", "Flamingo", "#2A0F1F", "#DB2777", "#F59E0B", "#FFF7FB"],
      ["cobalt-lime", "Cobalt & Lime", "#0A1F44", "#1D4ED8", "#84CC16", "#F8FAFF"],
      ["tomato", "Tomato", "#1F1111", "#DC2626", "#0EA5E9", "#FFFAF8"],
      ["ultraviolet", "Ultraviolet", "#1E1033", "#6D28D9", "#F472B6", "#FBFAFF"],
      ["jungle", "Jungle", "#052E1F", "#059669", "#FACC15", "#F7FDF9"],
      ["sunset-block", "Sunset Block", "#2B1406", "#EA580C", "#7C3AED", "#FFFAF5"],
      ["aqua-block", "Aqua Block", "#062A30", "#0891B2", "#F43F5E", "#F5FDFF"],
    ],
  },
  {
    id: "achiever", name: "Achiever", blurb: "Results and toppers up front, stats in bold. For coaching and senior secondary.",
    display: F.poppins, body: F.poppins, hero: "stat-card",
    palettes: [
      ["royal-yellow", "Royal & Yellow", "#1E1B4B", "#FBBF24", "#4338CA", "#FAF8FF"],
      ["navy-gold", "Navy & Gold", "#0B1F4B", "#F5B700", "#1E5EFF", "#F6F8FC"],
      ["crimson-cream", "Crimson & Cream", "#5B0E1A", "#F2B134", "#1F4E79", "#FFF9F2"],
      ["teal-orange", "Teal & Orange", "#073B4C", "#F77F00", "#118AB2", "#F4FAFB"],
      ["black-lime", "Black & Lime", "#0D0D0D", "#A3E635", "#3B82F6", "#FAFAF7"],
      ["indigo-coral", "Indigo & Coral", "#23215B", "#FF6B6B", "#2BA59C", "#F8F7FF"],
      ["green-gold", "Green & Gold", "#0B3D2E", "#F2C14E", "#1B998B", "#F5FAF7"],
      ["tiranga", "Tiranga", "#102A71", "#FF9933", "#138808", "#F7F9FF"],
      ["maroon-sky", "Maroon & Sky", "#4A0E2B", "#F6AE2D", "#33658A", "#FCF7F9"],
      ["slate-neon", "Slate & Neon", "#1F2937", "#22D3EE", "#DB2777", "#F8FAFC"],
    ],
  },
  {
    id: "gurukul", name: "Gurukul", blurb: "Warm Indian colours, arched frames and a jaali pattern. Rooted and proud.",
    display: F.devanagari, body: F.poppins, hero: "split",
    palettes: [
      ["kesar", "Kesar", "#4A1C0A", "#D96A12", "#1F6F50", "#FFF8EE"],
      ["haldi", "Haldi", "#3F2A0A", "#C98F00", "#A2331B", "#FFFAEB"],
      ["neem", "Neem", "#1F3B22", "#4E8B3A", "#B87A04", "#F7FAF0"],
      ["sindoor", "Sindoor", "#4C0F0F", "#C1272D", "#B8860B", "#FFF7F1"],
      ["indigo-block", "Indigo Block Print", "#1B2A5A", "#3A5BA0", "#D2614A", "#F6F4EE"],
      ["temple-stone", "Temple Stone", "#3A3027", "#B5651D", "#4F7C82", "#FAF6EF"],
      ["lotus", "Lotus", "#5A1A3A", "#D6336C", "#2E8B57", "#FFF7FA"],
      ["peacock", "Peacock", "#0B3B4F", "#0F8B8D", "#B8941F", "#F3FAF8"],
      ["mehendi", "Mehendi", "#2F3A12", "#6D7E1C", "#B8641B", "#FAF9EE"],
      ["chandan", "Chandan", "#4A3420", "#B07A3C", "#7A2E2E", "#FBF6EE"],
    ],
  },
  {
    id: "nova", name: "Nova", blurb: "Dark mode, grid lines and a soft neon glow. For STEM, robotics and tech-led schools.",
    display: F.space, body: F.inter, hero: "split",
    palettes: [
      ["terminal", "Terminal", "#E6FFF5", "#22C55E", "#38BDF8", "#0A0F0D"],
      ["cyber-blue", "Cyber Blue", "#E0F2FE", "#38BDF8", "#A78BFA", "#070B14"],
      ["plasma", "Plasma", "#FCE7F3", "#F472B6", "#818CF8", "#0E0A14"],
      ["solar", "Solar", "#FEF3C7", "#FBBF24", "#F97316", "#0F0B05"],
      ["quantum", "Quantum", "#EDE9FE", "#A78BFA", "#22D3EE", "#0B0916"],
      ["aqua-lab", "Aqua Lab", "#CCFBF1", "#2DD4BF", "#FBBF24", "#061412"],
      ["ion", "Ion", "#E0E7FF", "#818CF8", "#22D3EE", "#080A16"],
      ["ember", "Ember", "#FFE4E6", "#FB7185", "#FBBF24", "#120809"],
      ["matrix-lime", "Matrix Lime", "#ECFCCB", "#A3E635", "#22D3EE", "#0A0D05"],
      ["arctic", "Arctic", "#F0F9FF", "#7DD3FC", "#F0ABFC", "#0A1018"],
    ],
  },
  {
    id: "serene", name: "Serene", blurb: "Soft pastels, gentle curves and plenty of air. Calm and caring.",
    display: F.fraunces, body: F.inter, hero: "split",
    palettes: [
      ["blush", "Blush", "#5B3A4A", "#C9708A", "#7FAF9C", "#FFF8FA"],
      ["sage", "Sage", "#2F4A3E", "#5E9A7E", "#D49A62", "#F6FAF7"],
      ["powder", "Powder Blue", "#2B3F5C", "#6A97D4", "#E39AAE", "#F6F9FE"],
      ["lilac", "Lilac", "#463A63", "#9A7FD0", "#E3A76A", "#FAF8FE"],
      ["peach", "Peach", "#5A3A2A", "#E08A63", "#6FA9AB", "#FFF8F4"],
      ["seafoam", "Seafoam", "#1F4A4A", "#4FAE9F", "#D9AC4E", "#F4FCFA"],
      ["butter", "Butter", "#4A4020", "#C9A23E", "#6F9A62", "#FFFCF2"],
      ["mist", "Mist", "#33404D", "#7A93AA", "#C9867F", "#F7F9FB"],
      ["rosewood", "Rosewood", "#4A2C35", "#B0707E", "#879A6C", "#FCF7F8"],
      ["honeydew", "Honeydew", "#2E4020", "#7FA63A", "#E0894A", "#F9FCF4"],
    ],
  },
  {
    id: "bento", name: "Bento", blurb: "Everything in tidy tiles of different sizes, like a well-packed tiffin.",
    display: F.manrope, body: F.inter, hero: "stat-card",
    palettes: [
      ["graphite-blue", "Graphite & Blue", "#111827", "#3B82F6", "#F59E0B", "#F3F4F6"],
      ["sand-teal", "Sand & Teal", "#1F2A2A", "#0D9488", "#F97316", "#F5F3EE"],
      ["cloud-violet", "Cloud & Violet", "#1E1B2E", "#8B5CF6", "#10B981", "#F4F4F8"],
      ["paper-red", "Paper & Red", "#1C1917", "#EF4444", "#0EA5E9", "#F5F5F4"],
      ["stone-green", "Stone & Green", "#1C1F1A", "#16A34A", "#EAB308", "#F2F3EF"],
      ["porcelain-indigo", "Porcelain & Indigo", "#111432", "#4F46E5", "#F43F5E", "#F5F6FA"],
      ["linen-orange", "Linen & Orange", "#26180F", "#EA580C", "#2563EB", "#F7F3EE"],
      ["fog-cyan", "Fog & Cyan", "#0F1C24", "#0891B2", "#F59E0B", "#F1F5F7"],
      ["oat-plum", "Oat & Plum", "#2A1A2A", "#A21CAF", "#65A30D", "#F6F2EE"],
      ["chalk-gold", "Chalk & Gold", "#1A1A1A", "#CA8A04", "#1D4ED8", "#F4F4F1"],
    ],
  },
];

export const LAYOUT_IDS = LAYOUTS.map((l) => l.id);
const BY_ID = new Map(LAYOUTS.map((l) => [l.id, l]));
export const isLayoutId = (v: unknown): v is LayoutId => typeof v === "string" && BY_ID.has(v as LayoutId);
export const layoutDef = (id: LayoutId): LayoutDef => BY_ID.get(id) ?? (LAYOUTS[0] as LayoutDef);

/** Every colour a site needs, derived from the four seeds so that text always reads. */
export interface Palette {
  id: string; name: string; dark: boolean;
  primary: string; onPrimary: string; accent: string; onAccent: string; accentInk: string;
  secondary: string; onSecondary: string; secondaryInk: string;
  bg: string; fg: string; muted: string; surface: string; line: string; tint: string; glow: string;
}

export function buildPalette(seed: PaletteSeed): Palette {
  const [id, name, primarySeed, accentSeed, secondarySeed, bg] = seed;
  const dark = isDark(bg);
  const pri = fillWithLabel(inkOn(primarySeed, bg, 4.5)), acc = fillWithLabel(accentSeed), sec = fillWithLabel(secondarySeed);
  const primary = pri.fill, accent = acc.fill, secondary = sec.fill;
  const fg = dark ? mix("#F4F6FA", primary, 0.12) : mix("#0E1116", primary, 0.22);
  const surface = dark ? mix(bg, "#FFFFFF", 0.06) : mix(bg, "#FFFFFF", 0.75);
  return {
    id, name, dark, primary, onPrimary: pri.label, accent, onAccent: acc.label, accentInk: inkOn(accentSeed, bg, 4.5),
    secondary, onSecondary: sec.label, secondaryInk: inkOn(secondarySeed, bg, 4.5),
    bg, fg: inkOn(fg, surface, 7), muted: inkOn(mix(fg, bg, 0.36), surface, 4.6), surface,
    line: mix(bg, fg, dark ? 0.18 : 0.12), tint: mix(bg, accent, dark ? 0.16 : 0.11), glow: withAlpha(accent, dark ? 0.36 : 0.3),
  };
}

export const palettesFor = (layout: LayoutId): Palette[] => layoutDef(layout).palettes.map(buildPalette);

export interface Design { layout: LayoutDef; palette: Palette }

/** Older schools picked one of five themes; each maps to the nearest new look. */
const LEGACY: Record<string, [LayoutId, string]> = {
  "evergreen-heritage": ["heritage", "bottle-brass"],
  "royal-oxford": ["heritage", "royal-gold"],
  "gurukul-terracotta": ["gurukul", "kesar"],
  "linear-slate": ["clarity", "teal"],
  "scholar-burgundy": ["aurora", "saffron-navy"],
};

export function resolveDesign(choice: { layout?: unknown; palette?: unknown } | null | undefined, legacyTheme?: string | null): Design {
  const fallback = LEGACY[legacyTheme ?? ""] ?? ["aurora", "sapphire-sun"];
  const layoutId: LayoutId = isLayoutId(choice?.layout) ? choice.layout : fallback[0];
  const layout = layoutDef(layoutId);
  const seeds = layout.palettes;
  const wanted = typeof choice?.palette === "string" ? choice.palette : layoutId === fallback[0] ? fallback[1] : undefined;
  const seed = seeds.find((s) => s[0] === wanted) ?? (seeds[0] as PaletteSeed);
  return { layout, palette: buildPalette(seed) };
}

/** The page-root CSS variables for a design: the palette, the fonts, and the old variable names the blocks use. */
export function designStyle({ layout, palette: p }: Design): Record<string, string> {
  return {
    "--primary": p.primary, "--on-primary": p.onPrimary, "--accent": p.accent, "--on-accent": p.onAccent, "--accent-ink": p.accentInk,
    "--secondary": p.secondary, "--on-secondary": p.onSecondary, "--secondary-ink": p.secondaryInk,
    "--bg": p.bg, "--fg": p.fg, "--muted": p.muted, "--surface": p.surface, "--line": p.line, "--tint": p.tint, "--glow": p.glow,
    "--site-display": layout.display, "--site-body": layout.body,
    "color-scheme": p.dark ? "dark" : "light",
  };
}

/** A quick check used by tests and the picker: does every role read at WCAG AA? */
export function paletteProblems(p: Palette): string[] {
  const out: string[] = [];
  const need = (label: string, a: string, b: string, min: number) => { const r = contrast(a, b); if (r < min) out.push(`${label} ${r.toFixed(2)} < ${min}`); };
  need("body text on page", p.fg, p.bg, 7);
  need("body text on cards", p.fg, p.surface, 7);
  need("muted text on page", p.muted, p.bg, 4.5);
  need("muted text on cards", p.muted, p.surface, 4.5);
  need("headings on page", p.primary, p.bg, 4.5);
  need("text on primary", p.onPrimary, p.primary, 4.5);
  need("button label on accent", p.onAccent, p.accent, 4.5);
  need("accent text on page", p.accentInk, p.bg, 4.5);
  need("secondary label", p.onSecondary, p.secondary, 4.5);
  return out;
}
