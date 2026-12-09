/** Lost and found: matching reports against found items and the handover rules. Pure functions. */
export const LF_CATEGORIES = ["bottle", "lunch_box", "bag", "uniform", "book", "stationery", "electronics", "jewellery", "sports", "other"] as const;
export type LfCategory = (typeof LF_CATEGORIES)[number];
export const LF_KINDS = ["lost", "found"] as const;
export type LfKind = (typeof LF_KINDS)[number];
export const LF_STATUSES = ["open", "matched", "claim_pending", "returned", "unclaimed", "closed"] as const;
export type LfStatus = (typeof LF_STATUSES)[number];

/** Jewellery and electronics are held by the office; the finder does not keep them. */
export const HIGH_VALUE: readonly LfCategory[] = ["jewellery", "electronics"];
export const UNCLAIMED_AFTER_DAYS = 90;

export interface LfItem { kind: LfKind; category: LfCategory; title: string; description?: string | null; colour?: string | null; location?: string | null; happened_on: string; name_tag?: string | null }

const STOP = new Set(["the", "a", "an", "of", "and", "with", "my", "his", "her", "is", "in", "on", "near", "small", "big"]);
const words = (s: string | null | undefined) => new Set((s ?? "").toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length > 1 && !STOP.has(w)));

function jaccard(a: Set<string>, b: Set<string>): number {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const w of a) if (b.has(w)) inter++;
  return inter / (a.size + b.size - inter);
}

/**
 * 0 to 100. A name tag that matches counts for most. Category must match, otherwise 0.
 * The result is a hint for office staff, never an automatic handover.
 */
export function matchScore(lost: LfItem, found: LfItem): number {
  if (lost.kind !== "lost" || found.kind !== "found") return 0;
  if (lost.category !== found.category) return 0;
  let score = 30;
  const a = (lost.name_tag ?? "").trim().toLowerCase();
  const b = (found.name_tag ?? "").trim().toLowerCase();
  if (a && b && (a === b || a.includes(b) || b.includes(a))) score += 40;
  if (lost.colour && found.colour && lost.colour.trim().toLowerCase() === found.colour.trim().toLowerCase()) score += 10;
  score += Math.round(jaccard(words(`${lost.title} ${lost.description ?? ""}`), words(`${found.title} ${found.description ?? ""}`)) * 15);
  score += Math.round(jaccard(words(lost.location), words(found.location)) * 5);
  const gapDays = Math.abs(Date.parse(lost.happened_on) - Date.parse(found.happened_on)) / 86_400_000;
  if (gapDays > 30) score -= 10;
  return Math.max(0, Math.min(100, score));
}

export function rankMatches(lost: LfItem, found: LfItem[], min = 40): { index: number; score: number }[] {
  return found
    .map((f, index) => ({ index, score: matchScore(lost, f) }))
    .filter((m) => m.score >= min)
    .sort((x, y) => y.score - x.score);
}

export const isHighValue = (c: LfCategory) => HIGH_VALUE.includes(c);

export function isUnclaimed(item: { status: LfStatus; kind: LfKind; happened_on: string }, now: Date): boolean {
  if (item.kind !== "found" || item.status === "returned" || item.status === "closed" || item.status === "unclaimed") return false;
  return (now.getTime() - Date.parse(item.happened_on)) / 86_400_000 > UNCLAIMED_AFTER_DAYS;
}

/** Handover needs staff to see who is collecting, and for a student the guardian or the student's own account. */
export function canHandOver(opts: { role: string; highValue: boolean; claimantVerified: boolean }): { ok: true } | { ok: false; reason: string } {
  if (!["super_admin", "principal", "admin_staff"].includes(opts.role)) return { ok: false, reason: "only office staff can hand items over" };
  if (!opts.claimantVerified) return { ok: false, reason: "verify the claimant first" };
  return { ok: true };
}
