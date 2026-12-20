import { json, readJson } from "@/lib/api/errors";
import { tenantRoute } from "@/lib/api/v1";
import { ctxOf, platform } from "@/lib/modules/comms/platform/route-kit";
import { createAdminClient } from "@/lib/supabase/admin";

/** The caller's own contacts and consent choices, with the contact value masked. */
export const GET = tenantRoute("notifications:read", "core.messaging", async ({ ctx }) => {
  const db = createAdminClient();
  const [c, p, q] = await Promise.all([
    db.from("comms_contact_points").select("id, channel, value_masked, status, verified_at, created_at").eq("tenant_id", ctx.tenantId).eq("owner_kind", "user").eq("owner_id", ctx.userId).order("created_at", { ascending: false }).limit(50),
    db.from("comms_preferences").select("channel, category, opted_in, updated_at").eq("tenant_id", ctx.tenantId).eq("owner_kind", "user").eq("owner_id", ctx.userId).limit(100),
    db.from("comms_quiet_hours").select("starts_at, ends_at").eq("tenant_id", ctx.tenantId).eq("owner_kind", "user").eq("owner_id", ctx.userId).maybeSingle(),
  ]);
  if (c.error || p.error || q.error) throw new Error("contact list failed");
  return json({ owner_id: ctx.userId, contacts: c.data ?? [], preferences: p.data ?? [], quiet_hours: q.data ?? null });
});
export const POST = tenantRoute("notifications:read", "core.messaging", async ({ req, ctx }) => json(await platform().registerContact(ctxOf(ctx), await readJson(req)), 201));
