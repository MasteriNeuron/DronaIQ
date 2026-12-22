/**
 * School-website design system: 12 layouts, each with 12 or more hand-picked colour palettes; any palette pairs with any layout.
 *
 * A layout is the shape and character of the site (type, hero, cards, buttons, motion); its CSS lives in
 * public/site-layouts/<id>.css and only that one file is loaded on a page. A palette is just colours, applied as
 * CSS variables on the page root, so 147 palettes cost no CSS at all. Every derived colour is contrast-checked
 * (tests/site-design.test.ts): body text, headings, muted text, button labels and accent text all meet WCAG AA.
 */
import { contrast, fillWithLabel, hueGap, hueSat, inkOn, isDark, luminance, mix, withAlpha } from "./color";
import { LAB_SEEDS } from "./look/labSeeds";

export type LayoutId =
  | "aurora" | "heritage" | "bloom" | "clarity" | "prestige" | "campus"
  | "spectrum" | "achiever" | "gurukul" | "nova" | "serene" | "bento";

/** [id, name, primary, accent, secondary, background] */
/** [id, name, primary, accent, secondary, page background, optional display typeface that came with the palette's source design]. */
export type PaletteSeed = readonly [string, string, string, string, string, string] | readonly [string, string, string, string, string, string, FontKey];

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
  /** How the hero photo slider sits: fading in from the right, behind a curved edge, across the whole hero, or filling the right half. */
  photo: PhotoArrangement;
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
  montserrat: "var(--font-montserrat), var(--font-devanagari-sans), system-ui, sans-serif",
} as const;
type FontKey = keyof typeof F;

export type PhotoArrangement = "wash" | "curve" | "cover" | "split";

