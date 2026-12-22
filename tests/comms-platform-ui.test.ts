import { describe, expect, it } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { API_PATHS } from "@/components/comms-platform/api";
import { SECTIONS, SLUGS, hrefFor } from "@/components/comms-platform/nav";
import { ModuleScreen } from "@/components/comms-platform/ModuleScreen";
import type { Caps } from "@/components/comms-platform/types";
import { audienceFilter, checkCampaign, friendlyError, istToIso, matchesQuery, missingVariables, paginate, reasonText, toneFor, variablesToPayload, type CampaignDraft } from "@/lib/modules/comms/platform/ui-logic";
import { formatRupees, renderTemplate } from "@/lib/modules/comms/platform/render";

const root = process.cwd();
const draft = (o: Partial<CampaignDraft> = {}): CampaignDraft => ({ name: "Fee reminder", template_key: "campaign.notice", category: "service", channels: ["in_app"], audience_type: "all_guardians", class_label: "", section: "", role: "", send_mode: "now", send_at: "", variables: {}, ...o });
const NOW = new Date("2026-12-20T06:30:00Z");

describe("campaign form rules", () => {
  it("accepts a complete draft and names what is missing otherwise", () => {
    expect(checkCampaign(draft(), NOW).ok).toBe(true);
    expect(checkCampaign(draft({ name: " ", template_key: "", channels: [] }), NOW).errors).toMatchObject({ name: expect.any(String), template_key: expect.any(String), channels: expect.any(String) });
    expect(checkCampaign(draft({ audience_type: "class_guardians" }), NOW).errors.class_label).toBeTruthy();
    expect(checkCampaign(draft({ audience_type: "staff_role" }), NOW).errors.role).toBeTruthy();
  });
  it("checks the schedule: present, not in the past, within ninety days", () => {
    expect(checkCampaign(draft({ send_mode: "later" }), NOW).errors.send_at).toMatch(/choose/i);
    expect(checkCampaign(draft({ send_mode: "later", send_at: "2026-12-19T10:00" }), NOW).errors.send_at).toMatch(/passed/i);
    expect(checkCampaign(draft({ send_mode: "later", send_at: "2027-06-01T10:00" }), NOW).errors.send_at).toMatch(/90 days/);
    expect(checkCampaign(draft({ send_mode: "later", send_at: "2026-12-22T10:00" }), NOW).ok).toBe(true);
  });
  it("builds the audience filter the database reads, and reads the time as India time", () => {
    expect(audienceFilter(draft({ audience_type: "class_guardians", class_label: " Class 5 ", section: "A" }))).toEqual({ class_label: "Class 5", section: "A" });
    expect(audienceFilter(draft({ audience_type: "class_guardians", class_label: "Class 5" }))).toEqual({ class_label: "Class 5" });
    expect(audienceFilter(draft({ audience_type: "staff_role", role: "teacher" }))).toEqual({ role: "teacher" });
    expect(audienceFilter(draft())).toEqual({});
    expect(istToIso("2026-12-22T10:00")).toBe("2026-12-22T04:30:00.000Z");
  });
  it("collects exactly the template's variables, sending money as paise", () => {
    const keys = ["po_no", "amount_paise"];
    expect(missingVariables(keys, { po_no: "PO-1" })).toEqual(["amount_paise"]);
    expect(missingVariables(keys, { po_no: " ", amount_paise: "x" })).toEqual(["po_no", "amount_paise"]);
    expect(variablesToPayload(keys, { po_no: " PO-1 ", amount_paise: "450.50" })).toEqual({ po_no: "PO-1", amount_paise: 45050 });
  });
});

describe("ui-logic", () => {
  it("never shows database text and says what to do", () => {
    expect(friendlyError({ status: 403, code: "forbidden" })).toMatch(/not allowed/i);
    expect(friendlyError({ status: 500, code: "x" })).toMatch(/our side/);
    expect(friendlyError(null)).toContain("Nothing was changed");
  });
  it("pages, searches and explains why a message was held back", () => {
    expect(paginate(Array.from({ length: 23 }, (_, i) => i), 99, 10)).toMatchObject({ page: 3, rows: [20, 21, 22] });
    expect(matchesQuery({ a: "Fee Reminder" }, "fee rem", ["a"])).toBe(true);
    expect(reasonText("opted_out")).toMatch(/opted out/);
    expect(reasonText("recipient_rate_limited")).toMatch(/ten messages/);
    expect(reasonText(null)).toBe("");
    expect(toneFor("dead_letter")).toBe("danger");
    expect(toneFor("delivered")).toBe("success");
  });
});

