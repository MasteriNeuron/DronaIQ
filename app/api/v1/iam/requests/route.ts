import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { actorOf, iamFor, queryOf } from "@/lib/modules/iam/http";

export const GET = tenantRoute(["notifications:read", "portal:read"], "core.rbac", async ({ req, ctx }) => json(await iamFor().requests(actorOf(ctx), queryOf(req))));
export const POST = tenantRoute(["notifications:read", "portal:read"], "core.rbac", async ({ req, ctx }) => json(await iamFor().createRequest(actorOf(ctx), await readJson(req)), 201));
