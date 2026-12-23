import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { actorOf, iamFor } from "@/lib/modules/iam/http";

export const GET = tenantRoute("invites:manage", "core.rbac", async ({ ctx }) => json(await iamFor().reviews(actorOf(ctx))));
export const POST = tenantRoute("invites:manage", "core.rbac", async ({ req, ctx }) => json(await iamFor().startReview(actorOf(ctx), await readJson(req)), 201));
