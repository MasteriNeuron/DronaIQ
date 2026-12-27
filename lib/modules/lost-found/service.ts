import "server-only";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/errors";
import { can } from "@/lib/auth/rbac";
import { writeCampusAuditLog, type CampusOpsActor } from "@/lib/modules/campus-ops/shared";
import { LF_CATEGORIES, LF_KINDS, canHandOver, isHighValue, isUnclaimed, rankMatches, type LfCategory, type LfItem, type LfKind, type LfStatus } from "./engine";
import { istToday } from "@/lib/admin/format";

const photoKey = z.string().max(300).refine((k) => !/^(https?:|data:|\/)/i.test(k) && !k.includes(".."), "invalid key");
export const reportSchema = z.object({
  kind: z.enum(LF_KINDS),
  category: z.enum(LF_CATEGORIES),
  title: z.string().trim().min(2).max(120),
  description: z.string().trim().max(1000).nullable().optional(),
  colour: z.string().trim().max(30).nullable().optional(),
  location: z.string().trim().max(120).nullable().optional(),
  happened_on: z.string().date(),
  name_tag: z.string().trim().max(60).nullable().optional(),
  photo_storage_key: photoKey.nullable().optional(),
  student_id: z.string().uuid().nullable().optional(),
  held_at: z.string().trim().max(120).nullable().optional(),
});
export const claimSchema = z.object({
  claimant_name: z.string().trim().min(2).max(80),
  claimant_phone: z.string().regex(/^\+91[6-9][0-9]{9}$/).nullable().optional(),
  relation: z.string().trim().max(40).nullable().optional(),
  proof_note: z.string().trim().max(1000).nullable().optional(),
});

const COLS = "id, item_no, kind, category, title, description, colour, location, happened_on, name_tag, photo_storage_key, student_id, reported_by, held_at, status, matched_item_id, created_at, updated_at";
type Item = LfItem & { id: string; status: LfStatus; reported_by: string | null; matched_item_id: string | null };

