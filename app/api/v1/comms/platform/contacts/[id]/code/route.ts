import { json, readJson } from "@/lib/api/errors";
import { tenantRoute } from "@/lib/api/v1";
import { ctxOf, platform } from "@/lib/modules/comms/platform/route-kit";
import { z } from "zod";
import { createAdminClient } from "@/lib/supabase/admin";
import { ApiError } from "@/lib/api/errors";

const body = z.object({ owner_kind: z.enum(["user", "guardian"]), owner_id: z.string().uuid(), channel: z.enum(["email", "sms", "whatsapp"]) }).strict();
export const POST = tenantRoute<{ id: string }>("notifications:read", "core.messaging", async ({ req, ctx, params }) => {
  const b = body.parse(await readJson(req));
  // the database re-checks that the contact belongs to this owner and that the caller may act for them
  const { data } = await createAdminClient().from("comms_contact_points").select("id").eq("tenant_id", ctx.tenantId).eq("id", params.id).eq("owner_kind", b.owner_kind).eq("owner_id", b.owner_id).eq("channel", b.channel).maybeSingle();
  if (!data) throw new ApiError(404, "not_found");
  await platform().issueContactCode(ctxOf(ctx), params.id, { kind: b.owner_kind, id: b.owner_id, channel: b.channel });
  return json({ sent: true });
});
