import { adminDb } from "@/lib/modules/integrations/http";
import { receiveInbound } from "@/lib/modules/integrations/inbound";

export const dynamic = "force-dynamic";

/**
 * Public receiver for a school's provider webhooks. There is no login: the signature, checked against the endpoint's own secret,
 * is the authentication. An unknown, disabled or inactive endpoint answers the same 404. The reply never contains a secret or
 * internal detail. A replayed or duplicate event is acknowledged (200) but processed once.
 */
export async function POST(request: Request, next: { params: Promise<{ endpointId: string }> }) {
  const { endpointId } = await next.params;
  try {
    const r = await receiveInbound(adminDb(), endpointId, request);
    return Response.json(r.body, { status: r.status, headers: { "Cache-Control": "no-store", ...(r.headers ?? {}) } });
  } catch {
    return Response.json({ error: "retry" }, { status: 500, headers: { "Cache-Control": "no-store" } });
  }
}
