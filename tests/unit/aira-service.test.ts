import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";
import { PLAN_IDS, PLANS, SELLABLE_ADDONS, SERVICE_ADDONS, EXTRAS, pluginsFor } from "@/lib/plans/catalog";
import { PLUGIN_KEYS } from "@/lib/plugins/keys";

/**
 * Aira is a separately billed service (migration 048): only the super admin switches it on for a school, no plan
 * contains it, and every place that shows or answers through Aira checks the aira_assistant add-on.
 */
const read = (p: string) => readFileSync(join(process.cwd(), p), "utf8");
const walk = (d: string): string[] => readdirSync(d).flatMap((f) => { const p = join(d, f); return statSync(p).isDirectory() ? walk(p) : [p]; });

describe("Aira as a separately billed service", () => {
  it("is a registered add-on, never in a plan, never toggled as an ordinary add-on", () => {
    expect(PLUGIN_KEYS).toContain("aira_assistant");
    expect(SERVICE_ADDONS).toEqual(["aira_assistant"]);
    expect(SELLABLE_ADDONS).not.toContain("aira_assistant");
    for (const id of PLAN_IDS) {
      expect(PLANS[id].plugins, id).not.toContain("aira_assistant");
      expect(pluginsFor(id, "CBSE"), id).not.toContain("aira_assistant");
    }
  });

  it("the database lets only the super admin grant it, and plans leave it alone", () => {
    const sql = read("supabase/migrations/20261211000048_aira_paid_service.sql");
    expect(sql).toMatch(/p_plugin = 'aira_assistant' and not public\.is_super_admin\(p_actor\)/);
    expect(sql).toMatch(/'aira_assistant' = any \(p_plugins\)/);
    expect(sql).toMatch(/plugin_key not in \('website_core', 'aira_assistant'\)/);
    expect(sql).toMatch(/revoke all on function public\.is_super_admin\(uuid\) from public, anon, authenticated/);
  });

  it("HQ checks the super admin before switching a service", () => {
    expect(read("app/hq/actions.ts")).toMatch(/SERVICE_ADDONS as readonly string\[\]\)\.includes\(p\.data\.plugin\) && !\(await isSuperAdminUser\(admin\.id\)\)/);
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

  it("is offered on the pricing page as a separately priced service", () => {
    expect(EXTRAS.some((x) => x.id === "aira" && /assistant/i.test(x.name))).toBe(true);
    expect(PLANS.growth.highlights.join(" ")).not.toMatch(/assistant/i);
  });
});