export const LAYOUTS: readonly LayoutDef[] = [
  {
    id: "aurora", name: "Aurora", blurb: "Frosted glass over a soft colour glow. Modern, bright, premium.",
    display: F.outfit, body: F.inter, hero: "split", photo: "wash",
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
      ["cobalt-flame", "Cobalt & Flame", "#07069C", "#FF6600", "#5B7CFF", "#F6F6FF", "poppins"],
      ["teal-tangerine", "Teal & Tangerine", "#01406D", "#FF7A0F", "#01B4BA", "#F5FEFE", "montserrat"],
    ],
  },
  {
    id: "heritage", name: "Heritage", blurb: "Ivory paper, fine rules and a classic serif. For schools with a long history.",
    display: F.cormorant, body: F.inter, hero: "split", photo: "curve",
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
      ["royal-invite", "Royal Blue & Gold", "#163A9A", "#B8892B", "#5C1A1B", "#F7F4EC", "cormorant"],
      ["gilded-scroll", "Gilded Scroll", "#4A3010", "#B98A2E", "#7A2E1F", "#FBF7EE", "cormorant"],
    ],
  },
  {
    id: "bloom", name: "Bloom", blurb: "Warm, soft and friendly. Made for pre-schools and junior wings.",
    display: F.jakarta, body: F.manrope, hero: "split", photo: "split",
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
      ["ice-cream-orange", "Ice-cream Orange", "#4B2E1F", "#E4731F", "#F5A55A", "#FFF5EE", "poppins"],
      ["orchid", "Orchid", "#5B1257", "#B0228C", "#F2A93B", "#FCF5FA", "poppins"],
      ["purple-sunshine", "Purple & Sunshine", "#4A1A7A", "#7B2CBF", "#F2C200", "#FBF7FF", "poppins"],
    ],
  },
  {
    id: "clarity", name: "Clarity", blurb: "White space, big type and one strong colour. Calm, confident, modern.",
    display: F.manrope, body: F.manrope, hero: "stat-card", photo: "split",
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
      ["signal-orange", "Signal Orange", "#181C18", "#E8420A", "#3682FF", "#FAFAF8", "poppins"],
      ["cafe-cobalt", "Café Cobalt", "#04389E", "#2F5BD3", "#E0A23A", "#F2EEE6", "montserrat"],
    ],
  },
  {
    id: "prestige", name: "Prestige", blurb: "Ivory, deep jewel tones and a gold edge. For international and premium schools.",
    display: F.dmserif, body: F.manrope, hero: "full-bleed", photo: "curve",
    palettes: [
      ["onyx-gold", "Ivory & Onyx", "#1C1A17", "#C9A227", "#8C6D3F", "#FBF7EE"],
      ["midnight-champagne", "Champagne & Navy", "#14213D", "#C8A165", "#5B6B8C", "#FAF6EF"],
      ["emerald-gold", "Emerald & Gold", "#0E7A5A", "#C9A227", "#2F6FA3", "#F7FAF4"],
      ["navy-platinum", "Navy & Platinum", "#0F2A5C", "#8FA3BF", "#C9A227", "#F7F9FC"],
      ["aubergine-gold", "Aubergine & Gold", "#4A1D5C", "#D4A64A", "#9B5DE5", "#FBF7FC"],
      ["charcoal-copper", "Pearl & Copper", "#2B2522", "#C9733F", "#6E8BA3", "#FBF6F1"],
      ["black-teal", "Pearl & Teal", "#0F3D3E", "#1FB5A6", "#E9B949", "#F4FBFA"],
      ["oxford-rose", "Oxford & Rose Gold", "#1B2A4A", "#D4927F", "#C9A227", "#FCF6F4"],
      ["graphite-sky", "Graphite & Sky", "#1F2933", "#3B9EFF", "#F2B33D", "#F7FAFD"],
      ["maroon-gold", "Maroon & Gold", "#6B1A2A", "#D9A93C", "#C25A6A", "#FCF6F1"],
      ["lotus-gold", "Lotus Gold", "#5B3A0E", "#B8892B", "#1E6B5C", "#FCF8EF", "cormorant"],
      ["sapphire-gold", "Sapphire & Gold", "#0F2D86", "#B8892B", "#3A6FE0", "#F5F7FD", "cormorant"],
    ],
  },
  {
    id: "campus", name: "Campus", blurb: "Your campus photo, edge to edge, with cards that sit over it.",
    display: F.jakarta, body: F.jakarta, hero: "full-bleed", photo: "cover",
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
      ["fresh-leaf", "Fresh Leaf", "#1F5F22", "#4C9A2A", "#F0A92B", "#F5FAF0", "montserrat"],
      ["lime-navy", "Lime & Navy", "#232F5E", "#5E8C00", "#F28C28", "#F6F8EE", "montserrat"],
    ],
  },
  {
    id: "spectrum", name: "Spectrum", blurb: "Bold blocks of colour, sharp angles and heavy type. Energetic and young.",
    display: F.outfit, body: F.inter, hero: "split", photo: "cover",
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
      ["bold-primaries", "Bold Primaries", "#1A3365", "#FF4343", "#FFBB00", "#F7F8FC", "poppins"],
      ["crimson-wave", "Crimson Wave", "#1C1C1C", "#D7141E", "#FF8A00", "#FFF6F6", "poppins"],
    ],
  },
  {
    id: "achiever", name: "Achiever", blurb: "Results and toppers up front, stats in bold. For coaching and senior secondary.",
    display: F.poppins, body: F.poppins, hero: "stat-card", photo: "cover",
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
      ["mustard-blue", "Mustard & Strong Blue", "#002583", "#FFB800", "#3A6FD8", "#F4F6FB", "poppins"],
      ["navy-signal", "Navy & Signal Red", "#1E2072", "#E8202E", "#F2B705", "#F7F7FC", "poppins"],
    ],
  },
  {
    id: "gurukul", name: "Gurukul", blurb: "Warm Indian colours, a curved photo edge and a jaali pattern. Rooted and proud.",
    display: F.devanagari, body: F.poppins, hero: "split", photo: "curve",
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
      ["saffron-ivory", "Saffron Ivory", "#6B3E0A", "#D9731A", "#B8892B", "#FFFBF3", "cormorant"],
      ["mandala-indigo", "Mandala Indigo", "#1F3557", "#C97A2E", "#A0522D", "#FBF4EA", "cormorant"],
      ["olive-gold", "Olive & Gold", "#3B4A14", "#B8892B", "#7A8F2A", "#F7F6EE", "poppins"],
    ],
  },
  {
    id: "nova", name: "Nova", blurb: "Bright and clean with grid lines and soft colour glows. For STEM, robotics and tech-led schools.",
    display: F.space, body: F.inter, hero: "split", photo: "wash",
    palettes: [
      ["cyber-blue", "Sky Lab", "#0B3B8C", "#0EA5E9", "#8B5CF6", "#F3F8FF"],
      ["terminal", "Mint Lab", "#065F46", "#10B981", "#0EA5E9", "#F2FBF7"],
      ["plasma", "Bubblegum", "#6D1A5B", "#EC4899", "#6366F1", "#FFF5FA"],
      ["solar", "Sunrise", "#7A3E00", "#F59E0B", "#F97316", "#FFFAF0"],
      ["quantum", "Lavender", "#3B1F7A", "#8B5CF6", "#06B6D4", "#F8F5FF"],
      ["aqua-lab", "Aqua", "#0F4C5C", "#14B8A6", "#F59E0B", "#F0FBFA"],
      ["ion", "Ion", "#1E2A78", "#6366F1", "#06B6D4", "#F5F6FF"],
      ["ember", "Coral", "#7F1D2D", "#FB7185", "#F59E0B", "#FFF6F5"],
      ["matrix-lime", "Lime", "#2F4A0A", "#84CC16", "#06B6D4", "#F8FDEF"],
      ["arctic", "Arctic", "#0C4A6E", "#38BDF8", "#E879F9", "#F3FAFF"],
      ["deep-teal", "Deep Teal", "#0F1A24", "#159A90", "#2E7CF6", "#F3F8F8", "montserrat"],
      ["cargo-orange", "Cargo Orange", "#0F3D3E", "#F2541B", "#00A39A", "#F6F4F0", "montserrat"],
      ["navy-sky", "Navy & Sky", "#0A1F44", "#1976D2", "#29B6F6", "#F3F7FC", "montserrat"],
    ],
  },
  {
    id: "serene", name: "Serene", blurb: "Soft pastels, gentle curves and plenty of air. Calm and caring.",
    display: F.fraunces, body: F.inter, hero: "split", photo: "wash",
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
      ["plum-marigold", "Plum & Marigold", "#4B1A6B", "#8E44AD", "#F2A93B", "#F9F5FC", "poppins"],
      ["teal-sand", "Teal, Sand & Coral", "#2F5D62", "#E0583A", "#B39C82", "#F8F5F0", "montserrat"],
    ],
  },
  {
    id: "bento", name: "Bento", blurb: "Everything in tidy tiles of different sizes, like a well-packed tiffin.",
    display: F.manrope, body: F.inter, hero: "stat-card", photo: "split",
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
      ["forest-amber", "Forest & Amber", "#0B5A4E", "#E68A00", "#3BA58C", "#F5F8F6", "poppins"],
      ["indigo-ember", "Indigo & Ember", "#250C77", "#E2561F", "#6C5CE7", "#F7F5FF", "poppins"],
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
  /** Two extra lively colours for icons, numbers and glows: one warm, one that contrasts with the rest. */
  pop1: string; onPop1: string; pop1Ink: string; pop2: string; onPop2: string; pop2Ink: string;
  /** The main button colour: the accent when it is deep enough to carry white text, otherwise the deep primary. */
  cta: string; onCta: string;
  /** Headline typeface that belongs to this palette (from its source design); otherwise the layout's own. */
  display?: string;
}

