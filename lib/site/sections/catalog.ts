/**
 * Extra design options for school websites, from the owner's design files (Dec 2026):
 *   - nav bar: 13 layouts x 9 colour styles (117 designs), drawn on the school header;
 *   - buttons: 45 single-element button styles for every call to action on the site;
 *   - numbers strip, why choose us, facilities: 20 layouts x 20 visuals each. Colours and type come from the school's
 *     own palette and layout, so every school keeps its colours (the files' palettes and fonts are the site's here).
 * A school's choice lives in brand_config.design (nav, button, nums, why, fac); the demo school previews any of them
 * with ?nav=, ?btn=, ?nums=, ?why= and ?fac=. Content always comes from the school's own blocks; nothing is invented.
 */

import { LOOK_AXES, LOOK_KEYS, parseLook, type LookChoice } from "@/lib/site/look/parse";
import { accentId, parseAccent, type AccentChoiceParsed } from "@/lib/site/design";

export const NAV_LAYOUTS = ["Classic", "Centered logo", "Stacked", "Floating pill", "Underline tabs", "Two-tier", "Split CTA", "Icon + label",
  "Bottom tab bar", "Ribbon logo", "Pill links", "Minimal menu", "Search bar"] as const;
export const NAV_STYLES = ["Your colours", "Midnight navy", "Saffron", "Frosted glass", "Maroon & gold", "Forest green", "Neo outline", "Violet gradient", "Cream classic"] as const;
export interface NavDesign { layout: number; style: number }
export const NAV_COUNT = NAV_LAYOUTS.length * NAV_STYLES.length;
export const navId = (d: NavDesign) => `a${d.layout}-s${d.style}`;
export function parseNav(v: unknown): NavDesign | undefined {
  const m = typeof v === "string" ? /^a(\d{1,2})-s(\d)$/.exec(v) : null;
  if (!m) return undefined;
  const layout = Number(m[1]), style = Number(m[2]);
  return layout >= 1 && layout <= NAV_LAYOUTS.length && style >= 1 && style <= NAV_STYLES.length ? { layout, style } : undefined;
}

