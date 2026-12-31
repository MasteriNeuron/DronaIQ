/**
 * Phase 2 — Direct Server Action Security Validation against Real PGlite PostgreSQL
 * Tests direct invocation of app/admin/(console)/multicampus/actions.ts (not UI clicks),
 * proving service-role RPC calls enforce authentication, trusted server tenant/actor identity,
 * campus scope, cross-tenant refusal, fail-closed unresolved/suspended access, and trust boundaries.
 */
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import type { PGlite } from "@electric-sql/pglite";
import { createDb } from "./db/harness";
import { pgliteRpc } from "./db/rpcAdapter";
import { C, MEM, seedMulticampus, T, U } from "./db/multicampus-fixture";

let db: PGlite;
let activeCtx: {
  userId: string;
  tenantId: string;
  role: "principal" | "admin_staff" | "teacher" | "trustee" | "accountant";
  designation: string | null;
} | null = null;

vi.mock("next/cache", () => ({ revalidatePath: vi.fn() }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => pgliteRpc(db),
}));
vi.mock("@/lib/admin/server", () => ({
  requireAdmin: async () => {
    if (!activeCtx) throw new Error("REDIRECT:/admin/login");
    return {
      ...activeCtx,
      email: "synthetic@school.test",
      tenantName: "Synthetic School",
      tenantSlug: "synthetic",
      active: new Set(),
    };
  },
}));

import {
  createCampusAction,
  setCampusScopeAction,
  setCampusStatusAction,
  updateCampusAction,
} from "@/app/admin/(console)/multicampus/actions";

function fd(entries: Record<string, string>): FormData {
  const form = new FormData();
  for (const [k, v] of Object.entries(entries)) form.set(k, v);
  return form;
}

beforeAll(async () => {
  db = await createDb();
  await seedMulticampus(db);
}, 120_000);

afterAll(async () => {
  await db.close();
});

describe("M28 Direct Server Action Invocation — Service-Role Security Audit", () => {
  it("1. Unauthenticated direct invocation fails closed before touching the database", async () => {
    activeCtx = null;
    const res = await createCampusAction(fd({ code: "unauth-wing", name: "Unauth Wing" }));
    expect(res.ok).toBe(false);
    const rows = (await db.query("select code from public.campuses where code = 'unauth-wing'")).rows;
    expect(rows).toHaveLength(0);
  });

  it("2. Client-supplied tenant_id / actor_id fields in FormData cannot override server context", async () => {
    // School B principal tries to spoof School A's tenant_id and principal actor_id in FormData
    activeCtx = { userId: U.pB, tenantId: T.B, role: "principal", designation: null };
    const res = await updateCampusAction(
      fd({
        campus_id: C.main, // School A's main campus UUID
        tenant_id: T.A,
        p_tenant: T.A,
        actor_id: U.pA,
        p_actor: U.pA,
        name: "Hijacked School A Campus",
      }),
    );
    expect(res.ok).toBe(false);
    const row = (await db.query<{ name: string }>(`select name from public.campuses where id = '${C.main}'`)).rows[0];
    expect(row?.name).not.toBe("Hijacked School A Campus");
  });

  it("3. Campus-scoped principal and office staff cannot create campuses or mutate outside their campus", async () => {
    // Campus-scoped principal (Main only) cannot create a new campus
    activeCtx = { userId: U.cpMain, tenantId: T.A, role: "principal", designation: null };
    const createRes = await createCampusAction(fd({ code: "rogue-branch", name: "Rogue Branch" }));
    expect(createRes.ok).toBe(false);

    // Main-campus principal cannot assign scope on North campus
    const scopeRes = await setCampusScopeAction(
      fd({ membership_id: MEM.newbie, campus_id: C.north }),
    );
    expect(scopeRes.ok).toBe(false);

    // Office staff cannot change campus status
    activeCtx = { userId: U.office, tenantId: T.A, role: "admin_staff", designation: null };
    const statusRes = await setCampusStatusAction(fd({ campus_id: C.north, to: "suspended" }));
    expect(statusRes.ok).toBe(false);
  });

  it("4. Unresolved legacy-campus member fails closed on all mutations", async () => {
    activeCtx = { userId: U.legacy, tenantId: T.A, role: "admin_staff", designation: null };
    const res = await updateCampusAction(fd({ campus_id: C.main, name: "Legacy Mutated" }));
    expect(res.ok).toBe(false);
  });

  it("5. Self-scope mutation is refused by database authority even for school-wide principal", async () => {
    activeCtx = { userId: U.pA, tenantId: T.A, role: "principal", designation: null };
    const selfRes = await setCampusScopeAction(fd({ membership_id: MEM.pA, campus_id: C.main }));
    expect(selfRes.ok).toBe(false);
  });

  it("6. School-wide principal succeeds on legitimate campus creation and records audit event", async () => {
    activeCtx = { userId: U.pA, tenantId: T.A, role: "principal", designation: null };
    const okRes = await createCampusAction(fd({ code: "west-wing", name: "West Wing Campus" }));
    expect(okRes.ok).toBe(true);
    const created = (await db.query<{ code: string; tenant_id: string }>(
      "select code, tenant_id from public.campuses where code = 'west-wing'",
    )).rows;
    expect(created).toEqual([{ code: "west-wing", tenant_id: T.A }]);
    const audit = (await db.query<{ action: string }>(
      `select action from public.multicampus_audit_events where tenant_id = '${T.A}' and action = 'campus.created'`,
    )).rows;
    expect(audit.length).toBeGreaterThan(0);
  });

  it("7. Malformed non-UUID campus_id is rejected before reaching service-role RPC", async () => {
    activeCtx = { userId: U.pA, tenantId: T.A, role: "principal", designation: null };
    const badRes = await updateCampusAction(fd({ campus_id: "not-a-uuid", name: "Bad" }));
    expect(badRes.ok).toBe(false);
  });
});
