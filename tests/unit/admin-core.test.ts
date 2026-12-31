import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { authorizeAction, loginUrl, resolveAdminAccess, type AccessDeps, type AdminContext } from "@/lib/admin/access";
import { can, CAPABILITIES, navFor, NAV, type AdminRole } from "@/lib/admin/roles";
import { createActionRunner, describeError } from "@/lib/admin/runner";
import { UserError } from "@/lib/admin/errors";
import { RpcError } from "@/lib/db/rpc";
import { EntitlementError } from "@/lib/entitlements/guard";
import { formatRupees, parseRupeesToPaise, waDigits } from "@/lib/admin/format";
import { followUpLink } from "@/lib/admin/whatsappLink";
import { sameOrigin } from "@/modules/admin/credentialRoute";
import type { PluginKey } from "@/lib/plugins/keys";

const T1 = "00000000-0000-4000-8000-0000000000a1", T2 = "00000000-0000-4000-8000-0000000000b1";
const deps = (o: Partial<AccessDeps> & { user?: boolean; memberships?: { tenantId: string; role: string; status: string }[]; tenantStatus?: string; plugins?: PluginKey[] } = {}): AccessDeps => ({
  getUser: async () => (o.user === false ? null : { id: "u1", email: "p@school.in" }),
  listMemberships: async () => o.memberships ?? [{ tenantId: T1, role: "principal", status: "active" }],
  getTenant: async (id) => ({ id, name: "Drona Public School", slug: "demo-cbse", status: o.tenantStatus ?? "active" }),
  activePlugins: async () => o.plugins ?? ["fee_recovery"],
  preferredTenantId: o.preferredTenantId ?? null,
  ...("getUser" in o ? { getUser: o.getUser } : {}),
});
const ctxFor = (role: AdminRole, plugins: PluginKey[] = ["fee_recovery"]): AdminContext => ({ userId: "u1", email: null, tenantId: T1, tenantName: "S", tenantSlug: "s", role, active: new Set(plugins) });

describe("admin access decision", () => {
  it("redirects an unauthenticated request to /admin/login and keeps a safe return path", async () => {
    expect(await resolveAdminAccess(deps({ user: false }), "/admin")).toEqual({ kind: "redirect", to: "/admin/login" });
    expect(await resolveAdminAccess(deps({ user: false }), "/admin/fees?filter=overdue")).toEqual({ kind: "redirect", to: "/admin/login?next=%2Fadmin%2Ffees%3Ffilter%3Doverdue" });
  });
  it("never reflects an unsafe return path (open-redirect attempts)", () => {
    for (const bad of ["//evil.example", "https://evil.example/admin", "/\\evil.example", "/admin/%2e%2e//evil", "javascript:alert(1)", "/dashboard", "/api/admin/credentials", "/admin/../billing", "/admin\r\nSet-Cookie:x=1"]) {
      expect(loginUrl(bad), bad).not.toContain("next=");
    }
    expect(loginUrl("/admin/compliance?tab=dpdp")).toContain("next=");
  });
  it("accepts the four admin roles and rejects parents, platform staff, invited and suspended memberships", async () => {
    for (const role of ["trustee", "principal", "admin_staff", "teacher"]) {
      const r = await resolveAdminAccess(deps({ memberships: [{ tenantId: T1, role, status: "active" }] }), "/admin");
      expect(r.kind, role).toBe("ok");
    }
    // families and a super_admin membership are sent to their own portal instead of a dead end
    expect(await resolveAdminAccess(deps({ memberships: [{ tenantId: T1, role: "parent", status: "active" }] }), "/admin")).toEqual({ kind: "redirect", to: "/portal/parent" });
    expect(await resolveAdminAccess(deps({ memberships: [{ tenantId: T1, role: "student", status: "active" }] }), "/admin")).toEqual({ kind: "redirect", to: "/portal/student" });
    expect(await resolveAdminAccess(deps({ memberships: [{ tenantId: T1, role: "super_admin", status: "active" }] }), "/admin")).toEqual({ kind: "redirect", to: "/portal/principal" });
    expect((await resolveAdminAccess(deps({ memberships: [{ tenantId: T1, role: "accountant", status: "active" }] }), "/admin")).kind).toBe("ok");
    for (const m of [{ role: "parent", status: "invited" }, { role: "principal", status: "invited" }, { role: "principal", status: "suspended" }]) {
      expect(await resolveAdminAccess(deps({ memberships: [{ tenantId: T1, ...m }] }), "/admin"), JSON.stringify(m)).toEqual({ kind: "redirect", to: "/admin/login?error=no_access" });
    }
  });
  it("refuses a suspended school and a tenant that no longer exists", async () => {
    expect(await resolveAdminAccess(deps({ tenantStatus: "suspended" }), "/admin")).toEqual({ kind: "redirect", to: "/admin/login?error=no_access" });
    expect(await resolveAdminAccess({ ...deps(), getTenant: async () => null }, "/admin")).toEqual({ kind: "redirect", to: "/admin/login?error=no_access" });
  });
  it("only honours a preferred school the user actually belongs to", async () => {
    const memberships = [{ tenantId: T1, role: "principal", status: "active" }, { tenantId: T2, role: "trustee", status: "active" }];
    const pick = async (preferred: string | null) => { const r = await resolveAdminAccess(deps({ memberships, preferredTenantId: preferred }), "/admin"); return r.kind === "ok" ? r.ctx.tenantId : null; };
    expect(await pick(T2)).toBe(T2);
    expect(await pick("00000000-0000-4000-8000-0000000000ff")).toBe(T1); // a tampered cookie falls back, never grants another school
    expect(await pick(null)).toBe(T1);
  });
  it("exposes the role and only the plugins that are active right now", async () => {
    const r = await resolveAdminAccess(deps({ plugins: ["fee_recovery", "admission_crm"] }), "/admin");
    expect(r.kind === "ok" && r.ctx.role).toBe("principal");
    expect(r.kind === "ok" && [...r.ctx.active].sort()).toEqual(["admission_crm", "fee_recovery"]);
  });
});