/** id, name, group. Every one is one element (an <a> or <button>), so it works on any call to action of the site. */
export const BUTTON_STYLES: readonly (readonly [string, string, string])[] = [
  ["solid", "Solid rounded", "Basic"], ["square", "Square corners", "Basic"], ["pill", "Pill", "Basic"], ["squircle", "Squircle", "Basic"], ["leaf", "Leaf corners", "Basic"],
  ["outline", "Outline", "Basic"], ["outline-pill", "Outline pill (2nd colour)", "Basic"], ["soft", "Soft tint", "Basic"], ["ghost", "Underline ghost", "Basic"], ["arrow-link", "Arrow link", "Basic"],
  ["diagonal", "Diagonal split", "Two colour"], ["gradient", "Linear gradient", "Two colour"], ["mesh", "Mesh gradient", "Two colour"], ["gradient-border", "Gradient border", "Two colour"],
  ["neo-offset", "Neo offset shadow", "Two colour"], ["fill-left", "Fill from left", "Two colour"], ["fill-bottom", "Fill from bottom", "Two colour"],
  ["glass", "Frosted glass", "Glass"], ["glass-pill", "Tinted glass pill", "Glass"], ["liquid-glass", "Liquid glass", "Glass"], ["glass-white", "White frosted", "Glass"],
  ["neon", "Neon glow", "Effects"], ["neon-outline", "Neon outline", "Effects"], ["glow", "Soft colour glow", "Effects"], ["press-3d", "3D press", "Effects"], ["bevel", "Bevel gradient", "Effects"],
  ["brutal", "Neo-brutalist", "Effects"], ["clay", "Clay", "Effects"], ["gloss", "Gloss", "Effects"], ["shine", "Shine sweep", "Effects"], ["underline-draw", "Underline draw", "Effects"],
  ["shimmer", "Shimmer", "Effects"], ["aurora", "Aurora", "Effects"], ["pulse", "Pulse ring", "Effects"], ["spaced", "Spaced minimal", "Effects"], ["sparkle", "Sparkle CTA", "Components"],
  ["cut", "Cut corners", "Shapes"], ["ticket", "Ticket notch", "Shapes"], ["arrow", "Arrow pointer", "Shapes"], ["ribbon", "Ribbon", "Shapes"], ["hexagon", "Hexagon", "Shapes"],
  ["double", "Double border", "Shapes"], ["dashed", "Dashed", "Shapes"], ["icon-end", "Icon circle end", "Components"], ["floating", "Floating action", "Components"],
  ["glass-square", "Glass rounded square", "Glass"], ["glass-arrow", "Glass with arrow", "Glass"], ["burst", "Circle burst fill", "Two colour"], ["ripple", "Ripple on click", "Effects"],
  ["pixel", "Pixel retro", "Effects"], ["skew", "Skewed", "Shapes"], ["progress", "Progress fill", "Components"], ["chip", "Chip", "Components"],
  ["duo", "Duo split", "Two colour"], ["split-caret", "Split button + caret", "Two colour"], ["glass-icon", "Glass icon circle", "Glass"],
  ["neumorphic", "Neumorphic", "Effects"], ["text-roll", "Text roll", "Effects"], ["circle-icon", "Circle icon", "Shapes"], ["square-icon", "Rounded square icon", "Shapes"],
  ["icon-text", "Icon + text", "Components"], ["badge", "Counter badge", "Components"], ["loading", "Loading", "Components"], ["success", "Success", "Components"],
  ["toggle", "Toggle", "Components"], ["segmented", "Segmented", "Components"], ["group", "Button group", "Components"], ["social", "Social circles", "Components"],
  ["store", "Store badge", "Components"], ["like", "Like toggle", "Components"],
];
export const BUTTON_IDS = BUTTON_STYLES.map(([id]) => id);
export const isButtonStyle = (v: unknown): v is string => typeof v === "string" && BUTTON_IDS.includes(v);

export const NUMBER_LAYOUTS = ["Glass overlap", "Colour band", "Floating cards", "Open lines", "Giant 2x2", "Pills", "Ticker band", "Heading left grid", "Centred heading",
  "Heading left rows", "Ledger rows", "Centred columns", "Band tiles", "Staggered cards", "Hard shadow", "Circles", "Inline compact", "Split band", "Slanted band", "Colour-topped cards"] as const;
export const NUMBER_VISUALS = ["Accent rule", "Icon tile", "Bar", "Numbers only", "Ring", "Dot matrix", "Sparkline", "Mini columns", "Half gauge", "Icon in ring",
  "Segments", "Stairs", "Wave", "Tag", "Watermark icon", "Triple rings", "Pie", "Five dots", "Glow blob", "Big rule"] as const;
export const WHY_LAYOUTS = ["Six cards", "Title and checklist", "Alternating rows", "Bento grid", "Open columns", "Colour band", "Hover-expand strip", "Vertical rail", "Two-column big icons",
  "Centred cards", "Compact rows", "Hard shadow", "Glass on gradient", "Staggered cards", "Big feature", "Swipe carousel", "Circle badges", "Sticky title, cards", "Spotlight numbers", "Colour-topped cards"] as const;
export const WHY_VISUALS = ["Soft tile", "Outline circle", "Gradient tile", "Halo", "Watermark", "Big number", "Tag pill", "Icon and rule", "Hexagon", "Dark squircle",
  "Dotted backdrop", "Check badge", "Two-tone", "Glow", "Bare icon", "Offset circle", "Layered", "Number and bar", "Art header", "Text only"] as const;
export const FACILITY_LAYOUTS = ["Photo cards", "Featured and grid", "Mosaic", "Swipe carousel", "Alternating big rows", "Overlay cards", "Hover-expand strip", "Accordion rows", "Thumbnail list",
  "Masonry", "Polaroid tilt", "Centred cards", "Colour band", "Staggered cards", "Landscape cards", "Sticky title, 2 columns", "Hard shadow", "Glass on gradient", "Index list", "Colour-topped cards"] as const;
