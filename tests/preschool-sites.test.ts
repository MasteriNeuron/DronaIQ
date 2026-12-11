import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { join } from "node:path";
import { PRESCHOOL_DESIGNS, PRESCHOOL_SHOWCASE, allowedPreschoolDesign } from "@/lib/site/preschool/catalog";
import { LOADERS } from "@/lib/site/preschool/templates/registry";
import { cssSafeUrl, fill, fillCss } from "@/lib/site/preschool/fill";
import { contentFromBlocks, sampleContent, toValues } from "@/lib/site/preschool/content";
import { enquiryClass } from "@/components/site/preschool/PreschoolEnhance";
import { publicEnquiryInput } from "@/lib/public-site/data";

const pub = (p: string) => join(process.cwd(), "public", p);

describe("pre-school designs", () => {
  it("has 79 designs: 19 themed and 60 classic, each with a loader, a stylesheet and a thumbnail", () => {
    expect(PRESCHOOL_DESIGNS).toHaveLength(79);
    expect(PRESCHOOL_DESIGNS.filter((d) => d.set === "themed")).toHaveLength(19);
    expect(new Set(PRESCHOOL_DESIGNS.map((d) => d.id)).size).toBe(79);
    for (const d of PRESCHOOL_DESIGNS) {
      expect(typeof LOADERS[d.id], d.id).toBe("function");
      expect(existsSync(pub(`preschool/${d.id}.css`)), d.id).toBe(true);
      expect(existsSync(pub(`photos/preschool-designs/${d.id}.webp`)), d.id).toBe(true);
    }
    expect(existsSync(pub("preschool/school.css"))).toBe(true);
    expect(existsSync(pub("preschool/kit.css"))).toBe(true);
  });

  it("templates carry no scripts, event handlers or inline styles (the CSP would block them)", async () => {
    for (const d of PRESCHOOL_DESIGNS) {
      const { html } = await LOADERS[d.id]!();
      expect(html, d.id).not.toMatch(/<script/i);
      expect(html, d.id).not.toMatch(/\son[a-z]+=/i);
      expect(html, d.id).not.toMatch(/\sstyle=/i);
    }
  });

  it("fills every slot for the sample school and for a school with no content", async () => {
    const empty = toValues(contentFromBlocks({ tenantId: "t", name: "Tiny Tots", city: "Indore", lang: "en", blocks: [], media: [] }));
    for (const d of PRESCHOOL_DESIGNS) {
      const t = await LOADERS[d.id]!();
      for (const v of [toValues(sampleContent(d.sampleName, d.sample)), empty]) {
        const out = fill(t.html, v);
        expect(out, d.id).not.toMatch(/\{\{|<!--[?/]/);
        expect(fillCss(t.dynamicCss, v), d.id).not.toMatch(/\{\{/);
      }
    }
  });

  it("escapes school content, hides empty blocks and keeps CSS urls safe", () => {
    expect(fill("<p>{{a}}</p>", { a: '<img src=x onerror="1">' })).toBe("<p>&lt;img src=x onerror=&quot;1&quot;&gt;</p>");
    expect(fill('<a title="{{a}}">x</a>', { a: '" onclick="x' })).toBe('<a title="&quot; onclick=&quot;x">x</a>');
    expect(fill("<!--?k--><b>{{k}}</b><!--/k-->|", {})).toBe("|");
    expect(fill("<!--?k--><!--?j-->J<!--/j-->K<!--/k-->", { k: "1" })).toBe("K");
    expect(cssSafeUrl("/photos/school/ps-campus.webp")).toBe("/photos/school/ps-campus.webp");
    expect(cssSafeUrl("https://f.example.com/tenants/x/public/a.webp")).toBe("https://f.example.com/tenants/x/public/a.webp");
    expect(cssSafeUrl("/a.webp) ;} body{x")).toBe("");
    expect(cssSafeUrl("javascript:alert(1)")).toBe("");
    expect(fillCss(".a{background:url({{photo.0.url}})}", { "photo.0.url": "x);}" })).toBe("");
  });

  it("gives the three showcase designs to every plan and the rest to premium plans", () => {
    expect(PRESCHOOL_SHOWCASE).toHaveLength(3);
    for (const id of PRESCHOOL_SHOWCASE) expect(allowedPreschoolDesign(id, false).id).toBe(id);
    const premiumOnly = PRESCHOOL_DESIGNS.find((d) => !PRESCHOOL_SHOWCASE.includes(d.id))!;
    expect(allowedPreschoolDesign(premiumOnly.id, true).id).toBe(premiumOnly.id);
    expect(PRESCHOOL_SHOWCASE).toContain(allowedPreschoolDesign(premiumOnly.id, false).id);
    expect(PRESCHOOL_SHOWCASE).toContain(allowedPreschoolDesign("nope", true).id);
  });

  it("never shows sample claims for a real school: empty sections are left out", () => {
    const v = toValues(contentFromBlocks({ tenantId: "t", name: "Tiny Tots", city: "Indore", lang: "en", blocks: [], media: [] }));
    expect(v["has.why"]).toBeUndefined();
    expect(v["has.voices"]).toBeUndefined();
    expect(v["has.faq"]).toBeUndefined();
    expect(v["has.stats"]).toBeUndefined();
  });

  it("sends a class name the admissions inbox accepts, from every design's class choices", () => {
    expect(enquiryClass("Nursery (3 years by 31 March)")).toBe("Nursery");
    expect(enquiryClass("  ")).toBe("Pre-school");
    expect(enquiryClass(undefined)).toBe("Pre-school");
    const school = contentFromBlocks({ tenantId: "t", name: "Tiny Tots", city: "Indore", lang: "en", media: [], blocks: [
      { id: "a", type: "admissions", variant: null, content: { eligibility: "Open", ageCriteria: [{ grade: "Pre-Nursery Junior", minAge: "2 years and 6 months by 31 March" }], steps: [], feeOverview: [], classesOpen: [], faq: [] } },
    ] as never });
    for (const label of [...school.ages, ...sampleContent().ages]) {
      const ok = publicEnquiryInput.safeParse({ studentName: "Aarav", guardianName: "Rakesh Sharma", phone: "9876543210", targetClass: enquiryClass(label) });
      expect(ok.success, label).toBe(true);
    }
  });

  it("gives every design readable button colours and a matching Aira palette", async () => {
    const { PRESCHOOL_COLOURS } = await import("@/lib/site/preschool/colours");
    const { contrastOnWhite, nearestSitePalette, readableColour } = await import("@/lib/site/preschool/chrome");
    const { ALL_PALETTE_SEEDS, buildPalette } = await import("@/lib/site/design");
    const palettes = ALL_PALETTE_SEEDS.map(buildPalette);
    for (const d of PRESCHOOL_DESIGNS) {
      expect(PRESCHOOL_COLOURS[d.id], d.id).toMatch(/^#[0-9A-F]{6}$/);
      expect(contrastOnWhite(readableColour(PRESCHOOL_COLOURS[d.id]!)), d.id).toBeGreaterThanOrEqual(4.5);
      const id = nearestSitePalette(d.id, palettes);
      expect(palettes.find((p) => p.id === id && !p.dark), d.id).toBeTruthy();
    }
  });
});