describe("role capabilities", () => {
  const matrix: Record<AdminRole, { allowed: string[]; denied: string[] }> = {
    principal: { allowed: [...CAPABILITIES], denied: [] },
    accountant: { allowed: ["fees.view", "fees.write", "integrations.view", "attendance.view"], denied: ["crm.view", "cbse.view", "dpdp.view", "dpdp.breach", "integrations.manage", "transport.manage"] },
    trustee: { allowed: ["pulse.view", "fees.view", "crm.view", "cbse.view", "dpdp.view", "integrations.view", "attendance.view"], denied: ["fees.write", "crm.write", "cbse.write", "dpdp.write", "dpdp.breach", "integrations.manage", "transport.manage"] },
    admin_staff: { allowed: ["fees.write", "crm.write", "cbse.write", "dpdp.write", "transport.manage", "integrations.view"], denied: ["dpdp.breach", "integrations.manage"] },
    teacher: { allowed: ["attendance.view"], denied: ["pulse.view", "fees.view", "fees.write", "crm.view", "cbse.view", "dpdp.view", "integrations.view", "integrations.manage"] },
  };
  for (const [role, m] of Object.entries(matrix) as [AdminRole, (typeof matrix)[AdminRole]][]) {
    it(`${role}`, () => {
      for (const c of m.allowed) expect(can(role, c as never), c).toBe(true);
      for (const c of m.denied) expect(can(role, c as never), c).toBe(false);
    });
  }
  it("a teacher's navigation is the Command Centre only; everyone else sees every module", () => {
    expect(navFor("teacher").map((n) => n.href)).toEqual(["/admin"]);
    expect(navFor("principal").map((n) => n.href)).toEqual(NAV.map((n) => n.href));
    // admin staff run every module except handing out roles, which stays with the principal
    expect(navFor("admin_staff").map((n) => n.href)).toEqual(NAV.map((n) => n.href).filter((h) => h !== "/admin/roles"));
    // trustees oversee: every module except changing the website, handing out roles and raising support tickets
    expect(navFor("trustee").map((n) => n.href)).toEqual(NAV.map((n) => n.href).filter((h) => !["/admin/website/design", "/admin/website/content", "/admin/roles", "/admin/support"].includes(h)));
  });
  it("authorizeAction checks the role first, then the entitlement", () => {
    expect(authorizeAction(ctxFor("trustee"), "fees.write", "fee_recovery")).toEqual({ ok: false, reason: "forbidden_role" });
    expect(authorizeAction(ctxFor("principal", []), "fees.write", "fee_recovery")).toEqual({ ok: false, reason: "plugin_locked" });
    expect(authorizeAction(ctxFor("admin_staff"), "fees.write", "fee_recovery")).toEqual({ ok: true });
    expect(authorizeAction(ctxFor("admin_staff", []), "dpdp.write")).toEqual({ ok: true }); // ungated by design: consent withdrawal
  });
});

