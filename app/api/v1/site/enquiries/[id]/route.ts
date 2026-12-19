import { z } from "zod";
import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Rpc } from "@/lib/db/rpc";
import { createSiteFormsService } from "@/lib/modules/site-forms/service";
/** One submission with its answers and consent records (principal only; every read is audited). Erased answers show as purged. */
export const GET = tenantRoute<{ id: string }>("console:website.manage", "core.rbac", async ({ ctx, params }) =>
  json(await createSiteFormsService(createAdminClient() as unknown as Rpc).submission({ tenantId: ctx.tenantId, userId: ctx.userId }, z.string().uuid().parse(params.id))));
