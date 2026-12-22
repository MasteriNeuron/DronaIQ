/**
 * Premium website looks: the 33 hero designs and the 27 palettes drawn from the demo images.
 *
 * Schools on a paid ERP plan (Foundation and up) and schools on trial get all of them. The low-cost Website + Admissions
 * plan keeps the 12 layouts with their 120 standard palettes, plus three premium hero designs and three premium palettes
 * as a showcase. A premium choice a school can no longer use falls back to its layout's default, so a downgraded site
 * never breaks.
 */
/** The 27 palettes taken from the demo images and business cards. */
export const PREMIUM_PALETTES: ReadonlySet<string> = new Set([
  "cobalt-flame", "teal-tangerine", "royal-invite", "gilded-scroll", "ice-cream-orange", "orchid", "purple-sunshine",
  "signal-orange", "cafe-cobalt", "lotus-gold", "sapphire-gold", "fresh-leaf", "lime-navy", "bold-primaries",
  "crimson-wave", "mustard-blue", "navy-signal", "saffron-ivory", "mandala-indigo", "olive-gold", "deep-teal",
  "cargo-orange", "navy-sky", "plum-marigold", "teal-sand", "forest-amber", "indigo-ember",
]);

/** Premium looks the Website + Admissions plan also gets, so every school can try the premium range. */
export const SHOWCASE_HEROES: readonly string[] = ["cinematic-fullscreen", "heritage-editorial", "curved-wave"];
export const SHOWCASE_PALETTES: readonly string[] = ["cobalt-flame", "lotus-gold", "fresh-leaf"];

/** Plans that include every premium look. */
const PREMIUM_PLANS: ReadonlySet<string> = new Set(["foundation", "growth", "scholar_pro", "enterprise"]);

/** Whether a school gets every premium look: a paid ERP plan, or a trial (trials run on Growth). */
export function hasPremiumLooks(plan: string | null | undefined, status?: string | null): boolean {
  return status === "trial" || (typeof plan === "string" && PREMIUM_PLANS.has(plan));
}

/** The Look Lab colours (ids lab-<n>) are premium too. */
export const isPremiumPalette = (id: string): boolean => (PREMIUM_PALETTES.has(id) || id.startsWith("lab-")) && !SHOWCASE_PALETTES.includes(id);
export const isPremiumHero = (id: string): boolean => !SHOWCASE_HEROES.includes(id);

/** Drop the premium choices a school's plan does not include. */
export function allowedLooks<T extends { palette?: string; hero?: string }>(choice: T | undefined, premium: boolean): T | undefined {
  if (!choice || premium) return choice;
  const out = { ...choice };
  if (typeof out.palette === "string" && isPremiumPalette(out.palette)) delete out.palette;
  if (typeof out.hero === "string" && isPremiumHero(out.hero)) delete out.hero;
  return out;
}
