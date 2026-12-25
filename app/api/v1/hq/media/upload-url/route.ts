import { z } from "zod";
import { ApiError, errorResponse, isSameOriginWrite, json } from "@/lib/api/errors";
import { requireHqPermissionApi } from "@/lib/hq/server";
import { createRateLimiter, getClientIp } from "@/lib/security/rateLimiter";
import { getMediaProvider, MediaPolicyError } from "@/lib/storage/mediaProvider";
import { createAdminClient } from "@/lib/supabase/admin";

const limiter = createRateLimiter({ limit: 120, windowMs: 60_000 });
const Body = z.object({ tenantId: z.string().uuid(), contentType: z.enum(["image/jpeg", "image/png", "image/webp", "image/avif"]), size: z.number().int().positive() });

/** A short-lived upload link for a website photo, into the given school's public folder. DronaIQ team (platform admins) only. */
export async function POST(request: Request): Promise<Response> {
  try {
    if (!limiter.check(`hq-media-up:${getClientIp(request.headers)}`).allowed) throw new ApiError(429, "rate_limited");
    if (!isSameOriginWrite(request.headers)) throw new ApiError(403, "forbidden");
    await requireHqPermissionApi("hq:site.edit");
    const body = Body.safeParse(await request.json().catch(() => null));
    if (!body.success) throw new ApiError(400, "invalid");
    const { data } = await createAdminClient().from("tenants").select("id").eq("id", body.data.tenantId).maybeSingle();
    if (!data) throw new ApiError(404, "not_found");
    try {
      const signed = await getMediaProvider().presignUpload({ tenantId: body.data.tenantId, visibility: "public", contentType: body.data.contentType, size: body.data.size });
      return json(signed);
    } catch (e) {
      if (e instanceof MediaPolicyError) throw new ApiError(400, "invalid");
      throw e;
    }
  } catch (e) { return errorResponse(e); }
}
