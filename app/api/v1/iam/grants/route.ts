import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { actorOf, iamFor, queryOf } from "@/lib/modules/iam/http";

export const GET = tenantRoute("invites:manage", "core.rbac", async ({ req, ctx }) => json(await iamFor().grants(actorOf(ctx), queryOf(req))));
export const POST = tenantRoute("invites:manage", "core.rbac", async ({ req, ctx }) => json(await iamFor().createGrant(actorOf(ctx), await readJson(req)), 201));
