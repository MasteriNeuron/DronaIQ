import { NextResponse } from "next/server";
import { adminDb } from "@/core/wiring";
import { handleWhatsAppWebhook, verifyMetaSignature, verifySubscribeChallenge } from "@/modules/integrations/whatsapp/webhook";

export const dynamic = "force-dynamic";

/** Meta subscription handshake. */
export async function GET(request: Request) {
  const challenge = verifySubscribeChallenge(new URL(request.url).searchParams, process.env.WHATSAPP_WEBHOOK_VERIFY_TOKEN);
  return challenge === null ? new NextResponse("Forbidden", { status: 403 }) : new NextResponse(challenge, { status: 200, headers: { "Content-Type": "text/plain" } });
}

export async function POST(request: Request) {
  const raw = await request.text();
  if (raw.length > 512_000) return new NextResponse("Payload too large", { status: 413 });
  // Verify against the RAW bytes before parsing anything.
  if (!verifyMetaSignature(raw, request.headers.get("x-hub-signature-256"), process.env.WHATSAPP_APP_SECRET)) return new NextResponse("Unauthorized", { status: 401 });
  let body: unknown;
  try { body = JSON.parse(raw); } catch { return new NextResponse("Bad request", { status: 400 }); }
  try {
    const r = await handleWhatsAppWebhook(adminDb(), body);
    return NextResponse.json(r, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return new NextResponse("Retry", { status: 500 }); // Meta retries; every step is idempotent
  }
}
