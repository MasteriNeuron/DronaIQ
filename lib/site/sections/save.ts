import { isLayoutId, isPaletteId } from "@/lib/site/design";
import { SECTION_KEYS, cleanSectionChoices } from "./catalog";

/**
 * What a school saves from the admin console's website design page, as the patch for brand_config.design: a valid
 * layout and palette, every chosen section design, and "" for each part left on "Layout default" (the database
 * function removes those keys). Anything invalid is dropped; null when the layout or palette is not valid.
 */
export function siteDesignPatch(form: Record<string, unknown>): Record<string, string> | null {
  if (!isLayoutId(form.layout) || !isPaletteId(form.palette)) return null;
  const chosen = cleanSectionChoices(Object.fromEntries(SECTION_KEYS.map((k) => [k, form[k]])));
  const patch: Record<string, string> = { layout: form.layout, palette: form.palette };
  // fsz (text size) is set on the Website content page; leaving it out here keeps it when the design is saved
  for (const k of SECTION_KEYS) { if (k === "fsz") continue; const key = k === "btn" ? "button" : k; patch[key] = chosen[key] ?? ""; }
  return patch;
}
