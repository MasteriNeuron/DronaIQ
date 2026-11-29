import { getAdminCommands } from "@/core/wiring";
import { runAdminAction } from "@/lib/admin/server";
import { createCredentialHandler } from "@/modules/admin/credentialRoute";
import { createRateLimiter } from "@/lib/security/rateLimiter";

export const dynamic = "force-dynamic";
const limiter = createRateLimiter({ limit: 20, windowMs: 60_000 });
const handler = createCredentialHandler({ run: runAdminAction, commands: getAdminCommands, allow: (userId) => limiter.check(`cred:${userId}`).allowed });

export async function POST(request: Request) {
  const body = await request.json().catch(() => null);
  const r = await handler({ method: request.method, headers: request.headers, body });
  return Response.json(r.body, { status: r.status, headers: r.headers });
}
export const GET = () => Response.json({ error: "method_not_allowed" }, { status: 405, headers: { "Cache-Control": "no-store" } });
