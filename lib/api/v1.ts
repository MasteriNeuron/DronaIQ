import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { getAuthenticatedUser } from "@/lib/auth/session";
import { tenantById } from "@/lib/tenant/memo";
import { assertPermission, pickMembership, type Permission, type TenantContext, canAs } from "@/lib/auth/rbac";
import { readMemberships } from "@/lib/auth/memberships";
import { loadPrincipal } from "@/lib/authz/load";
import { allows, type Principal } from "@/lib/authz/engine";
import { assertPluginEnabled } from "@/lib/plugins/registry";
import { enforceMfa, widenedAccess } from "@/lib/modules/iam/gate";
import { createAcademicsService } from "@/lib/modules/academics/service";
import { createStaffService } from "@/lib/modules/staff/service";
import { createSisService } from "@/lib/modules/sis/service";
import { createAdmissionsService } from "@/lib/modules/admissions-enroll/service";
import { createAttendanceService } from "@/lib/modules/attendance/service";
import { createPaymentsService } from "@/lib/modules/payments-refunds/service";
import { createMessagingService } from "@/lib/modules/messaging/service";
import { createMisService } from "@/lib/modules/mis/service";
import { createPortalsService } from "@/lib/modules/portals/service";
import { createAcademicIntelligenceService } from "@/lib/modules/academic-intelligence/service";
import { createBillingService } from "@/lib/modules/billing/service";
import { createDuesService } from "@/lib/modules/payments-refunds/dues";
import { createFinanceService } from "@/lib/modules/finance/service";
import { createFinanceIntelligenceService } from "@/lib/modules/finance/intelligence-service";
import { createBulkImportService } from "@/lib/modules/bulk-import/service";
import { createTransportOperationsService } from "@/lib/modules/transport-operations/service";
import { createCommsService } from "@/lib/modules/comms/service";
import { createStudentIntakeService } from "@/lib/modules/student-intake/service";
import { createMulticampusService } from "@/lib/modules/multicampus/service";
import type { Rpc } from "@/lib/db/rpc";
import { ApiError, errorResponse, hasMalformedIdParam, isSameOriginWrite, json } from "./errors";

export function services() {
  const db = createAdminClient();
  const payments = createPaymentsService(db);
  const academics = createAcademicsService(db), staff = createStaffService(db), sis = createSisService(db);
  return { academics, staff, sis, admissions: createAdmissionsService(db), attendance: createAttendanceService(db), payments, dues: createDuesService(db, { payments }), billing: createBillingService(db), messaging: createMessagingService(db), comms: createCommsService(db), mis: createMisService(db), portals: createPortalsService(db), academic: createAcademicIntelligenceService(db), finance: createFinanceService(db), intel: createFinanceIntelligenceService(db), bulk: createBulkImportService({ db, academics, sis, staff }), transport: createTransportOperationsService(db as unknown as Rpc), intake: createStudentIntakeService(db, sis), multicampus: createMulticampusService(db as unknown as Rpc) };
}
export type Services = ReturnType<typeof services>;

const WRITES = new Set(["POST", "PUT", "PATCH", "DELETE"]);

/**
 * Resolves who is calling and which school they act on, from the server-validated session and an ACTIVE membership.
 * `x-tenant-id` may only choose between schools the user really belongs to; it can never grant access to another.
 */
export interface GateOptions { /** The person's own identity view must stay reachable while a second factor is still being set up. */ skipMfa?: boolean }
export async function requireTenantPermission(req: Request, permission: Permission | readonly Permission[], plugin?: string, opts: GateOptions = {}): Promise<TenantContext> {
  if (WRITES.has(req.method) && !isSameOriginWrite(req.headers)) throw new ApiError(403, "forbidden");
  const user = await getAuthenticatedUser();
  if (!user) throw new ApiError(401, "unauthenticated");
  const { rows: mine, error } = await readMemberships(user.id);
  if (error) throw new ApiError(500, "server_error");
  const m = pickMembership(mine, req.headers.get("x-tenant-id"));
  if (!m) throw new ApiError(mine.some((x) => x.status === "active") ? 400 : 403, mine.some((x) => x.status === "active") ? "tenant_required" : "forbidden");
  const ctx: TenantContext = { userId: user.id, tenantId: m.tenantId, role: m.role as TenantContext["role"], designation: m.designation ?? null };
  const wanted = Array.isArray(permission) ? (permission as readonly Permission[]) : [permission as Permission];
  // Fast path: the main role decides exactly as before. Only when it says no are extra roles and temporary grants
  // loaded (lib/authz): they can add rights, never remove the main role's.
  if (!wanted.some((p) => canAs(ctx, p))) {
    const principal = await principalFor(ctx, { id: m.id, tenantId: m.tenantId, role: m.role, status: m.status, designation: m.designation ?? null }).catch(() => null);
    if ((!principal || !wanted.some((p) => allows(principal, p))) && !(await widenedAccess(ctx, wanted))) assertPermission(ctx, wanted[0]!);
  }
  // the school check and the plugin check are independent reads: run them together, then apply both
  const [tenant, plugin_] = await Promise.allSettled([tenantById(m.tenantId), assertPluginEnabled(ctx.tenantId, plugin ?? "core.rbac")]);
  if (tenant.status === "rejected") throw tenant.reason;
  if (!tenant.value || tenant.value.status === "suspended") throw new ApiError(403, "forbidden");
  if (plugin_.status === "rejected") throw plugin_.reason;
  if (!opts.skipMfa) await enforceMfa(ctx);
  return ctx;
}

const principals = new WeakMap<TenantContext, Promise<Principal>>();
/**
 * The caller's full principal (extra roles, grants, scopes), loaded once per request. Handlers that act on one record
 * (a section, a student, a campus) pass it to `decide` with that record as the resource.
 */
export function principalFor(ctx: TenantContext, membership?: { id?: string; tenantId: string; role: string; status: string; designation: string | null }): Promise<Principal> {
  let p = principals.get(ctx);
  if (!p) {
    p = (async () => {
      const m = membership ?? (await readMemberships(ctx.userId)).rows.find((x) => x.tenantId === ctx.tenantId && x.status === "active");
      if (!m) throw new ApiError(403, "forbidden");
      const t = await tenantById(ctx.tenantId);
      return loadPrincipal(createAdminClient(), ctx.userId, m, !!t && t.status !== "suspended");
    })();
    principals.set(ctx, p);
  }
  return p;
}

export interface RouteEnv<P> { req: Request; url: URL; ctx: TenantContext; svc: Services; params: P }
type Next<P> = { params: Promise<P> };

/** Wraps a route handler: permission + plugin check first, uniform error mapping always. */
export function tenantRoute<P = Record<string, never>>(permission: Permission | readonly Permission[], plugin: string, handler: (env: RouteEnv<P>) => Promise<Response>, opts: GateOptions = {}) {
  return async (req: Request, next?: Next<P>): Promise<Response> => {
    let params = {} as P;
    try {
      const ctx = await requireTenantPermission(req, permission, plugin, opts);
      params = ((next?.params ? await next.params : undefined) ?? {}) as P;
      return await handler({ req, url: new URL(req.url), ctx, svc: services(), params });
    } catch (e) {
      const res = errorResponse(e);
      // A malformed id (not a UUID) makes the database refuse the lookup; report it as not found rather than a server fault.
      if (res.status === 500 && hasMalformedIdParam(params)) return json({ error: "not_found" }, 404);
      return res;
    }
  };
}
