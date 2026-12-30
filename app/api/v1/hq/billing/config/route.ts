import { z } from "zod";
import { ApiError, errorResponse, json, readJson, isSameOriginWrite } from "@/lib/api/errors";
import { requireHqPermissionApi } from "@/lib/hq/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { call } from "@/lib/db/rpc";

const gstinPattern = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;
const configInput = z.object({
  supplier_legal_name: z.string().trim().max(200).nullable(),
  supplier_address: z.string().trim().max(1000).nullable(),
  supplier_gstin: z.string().trim().toUpperCase().regex(gstinPattern).nullable(),
  gst_bps: z.number().int().min(0).max(5000),
}).strict();

export async function GET(): Promise<Response> {
  try {
    await requireHqPermissionApi("hq:billing.read");
    const { data, error } = await createAdminClient().from("platform_billing_config")
      .select("supplier_legal_name,supplier_address,supplier_gstin,gst_bps,trial_days,grace_days,expiry_days_after_suspend,updated_at")
      .eq("id", true).single();
    if (error || !data) throw new ApiError(500, "server_error");
    return json({ ...data, billing_ready: Boolean(data.supplier_legal_name && data.supplier_address) });
  } catch (e) { return errorResponse(e); }
}

export async function PUT(req: Request): Promise<Response> {
  try {
    const actor = await requireHqPermissionApi("hq:billing.manage");
    if (!isSameOriginWrite(req.headers)) throw new ApiError(403, "forbidden");
    const input = configInput.parse(await readJson(req));
    const updated = await call<Record<string, unknown>>(createAdminClient(), "billing_hq_config_set", {
      p_actor: actor.id, p_data: input,
    });
    return json({ ...updated, billing_ready: Boolean(updated.supplier_legal_name && updated.supplier_address) });
  } catch (e) { return errorResponse(e); }
}
