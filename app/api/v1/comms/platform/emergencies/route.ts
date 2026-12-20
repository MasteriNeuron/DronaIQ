import { json, readJson } from "@/lib/api/errors";
import { tenantRoute } from "@/lib/api/v1";
import { ctxOf, platform } from "@/lib/modules/comms/platform/route-kit";
import { createAdminClient } from "@/lib/supabase/admin";

export const GET = tenantRoute("comms:emergency", "core.messaging", async ({ ctx }) => {
  const { data, error } = await createAdminClient().from("comms_emergencies").select("id, title, severity, audience_type, channels, status, created_at, decided_at, released_at, recipient_count, created_by, decided_by")
    .eq("tenant_id", ctx.tenantId).order("created_at", { ascending: false }).limit(100);
  if (error) throw new Error("emergency list failed");
  return json({ items: data ?? [] });
});
export const POST = tenantRoute("comms:emergency", "core.messaging", async ({ req, ctx }) => json(await platform().createEmergency(ctxOf(ctx), await readJson(req)), 201));
