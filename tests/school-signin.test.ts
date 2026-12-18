import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it, vi } from "vitest";

/** The school's own sign-in (/s/<slug>/login): only members of that school get in, and the page never names the platform. */

const st = vi.hoisted(() => ({
  user: null as null | { id: string; email: string },
  password: "Right-Pass-123",
  memberships: [] as { user_id: string; tenant_id: string; role: string; status: string }[],
  cookies: new Map<string, { value: string; opts: Record<string, unknown> }>(),
  signedOut: 0,
  updated: null as string | null,
  verified: [] as string[],
}));

class Redirect extends Error { constructor(public url: string) { super(`NEXT_REDIRECT:${url}`); } }
vi.mock("next/navigation", () => ({ redirect: (u: string) => { throw new Redirect(u); }, notFound: () => { throw new Error("notFound"); } }));
vi.mock("next/headers", () => ({
  headers: async () => new Headers({ host: "dronaiq.in" }),
  cookies: async () => ({ set: (k: string, v: string, opts: Record<string, unknown>) => st.cookies.set(k, { value: v, opts }), get: (k: string) => st.cookies.get(k) }),
}));
vi.mock("@/lib/supabase/server", () => ({
  createSupabaseServerClient: async () => ({
    auth: {
      signInWithPassword: async ({ email, password }: { email: string; password: string }) =>
        email.endsWith("@example.com") && password === st.password ? (st.user = { id: "u-1", email }, { data: { user: st.user }, error: null }) : { data: { user: null }, error: { message: "Invalid login credentials" } },
      signOut: async () => { st.signedOut++; st.user = null; return { error: null }; },
      getUser: async () => ({ data: { user: st.user } }),
      updateUser: async ({ password }: { password: string }) => { st.updated = password; return { error: null }; },
      resetPasswordForEmail: async () => ({ error: null }),
      verifyOtp: async ({ token }: { token: string }) => { st.verified.push(token); return token === "123456" || token === "12345678" ? { error: null } : { error: { message: "bad" } }; },
    },
  }),
}));
vi.mock("@/lib/supabase/admin", () => ({
  createAdminClient: () => ({
    from: () => ({
      select: () => {
        const f: Record<string, string> = {};
        const q = { eq: (c: string, v: string) => { f[c] = v; return Object.keys(f).length === 3 ? Promise.resolve({ data: st.memberships.filter((m) => m.user_id === f.user_id && m.tenant_id === f.tenant_id && m.status === f.status) }) : q; } };
        return q;
      },
    }),
  }),
}));
vi.mock("@/lib/tenant/store", () => ({
  supabaseTenantStore: {
    findTenantBySlug: async (slug: string) => ({
      "green-valley": { id: "t-green", slug: "green-valley", status: "active" },
      "blue-hill": { id: "t-blue", slug: "blue-hill", status: "active" },
      "shut-down": { id: "t-shut", slug: "shut-down", status: "suspended" },
    } as Record<string, unknown>)[slug] ?? null,
  },
}));

const { schoolLoginAction, schoolResetAction, schoolForgotAction, schoolVerifyResetAction } = await import("@/app/sites/[tenantSlug]/login/actions");
const form = (o: Record<string, string>) => { const f = new FormData(); for (const [k, v] of Object.entries(o)) f.set(k, v); return f; };
const redirected = async (p: Promise<unknown>) => { try { await p; return null; } catch (e) { if (e instanceof Redirect) return e.url; throw e; } };
let n = 0;
/** A new address each call: the sign-in limit is 5 tries per email per 10 minutes. */
const fresh = () => `user${++n}@example.com`;

beforeEach(() => {
  st.user = null; st.cookies.clear(); st.signedOut = 0; st.updated = null;
  st.memberships = [{ user_id: "u-1", tenant_id: "t-green", role: "teacher", status: "active" }];
});

describe("school sign-in", () => {
  it("lets a member in, remembers the school and opens the staff workspace", async () => {
    const to = await redirected(schoolLoginAction({}, form({ school: "green-valley", email: fresh(), password: st.password })));
    expect(to).toBe("/dashboard");
    expect(st.cookies.get("dq_admin_tenant")?.value).toBe("t-green");
    expect(st.cookies.get("dq_admin_tenant")?.opts).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/" });
  });

  it("turns away someone from another school with the same answer as a wrong password, and signs them out", async () => {
    const r = await schoolLoginAction({}, form({ school: "blue-hill", email: fresh(), password: st.password }));
    expect(r).toEqual({ ok: false, message: "Incorrect email or password." });
    expect(st.signedOut).toBe(1);
    expect(st.cookies.has("dq_admin_tenant")).toBe(false);
  });

  it("ignores inactive memberships", async () => {
    st.memberships = [{ user_id: "u-1", tenant_id: "t-green", role: "teacher", status: "suspended" }];
    const r = await schoolLoginAction({}, form({ school: "green-valley", email: fresh(), password: st.password }));
    expect(r.message).toBe("Incorrect email or password.");
  });

  it("gives the same answer for a wrong password, an unknown or suspended school and a bad slug", async () => {
    const wrong = await schoolLoginAction({}, form({ school: "green-valley", email: fresh(), password: "nope" }));
    const unknown = await schoolLoginAction({}, form({ school: "no-such-school", email: fresh(), password: st.password }));
    const shut = await schoolLoginAction({}, form({ school: "shut-down", email: "x@example.com", password: st.password }));
    const bad = await schoolLoginAction({}, form({ school: "../hq", email: "y@example.com", password: st.password }));
    for (const r of [wrong, unknown, shut, bad]) expect(r.message).toBe("Incorrect email or password.");
  });

  it("sends a parent to the parent portal, never the staff console, even when next asks for it", async () => {
    st.memberships = [{ user_id: "u-1", tenant_id: "t-green", role: "parent", status: "active" }];
    const to = await redirected(schoolLoginAction({}, form({ school: "green-valley", email: fresh(), password: st.password, next: "/dashboard/fees" })));
    expect(to).toBe("/portal/parent");
  });

  it("drops an unsafe next", async () => {
    const to = await redirected(schoolLoginAction({}, form({ school: "green-valley", email: fresh(), password: st.password, next: "https://evil.example/" })));
    expect(to).toBe("/dashboard");
  });
});