const WARM_POPS = ["#FF8A00", "#FFC21A", "#FF5A5F"] as const; // saffron, sunshine, coral
const ALL_POPS = [...WARM_POPS, "#EC4899", "#8B5CF6", "#0EA5E9", "#14B8A6", "#22C55E"] as const;

/** A nudge towards the colours schools love (saffron, sunshine yellow) and away from too much green. */
const POP_BIAS: Record<string, number> = { "#FF8A00": 30, "#FFC21A": 26, "#FF5A5F": 0, "#0EA5E9": 8, "#EC4899": 6, "#8B5CF6": 4, "#14B8A6": 0, "#22C55E": -25 };

/** Pick the pop colour that sits furthest on the colour wheel from the ones already in use. */
function farthest(candidates: readonly string[], used: string[]): string {
  const hues = used.map(hueSat).filter((c) => c.s > 0.22).map((c) => c.h);
  let best = candidates[0] as string, score = -Infinity;
  for (const c of candidates) {
    const h = hueSat(c).h;
    const gap = (hues.length ? Math.min(...hues.map((u) => hueGap(h, u))) : 180) + (POP_BIAS[c] ?? 0);
    if (gap > score) { score = gap; best = c; }
  }
  return best;
}

export function buildPalette(seed: PaletteSeed): Palette {
  const [id, name, primarySeed, accentSeed, secondarySeed, seedBg] = seed;
  const fontKey = seed[6];
  const dark = isDark(seedBg);
  /** Every light page leans a little warm: schools read as friendly, never clinical. */
  const bg = dark ? seedBg : mix(seedBg, "#FFF6E8", 0.22);
  const pri = fillWithLabel(inkOn(primarySeed, bg, 4.5)), acc = fillWithLabel(accentSeed), sec = fillWithLabel(secondarySeed);
  const primary = pri.fill, accent = acc.fill, secondary = sec.fill;
  const fg = dark ? mix("#F4F6FA", primary, 0.12) : mix("#0E1116", primary, 0.22);
  const surface = dark ? mix(bg, "#FFFFFF", 0.06) : mix(bg, "#FFFFFF", 0.75);
  const pop1Seed = farthest(WARM_POPS, [primarySeed, accentSeed, secondarySeed]);
  const pop2Seed = farthest(ALL_POPS.filter((c) => c !== pop1Seed), [primarySeed, accentSeed, secondarySeed, pop1Seed]);
  const p1 = fillWithLabel(pop1Seed), p2 = fillWithLabel(pop2Seed);
  const ctaFromAccent = acc.label.toUpperCase() === "#FFFFFF" && luminance(acc.fill) > 0.035;
  const cta = ctaFromAccent ? acc.fill : primary, onCta = ctaFromAccent ? acc.label : pri.label;
  return {
    ...(fontKey ? { display: F[fontKey] } : {}),
    cta, onCta,
    pop1: p1.fill, onPop1: p1.label, pop1Ink: inkOn(pop1Seed, surface, 4.5), pop2: p2.fill, onPop2: p2.label, pop2Ink: inkOn(pop2Seed, surface, 4.5),
    id, name, dark, primary, onPrimary: pri.label, accent, onAccent: acc.label, accentInk: inkOn(accentSeed, bg, 4.5),
    secondary, onSecondary: sec.label, secondaryInk: inkOn(secondarySeed, bg, 4.5),
    bg, fg: inkOn(fg, surface, 7), muted: inkOn(mix(fg, bg, 0.36), surface, 4.6), surface,
    line: mix(bg, fg, dark ? 0.18 : 0.12), tint: mix(bg, accent, dark ? 0.16 : 0.11), glow: withAlpha(accent, dark ? 0.36 : 0.3),
  };
}

