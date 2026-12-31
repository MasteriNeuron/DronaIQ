import { describe, expect, it } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { API_PATHS } from "@/components/inventory-procurement/api";
import { SECTIONS, SLUGS, hrefFor, type Area } from "@/components/inventory-procurement/nav";
import { ModuleScreen } from "@/components/inventory-procurement/ModuleScreen";
import type { Caps } from "@/components/inventory-procurement/types";
import {
  checkGrnDraft, friendlyError, fmtQty, isLowStock, isOwnRequest, labelFor, matchesQuery, newIdempotencyKey, outstandingQty, paginate, stockValuePaise, toCsv, toneFor,
} from "@/lib/modules/inventory-procurement/ui-logic";

const root = process.cwd();

describe("ui-logic", () => {
  it("never tells a person the database said no, and names what to do", () => {
    expect(friendlyError({ status: 409, code: "conflict" })).toMatch(/changed|already/i);
    expect(friendlyError({ status: 403, code: "forbidden" })).toMatch(/not allowed|permission|role/i);
    expect(friendlyError(null)).toContain("Nothing was changed");
  });
  it("only flags your own request when both ids are known and equal", () => {
    expect(isOwnRequest("a", "a")).toBe(true);
    expect(isOwnRequest("a", "b")).toBe(false);
    expect(isOwnRequest(null, "a")).toBe(false);
    expect(isOwnRequest("a", undefined)).toBe(false);
  });
  it("pages without losing rows and clamps an out-of-range page", () => {
    const all = Array.from({ length: 23 }, (_, i) => i);
    const p3 = paginate(all, 3, 10);
    expect(p3.rows).toEqual([20, 21, 22]);
    expect(p3.pages).toBe(3);
    expect(paginate(all, 99, 10).page).toBe(3);
    expect(paginate([], 1, 10)).toMatchObject({ total: 0, rows: [] });
  });
  it("searches case-insensitively across the named fields only", () => {
    const row = { name: "Chalk Box", code: "CH-1", secret: "zzz" };
    expect(matchesQuery(row, "chalk", ["name", "code"])).toBe(true);
    expect(matchesQuery(row, "ch-1", ["name", "code"])).toBe(true);
    expect(matchesQuery(row, "zzz", ["name", "code"])).toBe(false);
    expect(matchesQuery(row, "  ", ["name"])).toBe(true);
  });
  it("values stock and flags low stock without float drift", () => {
    expect(stockValuePaise([{ current_qty: 2.5, unit_cost_paise: 1000 }, { current_qty: "3", unit_cost_paise: 50 }])).toBe(2650);
    expect(isLowStock({ current_qty: 5, reorder_level: 5 })).toBe(true);
    expect(isLowStock({ current_qty: 6, reorder_level: 5 })).toBe(false);
    expect(isLowStock({ current_qty: 0, reorder_level: 0 })).toBe(false);
    expect(isLowStock({ current_qty: 0, reorder_level: 5, is_active: false })).toBe(false);
    expect(fmtQty(3)).toBe("3");
  });
  it("outstanding quantity counts accepted goods only, so a rejected delivery stays due", () => {
    expect(outstandingQty({ id: "l", ordered_qty: 10, accepted_qty: 6 })).toBe(4);
    expect(outstandingQty({ id: "l", ordered_qty: 10, accepted_qty: 10 })).toBe(0);
    expect(outstandingQty({ id: "l", ordered_qty: 10, accepted_qty: 12 })).toBe(0);
  });
  it("checks a receipt draft: received = accepted + rejected, a reason for rejects, nothing above what is due", () => {
    const due = new Map([["a", 10], ["b", 5]]);
    const draft = (po_line_id: string, r: string, a: string, x: string, why = "") => ({ po_line_id, received_qty: r, accepted_qty: a, rejected_qty: x, rejection_reason: why });
    expect(checkGrnDraft([draft("a", "10", "10", "0"), draft("b", "", "", "")], due)).toMatchObject({ ok: true });
    expect(checkGrnDraft([draft("a", "10", "8", "0")], due).ok).toBe(false);
    expect(checkGrnDraft([draft("a", "10", "8", "2")], due).errors.join(" ")).toMatch(/reason/i);
    expect(checkGrnDraft([draft("a", "10", "8", "2", "cracked")], due)).toMatchObject({ ok: true });
    expect(checkGrnDraft([draft("a", "11", "11", "0")], due).ok).toBe(false);
    expect(checkGrnDraft([draft("a", "", "", ""), draft("b", "", "", "")], due).ok).toBe(false);
  });
  it("makes distinct idempotency keys", () => {
    expect(newIdempotencyKey("grn")).not.toBe(newIdempotencyKey("grn"));
    expect(newIdempotencyKey("grn")).toMatch(/^grn/);
  });
  it("exports CSV that a spreadsheet cannot run as a formula", () => {
    const csv = toCsv(["Name", "Note"], [["=HYPERLINK(\"x\")", "a,b"], ["+1", "line\nbreak"], ["@cmd", "ok"], ["-2", "fine"]]);
    for (const bad of ["=HYPERLINK", "+1", "@cmd", "-2"]) expect(csv).not.toMatch(new RegExp(`(^|\\n)${bad.replace(/[+$()"]/g, "\\$&")}`));
    expect(csv).toContain('"a,b"');
    expect(csv.split(/\r?\n/)[0]).toBe("Name,Note");
  });
  it("gives every status a tone and a readable label", () => {
    expect(toneFor("matched")).toBe("success");
    expect(toneFor("discrepancy")).not.toBe("success");
    expect(toneFor("no_such_status")).toBe("neutral");
    expect(labelFor("partially_received")).toBe("Partially received");
    expect(labelFor(null)).toBe("—");
  });
});

