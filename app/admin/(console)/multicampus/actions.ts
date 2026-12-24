"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin } from "@/lib/admin/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { TenantContext } from "@/lib/auth/rbac";
import {
  aliasSchema,
  benchmarkOptInSchema,
  campusCreateSchema,
  campusStatusSchema,
  campusUpdateSchema,
  createMulticampusService,
  createTrustService,
  decideSchema,
  grantSchema,
  linkDecideSchema,
  placementSchema,
  requestSchema,
  scopeClearSchema,
  scopeSetSchema,
  trustMemberSchema,
  trustProposeSchema,
  trustRequestSchema,
} from "@/lib/modules/multicampus/service";
import { z } from "zod";
import { safeM28Error } from "./_lib/helpers";

const uuidSchema = z.uuid();
function validUuid(f: FormData, key: string): string | null {
  const parsed = uuidSchema.safeParse(str(f, key));
  return parsed.success ? parsed.data : null;
}

export interface McActionResult {
  ok: boolean;
  message: string;
}

async function getServerServices() {
  const ctx = await requireAdmin("/admin/multicampus");
  const db = createAdminClient();
  const tenantCtx: TenantContext = {
    userId: ctx.userId,
    tenantId: ctx.tenantId,
    role: ctx.role,
    designation: ctx.designation,
  };
  return {
    ctx: tenantCtx,
    mc: createMulticampusService(db),
    trust: createTrustService(db),
  };
}

function str(f: FormData, key: string): string {
  const v = f.get(key);
  return typeof v === "string" ? v.trim() : "";
}

function optStr(f: FormData, key: string): string | null {
  const v = str(f, key);
  return v === "" ? null : v;
}

export async function createCampusAction(f: FormData): Promise<McActionResult> {
  const capRaw = str(f, "student_capacity");
  const parsed = campusCreateSchema.safeParse({
    code: str(f, "code"),
    name: str(f, "name"),
    make_primary: f.get("make_primary") === "on",
    address_line: optStr(f, "address_line"),
    city: optStr(f, "city"),
    state: optStr(f, "state"),
    pincode: optStr(f, "pincode"),
    student_capacity: capRaw ? Number(capRaw) : null,
  });
  if (!parsed.success) return { ok: false, message: "Invalid campus fields. Code must be 2–30 lowercase alphanumeric characters." };
  try {
    const { ctx, mc } = await getServerServices();
    await mc.createCampus(ctx, parsed.data);
    revalidatePath("/admin/multicampus/campuses");
    return { ok: true, message: `Campus "${parsed.data.name}" created.` };
  } catch (err) {
    return { ok: false, message: safeM28Error(err) };
  }
}

export async function updateCampusAction(f: FormData): Promise<McActionResult> {
  const campusId = validUuid(f, "campus_id");
  const capRaw = str(f, "student_capacity");
  const parsed = campusUpdateSchema.safeParse({
    name: optStr(f, "name") ?? undefined,
    city: optStr(f, "city"),
    state: optStr(f, "state"),
    student_capacity: capRaw ? Number(capRaw) : null,
  });
  if (!campusId || !parsed.success) return { ok: false, message: "Invalid campus update payload." };
  try {
    const { ctx, mc } = await getServerServices();
    await mc.updateCampus(ctx, campusId, parsed.data);
    revalidatePath("/admin/multicampus/campuses");
    return { ok: true, message: "Campus details updated." };
  } catch (err) {
    return { ok: false, message: safeM28Error(err) };
  }
}

export async function setCampusStatusAction(f: FormData): Promise<McActionResult> {
  const campusId = validUuid(f, "campus_id");
  const parsed = campusStatusSchema.safeParse({
    to: str(f, "to"),
    reason: optStr(f, "reason") ?? undefined,
  });
  if (!campusId || !parsed.success) return { ok: false, message: "Invalid campus status transition." };
  try {
    const { ctx, mc } = await getServerServices();
    await mc.setStatus(ctx, campusId, parsed.data);
    revalidatePath("/admin/multicampus/campuses");
    return { ok: true, message: `Campus status changed to "${parsed.data.to}".` };
  } catch (err) {
    return { ok: false, message: safeM28Error(err) };
  }
}