describe("action runner", () => {
  const mk = (ctx: AdminContext | null, plugin: (t: string, p: PluginKey) => Promise<unknown> = async () => ({})) => createActionRunner({ getContext: async () => ctx, requirePlugin: plugin });
  it("refuses with a sign-in message when there is no session, and never runs the work", async () => {
    let ran = false;
    const r = await mk(null)("fees.write", "fee_recovery", async () => { ran = true; });
    expect(r).toEqual({ ok: false, error: "Please sign in again." }); expect(ran).toBe(false);
  });
  it("does not run the work for a role without the capability or a plugin the UI thinks is off", async () => {
    let ran = 0;
    expect((await mk(ctxFor("teacher"))("fees.write", "fee_recovery", async () => { ran++; })).ok).toBe(false);
    expect((await mk(ctxFor("principal", []))("fees.write", "fee_recovery", async () => { ran++; })).ok).toBe(false);
    expect(ran).toBe(0);
  });
  it("re-checks the plugin against the server even when the cached nav state says it is on", async () => {
    let ran = false;
    const r = await mk(ctxFor("principal"), async () => { throw new EntitlementError("plugin_expired", "fee_recovery"); })("fees.write", "fee_recovery", async () => { ran = true; });
    expect(r).toEqual({ ok: false, error: "This module is not enabled for your school." }); expect(ran).toBe(false);
  });
  it("hands the work only the verified tenant and user", async () => {
    const r = await mk(ctxFor("principal"))("fees.write", "fee_recovery", async (c) => ({ t: c.tenantId, u: c.userId }));
    expect(r).toEqual({ ok: true, data: { t: T1, u: "u1" } });
  });
  it("turns failures into safe messages and never leaks database text", () => {
    expect(describeError(new UserError("Enter a valid amount."))).toBe("Enter a valid amount.");
    expect(describeError(new RpcError("fee_apply_payment", "P0403", "plugin fee_recovery is not enabled for tenant 0000"))).toBe("This module is not enabled for your school.");
    expect(describeError(new RpcError("x", "23514", 'new row violates check constraint "transport_documents_governor" (tenant 123)'))).toBe("Some details are not valid. Please check and try again.");
    const unknown = describeError(new Error('connect ECONNREFUSED 10.0.0.5:5432 password=hunter2'));
    expect(unknown).toBe("Something went wrong. Please try again."); expect(unknown).not.toMatch(/ECONN|hunter2|10\.0/);
  });
});

describe("formatting and links", () => {
  it("formats paise in Indian grouping", () => {
    expect(formatRupees(0)).toBe("₹0"); expect(formatRupees(12500)).toBe("₹125"); expect(formatRupees(12550)).toBe("₹125.50");
    expect(formatRupees(123456700)).toBe("₹12,34,567"); expect(formatRupees("250000000")).toBe("₹25,00,000"); expect(formatRupees(-5000)).toBe("-₹50");
  });
  it("parses rupee input with integer math and rejects junk", () => {
    expect(parseRupeesToPaise("1,250.50")).toBe(125050); expect(parseRupeesToPaise("₹ 12500")).toBe(1250000); expect(parseRupeesToPaise("0.5")).toBe(50);
    for (const bad of ["", "0", "-5", "abc", "1e5", "12.345", "99999999999", "1.2.3", null, 5]) expect(parseRupeesToPaise(bad as never), String(bad)).toBeNull();
  });
  it("builds wa.me follow-up links only for valid Indian mobiles and URL-encodes the message", () => {
    expect(waDigits("98765 43210")).toBe("919876543210"); expect(waDigits("+91 98765-43210")).toBe("919876543210"); expect(waDigits("12345")).toBeNull(); expect(waDigits("0141 400 0000")).toBeNull();
    const link = followUpLink({ phone: "9876543210", parent: "Rohit & Sons", child: "Aarav", cls: "5", school: "Drona Public School", stage: "new_enquiry" })!;
    expect(link.startsWith("https://wa.me/919876543210?text=")).toBe(true);
    expect(link).not.toContain("&Sons"); expect(decodeURIComponent(link.split("text=")[1]!)).toContain("Rohit & Sons");
    expect(followUpLink({ phone: "123", parent: "x", child: "y", cls: "1", school: "s", stage: "new_enquiry" })).toBeNull();
    expect(followUpLink({ phone: "9876543210", parent: "x", child: "y", cls: "1", school: "s", stage: "lost" })).toBeNull();
  });
  it("credential endpoint accepts same-origin requests only", () => {
    const h = (o: Record<string, string>) => ({ get: (k: string) => o[k.toLowerCase()] ?? null });
    expect(sameOrigin(h({ origin: "https://app.dronaiq.in", host: "app.dronaiq.in" }))).toBe(true);
    expect(sameOrigin(h({ origin: "https://evil.example", host: "app.dronaiq.in" }))).toBe(false);
    expect(sameOrigin(h({ host: "app.dronaiq.in" }))).toBe(false);
    expect(sameOrigin(h({ origin: "null", host: "app.dronaiq.in" }))).toBe(false);
  });
});

