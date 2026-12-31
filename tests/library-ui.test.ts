import { describe, expect, it } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { API_PATHS } from "@/components/library/api";
import { SECTIONS, SLUGS, hrefFor, visibleSections, LIBRARY_BASE } from "@/components/library/nav";
import { LibraryScreen } from "@/components/library/LibraryScreen";
import { MyLibrary } from "@/components/library/MyLibrary";
import type { Caps } from "@/components/library/types";
import { fineProgress } from "@/components/library/screens/FinesScreen";
import {
  addDays, checkIssueDraft, checkProposeDraft, checkReceiveDraft, daysBetween, daysOverdue, estimateFine, loanState, parseRupees, receivableNow, todayIst, toCsv,
} from "@/lib/modules/library/ui-logic";

const root = process.cwd();
const policy = { fine_per_day_paise: 200, grace_days: 2, max_fine_paise: 1000 };

describe("library ui-logic", () => {
  it("parses rupees exactly and rejects anything that is not an amount", () => {
    expect(parseRupees("250")).toBe(25000);
    expect(parseRupees("249.5")).toBe(24950);
    expect(parseRupees("0.07")).toBe(7);
    for (const bad of ["", "abc", "-5", "1.234", "1,000", "₹5"]) expect(parseRupees(bad), bad).toBeNull();
  });
  it("works in the school's day, not the browser's", () => {
    expect(todayIst(new Date("2026-12-21T19:00:00Z"))).toBe("2026-12-22");
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(daysBetween("2026-12-01", "2026-12-22")).toBe(21);
  });
  it("shows a loan past its due date as overdue, and a returned one never", () => {
    expect(loanState({ status: "issued", due_on: "2026-12-01" }, "2026-12-05")).toBe("overdue");
    expect(loanState({ status: "issued", due_on: "2026-12-10" }, "2026-12-05")).toBe("issued");
    expect(loanState({ status: "returned", due_on: "2026-12-01", returned_on: "2026-12-02" }, "2026-12-05")).toBe("returned");
    expect(daysOverdue({ status: "issued", due_on: "2026-12-01" }, "2026-12-05")).toBe(4);
  });
  it("estimates a fine with the grace period and the cap", () => {
    expect(estimateFine("2026-12-01", "2026-12-02", policy)).toBe(0);
    expect(estimateFine("2026-12-01", "2026-12-05", policy)).toBe(400);
    expect(estimateFine("2026-12-01", "2027-01-30", policy)).toBe(1000);
  });
  it("checks an issue form: a borrower, a copy and a due date in the future", () => {
    const ok = { book_id: "b", borrower: { type: "student" as const, id: "s" }, accession_no: "A-1", due_on: "2026-12-30" };
    expect(checkIssueDraft(ok, "2026-12-22").ok).toBe(true);
    expect(checkIssueDraft({ ...ok, borrower: null }, "2026-12-22").ok).toBe(false);
    expect(checkIssueDraft({ ...ok, accession_no: "" }, "2026-12-22").ok).toBe(false);
    expect(checkIssueDraft({ ...ok, due_on: "2026-12-01" }, "2026-12-22").ok).toBe(false);
  });
  it("adds only accepted copies: rejected goods and over-receipts are refused", () => {
    const line = { accepted_qty: 8, rejected_qty: 2, remaining: 5 };
    expect(receivableNow(line)).toBe(5);
    expect(receivableNow({ accepted_qty: 0, rejected_qty: 10, remaining: 0 })).toBe(0);
    expect(checkReceiveDraft("5", line).ok).toBe(true);
    expect(checkReceiveDraft("6", line).ok).toBe(false);
    expect(checkReceiveDraft("0", line).ok).toBe(false);
    expect(checkReceiveDraft("2.5", line).ok).toBe(false);
    expect(checkReceiveDraft("1", { accepted_qty: 0, remaining: 0 }).error).toMatch(/nothing more/i);
  });
  it("checks a purchase request and turns prices into paise", () => {
    const r = checkProposeDraft([{ book_id: "a", copies: "3", price: "250.50" }], "Reference books");
    expect(r).toMatchObject({ ok: true, items: [{ book_id: "a", copies: 3, unit_price_paise: 25050 }] });
    expect(checkProposeDraft([{ book_id: "a", copies: "3", price: "x" }], "Reference books").ok).toBe(false);
    expect(checkProposeDraft([{ book_id: "a", copies: "1", price: "1" }, { book_id: "a", copies: "1", price: "1" }], "Reference books").ok).toBe(false);
    expect(checkProposeDraft([{ book_id: "", copies: "1", price: "1" }], "Reference books").ok).toBe(false);
    expect(checkProposeDraft([], "Reference books").ok).toBe(false);
    expect(checkProposeDraft([{ book_id: "a", copies: "1", price: "1" }], "").ok).toBe(false);
  });
  it("exports CSV that a spreadsheet cannot run as a formula", () => {
    const csv = toCsv(["Title"], [["=HYPERLINK(\"x\")"], ["@cmd"]]);
    expect(csv).not.toMatch(/(^|\n)[=@]/);
  });
  it("says where a fine is in its journey", () => {
    const base = { fine_status: "pending", fine_paise: 500, dispute: null, collection: null } as never;
    expect(fineProgress(base).label).toMatch(/pending|unpaid|waiting/i);
    expect(fineProgress({ ...(base as object), fine_status: "waived" } as never).label).toMatch(/waived/i);
  });
});

