import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { actorOf, iamFor } from "@/lib/modules/iam/http";

export const POST = tenantRoute<{ id: string }>("invites:manage", "core.rbac", async ({ req, ctx, params }) => json(await iamFor().decideRequest(actorOf(ctx), params.id, await readJson(req))));
