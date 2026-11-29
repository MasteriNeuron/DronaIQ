import { timingSafeEqual } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";

function authorized(header: string | null): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || !header?.startsWith("Bearer ")) return false;
  const a = Buffer.from(header.slice(7)), b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Daily cron: emits certificate.expiring events at 60/30/7 days and on expiry (idempotent). */
export async function GET(request: Request) {
  if (!authorized(request.headers.get("authorization"))) return new Response("Unauthorized", { status: 401 });
  const { data, error } = await createAdminClient().rpc("emit_certificate_expiry_events");
  if (error) return Response.json({ error: "failed" }, { status: 500 });
  return Response.json({ emitted: data }, { headers: { "Cache-Control": "no-store" } });
}
