"use server";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { consolePrincipal, runAdminAction } from "@/lib/admin/server";
import { decideDesignation, decideExtraRole, decideGrant } from "@/lib/admin/roleAssign";
import { allows, mayGrant } from "@/lib/authz/engine";
import type { Permission } from "@/lib/auth/rbac";
import { UserError } from "@/lib/admin/errors";
import { createAdminClient } from "@/lib/supabase/admin";
import { writeAuditLog } from "@/lib/modules/audit";
import type { FormState } from "@/components/admin/ActionForm";

const Input = z.object({ membership: z.uuid(), designation: z.string().max(40).regex(/^$|^[a-z][a-z_]{1,39}$/) });

/**
 * Gives a person in this school a role from the catalogue (or clears it). The school comes from the signed-in
 * principal's session; the membership must belong to that school. Written to the audit log with the actor.
 */
export async function setDesignationAction(_: FormState, f: FormData): Promise<FormState> {
  const p = Input.safeParse({ membership: f.get("membership"), designation: f.get("designation") ?? "" });
  if (!p.success) return { ok: false, message: "Choose a role from the list." };
  const r = await runAdminAction("roles.manage", undefined, async (ctx) => {
    const db = createAdminClient();
    const { data: m } = await db.from("tenant_memberships").select("id, user_id, role, status, designation").eq("id", p.data.membership).eq("tenant_id", ctx.tenantId).maybeSingle();
    if (!m) throw new UserError("That person is not in your school.");
    const d = decideDesignation({ actorUserId: ctx.userId, target: { userId: String(m.user_id), role: String(m.role), status: String(m.status) }, designation: p.data.designation });
    if (!d.ok) throw new UserError(d.message);
    if ((m.designation ?? null) === d.value) return "unchanged";
    const { error } = await db.from("tenant_memberships").update({ designation: d.value }).eq("id", m.id).eq("tenant_id", ctx.tenantId);
    if (error) throw error;
    await writeAuditLog(db, { tenantId: ctx.tenantId, actorUserId: ctx.userId, actorRole: ctx.role, action: "membership.designation_set", resourceType: "tenant_membership", resourceId: String(m.id),
      metadata: { from: m.designation ?? null, to: d.value, base_role: m.role } });
    return "saved";
  });
  if (!r.ok) return { ok: false, message: r.error };
  revalidatePath("/admin/roles");
  return { ok: true, message: r.data === "unchanged" ? "No change." : "Saved. It applies from their next page." };
}

// ─────────────── Extra roles, temporary access, campuses and departments (migration 061) ───────────────


const NEEDS_061 = "This needs the database update for roles and access (migration 061). Ask DronaIQ support.";
const missingTable = (e: { code?: string } | null) => !!e && (e.code === "42P01" || e.code === "PGRST205");
const today = () => new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);

async function principalOrFail(ctx: { userId: string; tenantId: string }, permission: Permission) {
  const p = await consolePrincipal(ctx.userId, ctx.tenantId);
  if (!p || !allows(p, permission)) throw new UserError("Your role cannot do this.");
  return p;
}

const ExtraInput = z.object({ membership: z.uuid(), base: z.string().max(20), designation: z.string().max(40).regex(/^$|^[a-z][a-z_]{1,39}$/), endsOn: z.string().max(10), reason: z.string().max(500) });

export async function addExtraRoleAction(_: FormState, f: FormData): Promise<FormState> {
  const [base, designation] = String(f.get("baseAndDesignation") ?? ":").split(":");
  const p = ExtraInput.safeParse({ membership: f.get("membership"), base: base ?? "", designation: designation ?? "", endsOn: f.get("endsOn") ?? "", reason: f.get("reason") ?? "" });
  if (!p.success) return { ok: false, message: "Check the form." };
  const r = await runAdminAction("roles.manage", undefined, async (ctx) => {
    await principalOrFail(ctx, "roles:assign_extra");
    const db = createAdminClient();
    const { data: m } = await db.from("tenant_memberships").select("id, user_id, role, status, designation").eq("id", p.data.membership).eq("tenant_id", ctx.tenantId).maybeSingle();
    if (!m) throw new UserError("That person is not in your school.");
    const d = decideExtraRole({ actorUserId: ctx.userId, target: { userId: String(m.user_id), role: String(m.role), status: String(m.status), designation: (m.designation as string | null) ?? null }, base: p.data.base, designation: p.data.designation, endsOn: p.data.endsOn, today: today() });
    if (!d.ok) throw new UserError(d.message);
    const { error } = await db.from("membership_roles").insert({ tenant_id: ctx.tenantId, membership_id: m.id, user_id: m.user_id, base_role: d.base, designation: d.designation, ends_at: d.endsAt, granted_by: ctx.userId, reason: p.data.reason.trim() || null });
    if (missingTable(error)) throw new UserError(NEEDS_061);
    if (error?.code === "23505" || error?.code === "P0409") throw new UserError("They already have that role.");
    if (error) throw error;
  });
  if (!r.ok) return { ok: false, message: r.error };
  revalidatePath("/admin/roles");
  return { ok: true, message: "Role added. It applies from their next page." };
}

