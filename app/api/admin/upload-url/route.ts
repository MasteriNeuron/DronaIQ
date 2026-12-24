import { z } from "zod";
import { runAdminAction } from "@/lib/admin/server";
import { sameOrigin } from "@/modules/admin/credentialRoute";
import { createRateLimiter } from "@/lib/security/rateLimiter";
import { MediaPolicyError } from "@/lib/storage/mediaProvider";
import { AssetPolicyError } from "@/lib/modules/site-assets/policy";
import { registerPrivateUpload } from "@/lib/modules/site-assets/legacy-upload";

export const dynamic = "force-dynamic";
const limiter = createRateLimiter({ limit: 30, windowMs: 60_000 });
const Body = z.object({ size: z.number().int().positive().max(15 * 1024 * 1024) });

/**
 * Upload link for a self-attested Appendix IX PDF. The tenant comes from the verified admin session (never the body). The PDF is registered
 * as a PRIVATE disclosure document asset: it is never placed in public storage by this route. Needs cbse.write + the cbse_disclosure plugin.
 */
export async function POST(request: Request) {
  if (!sameOrigin(request.headers)) return Response.json({ error: "forbidden" }, { status: 403 });
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "invalid" }, { status: 400 });
  const r = await runAdminAction("cbse.write", "cbse_disclosure", async (ctx) => {
    if (!limiter.check(`up:${ctx.userId}`).allowed) throw new MediaPolicyError("Too many uploads. Please wait a minute.");
    try { return await registerPrivateUpload({ tenantId: ctx.tenantId, userId: ctx.userId }, { category: "disclosure_document", contentType: "application/pdf", size: body.data.size }); }
    catch (e) { if (e instanceof AssetPolicyError) throw new MediaPolicyError(e.message); throw e; }
  });
  if (!r.ok) return Response.json({ error: r.error }, { status: r.error.startsWith("Please sign in") ? 401 : 403, headers: { "Cache-Control": "no-store" } });
  return Response.json(r.data, { headers: { "Cache-Control": "no-store" } });
}
