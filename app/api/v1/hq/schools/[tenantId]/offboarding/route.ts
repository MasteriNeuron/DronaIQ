import { z } from "zod";
import { ApiError, errorResponse, json, readJson, isSameOriginWrite } from "@/lib/api/errors";
import { requireHqPermissionApi } from "@/lib/hq/server";
import { call } from "@/lib/db/rpc";
import { createAdminClient } from "@/lib/supabase/admin";

const text = z.string().trim().min(1).max(1000);
const input = z.discriminatedUnion("action", [
  z.object({ action: z.literal("offboard"), confirmSlug: text, reason: text, evidence: text }).strict(),
  z.object({ action: z.literal("retain") }).strict(),
  z.object({ action: z.literal("reinstate"), reason: text }).strict(),
  z.object({ action: z.literal("hold"), reason: text, reference: text }).strict(),
  z.object({ action: z.literal("releaseHold"), holdId: z.uuid(), reason: text }).strict(),
  z.object({ action: z.literal("request"), request: z.enum(["export", "reinstate", "erase"]), reason: text }).strict(),
  z.object({ action: z.literal("decide"), requestId: z.uuid(), approve: z.boolean() }).strict(),
]);

/**
 * Archive-first school offboarding. There is deliberately no delete or erase action: an erasure can only be requested,
 * and the database refuses to approve it while no retention schedule exists or a legal hold is active.
 */
export async function POST(req: Request, next: { params: Promise<{ tenantId: string }> }): Promise<Response> {
  try {
    const actor = await requireHqPermissionApi("hq:schools.suspend");
    if (!isSameOriginWrite(req.headers)) throw new ApiError(403, "forbidden");
    const tenantId = z.uuid().parse((await next.params).tenantId);
    const body = input.parse(await readJson(req));
    const who = { p_actor: actor.id, p_tenant_id: tenantId };
    const db = createAdminClient();
    if (body.action === "offboard") await call(db, "hq_offboard_school", { ...who, p_confirm_slug: body.confirmSlug, p_reason: body.reason, p_evidence: body.evidence });
    else if (body.action === "retain") await call(db, "hq_begin_school_retention", who);
    else if (body.action === "reinstate") await call(db, "hq_reinstate_school", { ...who, p_reason: body.reason });
    else if (body.action === "hold") await call(db, "hq_place_legal_hold", { ...who, p_reason: body.reason, p_reference: body.reference });
    else if (body.action === "releaseHold") await call(db, "hq_release_legal_hold", { ...who, p_hold_id: body.holdId, p_reason: body.reason });
    else if (body.action === "request") await call(db, "hq_request_offboarding_action", { ...who, p_action: body.request, p_reason: body.reason });
    else await call(db, "hq_decide_offboarding_action", { ...who, p_request_id: body.requestId, p_approve: body.approve });
    return json({ ok: true });
  } catch (e) { return errorResponse(e); }
}
