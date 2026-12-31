import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { createCampusGate } from "@/lib/modules/inventory-procurement/campus";

/** The campuses the signed-in person may create stock, purchases and assets at (Module 28 decides), for the screens' campus picker. */
export const GET = tenantRoute("campus_ops:read", "core.campus_ops", async ({ ctx }) =>
  json(await createCampusGate(createAdminClient()).choices({ tenantId: ctx.tenantId, userId: ctx.userId })));
