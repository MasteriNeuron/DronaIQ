import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isLayoutId, isPaletteId } from "@/lib/site/design";
import { preschoolDesign } from "@/lib/site/preschool/catalog";

/** "layout:palette", the unit two schools in one district must not share. */
export const designKey = (layout: string, palette: string) => `${layout}:${palette}`;
/** A pre-school design, unique per district in the same way. */
export const preschoolKey = (id: string) => `preschool:${id}`;

const clean = (s: string) => s.trim().replace(/[%_,()]/g, " ").replace(/\s+/g, " ").slice(0, 60);

/**
 * The designs already used by schools in one district, so a new school there picks a look of its own. Matches the district a
 * school recorded at sign-up (brand_config.location) and, for schools from before that was recorded, a city of the same name.
 * Returns design keys only: never which school uses them.
 */
export async function takenDesigns(db: SupabaseClient, where: { district?: string | null; state?: string | null }): Promise<string[]> {
  const district = where.district ? clean(where.district) : "", state = where.state ? clean(where.state) : "";
  if (district.length < 2 || state.length < 2) return [];
  const { data, error } = await db
    .from("tenants")
    .select("brand_config")
    .ilike("state", state)
    .or(`brand_config->location->>district.ilike.${district},city.ilike.${district}`)
    .limit(500);
  if (error || !data) return [];
  const out = new Set<string>();
  for (const row of data as { brand_config: { design?: { layout?: unknown; palette?: unknown; preschool?: unknown } } | null }[]) {
    const d = row.brand_config?.design;
    if (d && isLayoutId(d.layout) && isPaletteId(d.palette)) out.add(designKey(d.layout, d.palette));
    if (d && typeof d.preschool === "string" && preschoolDesign(d.preschool)) out.add(preschoolKey(d.preschool));
  }
  return [...out];
}
