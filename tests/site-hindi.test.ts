import { readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import { blockSchemas, tr } from "@/lib/site/blocks";
import { factsFromSiteBlocks } from "@/lib/aira/site-facts";
import { demoCbseInput } from "@/lib/provisioning/demo";
import { NoticeStudio, categoryLabel } from "@/components/site/sections/Studio2";

const home = demoCbseInput(Date.UTC(2026, 11, 1)).overrides!.pages!.find((p) => p.slug === "")!;
const block = (t: string) => home.blocks!.find((b) => b.block_type === t)!.content as Record<string, unknown>;

describe("school websites in Hindi", () => {
  it("still reads content saved before these fields were bilingual (plain English strings)", () => {
    const old = blockSchemas.faculty.parse({ members: [{ name: "A", role: "PGT", subject: "Physics" }], toppers: [{ name: "B", exam: "Class X", score: "99%", year: "2026" }], testimonials: [{ quote: "Good", name: "Parent", relation: "Jaipur" }] });
    expect(tr(old.members[0]!.role, "hi")).toBe("PGT");
    expect(tr(old.testimonials[0]!.name, "hi")).toBe("Parent");
    const desk = blockSchemas.principal_desk.parse({ name: "X", message: "Hi", credentials: ["M.Ed."], leadership: [{ name: "Y", role: "Vice Principal" }] });
    expect(tr(desk.title, "hi")).toBe("Principal");
  });

  it("gives the demo school Hindi for every field that can hold it", () => {
    const fac = blockSchemas.faculty.parse(block("faculty"));
    for (const m of fac.members) expect(tr(m.role, "hi"), m.name).toMatch(/[ऀ-ॿ]/);
    for (const x of fac.toppers) expect(tr(x.exam, "hi"), x.name).toMatch(/[ऀ-ॿ]/);
    for (const x of fac.testimonials) { expect(tr(x.quote, "hi")).toMatch(/[ऀ-ॿ]/); expect(tr(x.name, "hi")).toMatch(/[ऀ-ॿ]/); }
    const desk = blockSchemas.principal_desk.parse(block("principal_desk"));
    expect(tr(desk.title, "hi")).toBe("प्रधानाचार्य");
    const nb = blockSchemas.notice_board.parse(block("notice_board"));
    for (const n of nb.notices) expect(tr(n.title, "hi"), n.id).toMatch(/[ऀ-ॿ]/);
    const adm = blockSchemas.admissions.parse(block("admissions"));
    for (const f of adm.feeOverview) expect(tr(f.fee, "hi")).toContain("माह");
  });

  it("shows notice months, the NEW tag and the usual categories in Hindi", () => {
    expect(categoryLabel("Holidays", true)).toBe("अवकाश");
    expect(categoryLabel("Sports Day", true)).toBe("Sports Day"); // a school's own category is shown as written
    const c = blockSchemas.notice_board.parse(block("notice_board"));
    const env = { tenantId: "t", tenantName: "S", lang: "hi", query: {}, basePath: "", canEnquire: false, disclosures: [], media: [], navPages: [] } as never;
    const html = renderToStaticMarkup(createElement(NoticeStudio, { c, design: { id: "D1", layout: 0, finish: 0 } as never, env, now: new Date(Date.UTC(2026, 11, 1)) }));
    expect(html).toContain("नवंबर 2026");
    expect(html).toContain("नया");
    expect(html).not.toMatch(/>(NEW|Nov|November 2026|Holidays|Exams|Admissions)</);
  });

  it("lets the assistant read bilingual fields as text, never as [object Object]", () => {
    const facts = factsFromSiteBlocks(["faculty", "admissions", "principal_desk"].map((t) => ({ block_type: t, content: block(t) })), []);
    const all = facts.map((f) => f.answer).join("\n");
    expect(all).not.toContain("[object");
    expect(all).toContain("Vice Principal");
    expect(all).toContain("₹ 9,500 / month");
  });

  it("starts the section fade before a section scrolls in", () => {
    expect(readFileSync("components/site/BlockRenderer.tsx", "utf8")).toContain("<Reveal key={b.id} early>");
    expect(readFileSync("components/marketing/Reveal.tsx", "utf8")).toContain('early ? { threshold: 0, rootMargin: "0px 0px 15% 0px" }');
  });
});