export async function setPrimaryCampusAction(f: FormData): Promise<McActionResult> {
  const campusId = validUuid(f, "campus_id");
  if (!campusId) return { ok: false, message: "Valid Campus UUID is required." };
  try {
    const { ctx, mc } = await getServerServices();
    await mc.setPrimary(ctx, campusId);
    revalidatePath("/admin/multicampus/campuses");
    return { ok: true, message: "Primary campus updated." };
  } catch (err) {
    return { ok: false, message: safeM28Error(err) };
  }
}

export async function setCampusAliasAction(f: FormData): Promise<McActionResult> {
  const parsed = aliasSchema.safeParse({ alias: str(f, "alias"), campus_id: str(f, "campus_id") });
  if (!parsed.success) return { ok: false, message: "Valid legacy alias and target campus UUID are required." };
  try {
    const { ctx, mc } = await getServerServices();
    await mc.setAlias(ctx, parsed.data);
    revalidatePath("/admin/multicampus/campuses");
    return { ok: true, message: `Legacy code alias "${parsed.data.alias}" mapped.` };
  } catch (err) {
    return { ok: false, message: safeM28Error(err) };
  }
}

export async function setCampusScopeAction(f: FormData): Promise<McActionResult> {
  const parsed = scopeSetSchema.safeParse({
    membership_id: str(f, "membership_id"),
    campus_id: optStr(f, "campus_id"),
    designation: optStr(f, "designation"),
  });
  if (!parsed.success) return { ok: false, message: "Valid membership UUID and campus UUID (or blank for school-wide) required." };
  try {
    const { ctx, mc } = await getServerServices();
    await mc.setScope(ctx, parsed.data);
    revalidatePath("/admin/multicampus/scopes");
    return { ok: true, message: "Campus scope assignment saved." };
  } catch (err) {
    return { ok: false, message: safeM28Error(err) };
  }
}

export async function clearCampusScopeAction(f: FormData): Promise<McActionResult> {
  const parsed = scopeClearSchema.safeParse({
    membership_id: str(f, "membership_id"),
    campus_id: optStr(f, "campus_id"),
  });
  if (!parsed.success) return { ok: false, message: "Valid membership UUID required to clear scope." };
  try {
    const { ctx, mc } = await getServerServices();
    await mc.clearScope(ctx, parsed.data);
    revalidatePath("/admin/multicampus/scopes");
    return { ok: true, message: "Campus scope cleared." };
  } catch (err) {
    return { ok: false, message: safeM28Error(err) };
  }
}

export async function mapLegacyScopeAction(f: FormData): Promise<McActionResult> {
  const scopeId = validUuid(f, "scope_id");
  const campusId = validUuid(f, "campus_id");
  if (!scopeId || !campusId) return { ok: false, message: "Valid Scope UUID and target Campus UUID are required." };
  try {
    const { ctx, mc } = await getServerServices();
    await mc.mapLegacyScope(ctx, scopeId, campusId);
    revalidatePath("/admin/multicampus/scopes");
    return { ok: true, message: "Legacy scope resolved to campus." };
  } catch (err) {
    return { ok: false, message: safeM28Error(err) };
  }
}

export async function placeStudentCampusAction(f: FormData): Promise<McActionResult> {
  const parsed = placementSchema.safeParse({
    student_id: str(f, "student_id"),
    campus_id: str(f, "campus_id"),
    effective_on: optStr(f, "effective_on") ?? undefined,
  });
  if (!parsed.success) return { ok: false, message: "Valid student UUID and campus UUID are required." };
  try {
    const { ctx, mc } = await getServerServices();
    await mc.placeStudent(ctx, parsed.data);
    revalidatePath("/admin/multicampus/scopes");
    return { ok: true, message: "Student campus placement recorded." };
  } catch (err) {
    return { ok: false, message: safeM28Error(err) };
  }
}

