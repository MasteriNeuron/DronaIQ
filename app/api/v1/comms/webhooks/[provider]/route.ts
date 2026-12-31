import { createHash } from "node:crypto";
import { NextResponse } from "next/server";
import { call } from "@/lib/db/rpc";
import { createAdminClient } from "@/lib/supabase/admin";
import { createCommsService, verifyCommsWebhookSignature } from "@/lib/modules/comms/service";
import { normalizeIndianMobile } from "@/lib/modules/common";

export const dynamic = "force-dynamic";
const MAX_BODY_BYTES = 512_000;

type MetaPayload = {
  entry?: Array<{ changes?: Array<{ value?: {
    metadata?: { phone_number_id?: string };
    statuses?: Array<{ id?: string; status?: string }>;
    messages?: Array<{ from?: string; text?: { body?: string } }>;
  } }> }>;
};

type DltPayload = {
  tenant_id?: string;
  events?: Array<{ provider_message_id?: string; status?: string; type?: string; phone?: string }>;
};

export async function POST(request: Request, context: { params: Promise<{ provider: string }> }) {
  const raw = await request.text();
  if (Buffer.byteLength(raw, "utf8") > MAX_BODY_BYTES) return new NextResponse("Payload too large", { status: 413 });
  let payload: MetaPayload | DltPayload;
  try { payload = JSON.parse(raw) as MetaPayload | DltPayload; } catch { return new NextResponse("Bad request", { status: 400 }); }

  const { provider } = await context.params;
  const service = createCommsService(createAdminClient());
  let tenantId: string | null = null;
  const channel = provider === "meta_cloud" ? "whatsapp" : "sms_dlt";
  if (provider === "meta_cloud") {
    const meta = payload as MetaPayload;
    const phoneNumberId = meta.entry?.[0]?.changes?.[0]?.value?.metadata?.phone_number_id;
    if (phoneNumberId) tenantId = await service.tenantForWhatsAppPhone(phoneNumberId);
  } else if (["msg91", "textlocal", "gupshup"].includes(provider)) {
    const id = (payload as DltPayload).tenant_id;
    if (id && /^[0-9a-f-]{36}$/i.test(id)) tenantId = id;
  }
  if (!tenantId) return new NextResponse("Not found", { status: 404 });

  const secret = await service.webhookSecret(tenantId, channel, provider);
  if (!secret) return new NextResponse("Webhook not configured", { status: 503 });
  const signature = request.headers.get(provider === "meta_cloud" ? "x-hub-signature-256" : "x-comms-signature");
  if (!verifyCommsWebhookSignature(raw, signature, secret)) return new NextResponse("Unauthorized", { status: 401 });

  // Replay protection: a body that was already processed is acknowledged but not processed again; a failed one may be retried by the provider.
  const db = createAdminClient();
  const claim = await call<{ event_id: string; state: "new" | "retry" | "replay" | "in_progress" }>(db, "comms_webhook_claim_v1", { p_tenant_id: tenantId, p_provider: provider, p_body_hash: createHash("sha256").update(raw).digest("hex") });
  if (claim.state === "replay" || claim.state === "in_progress") return NextResponse.json({ processed: 0, replay: true }, { headers: { "Cache-Control": "no-store" } });
  const outboxStatus = (id: string, status: string) => call(db, "comms_outbox_delivery_update_v1", { p_tenant_id: tenantId, p_provider: provider, p_provider_message_id: id, p_status: status });
  try {
  let processed = 0;
  if (provider === "meta_cloud") {
    const meta = payload as MetaPayload;
    for (const entry of meta.entry ?? []) for (const change of entry.changes ?? []) {
      const value = change.value;
      for (const status of value?.statuses ?? []) {
        const mapped = status.status === "sent" || status.status === "delivered" || status.status === "read" || status.status === "failed"
          ? status.status : null;
        if (mapped && status.id) {
          await service.updateWebhookStatus(tenantId, status.id, mapped);
          if (mapped !== "sent") await outboxStatus(status.id, mapped);
          processed += 1;
        }
      }
      for (const message of value?.messages ?? []) {
        if (message.text?.body && /^\s*stop\s*$/i.test(message.text.body) && message.from) {
          const phone = normalizeIndianMobile(message.from);
          if (phone) { await service.stopOptOut(tenantId, "whatsapp", phone); await call(db, "comms_provider_stop_v1", { p_tenant_id: tenantId, p_channel: "whatsapp", p_phone: phone }); }
          processed += 1;
        }
      }
    }
  } else {
    const dlt = payload as DltPayload;
    for (const event of dlt.events ?? []) {
      if (event.type?.toLowerCase() === "stop" && event.phone) {
        const phone = normalizeIndianMobile(event.phone);
        if (phone) { await service.stopOptOut(tenantId, "sms_dlt", phone); await call(db, "comms_provider_stop_v1", { p_tenant_id: tenantId, p_channel: "sms", p_phone: phone }); }
        processed += 1;
      } else if (event.provider_message_id && ["sent", "delivered", "read", "failed"].includes(event.status ?? "")) {
        await service.updateWebhookStatus(tenantId, event.provider_message_id, event.status!);
        if (event.status !== "sent") await outboxStatus(event.provider_message_id, event.status!);
        processed += 1;
      }
    }
  }
  await call(db, "webhook_mark", { p_tenant_id: tenantId, p_event_id: claim.event_id, p_status: "processed", p_error: null });
  return NextResponse.json({ processed }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    await call(db, "webhook_mark", { p_tenant_id: tenantId, p_event_id: claim.event_id, p_status: "failed", p_error: "processing_failed" }).catch(() => undefined);
    return new NextResponse("Retry", { status: 500 });
  }
}
