/**
 * DronaIQ Magazine Studio: 56 colour and font styles for school magazines and newsletters.
 * Each style is five colours (primary, accent, highlight, secondary, paper) plus a font pair.
 * Text colours are derived so every pairing stays readable (WCAG AA), the same rules as the style workbook.
 * Cover colours reach the page through public/magazine/magazine.css (one class per style), because the
 * site's security policy blocks inline style attributes. tests/magazine-styles.test.ts keeps both in step.
 */
import { contrast, luminance } from "@/lib/site/color";

export type MagazineMood = "Classic" | "Bold" | "Soft" | "Nature" | "Dark" | "Premium" | "Playful";

/** Heading and body fonts, mapped onto fonts the site already loads. Hindi pairs use Devanagari-ready faces. */
export const MAGAZINE_FONTS = [
  { heading: "Poppins", body: "Mukta", css: "var(--font-poppins), sans-serif", weight: 800, hindi: true },
  { heading: "Playfair Display", body: "Source Sans 3", css: "var(--font-fraunces), Georgia, serif", weight: 800, hindi: false },
  { heading: "Fredoka", body: "Nunito", css: "var(--font-outfit), sans-serif", weight: 700, hindi: false },
  { heading: "Montserrat", body: "Lora", css: "var(--font-jakarta), sans-serif", weight: 800, hindi: false },
  { heading: "Merriweather", body: "Open Sans", css: "var(--font-fraunces), Georgia, serif", weight: 900, hindi: false },
  { heading: "DM Serif Display", body: "DM Sans", css: "var(--font-dmserif), Georgia, serif", weight: 400, hindi: false },
  { heading: "Baloo 2", body: "Hind", css: "var(--font-baloo), sans-serif", weight: 800, hindi: true },
  { heading: "Oswald", body: "Roboto", css: "var(--font-space), sans-serif", weight: 700, hindi: false },
  { heading: "Quicksand", body: "Nunito", css: "var(--font-outfit), sans-serif", weight: 700, hindi: false },
] as const;

type Seed = readonly [id: string, name: string, mood: MagazineMood, primary: string, accent: string, highlight: string, secondary: string, paper: string, font: number];