/** The Look Lab colours (lib/site/look): only those that read well at WCAG AA (see paletteProblems) are offered. Their ids stay the same (lab-<n>) whatever the filter drops. */
export const LAB_PALETTE_SEEDS: readonly PaletteSeed[] = LAB_SEEDS.filter((s) => paletteProblems(buildPalette(s)).length === 0);

export const palettesFor = (layout: LayoutId): Palette[] => layoutDef(layout).palettes.map(buildPalette);

/** Every palette, from every layout. Each one is built to read well (see paletteProblems), so it can pair with any layout. */
export const ALL_PALETTE_SEEDS: readonly PaletteSeed[] = LAYOUTS.flatMap((l) => l.palettes);
const SEED_BY_ID = new Map([...ALL_PALETTE_SEEDS, ...LAB_PALETTE_SEEDS].map((s) => [s[0], s]));
export const isPaletteId = (v: unknown): v is string => typeof v === "string" && SEED_BY_ID.has(v);
export const paletteById = (id: string): Palette | undefined => { const s = SEED_BY_ID.get(id); return s ? buildPalette(s) : undefined; };

/** The honest counts used on marketing pages: 12 layouts, 147 palettes, every pairing allowed. */
export const LAYOUT_COUNT = LAYOUTS.length;
export const PALETTE_COUNT = ALL_PALETTE_SEEDS.length + LAB_PALETTE_SEEDS.length;
export const DESIGN_COMBINATIONS = LAYOUT_COUNT * PALETTE_COUNT;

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
  // A layout's own palettes come first, but any of the 147 palettes works with any layout.
  const seed = seeds.find((s) => s[0] === wanted) ?? (wanted ? SEED_BY_ID.get(wanted) : undefined) ?? (seeds[0] as PaletteSeed);
  return { layout, palette: buildPalette(seed) };
}

