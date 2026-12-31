import { z } from "zod";
import { call, type Rpc } from "@/lib/db/rpc";
import type { TenantContext } from "@/lib/auth/rbac";
import { BENCHMARK_METRICS, TRUST_LEVELS } from "./contract";

const uuid = z.uuid();
const attrs = {
  address_line: z.string().trim().max(200).nullable().optional(), city: z.string().trim().max(80).nullable().optional(), state: z.string().trim().max(80).nullable().optional(),
  pincode: z.string().regex(/^[0-9]{6}$/).nullable().optional(), timezone: z.string().trim().max(60).optional(), student_capacity: z.number().int().min(1).max(100000).nullable().optional(),
};
export const campusCreateSchema = z.object({ code: z.string().trim().toLowerCase().regex(/^[a-z0-9][a-z0-9_-]{1,29}$/), name: z.string().trim().min(2).max(120), make_primary: z.boolean().optional(), ...attrs }).strict();
export const campusUpdateSchema = z.object({ name: z.string().trim().min(2).max(120).optional(), ...attrs }).strict();
export const campusStatusSchema = z.object({ to: z.enum(["active", "suspended", "closed"]), reason: z.string().trim().max(300).optional() }).strict();
export const scopeSetSchema = z.object({ membership_id: uuid, campus_id: uuid.nullable(), designation: z.string().regex(/^[a-z][a-z_]{1,39}$/).nullable().optional() }).strict();
export const scopeClearSchema = z.object({ membership_id: uuid, campus_id: uuid.nullable() }).strict();
export const aliasSchema = z.object({ alias: z.string().trim().toLowerCase().min(1).max(60), campus_id: uuid }).strict();
export const placementSchema = z.object({ student_id: uuid, campus_id: uuid, effective_on: z.iso.date().optional() }).strict();
export const requestSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("staff_reassign"), membership_id: uuid, from_campus_id: uuid, to_campus_id: uuid, reason: z.string().trim().max(500).optional() }).strict(),
  z.object({ kind: z.literal("student_transfer"), student_id: uuid, to_campus_id: uuid, effective_on: z.iso.date().optional(), reason: z.string().trim().max(500).optional() }).strict(),
  z.object({ kind: z.literal("campus_close"), campus_id: uuid, reason: z.string().trim().max(500).optional() }).strict(),
  z.object({ kind: z.literal("strict_scope"), enabled: z.boolean(), reason: z.string().trim().max(500).optional() }).strict(),
]);
export const decideSchema = z.object({ approve: z.boolean(), note: z.string().trim().max(500).optional() }).strict();
export const grantSchema = z.object({ trust_membership_id: uuid, level: z.enum(TRUST_LEVELS), campus_ids: z.array(uuid).min(1).max(200).nullable().optional(), expires_at: z.iso.datetime() }).strict();
export const linkDecideSchema = z.object({ accept: z.boolean() }).strict();
export const benchmarkOptInSchema = z.object({ enabled: z.boolean() }).strict();
export const benchmarkSchema = z.object({ metric: z.enum(BENCHMARK_METRICS) }).strict();
export const trustMemberSchema = z.object({ user_id: uuid, role: z.enum(["trust_admin", "trust_analyst"]), status: z.enum(["active", "suspended", "revoked"]).optional() }).strict();
export const trustRequestSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("owner_add"), user_id: uuid }).strict(),
  z.object({ kind: z.literal("owner_remove"), user_id: uuid }).strict(),
  z.object({ kind: z.literal("privacy_policy"), min_cell_size: z.number().int().min(5).max(1000), peer_benchmark_visible: z.boolean() }).strict(),
]);
export const trustProposeSchema = z.object({ tenant_id: uuid }).strict();
export const trustCreateSchema = z.object({ slug: z.string().regex(/^[a-z0-9][a-z0-9-]{2,39}$/), name: z.string().trim().min(2).max(160), owner_user_ids: z.array(uuid).min(1).max(10) }).strict();

const now = () => new Date().toISOString();

