import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { actorOf, iamFor } from "@/lib/modules/iam/http";

export const POST = tenantRoute<{ id: string; itemId: string }>("invites:manage", "core.rbac", async ({ req, ctx, params }) => json(await iamFor().decideReviewItem(actorOf(ctx), params.itemId, await readJson(req))));
