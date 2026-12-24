import { z } from "zod";
import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Rpc } from "@/lib/db/rpc";
import { createSiteFormsService } from "@/lib/modules/site-forms/service";
/** Publish a draft form version (principal only, enforced by the database). Earlier versions stay readable and are never changed. */
export const POST = tenantRoute<{ id: string }>("console:website.manage", "core.rbac", async ({ ctx, params }) =>
  json({ version: await createSiteFormsService(createAdminClient() as unknown as Rpc).publish({ tenantId: ctx.tenantId, userId: ctx.userId }, z.string().uuid().parse(params.id)) }));