export const FACILITY_VISUALS = ["Gradient", "Dotted duotone", "Diagonal split", "Arch", "Circle", "Squircle", "Notched corner", "Pill", "Slanted edge", "Offset frame",
  "Stacked", "Wave bottom", "Window grid", "Blueprint", "Stripes", "Aurora", "Soft outline", "Sunburst", "Polaroid", "Icon only"] as const;

export type SectionKind = "nums" | "why" | "fac";
export const SECTION_AXES: Record<SectionKind, { name: string; layouts: readonly string[]; visuals: readonly string[] }> = {
  nums: { name: "Numbers strip", layouts: NUMBER_LAYOUTS, visuals: NUMBER_VISUALS },
  why: { name: "Why choose us", layouts: WHY_LAYOUTS, visuals: WHY_VISUALS },
  fac: { name: "Facilities", layouts: FACILITY_LAYOUTS, visuals: FACILITY_VISUALS },
};
export interface SectionDesign { layout: number; visual: number }
export const sectionId = (d: SectionDesign) => `L${d.layout}-V${d.visual}`;
export function parseSection(kind: SectionKind, v: unknown): SectionDesign | undefined {
  const m = typeof v === "string" ? /^L(\d{1,2})-V(\d{1,2})$/.exec(v) : null;
  if (!m) return undefined;
  const layout = Number(m[1]), visual = Number(m[2]), ax = SECTION_AXES[kind];
  return layout >= 1 && layout <= ax.layouts.length && visual >= 1 && visual <= ax.visuals.length ? { layout, visual } : undefined;
}

// ------------------------------------------------------------------- bento studios (admissions, events, clubs)
const BENTO_GRIDS = ["Command", "Timeline", "Hero step", "Side rails", "Pinwheel", "Magazine", "Four across", "Giant start", "Quad", "Bookends", "Banner middle", "Twin core", "Three column", "Staircase"];
/** 14 grids, each also mirrored, swapped and both: 56 layouts (CSS in public/site-sections/bento-grid.css). */
export const BENTO_LAYOUTS = BENTO_GRIDS.flatMap((g) => ["", " mirrored", " swapped", " mirrored and swapped"].map((v) => g + v));
export const BENTO_STYLES = ["Flat bento", "Liquid glass", "Neumorphic", "Claymorphic", "Neo brutal", "Gradient", "Outline", "Soft Apple"] as const;
export const BENTO_GRAPHICS = ["Aurora", "Dot grid", "Rings", "Blueprint", "Prism", "Plain"] as const;
export type BentoKind = "adm" | "events" | "clubs";
export const BENTO_KINDS: Record<BentoKind, string> = { adm: "Admissions", events: "Events and calendar", clubs: "Clubs and co-curriculars" };
export interface BentoDesign { layout: number; style: number; graphic: number }
export function parseBento(v: unknown): BentoDesign | undefined {
  const m = typeof v === "string" ? /^L(\d{1,2})-S(\d)-G(\d)$/.exec(v) : null;
  if (!m) return undefined;
  const layout = Number(m[1]), style = Number(m[2]), graphic = Number(m[3]);
  return layout >= 1 && layout <= BENTO_LAYOUTS.length && style >= 1 && style <= BENTO_STYLES.length && graphic >= 1 && graphic <= BENTO_GRAPHICS.length ? { layout, style, graphic } : undefined;
}
export const bentoId = (d: BentoDesign) => `L${d.layout}-S${d.style}-G${d.graphic}`;

