import { uuid } from "../common";
import { ApiError } from "@/lib/api/errors";

/** Picks the allowed filters from a query string. Ids must be UUIDs; anything else is rejected before it reaches the database. */
export function pickFilters(url: URL, keys: readonly string[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const k of keys) {
    const v = url.searchParams.get(k);
    if (v === null || v === "") continue;
    if (k.endsWith("_id") && !uuid.safeParse(v).success) throw new ApiError(422, "invalid_value");
    out[k] = v;
  }
  return out;
}
export const idOr404 = (id: string) => { if (!uuid.safeParse(id).success) throw new ApiError(404, "not_found"); return id; };
