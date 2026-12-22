import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { AIRA_PRICING, PLANS, SELLABLE_ADDONS, EXTRAS, pluginsFor } from "@/lib/plans/catalog";
import { PLUGIN_KEYS } from "@/lib/plugins/keys";

/**
 * Aira (migrations 048 and 050): included in Scholar Pro and Enterprise, an add-on for the other plans (website only, or
 * website and portals), switched on by any platform admin once bought; every place that shows or answers through Aira
 * checks the aira_assistant add-on.
 */
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });

describe("Aira in the plans and as an add-on", () => {
  it("comes with Scholar Pro and Enterprise only, and is sold as an add-on", () => {
    expect(PLUGIN_KEYS).toContain("aira_assistant");
    expect(SELLABLE_ADDONS).toContain("aira_assistant");
    for (const id of ["website", "foundation", "growth"] as const) expect(PLANS[id].plugins, id).not.toContain("aira_assistant");
    for (const id of ["scholar_pro", "enterprise"] as const) expect(pluginsFor(id, "CBSE"), id).toContain("aira_assistant");
  });

  it("the database lets any platform admin grant it, and a plan change never removes a bought add-on", () => {
    const sql = read("supabase/migrations/20261211000050_aira_in_plans.sql");
    expect(sql).not.toMatch(/is_super_admin/);
    expect(sql).toMatch(/plugin_key <> 'aira_assistant' or config ->> 'granted_by' = 'plan'/);
    expect(sql).toMatch(/revoke all on function public\.hq_set_aira\(uuid, uuid, text\) from public, anon, authenticated/);
  });

  it("keeps the website-only add-on off the portals", () => {
    expect(read("app/portal/layout.tsx")).toMatch(/aira\.config\?\.scope === "website"/);
    expect(read("app/hq/actions.ts")).not.toMatch(/isSuperAdminUser/);
  });

  it("every Aira mount and route checks aira_assistant, never parent_ai", () => {
    for (const f of ["components/site/SiteFrame.tsx", "components/site/preschool/PreschoolSite.tsx", "app/sites/[tenantSlug]/aurora/page.tsx", "lib/aira/http.ts", "app/portal/layout.tsx", "app/portal/principal/aira/page.tsx"]) {
      const src = read(f);
      expect(src, f).toMatch(/aira_assistant/);
      expect(src, f).not.toMatch(/parent_ai/);
    }
    for (const f of walk(join(process.cwd(), "app/api/v1/aira")).filter((p) => p.endsWith("route.ts"))) {
      const src = readFileSync(f, "utf8");
      if (/tenantRoute/.test(src)) expect(src, f).toMatch(/aira_assistant/);
      expect(src, f).not.toMatch(/core\.chatbot/);
    }
  });

  it("shows its prices on the pricing page", () => {
    const x = EXTRAS.find((e) => e.id === "aira")!;
    expect(x.price).toContain("9,999");
    expect(x.note).toContain("24,999");
    expect(x.note).toContain("39,999");
    expect(AIRA_PRICING.website).toBeLessThan(AIRA_PRICING.complete);
    expect(PLANS.scholar_pro.highlights.join(" ")).toMatch(/Aira/);
  });
});