/** The page-root CSS variables for a design: the palette, the fonts, and the old variable names the blocks use. */
export function designStyle({ layout, palette: p }: Design): Record<string, string> {
  return {
    "--primary": p.primary, "--on-primary": p.onPrimary, "--accent": p.accent, "--on-accent": p.onAccent, "--accent-ink": p.accentInk,
    "--secondary": p.secondary, "--on-secondary": p.onSecondary, "--secondary-ink": p.secondaryInk,
    "--cta": p.cta, "--on-cta": p.onCta,
    "--pop1": p.pop1, "--on-pop1": p.onPop1, "--pop1-ink": p.pop1Ink, "--pop2": p.pop2, "--on-pop2": p.onPop2, "--pop2-ink": p.pop2Ink,
    "--bg": p.bg, "--fg": p.fg, "--muted": p.muted, "--surface": p.surface, "--line": p.line, "--tint": p.tint, "--glow": p.glow,
    "--site-display": p.display ?? layout.display, "--site-body": layout.body,
    // Cormorant has only old-style figures, so "1730XXX" would bounce: numbers use the body face with that headline type.
    "--site-numerals": (p.display ?? layout.display).includes("--font-cormorant") ? layout.body : (p.display ?? layout.display),
    "color-scheme": p.dark ? "dark" : "light",
  };
}

/**
 * Soft accent colours (the "Accent colours" option): 42 colour families × 5 strengths = 210 combinations. Every family
 * keeps the same roles, so a category keeps its meaning: p pink (holidays), g green (admissions), y yellow (exams),
 * b blue, l lilac (events), o gold (fees, toppers). A family shifts the hue, saturation and lightness of those roles and
 * nudges them towards the school's primary, so they belong to its palette. Every tone is drawn behind the palette's own
 * text and is reduced until that text stays readable (tests/site-look.test.ts checks all palettes and combinations).
 */
const ROLE_HUES = { p: 342, g: 145, y: 46, b: 212, l: 262, o: 36 } as const;
export type ToneKey = keyof typeof ROLE_HUES;
/** [id, name, hue shift, saturation %, lightness %, pull towards the school's primary]. */
export const ACCENT_SETS: readonly (readonly [string, string, number, number, number, number])[] = [
  ["classic", "Classic pastels", 0, 70, 78, 0.12], ["macaron", "Macaron", 4, 78, 82, 0.08], ["sorbet", "Sorbet", 8, 85, 76, 0.06],
  ["mist", "Morning mist", -6, 34, 80, 0.16], ["botanical", "Botanical", -10, 40, 72, 0.1], ["candy", "Candy", 6, 92, 80, 0.04],
  ["heritage", "Indian heritage", 10, 58, 72, 0.12], ["marigold", "Marigold garden", 14, 78, 74, 0.08], ["lotus", "Lotus pond", -4, 60, 80, 0.14],
  ["peacock", "Peacock", -14, 62, 70, 0.1], ["monsoon", "Monsoon", -18, 46, 74, 0.14], ["jasmine", "Jasmine", 2, 48, 86, 0.1],
  ["mango", "Mango lassi", 16, 82, 76, 0.06], ["chai", "Masala chai", 18, 42, 72, 0.12], ["kesar", "Kesar", 20, 76, 74, 0.08],
  ["neem", "Neem", -8, 38, 70, 0.12], ["sandal", "Sandalwood", 16, 36, 78, 0.12], ["indigo", "Indigo dye", -20, 50, 76, 0.16],
  ["holi", "Holi", 4, 88, 74, 0.04], ["diya", "Diya glow", 22, 70, 76, 0.1], ["rangoli", "Rangoli", 8, 80, 72, 0.06],
  ["sea", "Sea breeze", -16, 56, 80, 0.12], ["meadow", "Meadow", -12, 54, 76, 0.1], ["blossom", "Spring blossom", 6, 66, 84, 0.08],
  ["autumn", "Autumn", 18, 56, 70, 0.1], ["winter", "Winter frost", -24, 30, 84, 0.16], ["sunrise", "Sunrise", 12, 84, 78, 0.06],
  ["dusk", "Dusk", -2, 44, 72, 0.18], ["citrus", "Citrus", 10, 90, 78, 0.04], ["berry", "Berry", -6, 60, 74, 0.1],
  ["sage", "Sage and clay", 6, 28, 74, 0.12], ["porcelain", "Porcelain", -10, 26, 86, 0.14], ["paper", "Craft paper", 14, 30, 80, 0.1],
  ["crayon", "Crayon box", 2, 74, 72, 0.06], ["chalk", "Chalkboard", -8, 22, 78, 0.14], ["library", "Library", 12, 34, 74, 0.16],
  ["playground", "Playground", 0, 86, 74, 0.04], ["science", "Science lab", -22, 52, 78, 0.12], ["art", "Art room", 10, 72, 78, 0.06],
  ["royal", "Royal", -4, 52, 74, 0.2], ["earth", "Earth", 16, 40, 70, 0.12], ["ocean", "Deep ocean", -20, 58, 74, 0.16],
];
export const ACCENT_STRENGTHS = ["Whisper", "Subtle", "Soft", "Lively, with section bands", "Bold, with section bands"] as const;
const STRENGTH = [0.14, 0.24, 0.3, 0.36, 0.46];
export interface AccentChoiceParsed { set: number; strength: number }
/** "off", "<family>-<1..5>", or the first names "subtle" and "lively". Unknown values give undefined. */
export function parseAccent(v: unknown): AccentChoiceParsed | "off" | undefined {
  if (v === "off") return "off";
  if (v === "subtle") return { set: 0, strength: 2 };
  if (v === "lively") return { set: 0, strength: 4 };
  const m = typeof v === "string" ? /^([a-z]+)-([1-5])$/.exec(v) : null;
  const set = m ? ACCENT_SETS.findIndex((x) => x[0] === m[1]) : -1;
  return m && set >= 0 ? { set, strength: Number(m[2]) } : undefined;
}
export const accentId = (a: AccentChoiceParsed) => `${ACCENT_SETS[a.set]![0]}-${a.strength}`;
export const ACCENT_COMBINATIONS = ACCENT_SETS.length * ACCENT_STRENGTHS.length;