/** Thin, typed wrapper over the Module 28 database functions. Every authority check lives in the database; the actor is always the session user. */
export function createMulticampusService(db: Rpc) {
  const t = (ctx: Pick<TenantContext, "tenantId" | "userId">) => ({ p_tenant: ctx.tenantId, p_actor: ctx.userId });
  return {
    campuses: (ctx: TenantContext) => call<unknown[]>(db, "campus_list_v1", { p_tenant: ctx.tenantId, p_user: ctx.userId }),
    createCampus: (ctx: TenantContext, i: z.infer<typeof campusCreateSchema>) => {
      const { code, name, make_primary, ...rest } = i;
      return call<string>(db, "campus_create_v1", { ...t(ctx), p_code: code, p_name: name, p_attrs: rest, p_make_primary: make_primary ?? false, p_now: now() });
    },
    updateCampus: (ctx: TenantContext, id: string, i: z.infer<typeof campusUpdateSchema>) => call(db, "campus_update_v1", { ...t(ctx), p_campus: id, p_attrs: i, p_now: now() }),
    setStatus: (ctx: TenantContext, id: string, i: z.infer<typeof campusStatusSchema>) => call(db, "campus_set_status_v1", { ...t(ctx), p_campus: id, p_to: i.to, p_reason: i.reason ?? null, p_now: now() }),
    setPrimary: (ctx: TenantContext, id: string) => call(db, "campus_set_primary_v1", { ...t(ctx), p_campus: id }),
    setAlias: (ctx: TenantContext, i: z.infer<typeof aliasSchema>) => call(db, "campus_alias_set_v1", { ...t(ctx), p_alias: i.alias, p_campus: i.campus_id }),
    legacyCodes: (ctx: TenantContext) => call<unknown[]>(db, "campus_legacy_code_audit_v1", { p_tenant: ctx.tenantId }),

    scopes: (ctx: TenantContext, campusId: string | null) => call<unknown[]>(db, "campus_scopes_list_v1", { ...t(ctx), p_campus: campusId }),
    setScope: (ctx: TenantContext, i: z.infer<typeof scopeSetSchema>) => call<string>(db, "campus_scope_set_v1", { ...t(ctx), p_membership: i.membership_id, p_campus: i.campus_id, p_designation: i.designation ?? null }),
    clearScope: (ctx: TenantContext, i: z.infer<typeof scopeClearSchema>) => call(db, "campus_scope_clear_v1", { ...t(ctx), p_membership: i.membership_id, p_campus: i.campus_id }),
    mapLegacyScope: (ctx: TenantContext, scopeId: string, campusId: string) => call(db, "campus_scope_map_legacy_v1", { ...t(ctx), p_scope: scopeId, p_campus: campusId }),
    placeStudent: (ctx: TenantContext, i: z.infer<typeof placementSchema>) => call<string>(db, "student_placement_assign_v1", { ...t(ctx), p_student: i.student_id, p_campus: i.campus_id, p_effective: i.effective_on ?? now().slice(0, 10) }),

    requests: (ctx: TenantContext, status: string | null) => call<unknown[]>(db, "campus_requests_list_v1", { ...t(ctx), p_status: status }),
    request: (ctx: TenantContext, i: z.infer<typeof requestSchema>) => {
      const { kind, reason, ...payload } = i;
      return call<string>(db, "campus_request_v1", { ...t(ctx), p_kind: kind, p_payload: payload, p_reason: reason ?? null, p_now: now() });
    },
    decide: (ctx: TenantContext, id: string, i: z.infer<typeof decideSchema>) => call(db, "campus_request_decide_v1", { ...t(ctx), p_request: id, p_approve: i.approve, p_note: i.note ?? null, p_now: now() }),
    cancel: (ctx: TenantContext, id: string) => call(db, "campus_request_cancel_v1", { ...t(ctx), p_request: id, p_now: now() }),
    audit: (ctx: TenantContext) => call<unknown[]>(db, "campus_audit_list_v1", { ...t(ctx), p_limit: 100 }),

    report: (ctx: TenantContext) => call(db, "campus_report_v1", { p_tenant: ctx.tenantId, p_user: ctx.userId, p_now: now() }),
    comparison: (ctx: TenantContext) => call(db, "campus_comparison_v1", { p_tenant: ctx.tenantId, p_user: ctx.userId, p_now: now() }),
    alerts: (ctx: TenantContext) => call<unknown[]>(db, "campus_quality_alerts_v1", { p_tenant: ctx.tenantId, p_user: ctx.userId, p_now: now() }),
    /** The school's own decision to take part in peer benchmarking (default: not taking part). */
    benchmarkOptIn: (ctx: TenantContext, enabled: boolean) => call(db, "campus_benchmark_optin_set_v1", { ...t(ctx), p_enabled: enabled, p_now: now() }),
    /** Every use of a trust grant on this school's data, and every refused attempt with an ended grant. School-wide principals only. */
    trustAccessLog: (ctx: TenantContext) => call<unknown[]>(db, "trust_access_audit_list_v1", { ...t(ctx), p_limit: 100 }),
    schoolBenchmark: (ctx: TenantContext, metric: string) => call(db, "school_benchmark_v1", { ...t(ctx), p_metric: metric, p_now: now() }),

    trustStatus: (ctx: TenantContext) => call(db, "trust_link_status_v1", t(ctx)),
    trustLinkDecide: (ctx: TenantContext, accept: boolean) => call(db, "trust_school_decide_v1", { ...t(ctx), p_accept: accept, p_now: now() }),
    trustUnlink: (ctx: TenantContext) => call(db, "trust_school_unlink_v1", { ...t(ctx), p_now: now() }),
    grant: (ctx: TenantContext, i: z.infer<typeof grantSchema>) => call<string>(db, "trust_grant_create_v1", { ...t(ctx), p_trust_membership: i.trust_membership_id, p_level: i.level, p_campus_ids: i.campus_ids ?? null, p_expires_at: i.expires_at, p_now: now() }),
    revokeGrant: (ctx: TenantContext, id: string) => call(db, "trust_grant_revoke_v1", { ...t(ctx), p_grant: id, p_now: now() }),
  };
}
export type MulticampusService = ReturnType<typeof createMulticampusService>;

