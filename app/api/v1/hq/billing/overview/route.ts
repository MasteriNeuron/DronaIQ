import { createAdminClient } from "@/lib/supabase/admin";
import { errorResponse, json } from "@/lib/api/errors";
import { requireHqPermissionApi } from "@/lib/hq/server";
import { createBillingService } from "@/lib/modules/billing/service";

/** Platform HQ only: subscription numbers across all schools, straight from the billing records. */
export async function GET(): Promise<Response> {
  try {
    await requireHqPermissionApi("hq:billing.read");
    return json(await createBillingService(createAdminClient()).hqOverview());
  } catch (e) { return errorResponse(e); }
}
