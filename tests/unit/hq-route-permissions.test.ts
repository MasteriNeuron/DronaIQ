import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The HQ offboarding, school-group and (retired) media routes behind their real gate: being a platform admin is not enough, the HQ role
 * must hold the named permission. Sign-in, the admin table and the database functions are fakes.
 */
const state = vi.hoisted(() => ({ user: null as string | null, admin: false, row: null as Record<string, unknown> | null, calls: [] as string[] }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/server", () => ({ createSupabaseServerClient: async () => ({ auth: { getUser: async () => ({ data: { user: state.user ? { id: state.user, email: "hq@example.test" } : null }, error: null }) } }) }));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    rpc: async (fn: string) => {
      if (fn === "is_platform_admin") return { data: state.admin, error: null };
      state.calls.push(fn);
      return { data: fn === "hq_school_export_tables" ? [] : "00000000-0000-4000-8000-000000000009", error: null };
    },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: async () => ({ data: state.row, error: null }) }) }) }),
  }),
}));

const ID = "00000000-0000-4000-8000-000000000001";
const req = (path: string, body: unknown) => new Request(`https://app.example.test${path}`, { method: "POST", headers: { "Content-Type": "application/json", Origin: "https://app.example.test", Host: "app.example.test", "Sec-Fetch-Site": "same-origin" }, body: JSON.stringify(body) });

const SUSPEND = ["owner", "super_admin", "security"];
const GROUPS = ["owner", "super_admin", "platform_admin"];
const SITE_EDIT = ["owner", "super_admin", "platform_admin"];
const routes = [
  { name: "offboard", allowed: SUSPEND, run: async () => (await import("@/app/api/v1/hq/schools/[tenantId]/offboarding/route")).POST(req("/x", { action: "offboard", confirmSlug: "s", reason: "r", evidence: "e" }), { params: Promise.resolve({ tenantId: ID }) }) },
  { name: "reinstate", allowed: SUSPEND, run: async () => (await import("@/app/api/v1/hq/schools/[tenantId]/offboarding/route")).POST(req("/x", { action: "reinstate", reason: "r" }), { params: Promise.resolve({ tenantId: ID }) }) },
  { name: "export", allowed: SUSPEND, run: async () => (await import("@/app/api/v1/hq/schools/[tenantId]/offboarding/export/route")).POST(req("/x", {}), { params: Promise.resolve({ tenantId: ID }) }) },
  { name: "retired media upload link", allowed: SITE_EDIT, run: async () => (await import("@/app/api/v1/hq/media/upload-url/route")).POST(req("/x", {})) },
  { name: "website photo upload", allowed: SITE_EDIT, run: async () => (await import("@/app/api/v1/hq/schools/[tenantId]/site-media/route")).POST(req("/x", {}), { params: Promise.resolve({ tenantId: ID }) }) },
  { name: "create school group", allowed: GROUPS, run: async () => (await import("@/app/api/v1/hq/trusts/route")).POST(req("/x", {})) },
  { name: "add group owner", allowed: GROUPS, run: async () => (await import("@/app/api/v1/hq/trusts/[trustId]/owners/route")).POST(req("/x", { user_id: ID }), { params: Promise.resolve({ trustId: ID }) }) },
];
const ROLES = ["owner", "super_admin", "platform_admin", "technical", "security", "support", "billing", "auditor", "not_a_role"];

beforeEach(() => { state.user = ID; state.admin = true; state.row = null; state.calls = []; });

/** 404 is the gate. An allowed caller gets past it (and may then fail on the deliberately thin body or fake data). */
const reached = async (run: () => Promise<Response>) => (await run()).status !== 404;

describe.each(routes)("HQ route: $name", ({ run, allowed }) => {
  it.each(ROLES)("role %s", async (role) => {
    state.row = { role };
    expect(await reached(run)).toBe(allowed.includes(role));
    if (!allowed.includes(role)) expect(state.calls).toEqual([]);
  });

  it("signed out, or signed in but not HQ staff: not found, nothing runs", async () => {
    state.user = null;
    expect(await reached(run)).toBe(false);
    state.user = ID; state.admin = false; state.row = { role: "owner" };
    expect(await reached(run)).toBe(false);
    expect(state.calls).toEqual([]);
  });

  it("before migration 061 (no role column) keeps the legacy defaults", async () => {
    state.row = { is_super: false };
    expect(await reached(run)).toBe(allowed.includes("platform_admin"));
    state.row = { is_super: true };
    expect(await reached(run)).toBe(true);
  });
});
