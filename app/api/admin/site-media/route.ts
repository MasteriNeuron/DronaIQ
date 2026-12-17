import { z } from "zod";
import { runAdminAction } from "@/lib/admin/server";
import { sameOrigin } from "@/modules/admin/credentialRoute";
import { createRateLimiter } from "@/lib/security/rateLimiter";
import { getMediaProvider, MediaPolicyError } from "@/lib/storage/mediaProvider";

export const dynamic = "force-dynamic";
const limiter = createRateLimiter({ limit: 60, windowMs: 60_000 });
const Body = z.object({ contentType: z.enum(["image/jpeg", "image/png", "image/webp", "image/avif"]), size: z.number().int().positive() });

/**
 * A short-lived upload link for a website photo, into THIS school's public folder. The school comes from the signed-in
 * principal's or office's session (never the body); needs website.manage.
 */
export async function POST(request: Request) {
  if (!sameOrigin(request.headers)) return Response.json({ error: "forbidden" }, { status: 403 });
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "invalid" }, { status: 400 });
  const r = await runAdminAction("website.manage", undefined, async (ctx) => {
    if (!limiter.check(`site-up:${ctx.userId}`).allowed) throw new MediaPolicyError("Too many uploads. Please wait a minute.");
    return getMediaProvider().presignUpload({ tenantId: ctx.tenantId, visibility: "public", contentType: body.data.contentType, size: body.data.size });
  });
  if (!r.ok) return Response.json({ error: r.error }, { status: r.error.startsWith("Please sign in") ? 401 : 403, headers: { "Cache-Control": "no-store" } });
  return Response.json(r.data, { headers: { "Cache-Control": "no-store" } });
}
