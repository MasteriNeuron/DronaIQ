import { z } from "zod";
import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { createRuntimeAssetService } from "@/lib/modules/site-assets/runtime";

export const GET = tenantRoute<{ id: string }>("console:website.manage", "core.rbac", async ({ ctx, params }) =>
  json(await createRuntimeAssetService().get({ tenantId: ctx.tenantId, userId: ctx.userId }, z.string().uuid().parse(params.id))));
