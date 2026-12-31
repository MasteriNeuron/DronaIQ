import { runAdminAction } from "@/lib/admin/server";
import { sameOrigin } from "@/modules/admin/credentialRoute";
import { createRateLimiter } from "@/lib/security/rateLimiter";
import { MediaPolicyError } from "@/lib/storage/mediaProvider";
import { AssetPolicyError } from "@/lib/modules/site-assets/policy";
import { LegacyImageBody, registerPrivateUpload } from "@/lib/modules/site-assets/legacy-upload";

export const dynamic = "force-dynamic";
const limiter = createRateLimiter({ limit: 60, windowMs: 60_000 });

/**
 * A short-lived upload link for a website photo or logo. The file is registered as a PRIVATE asset of THIS school (the school comes from the
 * signed-in session, never the body); it becomes public only after a principal approves it and the server has copied it. Needs website.manage.
 */
export async function POST(request: Request) {
  if (!sameOrigin(request.headers)) return Response.json({ error: "forbidden" }, { status: 403 });
  const body = LegacyImageBody.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "invalid" }, { status: 400 });
  const r = await runAdminAction("website.manage", undefined, async (ctx) => {
    if (!limiter.check(`site-up:${ctx.userId}`).allowed) throw new MediaPolicyError("Too many uploads. Please wait a minute.");
    try { return await registerPrivateUpload({ tenantId: ctx.tenantId, userId: ctx.userId }, { category: "gallery", ...body.data }); }
    catch (e) { if (e instanceof AssetPolicyError) throw new MediaPolicyError(e.message); throw e; }
  });
  if (!r.ok) return Response.json({ error: r.error }, { status: r.error.startsWith("Please sign in") ? 401 : 403, headers: { "Cache-Control": "no-store" } });
  return Response.json(r.data, { headers: { "Cache-Control": "no-store" } });
}