export async function endExtraRoleAction(_: FormState, f: FormData): Promise<FormState> {
  const id = z.uuid().safeParse(f.get("role"));
  if (!id.success) return { ok: false, message: "Choose a role." };
  const r = await runAdminAction("roles.manage", undefined, async (ctx) => {
    await principalOrFail(ctx, "roles:assign_extra");
    const db = createAdminClient();
    const { data, error } = await db.from("membership_roles").update({ status: "ended", ends_at: new Date().toISOString() }).eq("tenant_id", ctx.tenantId).eq("id", id.data).eq("status", "active").neq("user_id", ctx.userId).select("id");
    if (missingTable(error)) throw new UserError(NEEDS_061);
    if (error) throw error;
    if (!data?.length) throw new UserError("That role is not active (or it is your own).");
  });
  if (!r.ok) return { ok: false, message: r.error };
  revalidatePath("/admin/roles");
  return { ok: true, message: "Role ended." };
}

const GrantInput = z.object({ membership: z.uuid(), permission: z.string().max(60).regex(/^[a-z_]+:[a-z_.]+$/), days: z.coerce.number().int(), reason: z.string().max(500) });

export async function grantAccessAction(_: FormState, f: FormData): Promise<FormState> {
  const p = GrantInput.safeParse({ membership: f.get("membership"), permission: f.get("permission") ?? "", days: f.get("days"), reason: f.get("reason") ?? "" });
  if (!p.success) return { ok: false, message: "Check the form." };
  const r = await runAdminAction("roles.manage", undefined, async (ctx) => {
    const me = await principalOrFail(ctx, "access:grant");
    const db = createAdminClient();
    const { data: m } = await db.from("tenant_memberships").select("id, user_id, status").eq("id", p.data.membership).eq("tenant_id", ctx.tenantId).maybeSingle();
    if (!m) throw new UserError("That person is not in your school.");
    const d = decideGrant({ actorUserId: ctx.userId, target: { userId: String(m.user_id), status: String(m.status) }, permission: p.data.permission, days: p.data.days, reason: p.data.reason }, (perm) => mayGrant(me, perm));
    if (!d.ok) throw new UserError(d.message);
    const { error } = await db.from("access_grants").insert({ tenant_id: ctx.tenantId, membership_id: m.id, user_id: m.user_id, permission: p.data.permission, expires_at: new Date(Date.now() + p.data.days * 86_400_000).toISOString(), reason: p.data.reason.trim(), granted_by: ctx.userId });
    if (missingTable(error)) throw new UserError(NEEDS_061);
    if (error) throw error;
  });
  if (!r.ok) return { ok: false, message: r.error };
  revalidatePath("/admin/roles");
  return { ok: true, message: "Access given. It ends by itself on the last day." };
}

export async function revokeAccessAction(_: FormState, f: FormData): Promise<FormState> {
  const id = z.uuid().safeParse(f.get("grant"));
  if (!id.success) return { ok: false, message: "Choose an access." };
  const r = await runAdminAction("roles.manage", undefined, async (ctx) => {
    await principalOrFail(ctx, "access:grant");
    const db = createAdminClient();
    const { data, error } = await db.from("access_grants").update({ revoked_at: new Date().toISOString(), revoked_by: ctx.userId, revoke_reason: "Ended early by the school" }).eq("tenant_id", ctx.tenantId).eq("id", id.data).is("revoked_at", null).select("id");
    if (missingTable(error)) throw new UserError(NEEDS_061);
    if (error) throw error;
    if (!data?.length) throw new UserError("That access has already ended.");
  });
  if (!r.ok) return { ok: false, message: r.error };
  revalidatePath("/admin/roles");
  return { ok: true, message: "Access ended now." };
}