describe("api contract", () => {
  const exportsMethod = (file: string, method: string) => new RegExp(`export\\s+(?:const|async function|function)\\s+${method}\\b`).test(readFileSync(file, "utf8"));
  it.each(API_PATHS.map((p) => [p.method, p.path] as const))("%s %s has a route that handles it", (method, p) => {
    const segs = p.split("/").filter(Boolean);
    const dir = path.join(root, "app", ...segs.map((seg, i) => (seg === "ID" ? (segs[i - 1] === "copies" ? "[copyId]" : "[id]") : segs[i - 1] === "members" && seg === "student" ? "[type]" : seg)));
    const file = path.join(dir, "route.ts");
    expect(existsSync(file), `${file} is missing`).toBe(true);
    expect(exportsMethod(file, method), `${method} is not exported by ${file}`).toBe(true);
  });
});

describe("navigation", () => {
  it("has unique slugs, a label and a blurb on every section, and a page to open", () => {
    expect(new Set(SLUGS).size).toBe(SLUGS.length);
    for (const s of SECTIONS) { expect(s.label.length).toBeGreaterThan(2); expect(s.blurb.length).toBeGreaterThan(10); }
    expect(existsSync(path.join(root, "app/portal/principal/library/[[...section]]/page.tsx"))).toBe(true);
    expect(existsSync(path.join(root, "app/portal/library/page.tsx"))).toBe(true);
    expect(hrefFor("")).toBe(LIBRARY_BASE);
  });
  it("the principal menu links to the library", () => {
    expect(readFileSync(path.join(root, "components/portal-nav/principalNav.tsx"), "utf8")).toContain('"/portal/principal/library"');
  });
  it("hides tabs a person cannot use", () => {
    const only = visibleSections({ manage: false, approve: false }).map((s) => s.slug);
    expect(only).toEqual(expect.arrayContaining(["", "catalogue", "reservations"]));
    expect(only).not.toContain("fines"); expect(only).not.toContain("audit");
    expect(visibleSections({ manage: true, approve: false }).map((s) => s.slug)).not.toContain("audit");
    expect(visibleSections({ manage: true, approve: true }).map((s) => s.slug)).toContain("audit");
  });
});

const caps = (over: Partial<Caps> = {}): Caps => ({ userId: "u1", role: "principal", manage: true, approve: true, record: true, self: false, ...over });

describe("screens render", () => {
  it.each(SLUGS.map((s) => [s] as const))("section '%s' shows its title and a loading state, with no inline styles", (slug) => {
    const html = renderToStaticMarkup(h(LibraryScreen, { slug, caps: caps() }));
    expect(html).toContain(SECTIONS.find((s) => s.slug === slug)!.label.replace(/&/g, "&amp;"));
    expect(html).not.toMatch(/\sstyle=/);
    expect(html).not.toMatch(/undefined|NaN|\[object Object\]/);
  });
  it("a section outside the person's permissions shows a message instead of a screen", () => {
    expect(renderToStaticMarkup(h(LibraryScreen, { slug: "audit", caps: caps({ approve: false }) }))).toContain("does not include this part");
    expect(renderToStaticMarkup(h(LibraryScreen, { slug: "fines", caps: caps({ manage: false, approve: false }) }))).toContain("does not include this part");
  });
  it("self-service shows the person's own tabs and no office buttons", () => {
    const html = renderToStaticMarkup(h(MyLibrary, { userId: "u", role: "student", canRead: true }));
    for (const t of ["My books", "Reservations", "Find a book", "Digital library"]) expect(html).toContain(t);
    expect(html).not.toMatch(/\sstyle=/);
    expect(renderToStaticMarkup(h(MyLibrary, { userId: "u", role: "student", canRead: false }))).toContain("does not include the library");
  });
});