/** The trust side. `userId` is always the signed-in user; the database refuses anyone who is not an active member of the trust. */
export function createTrustService(db: Rpc) {
  return {
    mine: (userId: string) => call<unknown[]>(db, "trust_memberships_of_v1", { p_user: userId }),
    overview: (userId: string, trustId: string) => call(db, "trust_overview_v1", { p_user: userId, p_trust: trustId }),
    report: (userId: string, trustId: string) => call(db, "trust_report_v1", { p_user: userId, p_trust: trustId, p_now: now() }),
    benchmark: (userId: string, trustId: string, metric: string) => call(db, "trust_benchmark_v1", { p_user: userId, p_trust: trustId, p_metric: metric, p_now: now() }),
    proposeSchool: (userId: string, trustId: string, tenantId: string) => call<string>(db, "trust_school_propose_v1", { p_trust: trustId, p_actor: userId, p_tenant: tenantId, p_now: now() }),
    setMember: (userId: string, trustId: string, i: z.infer<typeof trustMemberSchema>) => call(db, "trust_member_set_v1", { p_trust: trustId, p_actor: userId, p_user: i.user_id, p_role: i.role, p_status: i.status ?? "active", p_now: now() }),
    request: (userId: string, trustId: string, i: z.infer<typeof trustRequestSchema>) => {
      const { kind, ...payload } = i;
      return call<string>(db, "trust_request_v1", { p_trust: trustId, p_actor: userId, p_kind: kind, p_payload: payload, p_now: now() });
    },
    decide: (userId: string, trustId: string, requestId: string, approve: boolean) => call(db, "trust_request_decide_v1", { p_trust: trustId, p_actor: userId, p_request: requestId, p_approve: approve, p_now: now() }),
    // platform admin only (the route checks it and the database checks it again)
    create: (actorId: string, i: z.infer<typeof trustCreateSchema>) => call<string>(db, "trust_create_v1", { p_actor: actorId, p_slug: i.slug, p_name: i.name, p_owners: i.owner_user_ids, p_now: now() }),
    platformAddOwner: (actorId: string, trustId: string, userId: string) => call(db, "trust_platform_add_owner_v1", { p_actor: actorId, p_trust: trustId, p_user: userId, p_now: now() }),
  };
}
export type TrustService = ReturnType<typeof createTrustService>;
