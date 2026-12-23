import { tenantRoute } from "@/lib/api/v1";
import { json, readJson } from "@/lib/api/errors";
import { actorOf, iamFor } from "@/lib/modules/iam/http";

export const PUT = tenantRoute<{ id: string }>("invites:manage", "core.rbac", async ({ req, ctx, params }) => json(await iamFor().setScope(actorOf(ctx), params.id, await readJson(req))));
export const DELETE = tenantRoute<{ id: string }>("invites:manage", "core.rbac", async ({ req, ctx, params }) => json(await iamFor().clearScope(actorOf(ctx), params.id, await readJson(req))));
