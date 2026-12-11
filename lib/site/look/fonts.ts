import { LOOK_FONT_FALLBACK, LOOK_FONT_FILES, type LookFont } from "./fontList";

/**
 * Heading and text typefaces for the Look layer: every font of the owner's Look Lab (303 heading, 290 text). The
 * Content-Security-Policy allows fonts from the site only, so they are self-hosted (scripts/site/look-fonts.cjs puts the
 * Latin 400/700 files in public/site-look/fonts). Faces the site already ships in app/layout.tsx use that copy.
 * Hindi text falls back to the site's Devanagari face.
 */
const deva = "var(--font-devanagari-sans)";
const BUILT_IN: Record<string, string> = {
  Fraunces: "var(--font-fraunces)", Cormorant: "var(--font-cormorant)", "DM Serif Display": "var(--font-dmserif)", Outfit: "var(--font-outfit)",
  "Plus Jakarta Sans": "var(--font-jakarta)", "Space Grotesk": "var(--font-space)", Poppins: "var(--font-poppins)", Manrope: "var(--font-manrope)",
  Montserrat: "var(--font-montserrat)", "Baloo 2": "var(--font-baloo)", Inter: "var(--font-inter)",
};
export interface LookFontChoice { name: string; stack: string; file?: LookFont }
function choice(f: LookFont): LookFontChoice {
  const tail = `${deva}, ${LOOK_FONT_FALLBACK[f.k] ?? LOOK_FONT_FALLBACK.s}`;
  const built = BUILT_IN[f.n];
  return built ? { name: f.n, stack: `${built}, ${tail}` } : { name: f.n, stack: `"lk-${f.s}", ${tail}`, file: f };
}
export const LOOK_HEAD_FONTS: readonly LookFontChoice[] = LOOK_FONT_FILES.filter((f) => f.h).map(choice);
export const LOOK_TEXT_FONTS: readonly LookFontChoice[] = LOOK_FONT_FILES.filter((f) => f.b).map(choice);

/** The @font-face rules for one chosen font (nothing for faces the site already ships). */
export function fontFace(c: LookFontChoice | undefined): string {
  const f = c?.file;
  if (!f) return "";
  const one = f.w.length === 1;
  return f.w.map((w) => `@font-face{font-family:"lk-${f.s}";src:url(/site-look/fonts/${f.s}-${w}.woff2) format("woff2");font-weight:${one ? "100 900" : w};font-style:normal;font-display:swap}`).join("");
}
