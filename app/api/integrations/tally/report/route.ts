import { getTallyHandler } from "@/core/wiring";
import { getClientIp } from "@/lib/security/rateLimiter";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const raw = await request.text();
  const r = await getTallyHandler()({ method: "POST", op: "report", url: new URL(request.url), headers: request.headers, rawBody: raw, ip: getClientIp(request.headers) });
  return Response.json(r.body, { status: r.status, headers: r.headers });
}