export async function createCampusRequestAction(f: FormData): Promise<McActionResult> {
  const kind = str(f, "kind");
  const reason = optStr(f, "reason") ?? undefined;
  let raw: unknown;
  if (kind === "staff_reassign") {
    raw = {
      kind,
      membership_id: str(f, "membership_id"),
      from_campus_id: str(f, "from_campus_id"),
      to_campus_id: str(f, "to_campus_id"),
      reason,
    };
  } else if (kind === "student_transfer") {
    raw = {
      kind,
      student_id: str(f, "student_id"),
      to_campus_id: str(f, "to_campus_id"),
      effective_on: optStr(f, "effective_on") ?? undefined,
      reason,
    };
  } else if (kind === "campus_close") {
    raw = { kind, campus_id: str(f, "campus_id"), reason };
  } else {
    raw = { kind: "strict_scope", enabled: str(f, "enabled") === "true", reason };
  }
  const parsed = requestSchema.safeParse(raw);
  if (!parsed.success) return { ok: false, message: "Invalid governance request fields." };
  try {
    const { ctx, mc } = await getServerServices();
    await mc.request(ctx, parsed.data);
    revalidatePath("/admin/multicampus/governance");
    return { ok: true, message: "Cross-campus governance request submitted." };
  } catch (err) {
    return { ok: false, message: safeM28Error(err) };
  }
}

export async function decideCampusRequestAction(f: FormData): Promise<McActionResult> {
  const id = validUuid(f, "request_id");
  const parsed = decideSchema.safeParse({
    approve: str(f, "approve") === "true",
    note: optStr(f, "note") ?? undefined,
  });
  if (!id || !parsed.success) return { ok: false, message: "Invalid request UUID or decision." };
  try {
    const { ctx, mc } = await getServerServices();
    await mc.decide(ctx, id, parsed.data);
    revalidatePath("/admin/multicampus/governance");
    return { ok: true, message: parsed.data.approve ? "Request approved." : "Request rejected." };
  } catch (err) {
    return { ok: false, message: safeM28Error(err) };
  }
}

export async function cancelCampusRequestAction(f: FormData): Promise<McActionResult> {
  const id = validUuid(f, "request_id");
  if (!id) return { ok: false, message: "Valid Request UUID is required." };
  try {
    const { ctx, mc } = await getServerServices();
    await mc.cancel(ctx, id);
    revalidatePath("/admin/multicampus/governance");
    return { ok: true, message: "Request cancelled." };
  } catch (err) {
    return { ok: false, message: safeM28Error(err) };
  }
}

export async function setBenchmarkOptInAction(f: FormData): Promise<McActionResult> {
  const parsed = benchmarkOptInSchema.safeParse({ enabled: str(f, "enabled") === "true" });
  if (!parsed.success) return { ok: false, message: "Invalid opt-in value." };
  try {
    const { ctx, mc } = await getServerServices();
    await mc.benchmarkOptIn(ctx, parsed.data.enabled);
    revalidatePath("/admin/multicampus/trust");
    return { ok: true, message: parsed.data.enabled ? "Peer benchmarking enabled." : "Peer benchmarking disabled." };
  } catch (err) {
    return { ok: false, message: safeM28Error(err) };
  }
}

export async function decideTrustLinkAction(f: FormData): Promise<McActionResult> {
  const parsed = linkDecideSchema.safeParse({ accept: str(f, "accept") === "true" });
  if (!parsed.success) return { ok: false, message: "Invalid trust link decision." };
  try {
    const { ctx, mc } = await getServerServices();
    await mc.trustLinkDecide(ctx, parsed.data.accept);
    revalidatePath("/admin/multicampus/trust");
    return { ok: true, message: parsed.data.accept ? "Trust link accepted." : "Trust proposal rejected." };
  } catch (err) {
    return { ok: false, message: safeM28Error(err) };
  }
}

export async function unlinkTrustAction(): Promise<McActionResult> {
  try {
    const { ctx, mc } = await getServerServices();
    await mc.trustUnlink(ctx);
    revalidatePath("/admin/multicampus/trust");
    return { ok: true, message: "School unlinked from trust." };
  } catch (err) {
    return { ok: false, message: safeM28Error(err) };
  }
}

