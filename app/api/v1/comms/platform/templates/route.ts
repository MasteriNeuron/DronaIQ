import { json, readJson } from "@/lib/api/errors";
import { tenantRoute } from "@/lib/api/v1";
import { ctxOf, platform } from "@/lib/modules/comms/platform/route-kit";
import { createAdminClient } from "@/lib/supabase/admin";

export const GET = tenantRoute("comms:manage", "core.messaging", async ({ ctx }) => {
  const { data, error } = await createAdminClient().from("comms_template_versions").select("id, template_key, channel, locale, version, category, subject, body, variable_keys, status, created_at, approved_at")
    .eq("tenant_id", ctx.tenantId).order("template_key").order("version", { ascending: false }).limit(300);
  if (error) throw new Error("template list failed");
  return json({ items: data ?? [] });
});
export const POST = tenantRoute("comms:manage", "core.messaging", async ({ req, ctx }) => json(await platform().createTemplateVersion(ctxOf(ctx), await readJson(req)), 201));
