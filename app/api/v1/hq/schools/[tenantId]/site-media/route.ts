import { z } from "zod";
import { ApiError, errorResponse, isSameOriginWrite, readJson } from "@/lib/api/errors";
import { getAssuranceLevel } from "@/lib/auth/session";
import { call, type Rpc } from "@/lib/db/rpc";
import { requireHqPermissionApi } from "@/lib/hq/server";
import { LegacyImageBody, registerPrivateUpload } from "@/lib/modules/site-assets/legacy-upload";
import { createS3StoragePort } from "@/lib/modules/site-assets/storage";
import { createRateLimiter, getClientIp } from "@/lib/security/rateLimiter";
import { getMediaProvider } from "@/lib/storage/mediaProvider";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";
const limiter = createRateLimiter({ limit: 60, windowMs: 60_000 });
type Ctx = { params: Promise<{ tenantId: string }> };

/** hq:site.edit, plus the second factor for anyone who has set one up. */
async function gate(request: Request) {
  if (!limiter.check(`hq-site-media:${getClientIp(request.headers)}`).allowed) throw new ApiError(429, "rate_limited");
  const user = await requireHqPermissionApi("hq:site.edit");
  const aal = await getAssuranceLevel();
  if (aal?.next === "aal2" && aal.current !== "aal2") throw new ApiError(403, "mfa_required");
  return user;
}

/**
 * A short-lived upload link for a school's website photo. The file is registered as a PRIVATE asset of the school named in the address;
 * it is public only after that school's principal approves it. The database checks the HQ role and the school again.
 */
export async function POST(request: Request, { params }: Ctx): Promise<Response> {
  try {
    if (!isSameOriginWrite(request.headers)) throw new ApiError(403, "forbidden");
    const user = await gate(request);
    const tenantId = z.string().uuid().parse((await params).tenantId);
    // The shared photo form also sends tenantId; LegacyImageBody drops it, so only the address decides the school.
    const body = LegacyImageBody.parse(await readJson(request));
    const out = await registerPrivateUpload({ tenantId, userId: user.id }, { category: "gallery", ...body });
    return Response.json(out, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (e) { return errorResponse(e); }
}

/** Opens a private file this person uploaded, through a five-minute link. Every look is recorded. */
export async function GET(request: Request, { params }: Ctx): Promise<Response> {
  try {
    const user = await gate(request);
    const tenantId = z.string().uuid().parse((await params).tenantId);
    const asset = z.string().uuid().parse(new URL(request.url).searchParams.get("asset"));
    const key = await call<string>(createAdminClient() as unknown as Rpc, "hq_asset_read", { p_actor: user.id, p_tenant: tenantId, p_asset: asset });
    const url = await createS3StoragePort(getMediaProvider()).presignRead({ tenantId, key, seconds: 300 });
    return new Response(null, { status: 302, headers: { Location: url, "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" } });
  } catch (e) { return errorResponse(e); }
}