const SEEDS: readonly Seed[] = [
  ["royal-navy-and-orange", "Royal Navy & Orange", "Classic", "#13294B", "#F26A21", "#F7B731", "#2F8F5B", "#FFF7E8", 0],
  ["oxford-blue-and-gold", "Oxford Blue & Gold", "Classic", "#0B2545", "#C9A227", "#8DA9C4", "#134074", "#FBF8F1", 4],
  ["maroon-and-gold", "Maroon & Gold", "Classic", "#6B1F2A", "#D4A017", "#E8C98A", "#2E5E4E", "#FBF5EA", 5],
  ["forest-and-cream", "Forest & Cream", "Classic", "#1F4D3A", "#E07A2F", "#F2C14E", "#3A7CA5", "#F8F4E6", 3],
  ["cambridge-blue", "Cambridge Blue", "Classic", "#1D3557", "#E63946", "#A8DADC", "#457B9D", "#F1FAEE", 0],
  ["burgundy-and-sand", "Burgundy & Sand", "Classic", "#5A1A2B", "#E6A15C", "#F2D7A6", "#3D6B5E", "#FAF3E7", 4],
  ["ink-and-saffron", "Ink & Saffron", "Classic", "#1B1F3B", "#FF9933", "#F7D154", "#138808", "#FFF9EE", 6],
  ["deep-teal-and-coral", "Deep Teal & Coral", "Classic", "#0F4C5C", "#FB6F5C", "#F9C74F", "#90BE6D", "#F7F3EB", 3],
  ["slate-and-amber", "Slate & Amber", "Classic", "#2B3A4A", "#F59E0B", "#FCD34D", "#0EA5A4", "#F6F4EF", 0],
  ["prussian-and-peach", "Prussian & Peach", "Classic", "#14213D", "#FCA311", "#E5E5E5", "#2A9D8F", "#FFFBF2", 5],
  ["electric-blue", "Electric Blue", "Bold", "#0033A0", "#FF5A1F", "#FFD100", "#00A878", "#FFFFFF", 7],
  ["scarlet-and-navy", "Scarlet & Navy", "Bold", "#C8102E", "#0A2342", "#F9B233", "#2D9CDB", "#FFF8F0", 7],
  ["violet-energy", "Violet Energy", "Bold", "#4B1D91", "#FF7A00", "#FFC914", "#17BEBB", "#FBF8FF", 0],
  ["hot-pink-and-indigo", "Hot Pink & Indigo", "Bold", "#2E1A6B", "#FF3E8A", "#FFC857", "#26C6DA", "#FFF7FB", 6],
  ["lime-and-black", "Lime & Black", "Bold", "#111827", "#A3E635", "#FACC15", "#22D3EE", "#F9FAF5", 7],
  ["tangerine-teal", "Tangerine Teal", "Bold", "#00525E", "#FF8A1F", "#FFD166", "#06D6A0", "#FFFAF0", 0],
  ["cobalt-and-yellow", "Cobalt & Yellow", "Bold", "#1746A2", "#F9C80E", "#FF6B35", "#3DDC97", "#F7F9FF", 6],
  ["crimson-sport", "Crimson Sport", "Bold", "#8E1B2C", "#FF7B00", "#FFD60A", "#003566", "#FFF9F3", 7],
  ["magenta-pop", "Magenta Pop", "Bold", "#7A0C5D", "#FF6F59", "#FFC857", "#2EC4B6", "#FFF6FA", 0],
  ["sunburst", "Sunburst", "Bold", "#C2410C", "#0F766E", "#FACC15", "#1E3A8A", "#FFFBEB", 6],
  ["peach-and-mint", "Peach & Mint", "Soft", "#3D405B", "#F4A261", "#F2CC8F", "#81B29A", "#FDF6EC", 8],
  ["lavender-sky", "Lavender Sky", "Soft", "#4C4A8A", "#F28CB1", "#FFD97D", "#7BC8F6", "#F8F6FF", 2],
  ["blush-and-sage", "Blush & Sage", "Soft", "#5B3A47", "#E58F9F", "#F6D6C2", "#8AA68A", "#FFF5F2", 8],
  ["baby-blue-and-butter", "Baby Blue & Butter", "Soft", "#2F5D8C", "#F6AE2D", "#FDE68A", "#86BBD8", "#F5FAFD", 6],
  ["cotton-candy", "Cotton Candy", "Soft", "#5E3B8C", "#FF8FAB", "#FFE066", "#7AD7F0", "#FFF8FC", 2],
  ["mint-fresh", "Mint Fresh", "Soft", "#14594B", "#FF9F68", "#FFE29A", "#5FC9A8", "#F2FBF7", 8],
  ["rose-quartz", "Rose Quartz", "Soft", "#7B2D4B", "#F08A5D", "#F9DCC4", "#6BA292", "#FFF4EF", 8],
  ["powder-pastel", "Powder Pastel", "Soft", "#355070", "#E56B6F", "#EAAC8B", "#B56576", "#FBF3EF", 0],
  ["lilac-and-lemon", "Lilac & Lemon", "Soft", "#4A3F8F", "#FFC93C", "#FFE8A3", "#9B8CE6", "#FAF8FF", 2],
  ["seashell", "Seashell", "Soft", "#264653", "#E76F51", "#F4A261", "#2A9D8F", "#FDF8F3", 6],
  ["meadow", "Meadow", "Nature", "#2D5016", "#F4A300", "#D9ED92", "#52B788", "#F7F9EC", 4],
  ["ocean", "Ocean", "Nature", "#03396C", "#00B4D8", "#FFD166", "#90E0EF", "#F4FAFD", 0],
  ["earth-and-terracotta", "Earth & Terracotta", "Nature", "#5C3B28", "#D2691E", "#E9C46A", "#6B8E4E", "#FAF3E6", 3],
  ["rainforest", "Rainforest", "Nature", "#0B3D2E", "#F2A541", "#B7E4C7", "#2D6A4F", "#F6FBF3", 4],
  ["sunset-savanna", "Sunset Savanna", "Nature", "#7F2A1D", "#F59E0B", "#FDE68A", "#4D7C0F", "#FFF7E6", 4],
  ["himalaya", "Himalaya", "Nature", "#1F3A5F", "#E4572E", "#A7C4E0", "#4E8F6A", "#F6F8FB", 0],
  ["lotus-pond", "Lotus Pond", "Nature", "#1B4965", "#F28482", "#F6BD60", "#62B6CB", "#FAF5F0", 3],
  ["spice-market", "Spice Market", "Nature", "#6B2D0F", "#E85D04", "#FFBA08", "#386641", "#FFF6E8", 6],
  ["midnight-neon", "Midnight Neon", "Dark", "#1E293B", "#22D3EE", "#A78BFA", "#34D399", "#0B1120", 7],
  ["charcoal-and-gold", "Charcoal & Gold", "Dark", "#2B2B2B", "#D4AF37", "#F5E6A8", "#7C9A92", "#141414", 5],
  ["space-violet", "Space Violet", "Dark", "#2A1B5E", "#FF7AC6", "#FFD369", "#4FD1C5", "#0E0A24", 0],
  ["deep-ocean", "Deep Ocean", "Dark", "#0B3954", "#FF8C42", "#FFD166", "#4ECDC4", "#071A26", 7],
  ["graphite-and-orange", "Graphite & Orange", "Dark", "#2F3640", "#FF6B00", "#FFC93C", "#00C2A8", "#15191E", 0],
  ["emerald-night", "Emerald Night", "Dark", "#0B3B2E", "#E9C46A", "#F4A261", "#2EC4B6", "#07201A", 5],
  ["ivory-and-emerald", "Ivory & Emerald", "Premium", "#0D4D3C", "#B8860B", "#E7D8A8", "#7A1F3D", "#FCFAF3", 1],
  ["plum-and-rose-gold", "Plum & Rose Gold", "Premium", "#4A1942", "#C98B7B", "#EBC9B8", "#7B6D8D", "#FBF5F3", 1],
  ["black-and-gold-luxe", "Black & Gold Luxe", "Premium", "#111111", "#C5A046", "#E8DDB5", "#6D6D6D", "#FAF8F2", 1],
  ["bordeaux-linen", "Bordeaux Linen", "Premium", "#4B1D2F", "#B07D62", "#E2C7A5", "#4F6D5B", "#F7F1E8", 5],
  ["sapphire-and-silver", "Sapphire & Silver", "Premium", "#0F2A5C", "#9AA5B1", "#D9E2EC", "#C9A227", "#F8FAFC", 1],
  ["pine-and-brass", "Pine & Brass", "Premium", "#17413A", "#B5833A", "#E6CF9A", "#8C3B3B", "#F8F4EA", 3],
  ["candy-sports", "Candy Sports", "Playful", "#1D4ED8", "#F43F5E", "#FBBF24", "#10B981", "#FFFFFF", 2],
  ["rainbow-kids", "Rainbow Kids", "Playful", "#3B2A8C", "#FF5D5D", "#FFCE3A", "#3AA7FF", "#FFFDF5", 2],
  ["citrus-splash", "Citrus Splash", "Playful", "#0D5C63", "#FF7F11", "#FFD23F", "#8AC926", "#FFFCF2", 6],
  ["aqua-pop", "Aqua Pop", "Playful", "#0A558C", "#FF6F91", "#FFC75F", "#00C9A7", "#F4FDFF", 2],
  ["bubblegum-navy", "Bubblegum Navy", "Playful", "#1B2A6B", "#FF6FB5", "#8EE3EF", "#FFD166", "#FFF9FD", 8],
  ["jungle-punch", "Jungle Punch", "Playful", "#0F5132", "#FF5D8F", "#FFD60A", "#00A6FB", "#F6FFF4", 2],
];

