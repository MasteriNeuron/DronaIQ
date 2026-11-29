import { getTallyHandler } from "@/core/wiring";
import { getClientIp } from "@/lib/security/rateLimiter";

export const dynamic = "force-dynamic";

/** The Windows connector polls here over HTTPS (outbound only: no inbound port or static IP at the school). */
export async function GET(request: Request) {
  const r = await getTallyHandler()({ method: "GET", op: "sync", url: new URL(request.url), headers: request.headers, rawBody: "", ip: getClientIp(request.headers) });
  return Response.json(r.body, { status: r.status, headers: r.headers });
}