// ------------------------------------------------------------------- 60-design studios: 10 layouts x 6 finishes
export type StudioKind = "faq" | "tour" | "accr" | "news" | "contact" | "foot" | "desk" | "acad" | "notice" | "admf" | "facu" | "gal" | "topbar" | "mv" | "achv";
const SHOWCASE_FINISHES = ["As designed", "Glass", "Double rule", "Neo brutal", "Soft clay", "Colour edge"] as const;
export const STUDIOS: Record<StudioKind, { name: string; layouts: readonly string[]; finishes: readonly string[] }> = {
  faq: { name: "Questions parents ask", layouts: ["School diary", "Help desk", "Chat", "Reading room", "File folder", "Arch flip cards", "Pinboard", "Timeline", "Two columns", "Big Q"], finishes: ["As designed", "Glass", "Double line", "Neo brutal", "Soft clay", "Colour edges"] },
  tour: { name: "Campus tour", layouts: ["Theatre", "Film strip", "Grand arch", "Campus map", "Index", "Widescreen", "Retro screen", "Phone story", "Porthole", "Photo wall"], finishes: ["As designed", "Glass", "Double line", "Neo brutal", "Soft clay", "Colour edges"] },
  accr: { name: "Accreditations and awards", layouts: ["Moving strip", "Shields", "Trophy shelf", "Tickets", "Honeycomb", "Certificate wall", "Ribbons", "Ledger", "Medallions", "Colour band"], finishes: ["As designed", "Glass", "Triple ring", "Neo brutal", "Soft clay", "Gradient seal"] },
  news: { name: "News and alumni", layouts: ["Split", "Front page", "Swipe rows", "Timeline", "Yearbook", "Voices", "Headlines", "Bento", "Spotlight", "Colour bands"], finishes: ["As designed", "Glass", "Triple ring", "Neo brutal", "Soft clay", "Colour edges"] },
  contact: { name: "Contact and map", layouts: ["Split", "Map banner", "Form first", "Three columns", "Floating card", "Centred", "Colour panel", "Airmail", "Round map", "Full map"], finishes: ["As designed", "Glass", "Triple ring", "Neo brutal", "Soft clay", "Colour edges"] },
  foot: { name: "Footer", layouts: ["Classic four", "Colour block", "Enquiry card", "Big name", "Centred", "Side panel", "Arch", "Boxed columns", "Ledger", "Island"], finishes: ["As designed", "Glass", "Double rule", "Neo brutal", "Soft clay", "Colour edge"] },
  desk: { name: "Principal's desk", layouts: ["Classic split", "Mirrored", "Centred portrait", "Arch frame", "Colour band", "Editorial", "Glass card", "Spotlight halo", "Letter and polaroid", "Bento"], finishes: ["As designed", "Glass", "Triple ring", "Neo brutal", "Soft clay", "Colour edges"] },
  acad: { name: "Academics", layouts: ["Tabs and cards", "Side tabs", "Staircase", "Timeline", "Colour band", "Editorial index", "Glass card", "Bento tiles", "Folder tabs", "Age ruler"], finishes: ["As designed", "Glass", "Triple ring", "Neo brutal", "Soft clay", "Colour edges"] },
  notice: { name: "Notice board", layouts: ["Sidebar list", "Card grid", "Ledger table", "Timeline", "Colour band", "Newspaper", "Glass card", "Bento tiles", "Pinboard", "Month groups"], finishes: ["As designed", "Glass", "Triple ring", "Neo brutal", "Soft clay", "Colour edges"] },
  admf: { name: "Admissions and enquiry form", layouts: ["Info and form", "Form first", "Stepper top", "Colour band", "Tabbed info", "Editorial fees", "Glass card", "Bento tiles", "Paper form", "Fee cards"], finishes: ["As designed", "Glass", "Triple ring", "Neo brutal", "Soft clay", "Colour edges"] },
  facu: { name: "Faculty and achievements", layouts: ["Stacked blocks", "Tabbed", "Scoreboard split", "Topper band", "Podium bars", "Editorial", "Glass card", "Bento tiles", "Yearbook", "Scroll rails"], finishes: ["As designed", "Glass", "Triple ring", "Neo brutal", "Soft clay", "Colour edges"] },
  gal: { name: "Photo gallery", layouts: ["Photo strip", "Masonry", "Caption grid", "Featured and thumbs", "Two-row band", "Editorial collage", "Glass card", "Bento mosaic", "Polaroid wall", "Snap carousel"], finishes: ["As designed", "Glass", "Triple ring", "Neo brutal", "Soft clay", "Colour edges"] },
  topbar: { name: "Top bar", layouts: ["Solid strip", "Ink strip", "Light hairline", "Floating glass pill", "Two-tier", "Gradient flow strip", "Centred ticker", "Badge-led", "Split with dividers", "Ribbon with panel"], finishes: ["As designed", "Glass", "Triple ring", "Neo brutal", "Soft clay", "Colour edges"] },
  /** Mission and vision as their own section (components/site/sections/Showcase.tsx), from the principal's desk text. */
  mv: { name: "Mission and vision", layouts: ["Twin cards", "Side bars", "Split band", "Numbered rows", "Quote cards", "Centred stack", "Offset cards", "Labelled panels", "Dark banner", "Connected"], finishes: SHOWCASE_FINISHES },
  /** Notices beside board toppers grouped by class, in place of the notice board (Showcase.tsx). */
  achv: { name: "News and achievements board", layouts: ["Colour headers", "Soft headers", "Wide notices", "Minimal", "Dark band", "Timeline and medals", "Stacked rows", "Bento", "Underlined tabs", "Ticket"], finishes: SHOWCASE_FINISHES },
};
export interface StudioDesign { n: number; layout: number; finish: number; /** Top bar only: ticker mode 1-5 and light effect 1-6. */ ticker?: number; effect?: number }
/** The top bar file's ticker modes and light effects (design/owner/topbar.html). */
export const TOPBAR_TICKERS = ["Scrolling marquee", "Fade rotate", "Vertical slide", "Typewriter", "Manual arrows"] as const;
export const TOPBAR_EFFECTS = ["No effect", "Shimmer sweep", "Colour flow", "Glow pulse", "Aurora", "Live-dot pulse"] as const;
/** Top bar ids: "D<1-60>" or "D<1-60>-A<1-5>-E<1-6>". */
export function parseTopbar(v: unknown): StudioDesign | undefined {
  const m = typeof v === "string" ? /^(D\d{1,2})(?:-A(\d)-E(\d))?$/.exec(v) : null;
  const d = m ? parseStudio(m[1]) : undefined;
  if (!d || !m) return undefined;
  const ticker = m[2] ? Number(m[2]) : 1, effect = m[3] ? Number(m[3]) : 1;
  return ticker >= 1 && ticker <= TOPBAR_TICKERS.length && effect >= 1 && effect <= TOPBAR_EFFECTS.length ? { ...d, ticker, effect } : undefined;
}
export const topbarId = (d: StudioDesign) => (d.ticker ?? 1) === 1 && (d.effect ?? 1) === 1 ? `D${d.n}` : `D${d.n}-A${d.ticker ?? 1}-E${d.effect ?? 1}`;
export function parseStudio(v: unknown): StudioDesign | undefined {
  const m = typeof v === "string" ? /^D(\d{1,2})$/.exec(v) : null;
  const n = m ? Number(m[1]) : 0;
  return n >= 1 && n <= 60 ? { n, layout: Math.floor((n - 1) / 6), finish: (n - 1) % 6 } : undefined;
}