export interface MagazineStyle {
  id: string; name: string; mood: MagazineMood;
  primary: string; accent: string; highlight: string; secondary: string; paper: string;
  /** Body text on paper, headline colour on paper, and readable text on the primary, highlight and accent fills. */
  ink: string; headline: string; onPrimary: string; onHighlight: string; onAccent: string;
  font: (typeof MAGAZINE_FONTS)[number];
}

const DARK_INK = "#1C2433", LIGHT_INK = "#F4F1EA";
const readableOn = (fill: string) => (contrast(fill, "#FFFFFF") >= contrast(fill, DARK_INK) ? "#FFFFFF" : DARK_INK);

export const MAGAZINE_STYLES: MagazineStyle[] = SEEDS.map(([id, name, mood, primary, accent, highlight, secondary, paper, f]) => {
  const ink = luminance(paper) > 0.3 ? DARK_INK : LIGHT_INK;
  return {
    id, name, mood, primary, accent, highlight, secondary, paper, ink,
    headline: contrast(primary, paper) >= 4.5 ? primary : ink,
    onPrimary: readableOn(primary), onHighlight: readableOn(highlight), onAccent: readableOn(accent),
    font: MAGAZINE_FONTS[f] ?? MAGAZINE_FONTS[0],
  };
});

export const MAGAZINE_MOODS: MagazineMood[] = ["Classic", "Premium", "Bold", "Soft", "Nature", "Playful", "Dark"];
export const magazineStyle = (id: string) => MAGAZINE_STYLES.find((s) => s.id === id);

/** The CSS custom properties a cover reads. Used to build public/magazine/covers.css and by its test. */
export function coverVars(s: MagazineStyle): Record<string, string> {
  return {
    "--mz-primary": s.primary, "--mz-accent": s.accent, "--mz-highlight": s.highlight, "--mz-secondary": s.secondary, "--mz-paper": s.paper,
    "--mz-ink": s.ink, "--mz-headline": s.headline, "--mz-on-primary": s.onPrimary, "--mz-on-highlight": s.onHighlight, "--mz-on-accent": s.onAccent,
    "--mz-font": s.font.css, "--mz-weight": String(s.font.weight),
  };
}
