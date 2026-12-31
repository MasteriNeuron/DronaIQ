import { tenantRoute } from "@/lib/api/v1";
import { json } from "@/lib/api/errors";
import { actorOf, iamFor, queryOf } from "@/lib/modules/iam/http";

export const GET = tenantRoute("invites:manage", "core.rbac", async ({ req, ctx }) => json(await iamFor().inactive(actorOf(ctx), queryOf(req))));