/** Everything a school (or the demo, through the query) has picked; each field is validated, unknown values dropped. */
export interface SiteSections {
  nav?: NavDesign; button?: string; nums?: SectionDesign; why?: SectionDesign; fac?: SectionDesign;
  adm?: BentoDesign; events?: BentoDesign; clubs?: BentoDesign;
  faq?: StudioDesign; tour?: StudioDesign; accr?: StudioDesign; news?: StudioDesign; contact?: StudioDesign; foot?: StudioDesign;
  desk?: StudioDesign; acad?: StudioDesign; notice?: StudioDesign; admf?: StudioDesign; facu?: StudioDesign; gal?: StudioDesign; topbar?: StudioDesign; mv?: StudioDesign; achv?: StudioDesign;
  /** The Look layer (card style, background, motion, fonts): lib/site/look. */
  look?: LookChoice;
  /** Soft accent colours (lib/site/design.ts): "off", or a family and strength. Unset = Classic pastels, Subtle. */
  acc?: AccentChoiceParsed | "off";
  /** Text size the school chose (migration 057): s, m (default), l, xl. Scales the site's rem-based type. */
  fsz?: TextSize;
}
export const TEXT_SIZES = ["s", "m", "l", "xl"] as const;
export type TextSize = (typeof TEXT_SIZES)[number];
export const isTextSize = (v: unknown): v is TextSize => typeof v === "string" && (TEXT_SIZES as readonly string[]).includes(v);
/** Every design option key, as it appears in brand_config.design and (for the demo) in the page address. */
export const SECTION_KEYS = ["nav", "btn", "nums", "why", "fac", "adm", "events", "clubs", "faq", "tour", "accr", "news", "contact", "foot", "desk", "acad", "notice", "admf", "facu", "gal", "topbar", "mv", "achv", ...LOOK_KEYS, "acc", "fsz"] as const;
export function resolveSections(choice: Record<string, unknown> | undefined, preview: Record<string, string | undefined> = {}): SiteSections {
  const pick = (k: string) => preview[k] ?? choice?.[k === "btn" ? "button" : k];
  const button = pick("btn");
  return {
    nav: parseNav(pick("nav")), button: isButtonStyle(button) ? button : undefined,
    nums: parseSection("nums", pick("nums")), why: parseSection("why", pick("why")), fac: parseSection("fac", pick("fac")),
    adm: parseBento(pick("adm")), events: parseBento(pick("events")), clubs: parseBento(pick("clubs")),
    faq: parseStudio(pick("faq")), tour: parseStudio(pick("tour")), accr: parseStudio(pick("accr")), news: parseStudio(pick("news")), contact: parseStudio(pick("contact")), foot: parseStudio(pick("foot")),
    desk: parseStudio(pick("desk")), acad: parseStudio(pick("acad")), notice: parseStudio(pick("notice")), admf: parseStudio(pick("admf")),
    facu: parseStudio(pick("facu")), gal: parseStudio(pick("gal")), topbar: parseTopbar(pick("topbar")),
    mv: parseStudio(pick("mv")), achv: parseStudio(pick("achv")),
    look: parseLook((k) => pick(k)),
    acc: parseAccent(pick("acc")),
    fsz: isTextSize(pick("fsz")) && pick("fsz") !== "m" ? (pick("fsz") as TextSize) : undefined,
  };
}
/** Total number of design choices a school has, for the pages that say so. */
export const DESIGN_OPTION_COUNT = NAV_COUNT + BUTTON_STYLES.length + 3 * 400 + 3 * BENTO_LAYOUTS.length * BENTO_STYLES.length * BENTO_GRAPHICS.length + 15 * 60;

