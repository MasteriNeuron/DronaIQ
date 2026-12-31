import { requireHqPermissionApi } from "@/lib/hq/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { ApiError, errorResponse, json, readJson, isSameOriginWrite } from "@/lib/api/errors";
import { createTrustService, trustCreateSchema } from "@/lib/modules/multicampus/service";
import type { Rpc } from "@/lib/db/rpc";

/** DronaIQ staff create a trust and name its owners. The database checks platform-admin again. */
export async function POST(req: Request): Promise<Response> {
  try {
    const actor = await requireHqPermissionApi("hq:groups.manage");
    if (!isSameOriginWrite(req.headers)) throw new ApiError(403, "forbidden");
    const id = await createTrustService(createAdminClient() as unknown as Rpc).create(actor.id, trustCreateSchema.parse(await readJson(req)));
    return json({ id }, 201);
  } catch (e) { return errorResponse(e); }
}
