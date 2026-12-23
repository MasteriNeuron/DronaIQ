import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { actorOf, iamFor } from "@/lib/modules/iam/http";

export const POST = tenantRoute<{ id: string }>("invites:manage", "core.rbac", async ({ req, ctx, params }) => json(await iamFor().addExtraRole(actorOf(ctx), params.id, await readJson(req)), 201));
export const DELETE = tenantRoute<{ id: string }>("invites:manage", "core.rbac", async ({ req, ctx, params }) => json(await iamFor().removeExtraRole(actorOf(ctx), params.id, await readJson(req))));