export async function createTrustGrantAction(f: FormData): Promise<McActionResult> {
  const campusIdsRaw = str(f, "campus_ids");
  const campus_ids = campusIdsRaw
    ? campusIdsRaw.split(",").map((s) => s.trim()).filter(Boolean)
    : null;
  const expiresRaw = str(f, "expires_at");
  const expiresIso = expiresRaw ? new Date(expiresRaw).toISOString() : "";
  const parsed = grantSchema.safeParse({
    trust_membership_id: str(f, "trust_membership_id"),
    level: str(f, "level"),
    campus_ids,
    expires_at: expiresIso,
  });
  if (!parsed.success) return { ok: false, message: "Invalid trust grant fields. Check membership UUID, level, and expiry." };
  try {
    const { ctx, mc } = await getServerServices();
    await mc.grant(ctx, parsed.data);
    revalidatePath("/admin/multicampus/trust");
    return { ok: true, message: "Time-boxed aggregate trust grant issued." };
  } catch (err) {
    return { ok: false, message: safeM28Error(err) };
  }
}

export async function revokeTrustGrantAction(f: FormData): Promise<McActionResult> {
  const grantId = validUuid(f, "grant_id");
  if (!grantId) return { ok: false, message: "Valid Grant UUID is required." };
  try {
    const { ctx, mc } = await getServerServices();
    await mc.revokeGrant(ctx, grantId);
    revalidatePath("/admin/multicampus/trust");
    return { ok: true, message: "Trust access grant revoked." };
  } catch (err) {
    return { ok: false, message: safeM28Error(err) };
  }
}

export async function proposeTrustSchoolAction(f: FormData): Promise<McActionResult> {
  const trustId = validUuid(f, "trust_id");
  const parsed = trustProposeSchema.safeParse({ tenant_id: str(f, "tenant_id") });
  if (!trustId || !parsed.success) return { ok: false, message: "Valid Trust UUID and School Tenant UUID are required." };
  try {
    const { ctx, trust } = await getServerServices();
    await trust.proposeSchool(ctx.userId, trustId, parsed.data.tenant_id);
    revalidatePath("/admin/multicampus/trust");
    return { ok: true, message: "School link proposed. Awaiting school-wide principal acceptance." };
  } catch (err) {
    return { ok: false, message: safeM28Error(err) };
  }
}

export async function setTrustMemberAction(f: FormData): Promise<McActionResult> {
  const trustId = validUuid(f, "trust_id");
  const parsed = trustMemberSchema.safeParse({
    user_id: str(f, "user_id"),
    role: str(f, "role"),
    status: (optStr(f, "status") ?? "active") as "active" | "suspended" | "revoked",
  });
  if (!trustId || !parsed.success) return { ok: false, message: "Invalid trust UUID or member fields." };
  try {
    const { ctx, trust } = await getServerServices();
    await trust.setMember(ctx.userId, trustId, parsed.data);
    revalidatePath("/admin/multicampus/trust");
    return { ok: true, message: "Trust member updated." };
  } catch (err) {
    return { ok: false, message: safeM28Error(err) };
  }
}

export async function createTrustRequestAction(f: FormData): Promise<McActionResult> {
  const trustId = validUuid(f, "trust_id");
  const kind = str(f, "kind");
  const raw =
    kind === "privacy_policy"
      ? {
          kind,
          min_cell_size: Number(str(f, "min_cell_size")),
          peer_benchmark_visible: str(f, "peer_benchmark_visible") === "true",
        }
      : { kind, user_id: str(f, "user_id") };
  const parsed = trustRequestSchema.safeParse(raw);
  if (!trustId || !parsed.success) return { ok: false, message: "Invalid trust UUID or governance request." };
  try {
    const { ctx, trust } = await getServerServices();
    await trust.request(ctx.userId, trustId, parsed.data);
    revalidatePath("/admin/multicampus/trust");
    return { ok: true, message: "Trust governance request submitted." };
  } catch (err) {
    return { ok: false, message: safeM28Error(err) };
  }
}

export async function decideTrustRequestAction(f: FormData): Promise<McActionResult> {
  const trustId = validUuid(f, "trust_id");
  const requestId = validUuid(f, "request_id");
  const approve = str(f, "approve") === "true";
  if (!trustId || !requestId) return { ok: false, message: "Valid Trust UUID and Request UUID are required." };
  try {
    const { ctx, trust } = await getServerServices();
    await trust.decide(ctx.userId, trustId, requestId, approve);
    revalidatePath("/admin/multicampus/trust");
    return { ok: true, message: approve ? "Trust request approved." : "Trust request rejected." };
  } catch (err) {
    return { ok: false, message: safeM28Error(err) };
  }
}
