/**
 * Aira theme engine: one universal chatbot interface, coloured per school through design tokens.
 *
 * A theme is derived from one of the 147 school-site palettes (lib/site/design.ts) and one of three variants:
 *   soft  - pastel glass on near-white, the approved Aira look
 *   vivid - the same layout with a stronger brand wash and filled user bubbles
 *   deep  - a dark glass version for dark websites
 * 147 x 3 = 441 candidates; each is checked for contrast and saturation and only those that pass are offered, which
 * the tests hold at 200 or more. Nothing here is hand-written per theme, and nothing a school types reaches the CSS.
 */
import { ALL_PALETTE_SEEDS, buildPalette, type Palette } from "@/lib/site/design";
import { contrast, fillWithLabel, hueGap, hueSat, inkOn, isDark, luminance, mix, onColor } from "@/lib/site/color";

export const AIRA_VARIANTS = ["soft", "vivid", "deep"] as const;
export type AiraVariant = (typeof AIRA_VARIANTS)[number];

export interface AiraTheme {
  id: string;
  paletteId: string;
  paletteName: string;
  variant: AiraVariant;
  dark: boolean;
  tokens: AiraTokens;
}

export interface AiraTokens {
  bg: string; fg: string; muted: string; line: string; brand: string; brandInk: string; onBrand: string;
  accent: string; accentInk: string; onAccent: string;
  blob1: string; blob2: string; blob3: string;
  glass: string; glassSolid: string; glassStrong: string;
  userBubble: string; onUser: string; botBubble: string; onBot: string;
  send1: string; send2: string; onSend: string;
  chip: string; chipInk: string; focus: string; online: string;
  tiles: { bg: string; ink: string }[];
  steps: { bg: string; ink: string }[];
  shadow: string;
}

const WHITE = "#FFFFFF";
const TILE_HUES = ["#7C5CFF", "#F59E0B", "#EC4899", "#10B981", "#0EA5E9", "#8B5CF6"] as const;
const STEP_HUES = ["#EF4444", "#A855F7", "#0EA5E9", "#22C55E", "#F59E0B", "#EC4899"] as const;

/** A send-button colour that carries a white icon at 3:1 or better (deepened a little if needed). */
function sendFill(c: string): string {
  let f = c;
  for (let i = 0; i < 20 && contrast(f, WHITE) < 3; i++) f = mix(f, "#000000", 0.05);
  return f;
}

