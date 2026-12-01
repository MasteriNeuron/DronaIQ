import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { CORE_PLUGINS, createPluginRegistry, PluginDisabledError } from "@/lib/plugins/registry";
import { PLUGIN_KEYS } from "@/lib/plugins/keys";
import { OFFER_ENDS, PLAN_IDS, PLANS, SELLABLE_ADDONS, offerActive, offerPercent, planForStudents, pluginsFor } from "@/lib/plans/catalog";

const read = (f: string) => readFileSync(join(process.cwd(), f), "utf8");

describe("plan catalogue", () => {
  it("each plan contains the one before it, and every add-on a plan switches on is a real, sellable plugin", () => {
    for (let i = 1; i < PLAN_IDS.length; i++) {
      const prev = PLANS[PLAN_IDS[i - 1]!].plugins, cur = PLANS[PLAN_IDS[i]!].plugins;
      for (const k of prev) expect(cur, `${PLAN_IDS[i]} includes ${k}`).toContain(k);
    }
    for (const id of PLAN_IDS) for (const k of PLANS[id].plugins) {
      expect(PLUGIN_KEYS).toContain(k);
      if (k !== "website_core") expect(SELLABLE_ADDONS).toContain(k);
    }
  });

  it("prices: the launch offer is 10/20/30% off the standard price, and the website plan has no fake discount", () => {
    expect(offerPercent(PLANS.website)).toBe(0);
    expect(offerPercent(PLANS.foundation)).toBe(10);
    expect(offerPercent(PLANS.growth)).toBe(20);
    expect(offerPercent(PLANS.scholar_pro)).toBe(30);
    expect([PLANS.foundation.offerYearly, PLANS.growth.offerYearly, PLANS.scholar_pro.offerYearly]).toEqual([35_999, 77_999, 1_56_099]);
    expect(PLANS.enterprise.offerYearly).toBeNull();
    expect(offerActive(new Date(`${OFFER_ENDS}T18:00:00Z`))).toBe(true); // 23:30 IST on the last day
    expect(offerActive(new Date(`${OFFER_ENDS}T18:31:00Z`))).toBe(false); // 00:01 IST the next day
  });

  it("caps and board rules", () => {
    expect([planForStudents(350), planForStudents(400), planForStudents(401), planForStudents(2_200), planForStudents(2_201)]).toEqual(["foundation", "foundation", "growth", "scholar_pro", "enterprise"]);
    expect(pluginsFor("growth", "ICSE")).not.toContain("cbse_disclosure");
    expect(pluginsFor("growth", "CBSE")).toContain("cbse_disclosure");
  });
});

describe("what each plan unlocks", () => {
  const registryFor = (plan: (typeof PLAN_IDS)[number]) => {
    const on = new Set<string>(pluginsFor(plan, "CBSE"));
    return createPluginRegistry({ requireEntitlement: async (_t, k) => { if (!on.has(k)) throw new Error("plugin_not_entitled"); } });
  };
  const open = async (plan: (typeof PLAN_IDS)[number], key: string) => registryFor(plan).assertPluginEnabled("t", key).then(() => true, (e) => { expect(e).toBeInstanceOf(PluginDisabledError); return false; });

  it("website plan: sign-in, invitations and billing work, but no ERP module and no AI", async () => {
    for (const k of ["core.rbac", "core.billing", "website_core", "cbse_disclosure", "admission_crm"]) expect(await open("website", k), k).toBe(true);
    for (const k of ["core.sis", "core.attendance", "core.exams", "core.portals", "core.chatbot", "core.announcements", "core.accounting"]) expect(await open("website", k), k).toBe(false);
  });
  it("foundation: the whole ERP, but no intelligence layer", async () => {
    for (const k of ["core.sis", "core.attendance", "core.exams", "core.portals", "core.chatbot", "core.accounting", "fee_recovery"]) expect(await open("foundation", k), k).toBe(true);
    for (const k of ["core.ops_intelligence", "core.ai_orchestrator", "core.academic_intelligence", "core.financial_intelligence", "parent_ai", "principal_pulse"]) expect(await open("foundation", k), k).toBe(false);
  });
  it("growth adds early warnings, Parent AI and Pulse; scholar pro adds the rest", async () => {
    for (const k of ["core.ops_intelligence", "parent_ai", "principal_pulse"]) expect(await open("growth", k), k).toBe(true);
    for (const k of ["core.ai_orchestrator", "core.academic_intelligence", "core.financial_intelligence"]) expect(await open("growth", k), k).toBe(false);
    for (const c of CORE_PLUGINS) expect(await open("scholar_pro", c.key), c.key).toBe(true);
  });
  it("parents, students and the website assistant need Parent AI; staff chat comes with the ERP", () => {
    expect(read("app/api/v1/chatbot/ask/route.ts")).toMatch(/PARENT_AI_ROLES\.includes\(ctx\.role\)\) await assertPluginEnabled\(ctx\.tenantId, "parent_ai"\)/);
    expect(read("app/api/v1/chatbot/public/ask/route.ts")).toMatch(/assertPluginEnabled\(tenant\.id, "parent_ai"\)/);
  });
});

describe("plans on the public site", () => {
  it("the offer schema lists every priced plan, with the offer prices and their end date while the offer runs", async () => {
    const { platformOffer } = await import("@/lib/seo/schema");
    const during = platformOffer(new Date("2027-01-10T06:00:00Z")) as { lowPrice: number; highPrice: number; offers: { price: number; priceValidUntil?: string }[] };
    expect([during.lowPrice, during.highPrice]).toEqual([6_999, 1_56_099]);
    expect(during.offers.every((o) => o.priceValidUntil === OFFER_ENDS)).toBe(true);
    const after = platformOffer(new Date("2027-04-02T06:00:00Z")) as { highPrice: number; offers: { priceValidUntil?: string }[] };
    expect(after.highPrice).toBe(2_22_999);
    expect(after.offers.some((o) => o.priceValidUntil)).toBe(false);
  });
  it("the banner and popup show only during the offer, and the popup stays off the pricing page and forms", () => {
    expect(read("components/marketing/OfferBanner.tsx")).toContain("if (!offerActive()) return null;");
    expect(read("app/(marketing)/layout.tsx")).toContain("{offerActive() ? <OfferPopup /> : null}");
    const popup = read("components/marketing/OfferPopup.tsx");
    expect(popup).toMatch(/QUIET = \/\^\\\/\(pricing\|signup\|login/);
    expect(popup).toContain("DAY_MS");
    expect(popup).not.toMatch(/style=\{/);
  });
});
