import { json } from "@/lib/api/errors";
import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";

const COLS = "id, channel, category, recipient_kind, template_key, template_version, status, suppress_reason, attempts, next_attempt_at, provider, error_code, cost_paise, sent_at, delivered_at, read_at, acknowledged_at, created_at";
export const GET = tenantRoute("comms:manage", "core.messaging", async ({ url, ctx }) => {
  let q = createAdminClient().from("comms_outbox").select(COLS).eq("tenant_id", ctx.tenantId).order("created_at", { ascending: false }).limit(100);
  const status = url.searchParams.get("status"), channel = url.searchParams.get("channel");
  if (status && /^[a-z_]{3,20}$/.test(status)) q = q.eq("status", status);
  if (channel && /^[a-z_]{3,20}$/.test(channel)) q = q.eq("channel", channel);
  const { data, error } = await q;
  if (error) throw new Error("outbox list failed");
  return json({ items: data ?? [] });
});