const rgba = (hex: string, a: number) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255} / ${a})`;
};

/** Brand colours lead the tiles; the fixed friendly hues fill the rest, skipping any too close to a brand hue. */
function tileSeeds(p: Palette): string[] {
  const brand = [p.accent, p.secondary, p.pop1, p.pop2].filter((c) => hueSat(c).s > 0.25);
  const out: string[] = [];
  for (const c of [...brand, ...TILE_HUES]) {
    const h = hueSat(c).h;
    if (out.every((o) => hueGap(hueSat(o).h, h) > 28)) out.push(c);
    if (out.length === 6) break;
  }
  while (out.length < 6) out.push(TILE_HUES[out.length] as string);
  return out;
}

export function buildAiraTheme(p: Palette, variant: AiraVariant): AiraTheme {
  const dark = variant === "deep";
  const seedsAccent = p.accent, seedsSecondary = p.secondary;
  let t: AiraTokens;
  if (!dark) {
    const wash = variant === "vivid" ? 0.1 : 0.05;
    const bg = mix(WHITE, seedsAccent, wash);
    const blobT = variant === "vivid" ? 0.5 : 0.34;
    const fg = inkOn(mix("#0F172A", p.primary, 0.3), bg, 9);
    const brandInk = inkOn(p.primary, bg, 4.5);
    const user = variant === "vivid" ? fillWithLabel(seedsAccent, 4.5) : { fill: mix(WHITE, seedsAccent, 0.2), label: fg };
    const onUser = variant === "vivid" ? user.label : inkOn(fg, user.fill, 7);
    const send = { fill: sendFill(seedsAccent) }, send2 = { fill: sendFill(p.pop1) };
    const onSend = WHITE;
    t = {
      bg, fg, muted: inkOn(mix(fg, bg, 0.42), bg, 4.6), line: mix(bg, fg, 0.1),
      brand: p.primary, brandInk, onBrand: onColor(p.primary),
      accent: seedsAccent, accentInk: inkOn(seedsAccent, bg, 4.5), onAccent: onColor(seedsAccent),
      blob1: mix(WHITE, seedsAccent, blobT), blob2: mix(WHITE, seedsSecondary, blobT), blob3: mix(WHITE, p.pop1, blobT),
      glass: rgba(WHITE, 0.72), glassSolid: mix(bg, WHITE, 0.72), glassStrong: rgba(WHITE, 0.9),
      userBubble: user.fill, onUser, botBubble: WHITE, onBot: fg,
      send1: send.fill, send2: send2.fill, onSend,
      chip: mix(WHITE, seedsAccent, 0.1), chipInk: inkOn(fg, mix(WHITE, seedsAccent, 0.1), 7),
      focus: inkOn(seedsAccent, bg, 3), online: "#16A34A",
      tiles: tileSeeds(p).map((c) => { const b = mix(WHITE, c, variant === "vivid" ? 0.2 : 0.14); return { bg: b, ink: inkOn(c, b, 3.2) }; }),
      steps: STEP_HUES.map((c) => { const f = fillWithLabel(c, 4.5); return { bg: f.fill, ink: f.label }; }),
      shadow: rgba(mix(p.primary, "#000000", 0.2), 0.14),
    };
  } else {
    const bg = mix("#0B1020", p.primary, 0.28);
    const fg = inkOn("#F4F6FB", bg, 12);
    const raised = mix(bg, WHITE, 0.08);
    const user = fillWithLabel(seedsAccent, 4.5);
    const send = { fill: sendFill(seedsAccent) }, send2 = { fill: sendFill(p.pop1) };
    const onSend = WHITE;
    t = {
      bg, fg, muted: inkOn(mix(fg, bg, 0.35), raised, 4.6), line: mix(bg, fg, 0.16),
      brand: inkOn(p.accent, bg, 4.5), brandInk: inkOn(mix(p.accent, WHITE, 0.3), bg, 4.5), onBrand: onColor(p.accent),
      accent: seedsAccent, accentInk: inkOn(seedsAccent, raised, 4.5), onAccent: onColor(seedsAccent),
      blob1: rgba(seedsAccent, 0.32), blob2: rgba(seedsSecondary, 0.26), blob3: rgba(p.pop1, 0.22),
      glass: rgba(WHITE, 0.06), glassSolid: raised, glassStrong: rgba(WHITE, 0.1),
      userBubble: user.fill, onUser: user.label, botBubble: raised, onBot: inkOn(fg, raised, 9),
      send1: send.fill, send2: send2.fill, onSend,
      chip: mix(bg, WHITE, 0.1), chipInk: inkOn(fg, mix(bg, WHITE, 0.1), 7),
      focus: inkOn(seedsAccent, bg, 3), online: "#4ADE80",
      tiles: tileSeeds(p).map((c) => { const b = mix(bg, c, 0.24); return { bg: b, ink: inkOn(mix(c, WHITE, 0.25), b, 3.2) }; }),
      steps: STEP_HUES.map((c) => { const f = fillWithLabel(c, 4.5); return { bg: f.fill, ink: f.label }; }),
      shadow: "rgb(0 0 0 / 0.45)",
    };
  }
  return { id: `${p.id}--${variant}`, paletteId: p.id, paletteName: p.name, variant, dark, tokens: t };
}

/** Every check a theme must pass before a school can be offered it. Empty means the theme is good. */
export function airaThemeProblems(theme: AiraTheme): string[] {
  const t = theme.tokens, out: string[] = [];
  const need = (label: string, a: string, b: string, min: number) => { const r = contrast(a, b); if (r < min) out.push(`${label} ${r.toFixed(2)} < ${min}`); };
  need("text on page", t.fg, t.bg, 7);
  need("text on card", t.fg, t.glassSolid, 7);
  need("muted text", t.muted, t.glassSolid, 4.5);
  need("brand name", t.brandInk, t.bg, 4.5);
  need("accent text", t.accentInk, theme.dark ? t.glassSolid : t.bg, 4.5);
  need("user bubble", t.onUser, t.userBubble, 4.5);
  need("assistant bubble", t.onBot, t.botBubble, 7);
  need("chip", t.chipInk, t.chip, 4.5);
  need("send icon (start)", t.onSend, t.send1, 3);
  need("send icon (end)", t.onSend, t.send2, 3);
  need("focus ring", t.focus, t.bg, 3);
  t.tiles.forEach((x, i) => { need(`tile ${i + 1} icon`, x.ink, x.bg, 3); need(`tile ${i + 1} label`, t.fg, x.bg, 4.5); });
  t.steps.forEach((x, i) => need(`step ${i + 1}`, x.ink, x.bg, 4.5));
  // Pastel discipline: a light theme's page must stay near-white and calm, a dark one genuinely dark.
  if (!theme.dark && (luminance(t.bg) < 0.82 || hueSat(t.bg).s > 0.85 && luminance(t.bg) < 0.9)) out.push("background too strong");
  if (theme.dark && !isDark(t.bg)) out.push("dark background not dark");
  // Bubbles must be told apart from the card they sit on.
  if (contrast(t.userBubble, t.botBubble) < 1.08) out.push("bubbles too alike");
  return out;
}

let cache: { all: AiraTheme[]; valid: AiraTheme[]; byId: Map<string, AiraTheme> } | null = null;
function catalog() {
  if (cache) return cache;
  const all = ALL_PALETTE_SEEDS.map(buildPalette).flatMap((p) => AIRA_VARIANTS.map((v) => buildAiraTheme(p, v)));
  const valid = all.filter((t) => airaThemeProblems(t).length === 0);
  cache = { all, valid, byId: new Map(valid.map((t) => [t.id, t])) };
  return cache;
}

export const allAiraThemes = () => catalog().all;
/** The validated themes a school may pick from. */
export const validAiraThemes = () => catalog().valid;
export const airaThemeById = (id: string | null | undefined) => (id ? catalog().byId.get(id) : undefined);
export const isAiraThemeId = (v: unknown): v is string => typeof v === "string" && catalog().byId.has(v);

/** The theme for a school whose website DronaIQ hosts: its own palette, in the requested mode. */
export function themeForPalette(paletteId: string, mode: "auto" | "light" | "dark" = "auto", dark = false): AiraTheme {
  const wantDark = mode === "dark" || (mode === "auto" && dark);
  const order: AiraVariant[] = wantDark ? ["deep", "soft", "vivid"] : ["soft", "vivid", "deep"];
  for (const v of order) {
    const t = airaThemeById(`${paletteId}--${v}`);
    if (t) return t;
  }
  return validAiraThemes()[0] as AiraTheme;
}

/** Colours read from a school's existing website (lib/aira/site-colors.ts). Any of them may be missing. */
export interface SiteColors {
  primary?: string; secondary?: string; accent?: string; background?: string; text?: string; button?: string;
  gradients?: boolean; dark?: boolean; multicolour?: boolean;
}

export interface ThemeSuggestion { theme: AiraTheme; score: number; why: string }

/**
 * Ranks validated themes against a website's colours: how close the brand hues are, how well the mode matches, and a
 * small preference for calm saturation. Returns the best few, at most one per palette, so the alternatives differ.
 */
export function suggestThemes(site: SiteColors, count = 4, style: "premium" | "playful" = "premium"): ThemeSuggestion[] {
  const brand = [site.primary, site.button, site.accent, site.secondary].filter((c): c is string => !!c && hueSat(c).s > 0.12);
  const wantDark = site.dark ?? (site.background ? isDark(site.background) : false);
  const scored = validAiraThemes().map((theme) => {
    const p = buildPaletteCached(theme.paletteId);
    let score = 0;
    const reasons: string[] = [];
    // hue closeness: each site colour finds its nearest theme colour
    for (const [i, c] of brand.entries()) {
      const w = i === 0 ? 3 : 1.5;
      const hs = hueSat(c);
      const nearest = Math.min(...[p.primary, p.accent, p.secondary].map((x) => hueGap(hueSat(x).h, hs.h) + Math.abs(luminance(x) - luminance(c)) * 120));
      score -= nearest * w;
    }
    if (brand.length) reasons.push("matches the website's brand colours");
    // mode
    if (theme.dark === wantDark) { score += 60; reasons.push(wantDark ? "dark like the website" : "light like the website"); } else score -= 80;
    if (!wantDark && theme.variant === (style === "playful" || site.multicolour ? "vivid" : "soft")) score += 18;
    // calm saturation: avoid themes much louder than the site
    const siteSat = brand.length ? Math.max(...brand.map((c) => hueSat(c).s)) : 0.5;
    score -= Math.max(0, hueSat(p.accent).s - siteSat - 0.2) * 40;
    return { theme, score, why: reasons.join(", ") || "a balanced, readable default" };
  });
  scored.sort((a, b) => b.score - a.score);
  const seen = new Set<string>(), out: ThemeSuggestion[] = [];
  for (const s of scored) {
    if (seen.has(s.theme.paletteId)) continue;
    seen.add(s.theme.paletteId);
    out.push(s);
    if (out.length === count) break;
  }
  return out;
}

const paletteCache = new Map<string, Palette>();
function buildPaletteCached(id: string): Palette {
  let p = paletteCache.get(id);
  if (!p) {
    const seed = ALL_PALETTE_SEEDS.find((s) => s[0] === id);
    p = buildPalette(seed!);
    paletteCache.set(id, p);
  }
  return p;
}

/** Alternatives to show next to a school's current theme: the other variants of its palette plus near neighbours. */
export function alternativeThemes(current: AiraTheme, count = 5): AiraTheme[] {
  const p = buildPaletteCached(current.paletteId);
  const sameFamily = AIRA_VARIANTS.map((v) => airaThemeById(`${current.paletteId}--${v}`)).filter((t): t is AiraTheme => !!t && t.id !== current.id);
  const neighbours = suggestThemes({ primary: p.primary, accent: p.accent, secondary: p.secondary, dark: current.dark }, count + 1)
    .map((s) => s.theme).filter((t) => t.paletteId !== current.paletteId);
  return [...sameFamily, ...neighbours].slice(0, count);
}

/** CSS custom properties for one theme, scoped to a class. Values come only from the palette maths above. */
export function airaThemeCss(theme: AiraTheme, selector = `.aira-t-${theme.id}`): string {
  const t = theme.tokens;
  const vars: Record<string, string> = {
    "--a-bg": t.bg, "--a-fg": t.fg, "--a-muted": t.muted, "--a-line": t.line,
    "--a-brand": t.brand, "--a-brand-ink": t.brandInk, "--a-on-brand": t.onBrand,
    "--a-accent": t.accent, "--a-accent-ink": t.accentInk, "--a-on-accent": t.onAccent,
    "--a-blob1": t.blob1, "--a-blob2": t.blob2, "--a-blob3": t.blob3,
    "--a-glass": t.glass, "--a-glass-solid": t.glassSolid, "--a-glass-strong": t.glassStrong,
    "--a-user": t.userBubble, "--a-on-user": t.onUser, "--a-bot": t.botBubble, "--a-on-bot": t.onBot,
    "--a-send1": t.send1, "--a-send2": t.send2, "--a-on-send": t.onSend,
    "--a-chip": t.chip, "--a-chip-ink": t.chipInk, "--a-focus": t.focus, "--a-online": t.online, "--a-shadow": t.shadow,
    "color-scheme": theme.dark ? "dark" : "light",
  };
  t.tiles.forEach((x, i) => { vars[`--a-tile${i + 1}`] = x.bg; vars[`--a-tile${i + 1}-ink`] = x.ink; });
  t.steps.forEach((x, i) => { vars[`--a-step${i + 1}`] = x.bg; vars[`--a-step${i + 1}-ink`] = x.ink; });
  return `${selector}{${Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(";")}}`;
}
