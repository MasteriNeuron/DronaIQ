import { z } from "zod";
import { authorizeMediaStaff } from "@/lib/media/access";
import { createRateLimiter, getClientIp } from "@/lib/security/rateLimiter";
import { getMediaProvider, MediaPolicyError } from "@/lib/storage/mediaProvider";

const limiter = createRateLimiter({ limit: 60, windowMs: 60_000 });
const Body = z.object({ contentType: z.string(), size: z.number().int().positive(), visibility: z.enum(["public", "private"]) });

export async function POST(request: Request) {
  if (!limiter.check(`media-up:${getClientIp(request.headers)}`).allowed) return new Response("Too many requests", { status: 429 });
  const auth = await authorizeMediaStaff();
  if (!auth.ok) return Response.json({ error: "forbidden" }, { status: auth.status });
  const body = Body.safeParse(await request.json().catch(() => null));
  if (!body.success) return Response.json({ error: "invalid" }, { status: 400 });
  try {
    const signed = await getMediaProvider().presignUpload({ tenantId: auth.tenantId, ...body.data });
    return Response.json(signed, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof MediaPolicyError) return Response.json({ error: e.message }, { status: 400 });
    throw e;
  }
}
