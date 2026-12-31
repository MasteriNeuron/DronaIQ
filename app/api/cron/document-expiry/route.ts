import { timingSafeEqual } from "node:crypto";
import { documentsService } from "@/lib/modules/documents/server";

function authorized(header: string | null): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret || !header?.startsWith("Bearer ")) return false;
  const a = Buffer.from(header.slice(7)), b = Buffer.from(secret);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Daily cron: emits document.expiring / document.expired once per document and window (idempotent), and closes uploads nobody finished. */
export async function GET(request: Request) {
  if (!authorized(request.headers.get("authorization"))) return new Response("Unauthorized", { status: 401 });
  try {
    const svc = documentsService();
    const reminders = await svc.scanExpiry();
    const swept = await svc.sweepPending();
    return Response.json({ reminders, ...swept }, { headers: { "Cache-Control": "no-store" } });
  } catch { return Response.json({ error: "failed" }, { status: 500 }); }
}