const OrgInput = z.object({ what: z.enum(["campus", "department"]), name: z.string().trim().min(1).max(120), code: z.string().max(32), kind: z.string().max(20), campus: z.string().max(40) });
const DEPT_KINDS = ["examinations", "admissions", "finance", "hr", "library", "transport", "reception", "medical", "academic", "operations", "it"];

export async function addOrgUnitAction(_: FormState, f: FormData): Promise<FormState> {
  const p = OrgInput.safeParse({ what: f.get("what"), name: f.get("name") ?? "", code: f.get("code") ?? "", kind: f.get("kind") ?? "", campus: f.get("campus") ?? "" });
  if (!p.success) return { ok: false, message: "Give it a name." };
  const r = await runAdminAction("roles.manage", undefined, async (ctx) => {
    await principalOrFail(ctx, "org:manage");
    const db = createAdminClient();
    const { error } = p.data.what === "campus"
      ? await db.from("campuses").insert({ tenant_id: ctx.tenantId, name: p.data.name, code: (p.data.code || p.data.name).toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 32) || "campus" })
      : DEPT_KINDS.includes(p.data.kind) ? await db.from("departments").insert({ tenant_id: ctx.tenantId, name: p.data.name, kind: p.data.kind, campus_id: /^[0-9a-f-]{36}$/.test(p.data.campus) ? p.data.campus : null }) : { error: { code: "bad_kind" } as { code: string } };
    if (missingTable(error)) throw new UserError(NEEDS_061);
    if (error?.code === "bad_kind") throw new UserError("Choose what kind of department it is.");
    if (error?.code === "23505") throw new UserError("That name or code is already used.");
    if (error?.code === "23503") throw new UserError("That campus is not in your school.");
    if (error) throw error;
  });
  if (!r.ok) return { ok: false, message: r.error };
  revalidatePath("/admin/roles");
  return { ok: true, message: "Added." };
}

const ScopeInput = z.object({ membership: z.uuid(), target: z.string().regex(/^(campus|department):[0-9a-f-]{36}$/) });

/** Pins a person's role to one campus or department: they then see and act only there (lib/authz scopes). */
export async function pinScopeAction(_: FormState, f: FormData): Promise<FormState> {
  const p = ScopeInput.safeParse({ membership: f.get("membership"), target: f.get("target") ?? "" });
  if (!p.success) return { ok: false, message: "Choose a campus or department." };
  const [kind, refId] = p.data.target.split(":") as ["campus" | "department", string];
  const r = await runAdminAction("roles.manage", undefined, async (ctx) => {
    await principalOrFail(ctx, "org:manage");
    const db = createAdminClient();
    const { data: m } = await db.from("tenant_memberships").select("id, user_id").eq("id", p.data.membership).eq("tenant_id", ctx.tenantId).maybeSingle();
    if (!m) throw new UserError("That person is not in your school.");
    if (String(m.user_id) === ctx.userId) throw new UserError("You cannot narrow your own role. Ask another principal.");
    const { data: unit } = await db.from(kind === "campus" ? "campuses" : "departments").select("id, name").eq("tenant_id", ctx.tenantId).eq("id", refId).maybeSingle();
    if (!unit) throw new UserError("That is not in your school.");
    const { error } = await db.from("membership_scopes").insert({ tenant_id: ctx.tenantId, membership_id: m.id, kind, ref_id: refId, ref_label: String(unit.name).slice(0, 120), created_by: ctx.userId });
    if (missingTable(error)) throw new UserError(NEEDS_061);
    if (error) throw error;
    await writeAuditLog(db, { tenantId: ctx.tenantId, actorUserId: ctx.userId, actorRole: ctx.role, action: "membership.scope_pinned", resourceType: "tenant_membership", resourceId: String(m.id), metadata: { kind, ref: refId } });
  });
  if (!r.ok) return { ok: false, message: r.error };
  revalidatePath("/admin/roles");
  return { ok: true, message: "Their role now applies there only." };
}
