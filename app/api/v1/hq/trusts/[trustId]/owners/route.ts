import { z } from "zod";
import { requireHqPermissionApi } from "@/lib/hq/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { ApiError, errorResponse, json, readJson, isSameOriginWrite } from "@/lib/api/errors";
import { createTrustService } from "@/lib/modules/multicampus/service";
import type { Rpc } from "@/lib/db/rpc";

const Body = z.object({ user_id: z.uuid() }).strict();

/** Support adds a further owner so a one-owner trust can reach four eyes. Audited. */
export async function POST(req: Request, next: { params: Promise<{ trustId: string }> }): Promise<Response> {
  try {
    const actor = await requireHqPermissionApi("hq:groups.manage");
    if (!isSameOriginWrite(req.headers)) throw new ApiError(403, "forbidden");
    const { trustId } = await next.params;
    if (!/^[0-9a-f-]{36}$/.test(trustId)) throw new ApiError(400, "invalid_request");
    await createTrustService(createAdminClient() as unknown as Rpc).platformAddOwner(actor.id, trustId, Body.parse(await readJson(req)).user_id);
    return json({ ok: true }, 201);
  } catch (e) { return errorResponse(e); }
}