describe("school password reset", () => {
  it("answers the same whether or not the email has an account", async () => {
    const r = await schoolForgotAction({}, form({ school: "green-valley", email: "nobody@example.com" }));
    expect(r).toMatchObject({ ok: true, step: "code" });
  });

  it("checks the code and stays inside the school", async () => {
    expect(await redirected(schoolVerifyResetAction({}, form({ school: "green-valley", email: "a@example.com", code: "123456" })))).toBe("/s/green-valley/reset-password");
    const bad = await schoolVerifyResetAction({}, form({ school: "green-valley", email: "a@example.com", code: "000000" }));
    expect(bad.message).toMatch(/wrong or has expired/);
  });

  it("takes the 8-digit code the email carries as well as a 6-digit one, and refuses other lengths before asking the server", async () => {
    st.verified = [];
    expect(await redirected(schoolVerifyResetAction({}, form({ school: "green-valley", email: "a@example.com", code: "12345678" })))).toBe("/s/green-valley/reset-password");
    expect(await redirected(schoolVerifyResetAction({}, form({ school: "green-valley", email: "a@example.com", code: "123456" })))).toBe("/s/green-valley/reset-password");
    for (const code of ["12345", "123456789", "1234abcd"]) {
      const r = await schoolVerifyResetAction({}, form({ school: "green-valley", email: "a@example.com", code }));
      expect(r.ok).toBe(false);
    }
    expect(st.verified).toEqual(["12345678", "123456"]);
  });

  it("refuses a weak password and mismatched copies", async () => {
    st.user = { id: "u-1", email: "staff@example.com" };
    expect((await schoolResetAction({}, form({ school: "green-valley", password: "short", confirm: "short" }))).ok).toBe(false);
    expect((await schoolResetAction({}, form({ school: "green-valley", password: "Strong-Pass-42!", confirm: "Strong-Pass-43!" }))).message).toMatch(/do not match/);
    expect(st.updated).toBeNull();
  });

  it("saves a strong password and opens the school", async () => {
    st.user = { id: "u-1", email: "staff@example.com" };
    expect(await redirected(schoolResetAction({}, form({ school: "green-valley", password: "Strong-Pass-42!", confirm: "Strong-Pass-42!" })))).toBe("/dashboard");
    expect(st.updated).toBe("Strong-Pass-42!");
    expect(st.cookies.get("dq_admin_tenant")?.value).toBe("t-green");
  });

  it("after a reset, a non-member is signed out and sent back to the school's sign-in", async () => {
    st.user = { id: "u-1", email: "staff@example.com" };
    expect(await redirected(schoolResetAction({}, form({ school: "blue-hill", password: "Strong-Pass-42!", confirm: "Strong-Pass-42!" })))).toBe("/s/blue-hill/login?reset=1");
    expect(st.signedOut).toBe(1);
  });
});

describe("school sign-in pages carry the school's brand only", () => {
  const files = ["components/auth/SchoolAuth.tsx", "components/auth/SchoolAuthShell.tsx", "app/sites/[tenantSlug]/login/page.tsx", "app/sites/[tenantSlug]/forgot-password/page.tsx", "app/sites/[tenantSlug]/reset-password/page.tsx"];
  it.each(files)("%s names no platform and offers no Google or email-code sign-in", (f) => {
    const src = readFileSync(f, "utf8");
    expect(src).not.toMatch(/dronaiq/i);
    expect(src).not.toMatch(/google|signInWithOtp|requestLoginOtp/i);
    expect(src).not.toContain("style={{");
  });

  it("school website links go to the school's own sign-in page", async () => {
    const { schoolLoginHref } = await import("@/components/site/types");
    expect(schoolLoginHref({ tenantSlug: "green-valley" }, "https://dronaiq.in")).toBe("https://dronaiq.in/s/green-valley/login");
    expect(schoolLoginHref({}, "https://dronaiq.in")).toBe("https://dronaiq.in/login");
  });

  it("initials skip small words", async () => {
    const { schoolInitials } = await import("@/components/auth/SchoolAuthShell");
    expect(schoolInitials("St. Mary's Convent School")).toBe("SM");
    expect(schoolInitials("The School of Arts")).toBe("A");
    expect(schoolInitials("Kendriya Vidyalaya No. 2")).toBe("KN");
  });
});

describe("school pages carry the school's own name and logo", () => {
  it("browser tab titles drop the platform suffix for every page under the school's site", () => {
    expect(readFileSync("app/sites/[tenantSlug]/layout.tsx", "utf8")).toContain('template: "%s"');
  });
  it("the logo can only come from the school's own public folder", () => {
    const sql = readFileSync("supabase/migrations/20261217000058_school_logo.sql", "utf8");
    expect(sql).toContain("private.can_edit_school_site(p_tenant_id, p_actor)");
    expect(sql).toContain("starts_with(p_key, 'tenants/' || p_tenant_id::text || '/public/')");
    const action = readFileSync("app/admin/(console)/website/content/actions.ts", "utf8");
    expect(action).toContain('rpc("school_set_logo", { p_actor: ctx.userId, p_tenant_id: ctx.tenantId');
  });
});