export function createLostFoundService(db: SupabaseClient, opts: { now?: () => Date } = {}) {
  const now = () => (opts.now ?? (() => new Date()))();
  const isManager = (a: CampusOpsActor) => can(a.role, "lost_found:manage");

  async function loadItem(a: CampusOpsActor, id: string) {
    const { data, error } = await db.from("lost_found_items").select(COLS).eq("tenant_id", a.tenantId).eq("id", id).maybeSingle();
    if (error) throw new ApiError(500, "server_error");
    if (!data) throw new ApiError(404, "not_found");
    return data as Item;
  }
  const loadClaim = async (a: CampusOpsActor, id: string) => {
    const { data, error } = await db.from("lost_found_claims").select("*").eq("tenant_id", a.tenantId).eq("id", id).maybeSingle();
    if (error) throw new ApiError(500, "server_error");
    if (!data) throw new ApiError(404, "not_found");
    return data as { id: string; item_id: string; status: "pending" | "verified" | "handed_over" | "rejected" };
  };
  const audit = (a: CampusOpsActor, action: string, id: string, ipHash: string | null) =>
    writeCampusAuditLog(db, { tenantId: a.tenantId, actorUserId: a.userId, actorRole: a.role, action, resourceType: "lost_found", resourceId: id, ipHash });

  return {
    async report(a: CampusOpsActor, input: unknown, ipHash: string | null = null) {
      const v = reportSchema.parse(input);
      if (v.kind === "found" && !isManager(a) && v.held_at) throw new ApiError(403, "forbidden"); // only the office says where an item is kept
      const ymd = istToday(now().getTime());
      const letter = v.kind === "lost" ? "L" : "F";
      for (let attempt = 0; attempt < 4; attempt++) {
        const { count } = await db.from("lost_found_items").select("id", { count: "exact", head: true }).eq("tenant_id", a.tenantId).like("item_no", `LF/${letter}/${ymd}/%`);
        const itemNo = `LF/${letter}/${ymd}/${String((count ?? 0) + 1 + attempt).padStart(3, "0")}`;
        const { data, error } = await db.from("lost_found_items").insert({ tenant_id: a.tenantId, item_no: itemNo, ...v, reported_by: a.userId }).select(COLS).single();
        if (!error) { await audit(a, "lost_found.reported", data.id as string, ipHash); return data; }
        if (error.code !== "23505") throw new ApiError(500, "server_error");
      }
      throw new ApiError(409, "conflict");
    },

    /** Staff see everything. Everyone else sees open found items (without the name tag) and their own reports. */
    async list(a: CampusOpsActor, f: { kind?: LfKind; status?: string; category?: LfCategory; limit?: number; offset?: number } = {}) {
      let q = db.from("lost_found_items").select(COLS).eq("tenant_id", a.tenantId).order("happened_on", { ascending: false });
      if (f.kind) q = q.eq("kind", f.kind);
      if (f.status) q = q.eq("status", f.status);
      if (f.category) q = q.eq("category", f.category);
      if (!isManager(a)) q = q.or(`reported_by.eq.${a.userId},and(kind.eq.found,status.in.(open,matched,claim_pending))`);
      const limit = Math.min(Math.max(f.limit ?? 50, 1), 200), offset = Math.max(f.offset ?? 0, 0);
      const { data, error } = await q.range(offset, offset + limit - 1);
      if (error) throw new ApiError(500, "server_error");
      return (data ?? []).map((i) => (isManager(a) || i.reported_by === a.userId ? i : { ...i, name_tag: null, reported_by: null, student_id: null }));
    },

    /** Suggested pairs for one item. Staff only: a match shows who lost what. */
    async matches(a: CampusOpsActor, id: string) {
      if (!isManager(a)) throw new ApiError(403, "forbidden");
      const item = await loadItem(a, id);
      const other: LfKind = item.kind === "lost" ? "found" : "lost";
      const { data, error } = await db.from("lost_found_items").select(COLS).eq("tenant_id", a.tenantId).eq("kind", other).in("status", ["open", "matched"]).order("happened_on", { ascending: false }).limit(300);
      if (error) throw new ApiError(500, "server_error");
      const pool = (data ?? []) as Item[];
      const hits = item.kind === "lost"
        ? rankMatches(item, pool)
        : pool.flatMap((l, index) => { const s = rankMatches(l, [item]); return s.length ? [{ index, score: s[0]!.score }] : []; }).sort((x, y) => y.score - x.score);
      return hits.slice(0, 10).map((h) => ({ score: h.score, item: pool[h.index] }));
    },

    /** Staff link a lost report to a found item. Both move to `matched`. */
    async link(a: CampusOpsActor, lostId: string, foundId: string, ipHash: string | null = null) {
      if (!isManager(a)) throw new ApiError(403, "forbidden");
      const [lost, found] = [await loadItem(a, lostId), await loadItem(a, foundId)];
      if (lost.kind !== "lost" || found.kind !== "found") throw new ApiError(422, "invalid_value");
      const stamp = now().toISOString();
      await db.from("lost_found_items").update({ status: "matched", matched_item_id: foundId, updated_at: stamp }).eq("tenant_id", a.tenantId).eq("id", lostId);
      await db.from("lost_found_items").update({ status: "matched", matched_item_id: lostId, updated_at: stamp }).eq("tenant_id", a.tenantId).eq("id", foundId);
      await audit(a, "lost_found.linked", foundId, ipHash);
      return { ok: true };
    },

    async claim(a: CampusOpsActor, itemId: string, input: unknown, ipHash: string | null = null) {
      const v = claimSchema.parse(input);
      const item = await loadItem(a, itemId);
      if (item.kind !== "found" || !["open", "matched", "claim_pending"].includes(item.status)) throw new ApiError(409, "not_claimable");
      const { data, error } = await db.from("lost_found_claims").insert({ tenant_id: a.tenantId, item_id: itemId, ...v, claimant_user_id: a.userId }).select("*").single();
      if (error) throw new ApiError(500, "server_error");
      await db.from("lost_found_items").update({ status: "claim_pending", updated_at: now().toISOString() }).eq("tenant_id", a.tenantId).eq("id", itemId);
      await audit(a, "lost_found.claimed", itemId, ipHash);
      return data;
    },

    async listClaims(a: CampusOpsActor, itemId: string) {
      if (!isManager(a)) throw new ApiError(403, "forbidden");
      const { data, error } = await db.from("lost_found_claims").select("*").eq("tenant_id", a.tenantId).eq("item_id", itemId).order("created_at", { ascending: false });
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },

    async verifyClaim(a: CampusOpsActor, claimId: string, ipHash: string | null = null) {
      if (!isManager(a)) throw new ApiError(403, "forbidden");
      const c = await loadClaim(a, claimId);
      if (c.status !== "pending") throw new ApiError(409, "invalid_transition");
      await db.from("lost_found_claims").update({ status: "verified", verified_by: a.userId }).eq("tenant_id", a.tenantId).eq("id", claimId);
      await audit(a, "lost_found.claim_verified", c.item_id, ipHash);
      return { ok: true };
    },

    async rejectClaim(a: CampusOpsActor, claimId: string, ipHash: string | null = null) {
      if (!isManager(a)) throw new ApiError(403, "forbidden");
      const c = await loadClaim(a, claimId);
      if (c.status !== "pending" && c.status !== "verified") throw new ApiError(409, "invalid_transition");
      await db.from("lost_found_claims").update({ status: "rejected" }).eq("tenant_id", a.tenantId).eq("id", claimId);
      const { count } = await db.from("lost_found_claims").select("id", { count: "exact", head: true }).eq("tenant_id", a.tenantId).eq("item_id", c.item_id).in("status", ["pending", "verified"]);
      if (!count) await db.from("lost_found_items").update({ status: "open", updated_at: now().toISOString() }).eq("tenant_id", a.tenantId).eq("id", c.item_id).eq("status", "claim_pending");
      await audit(a, "lost_found.claim_rejected", c.item_id, ipHash);
      return { ok: true };
    },

    async handOver(a: CampusOpsActor, claimId: string, ipHash: string | null = null) {
      const c = await loadClaim(a, claimId);
      const item = await loadItem(a, c.item_id);
      const r = canHandOver({ role: a.role, highValue: isHighValue(item.category as LfCategory), claimantVerified: c.status === "verified" });
      if (!r.ok) throw new ApiError(r.reason.startsWith("only") ? 403 : 409, r.reason.startsWith("only") ? "forbidden" : "claim_not_verified", r.reason);
      const stamp = now().toISOString();
      await db.from("lost_found_claims").update({ status: "handed_over", handed_over_by: a.userId, handed_over_at: stamp }).eq("tenant_id", a.tenantId).eq("id", claimId);
      await db.from("lost_found_items").update({ status: "returned", updated_at: stamp }).eq("tenant_id", a.tenantId).eq("id", item.id);
      if (item.matched_item_id) await db.from("lost_found_items").update({ status: "returned", updated_at: stamp }).eq("tenant_id", a.tenantId).eq("id", item.matched_item_id);
      await audit(a, "lost_found.handed_over", item.id, ipHash);
      return { ok: true };
    },

    /** Marks found items nobody collected as `unclaimed` so the school can donate or dispose of them. */
    async sweepUnclaimed(a: CampusOpsActor) {
      if (!isManager(a)) throw new ApiError(403, "forbidden");
      const { data, error } = await db.from("lost_found_items").select("id, kind, status, happened_on").eq("tenant_id", a.tenantId).eq("kind", "found").in("status", ["open", "matched"]).limit(1000);
      if (error) throw new ApiError(500, "server_error");
      const ids = (data ?? []).filter((i) => isUnclaimed(i as { kind: LfKind; status: LfStatus; happened_on: string }, now())).map((i) => i.id as string);
      if (ids.length) await db.from("lost_found_items").update({ status: "unclaimed", updated_at: now().toISOString() }).eq("tenant_id", a.tenantId).in("id", ids);
      return { marked: ids.length };
    },
  };
}
export type LostFoundService = ReturnType<typeof createLostFoundService>;
