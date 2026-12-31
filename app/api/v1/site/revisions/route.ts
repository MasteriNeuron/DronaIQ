import { tenantRoute } from "@/lib/api/v1";
import { createAdminClient } from "@/lib/supabase/admin";
import { json, readJson } from "@/lib/api/errors";
import type { Rpc } from "@/lib/db/rpc";
import { createSitePublishingService } from "@/lib/modules/site-publishing/service";
import { createRevisionInput } from "@/lib/modules/site-publishing/schemas";

/** Creates a draft revision of a page. The database re-checks the caller's role, the block types and the content. */
export const POST = tenantRoute("console:website.manage", "core.rbac", async ({ req, ctx }) => {
  const input = createRevisionInput.parse(await readJson(req));
  const id = await createSitePublishingService(createAdminClient() as unknown as Rpc).createRevision({ tenantId: ctx.tenantId, userId: ctx.userId }, input);
  return json({ revision_id: id }, 201);
});