function hsl(h: number, s: number, l: number): string {
  s /= 100; l /= 100;
  const f = (n: number) => { const k = (n + h / 30) % 12; return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1)); };
  return rgbToHexStr(f(0), f(8), f(4));
}
function rgbToHexStr(r: number, g: number, b: number): string { return "#" + [r, g, b].map((v) => Math.round(v * 255).toString(16).padStart(2, "0")).join("").toUpperCase(); }

export function softTones(p: Palette, a: AccentChoiceParsed): Record<ToneKey, { bg: string; line: string; paper: string }> {
  const [, , shift, sat, light, pull] = ACCENT_SETS[a.set] ?? ACCENT_SETS[0]!;
  const out = {} as Record<ToneKey, { bg: string; line: string; paper: string }>;
  for (const [k, h] of Object.entries(ROLE_HUES) as [ToneKey, number][]) {
    const hue = mix(hsl((h + shift + 360) % 360, sat, light), p.primary, pull);
    let t = (p.dark ? 0.85 : 1) * (STRENGTH[a.strength - 1] ?? 0.24);
    let bg = mix(p.surface, hue, t);
    while (contrast(p.fg, bg) < 7 && t > 0.06) { t -= 0.03; bg = mix(p.surface, hue, t); }
    // paper: a light sticky-note colour (pinboard layouts), always under dark ink #10131C.
    out[k] = { bg, line: mix(p.surface, hue, p.dark ? 0.55 : 0.7), paper: mix("#FFFFFF", hue, 0.36 + 0.05 * a.strength) };
  }
  return out;
}
/** Two faint page bands behind every other section (strengths 4 and 5). */
export function softBands(p: Palette, a: AccentChoiceParsed): [string, string] {
  const [, , shift, sat, light] = ACCENT_SETS[a.set] ?? ACCENT_SETS[0]!;
  const w = (p.dark ? 0.05 : 0.08) + (a.strength === 5 ? 0.03 : 0);
  return [mix(p.bg, hsl(ROLE_HUES.y + shift, sat, light), w), mix(p.bg, hsl(ROLE_HUES.g + shift, sat, light), w)];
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
  need("button label", p.onCta, p.cta, 4.5);
  need("pop 1 label", p.onPop1, p.pop1, 4.5);
  need("pop 2 label", p.onPop2, p.pop2, 4.5);
  need("pop 1 text on cards", p.pop1Ink, p.surface, 4.5);
  need("pop 2 text on cards", p.pop2Ink, p.surface, 4.5);
  return out;
}
