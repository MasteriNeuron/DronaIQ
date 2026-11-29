import { getGpsHandler } from "@/core/wiring";
import { getClientIp } from "@/lib/security/rateLimiter";

export const dynamic = "force-dynamic";
type Ctx = { params: Promise<{ tenantSlug: string }> };

/** Partner webhook for schools with existing AIS-140 / ARAI trackers. DronaIQ never buys SIMs or hardware. */
export async function POST(request: Request, { params }: Ctx) {
  const raw = await request.text();
  const r = await getGpsHandler()({ method: request.method, tenantSlug: (await params).tenantSlug, url: new URL(request.url), headers: request.headers, rawBody: raw, ip: getClientIp(request.headers) });
  return Response.json(r.body, { status: r.status, headers: r.headers });
}
