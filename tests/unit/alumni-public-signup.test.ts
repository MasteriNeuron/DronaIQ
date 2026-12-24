import { describe, expect, it, vi, beforeEach } from "vitest";

const submit = vi.fn(async () => ({ status: "pending", completeness: 40 }));
const findTenantBySlug = vi.fn(async (slug: string) => (slug === "green-valley" ? { id: "t1", status: "active", themeId: "x" } : null));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/supabase/admin", () => ({ createAdminClient: () => ({}) }));
vi.mock("@/lib/entitlements", () => ({ requirePlugin: vi.fn(async () => undefined) }));
vi.mock("@/lib/entitlements/guard", () => ({ entitlementErrorResponse: () => null }));
vi.mock("@/lib/tenant", () => ({ tenantResolver: { resolve: vi.fn(async () => null) } }));
vi.mock("@/lib/tenant/store", () => ({ supabaseTenantStore: { findTenantBySlug } }));

const post = (url: string) => new Request(url, { method: "POST", headers: { "content-type": "application/json", origin: "https://dronaiq.in", host: "dronaiq.in" }, body: JSON.stringify({}) });

describe("public alumni sign-up on a path-mounted school site", () => {
  beforeEach(() => { submit.mockClear(); });

  it("takes the school from ?school= when the platform host names none", async () => {
    vi.doMock("@/lib/modules/alumni/service", () => ({ createAlumniService: () => ({ submit }) }));
    const { POST } = await import("@/app/api/alumni/join/route");
    expect((await POST(post("https://dronaiq.in/api/alumni/join?school=green-valley"))).status).toBe(201);
    expect(submit).toHaveBeenCalledWith("t1", {});
    expect((await POST(post("https://dronaiq.in/api/alumni/join?school=no-such"))).status).toBe(404);
    expect((await POST(post("https://dronaiq.in/api/alumni/join"))).status).toBe(404);
    vi.doUnmock("@/lib/modules/alumni/service");
  });

  it("rejects made-up names and throwaway or example email addresses", async () => {
    vi.resetModules();
    const { createAlumniService } = await import("@/lib/modules/alumni/service");
    const svc = createAlumniService({} as never);
    for (const bad of [{ full_name: "asdf" }, { full_name: "Rama Devi", email: "someone@example.com" }]) {
      await expect(svc.submit("t1", { passing_year: 2001, directory_consent: false, ...bad })).rejects.toMatchObject({ name: "ZodError" });
    }
  });
});