/** Keeps only valid design choices, keyed as brand_config.design stores them ("btn" is saved as "button"). */
export function cleanSectionChoices(raw: Record<string, unknown> | undefined): Record<string, string> {
  const s = resolveSections(undefined, Object.fromEntries(SECTION_KEYS.map((k) => [k, typeof raw?.[k] === "string" ? (raw[k] as string) : undefined])));
  const out: Record<string, string> = {};
  if (s.nav) out.nav = navId(s.nav);
  if (s.button) out.button = s.button;
  for (const k of ["nums", "why", "fac"] as const) { const d = s[k]; if (d) out[k] = sectionId(d); }
  for (const k of ["adm", "events", "clubs"] as const) { const d = s[k]; if (d) out[k] = bentoId(d); }
  for (const k of ["faq", "tour", "accr", "news", "contact", "foot", "desk", "acad", "notice", "admf", "facu", "gal", "mv", "achv"] as const) { const d = s[k]; if (d) out[k] = `D${d.n}`; }
  if (s.topbar) out.topbar = topbarId(s.topbar);
  if (s.acc) out.acc = s.acc === "off" ? "off" : accentId(s.acc);
  for (const k of LOOK_KEYS) { const n = s.look?.[LOOK_AXES[k].field]; if (n) out[k] = String(n); }
  if (s.fsz) out.fsz = s.fsz;
  return out;
}
