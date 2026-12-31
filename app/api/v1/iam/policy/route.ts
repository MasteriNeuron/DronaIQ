import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { actorOf, iamFor } from "@/lib/modules/iam/http";

export const GET = tenantRoute("invites:manage", "core.rbac", async ({ ctx }) => json(await iamFor().policy(actorOf(ctx))));
export const PUT = tenantRoute("invites:manage", "core.rbac", async ({ req, ctx }) => json(await iamFor().setPolicy(actorOf(ctx), await readJson(req))));