describe("money in messages", () => {
  it("shows paise as rupees in Indian grouping", () => {
    expect(formatRupees(1250000)).toBe("₹12,500");
    expect(formatRupees(125000000)).toBe("₹12,50,000");
    expect(formatRupees(4500050)).toBe("₹45,000.50");
    expect(formatRupees(5)).toBe("₹0.05");
    expect(formatRupees(-250)).toBe("-₹2.50");
  });
  it("applies only to variables named *_paise, and leaves other numbers alone", () => {
    const t = { subject: null, body: "{{amount_paise}} for {{quantity}}", variable_keys: ["amount_paise", "quantity"] };
    expect(renderTemplate(t, { amount_paise: 1250000, quantity: 1250000 }).body).toBe("₹12,500 for 1250000");
  });
});

describe("api contract", () => {
  const exportsMethod = (file: string, method: string) => new RegExp(`export\\s+(?:const|async function|function)\\s+${method}\\b`).test(readFileSync(file, "utf8"));
  it.each(API_PATHS.map((p) => [p[0], p[1]] as const))("%s %s has a route that handles it", (method, p) => {
    const file = path.join(root, "app", ...p.split("/").filter(Boolean).map((seg) => (seg === "ID" ? "[id]" : seg)), "route.ts");
    expect(existsSync(file), `${file} is missing`).toBe(true);
    expect(exportsMethod(file, method), `${method} is not exported by ${file}`).toBe(true);
  });
  it("the screens call no path outside the list", () => {
    const src = ["api.ts"].map((f) => readFileSync(path.join(root, "components/comms-platform", f), "utf8")).join("\n");
    const used = [...src.matchAll(/`\$\{P\}(\/[a-z/${}A-Z-]*)`/g)].map((m) => m[1]!.replace(/\$\{[^}]+\}/g, "ID").replace(/\/ID(?=\/|$)/g, "/ID"));
    const known = new Set(API_PATHS.map((p) => p[1].replace("/api/v1/comms/platform", "")));
    for (const u of used) expect(known.has(u), `${u} is not in API_PATHS`).toBe(true);
  });
  it("no screen uses an inline style attribute", () => {
    for (const f of ["kit.tsx", "ModuleFrame.tsx", "ModuleScreen.tsx", "serverPage.tsx", "screens/Overview.tsx", "screens/History.tsx", "screens/Campaigns.tsx", "screens/Templates.tsx", "screens/Emergency.tsx", "screens/Settings.tsx"]) {
      expect(readFileSync(path.join(root, "components/comms-platform", f), "utf8"), f).not.toMatch(/\sstyle=\{/);
    }
  });
});

describe("navigation and rendering", () => {
  it("has unique slugs, a page for each, and a link in the principal menu", () => {
    expect(new Set(SLUGS).size).toBe(SLUGS.length);
    expect(SLUGS).toContain("");
    for (const s of SECTIONS) { expect(s.label.length).toBeGreaterThan(2); expect(s.blurb.length).toBeGreaterThan(10); }
    expect(existsSync(path.join(root, "app/portal/principal/comms/platform/[[...section]]/page.tsx"))).toBe(true);
    expect(hrefFor("")).toBe("/portal/principal/comms/platform");
    expect(readFileSync(path.join(root, "components/portal-nav/principalNav.tsx"), "utf8")).toContain("/portal/principal/comms/platform");
  });
  const caps = (o: Partial<Caps> = {}): Caps => ({ userId: "u1", role: "principal", manage: true, emergency: true, emergencyApprove: true, notificationsRead: true, ...o });
  it.each(SLUGS.map((s) => [s || "overview", s] as const))("%s renders its frame and a loading state without crashing", (_n, slug) => {
    const html = renderToStaticMarkup(h(ModuleScreen, { slug, caps: caps() }));
    expect(html).toContain("Message centre");
    expect(html).toContain(SECTIONS.find((s) => s.slug === slug)!.label.replace(/&/g, "&amp;"));
    expect(html).toContain('aria-current="page"');
  });
  it("shows write buttons only to those who may use them", () => {
    expect(renderToStaticMarkup(h(ModuleScreen, { slug: "campaigns", caps: caps() }))).toContain("New campaign");
    expect(renderToStaticMarkup(h(ModuleScreen, { slug: "campaigns", caps: caps({ manage: false }) }))).not.toContain("New campaign");
    expect(renderToStaticMarkup(h(ModuleScreen, { slug: "emergency", caps: caps({ emergency: false }) }))).not.toContain("Raise an alert");
  });
});
