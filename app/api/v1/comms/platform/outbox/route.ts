import { json } from "@/lib/api/errors";
import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";

const COLS = "id, channel, category, recipient_kind, template_key, template_version, status, suppress_reason, attempts, max_attempts, next_attempt_at, provider, error_code, cost_paise, source_type, sent_at, delivered_at, read_at, acknowledged_at, created_at";
const SLUG = /^[a-z][a-z0-9_.]{2,63}$/;
/** Delivery history. Never returns the message text, the variables or the contact value: staff see what happened to a message, not what it said to whom. */
export const GET = tenantRoute("comms:manage", "core.messaging", async ({ url, ctx }) => {
  let q = createAdminClient().from("comms_outbox").select(COLS).eq("tenant_id", ctx.tenantId).order("created_at", { ascending: false }).limit(200);
  const p = url.searchParams, status = p.get("status"), channel = p.get("channel"), key = p.get("template_key"), source = p.get("source_type"), category = p.get("category");
  if (status && /^[a-z_]{3,20}$/.test(status)) q = q.eq("status", status);
  if (channel && /^[a-z_]{3,20}$/.test(channel)) q = q.eq("channel", channel);
  if (category && /^[a-z_]{3,20}$/.test(category)) q = q.eq("category", category);
  if (key && SLUG.test(key)) q = q.eq("template_key", key);
  if (source && /^[a-z_]{3,40}$/.test(source)) q = q.eq("source_type", source);
  const { data, error } = await q;
  if (error) throw new Error("outbox list failed");
  return json({ items: data ?? [] });
});
