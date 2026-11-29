import { tenantRoute } from "@/lib/api/v1";
import { filtersFrom, json, pageFrom, readJson } from "@/lib/api/errors";
import { invitationFilters } from "@/lib/modules/staff/schemas";

export const GET = tenantRoute("invites:manage", "core.rbac", async ({ url, ctx, svc }) =>
  json(await svc.staff.listInvitations(ctx.tenantId, invitationFilters.parse(filtersFrom(url, ["status"])), pageFrom(url))));

/** The plaintext token is in this response only; the database keeps just its hash. */
export const POST = tenantRoute("invites:manage", "core.rbac", async ({ req, ctx, svc }) =>
  json(await svc.staff.createInvitation({ tenantId: ctx.tenantId, userId: ctx.userId }, await readJson(req)), 201));