describe("source-level guarantees", () => {
  const walk = (dir: string): string[] => readdirSync(dir).flatMap((n) => { const p = join(dir, n); return statSync(p).isDirectory() ? walk(p) : [p]; });
  const files = [...walk("app/admin"), ...walk("lib/admin"), ...walk("modules/admin"), ...walk("components/admin"), ...walk("app/api/admin")].map((f) => f.replace(/\\/g, "/")).filter((f) => /\.(ts|tsx)$/.test(f));
  const src = (f: string) => readFileSync(f, "utf8");

  it("never trusts getSession(): decisions use the server-validated getUser()", () => {
    for (const f of files) expect(src(f).replace(/\/\/[^\n]*|\/\*[\s\S]*?\*\//g, ""), f).not.toMatch(/getSession\s*\(/);
    expect(src("lib/admin/server.ts")).toMatch(/auth\.getUser\(\)/);
  });
  it("every console page enforces its own access check with its own path", () => {
    const pages = files.filter((f) => /app\/admin\/\(console\)\/.*page\.tsx$/.test(f));
    expect(pages.length).toBeGreaterThanOrEqual(25);
    for (const p of pages) {
      // a page under a dynamic segment (support/[id]) checks access with its section's path
      const route = ("/admin" + p.replace(/^app\/admin\/\(console\)/, "").replace(/\/?page\.tsx$/, "")).replace(/\/\[[^\]]+\]$/, "");
      const own = src(p);
      // the page itself calls requireAdmin("<its path>") (or the student module's wrapper, or a template path for a dynamic page),
      // or its section layout does for the section root: the section layout wraps every page below it, so a page without a call is still gated.
      const ownCheck = own.includes(`requireAdmin("${route}"`) || own.includes(`requireStudentModule("${route}"`) || own.includes(`requireAdmin(\`${route}/`);
      let layoutCheck = false;
      const parts = p.replace(/^app\/admin\/\(console\)\//, "").split("/").slice(0, -1);
      for (let i = parts.length; i >= 1 && !layoutCheck; i--) {
        const dir = parts.slice(0, i).join("/");
        const lay = `app/admin/(console)/${dir}/layout.tsx`;
        if (files.includes(lay) && src(lay).includes(`requireAdmin("/admin/${dir}"`)) layoutCheck = true;
      }
      expect(ownCheck || layoutCheck, p).toBe(true);
    }
  });
  it("server actions and the credential/upload routes take the tenant from the session, never from the request", () => {
    const design = src("app/admin/(console)/website/design/actions.ts");
    expect(design).toMatch(/p_tenant_id: ctx\.tenantId/);
    expect(design).not.toMatch(/get\(["']tenant/i);
    const actions = src("app/admin/(console)/actions.ts");
    expect(actions).not.toMatch(/get\(["']tenant/i);
    expect(actions).not.toMatch(/tenantId:\s*(f|formData|body|req)/);
    expect(src("app/api/admin/upload-url/route.ts")).toMatch(/tenantId: ctx\.tenantId/);
    expect(src("modules/admin/credentialRoute.ts")).not.toMatch(/b\.tenant/);
  });
  it("consent revocation stays ungated by plugin (a parent's withdrawal is always honoured)", () => {
    expect(src("app/admin/(console)/actions.ts")).toMatch(/revokeConsentAction[^\n]*exec\("dpdp\.write", undefined,/);
  });
  it("secrets are never rendered: no component reads a token/ciphertext field, the token input is write-only", () => {
    const ui = files.filter((f) => f.endsWith(".tsx") && !f.includes("BridgeManager")).map(src).join("\n");
    expect(ui).not.toMatch(/access_token|ciphertext|defaultValue=\{[^}]*token/i);
    expect(files.filter((f) => f.startsWith("app/admin/(console)/integrations/") && f.endsWith(".tsx")).map(src).join("\n")).toMatch(/type="password"\s+autoComplete="new-password"/);
    expect(src("supabase/migrations/20261128000019_phase6_admin_read_model.sql").replace(/--[^\n]*/g, "")).not.toMatch(/access_token_ciphertext/);
  });
  it("login redirects only to /admin paths and never reveals which accounts exist", () => {
    const login = src("app/admin/login/actions.ts");
    expect(login).toMatch(/startsWith\("\/admin\/"\)/);
    expect(login).toMatch(/Incorrect email or password/);
    expect(login).toMatch(/If that email is registered/);
  });
});
