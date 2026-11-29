import { NextResponse } from "next/server";
import { adminDb } from "@/core/wiring";
import { genericHmacAdapter } from "@/modules/fee-recovery/gateway";
import { settlePaymentEvent } from "@/modules/fee-recovery/service";

export const dynamic = "force-dynamic";

/** Swap this adapter (Razorpay / Smart Collect) without touching the fee ledger. */
const adapter = () => genericHmacAdapter(process.env.PAYMENT_WEBHOOK_SECRET, "gateway");

export async function POST(request: Request) {
  const raw = await request.text();
  if (raw.length > 64_000) return new NextResponse("Payload too large", { status: 413 });
  const a = adapter();
  if (!a.verify(raw, request.headers)) return new NextResponse("Unauthorized", { status: 401 });
  const ev = a.parse(raw);
  if (!ev) return new NextResponse("Bad request", { status: 400 });
  try {
    const outcome = await settlePaymentEvent(adminDb(), ev);
    // 200 for every definite outcome (including replays and mismatches) so the gateway stops retrying; mismatches are flagged in webhook_events.
    return NextResponse.json({ outcome }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return new NextResponse("Retry", { status: 500 });
  }
}
