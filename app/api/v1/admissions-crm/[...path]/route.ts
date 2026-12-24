import { createAdminClient } from "@/lib/supabase/admin";
import type { Rpc } from "@/lib/db/rpc";
import { tenantRoute, type RouteEnv } from "@/lib/api/v1";
import { assertPermission } from "@/lib/auth/rbac";
import { ApiError, json, readJson } from "@/lib/api/errors";
import { createAdmissionsCrmService } from "@/lib/modules/admissions-crm/service";
import { matchEndpoint } from "@/lib/modules/admissions-crm/routes";
import { runtimePorts } from "@/lib/modules/admissions-crm/runtime";

export const dynamic = "force-dynamic";

/**
 * Staff API for the admissions pipeline (endpoint table and the permission of each: lib/modules/admissions-crm/routes.ts).
 * The wrapper admits anyone holding either admissions permission; the exact permission of the matched endpoint is then
 * enforced here, and the database enforces the role and maker-checker rules again.
 */
type Params = { path: string[] };
const PERMS = ["admissions:manage", "admissions:enroll"] as const;
const run = async ({ req, url, ctx, params }: RouteEnv<Params>): Promise<Response> => {
  const hit = matchEndpoint(req.method, params.path);
  if (hit === null) throw new ApiError(404, "not_found");
  if (hit === "method_not_allowed") throw new ApiError(405, "method_not_allowed");
  assertPermission(ctx, hit.endpoint.permission);
  const body = req.method === "GET" || req.method === "DELETE" ? undefined : await readJson(req);
  const header = req.headers.get("idempotency-key");
  const idem = header && header.length >= 8 && header.length <= 120 ? header : `staff:${ctx.userId}:${crypto.randomUUID()}`;
  const svc = createAdmissionsCrmService(createAdminClient() as unknown as Rpc, runtimePorts());
  const out = await hit.endpoint.run({ svc, actor: { tenantId: ctx.tenantId, userId: ctx.userId }, body, q: url.searchParams, p: hit.params, idem });
  return json(out ?? { ok: true }, hit.endpoint.status ?? 200);
};
export const GET = tenantRoute<Params>(PERMS, "admission_crm", run);
export const POST = tenantRoute<Params>(PERMS, "admission_crm", run);
export const PUT = tenantRoute<Params>(PERMS, "admission_crm", run);
export const DELETE = tenantRoute<Params>(PERMS, "admission_crm", run);