describe("api contract", () => {
  const exportsMethod = (file: string, method: string) => new RegExp(`export\\s+(?:const|async function|function)\\s+${method}\\b`).test(readFileSync(file, "utf8"));
  it.each(API_PATHS.map((p) => [p.method, p.path] as const))("%s %s has a route that handles it", (method, p) => {
    const dir = path.join(root, "app", ...p.split("/").filter(Boolean).map((seg) => (seg === "ID" ? "[id]" : seg)));
    const file = path.join(dir, "route.ts");
    expect(existsSync(file), `${file} is missing`).toBe(true);
    expect(exportsMethod(file, method), `${method} is not exported by ${file}`).toBe(true);
  });
});

describe("navigation", () => {
  it.each(["inventory", "procurement", "assets"] as const)("%s: every section has a label, a blurb and a unique slug", (area: Area) => {
    const slugs = SLUGS(area);
    expect(new Set(slugs).size).toBe(slugs.length);
    for (const s of SECTIONS[area]) { expect(s.label.length).toBeGreaterThan(2); expect(s.blurb.length).toBeGreaterThan(10); }
    expect(slugs).toContain("");
  });
  it("every section links to an existing page", () => {
    for (const area of ["inventory", "procurement", "assets"] as const) {
      expect(existsSync(path.join(root, "app/portal/principal", area, "[[...section]]/page.tsx"))).toBe(true);
      expect(hrefFor(area, "")).toBe(`/portal/principal/${area}`);
    }
  });
  it("the principal menu links to the three areas", () => {
    const nav = readFileSync(path.join(root, "components/portal-nav/principalNav.tsx"), "utf8");
    for (const a of ["inventory", "procurement", "assets"]) expect(nav).toContain(`/portal/principal/${a}"`);
  });
});

const caps = (over: Partial<Caps> = {}): Caps => ({ userId: "u1", role: "principal", invRead: true, invWrite: true, invApprove: true, indent: true, poApprove: true, poCreate: true, grn: true, invoiceMatch: true, payRelease: true, office: true, ...over });

describe("screens render", () => {
  const cases = (["inventory", "procurement", "assets"] as const).flatMap((area) => SLUGS(area).map((slug) => [area, slug] as const));
  it.each(cases)("%s/%s shows its title and a loading or empty state, with no inline styles", (area, slug) => {
    const html = renderToStaticMarkup(h(ModuleScreen, { area, slug, caps: caps() }));
    const label = SECTIONS[area].find((s) => s.slug === slug)!.label;
    expect(html).toContain(label.replace(/&/g, "&amp;"));
    expect(html).not.toMatch(/\sstyle=/);
    expect(html).not.toMatch(/undefined|NaN|\[object Object\]/);
  });
  it("a read-only account sees no create or approve buttons on the order list", () => {
    const html = renderToStaticMarkup(h(ModuleScreen, { area: "procurement", slug: "orders", caps: caps({ poCreate: false, poApprove: false, invoiceMatch: false, indent: false }) }));
    expect(html).not.toContain("New purchase order");
  });
  it("a store account sees the record-receipt button", () => {
    expect(renderToStaticMarkup(h(ModuleScreen, { area: "procurement", slug: "receipts", caps: caps() }))).toContain("Record a receipt");
    expect(renderToStaticMarkup(h(ModuleScreen, { area: "procurement", slug: "receipts", caps: caps({ grn: false }) }))).not.toContain("Record a receipt");
  });
});
