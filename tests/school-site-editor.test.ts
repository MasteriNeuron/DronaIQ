import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { cleanSectionChoices, resolveSections } from "@/lib/site/sections/catalog";
import { can, navFor } from "@/lib/admin/roles";

/** The school edits its own website (migration 057): who may, which school, and the text size choice. */
const actions = readFileSync("app/admin/(console)/website/content/actions.ts", "utf8");
const sql = readFileSync("supabase/migrations/20261217000057_school_site_content.sql", "utf8");
const upload = readFileSync("app/api/admin/site-media/route.ts", "utf8");

describe("who may edit", () => {
  it("principal and office staff; not teachers, accountants or trustees", () => {
    expect(can("principal", "website.manage")).toBe(true);
    expect(can("admin_staff", "website.manage")).toBe(true);
    for (const r of ["teacher", "accountant", "trustee"] as const) expect(can(r, "website.manage")).toBe(false);
    expect(navFor("principal").map((n) => n.label)).toContain("Website content");
    expect(navFor("teacher").map((n) => n.label)).not.toContain("Website content");
  });
  it("the database checks the role again on every save", () => {
    expect(sql).toContain("m.status = 'active'");
    expect(sql).toContain("m.role::text in ('principal', 'admin_staff', 'super_admin')");
    expect(sql.match(/if not private\.can_edit_school_site\(p_tenant_id, p_actor\)/g)?.length).toBe(4);
    expect(sql).not.toContain("is_platform_admin");
  });
});

describe("only the signed-in school", () => {
  it("actions take the school from the session, never from the form", () => {
    expect(actions).not.toMatch(/f\.get\("tenantId"\)/);
    expect(actions.match(/p_tenant_id: ctx\.tenantId/g)?.length).toBe(6); // sections, 3 photo calls, fonts, logo
    expect(actions).toContain('runAdminAction("website.manage"');
  });
  it("uploads are registered as PRIVATE assets of the school, and keys must resolve to one of its registered assets", () => {
    expect(upload).toContain("tenantId: ctx.tenantId");
    expect(upload).not.toMatch(/body\.data\.tenantId/);
    expect(actions).toContain("resolveAssetByKey(ctx.tenantId");
    expect(actions).not.toContain("/public/`)");
  });
});

describe("text size", () => {
  it("is read, kept and cleaned like the other design keys", () => {
    expect(resolveSections({ fsz: "xl" }).fsz).toBe("xl");
    expect(resolveSections({ fsz: "m" }).fsz).toBeUndefined();
    expect(resolveSections({ fsz: "huge" }).fsz).toBeUndefined();
    expect(cleanSectionChoices({ fsz: "l" }).fsz).toBe("l");
    expect(sql).toContain("'fsz']");
  });
  it("scales the website from the root", () => {
    const css = readFileSync("public/site-layouts/base.css", "utf8");
    for (const v of ["s", "l", "xl"]) expect(css).toContain(`html:has(.site-root[data-fsz="${v}"])`);
  });
});
