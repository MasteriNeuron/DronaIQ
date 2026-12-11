import { readdirSync, readFileSync } from "node:fs";
import { renderToStaticMarkup } from "react-dom/server";
import { createElement } from "react";
import { describe, expect, it } from "vitest";
import type { z } from "zod";
import { blockSchemas } from "@/lib/site/blocks";
import { cleanSectionChoices, parseStudio, resolveSections, SECTION_KEYS, STUDIOS } from "@/lib/site/sections/catalog";
import { AchievementsBoard, MissionVision, groupToppers } from "@/components/site/sections/Showcase";
import { demoCbseInput } from "@/lib/provisioning/demo";

const home = demoCbseInput(Date.UTC(2026, 11, 1)).overrides!.pages!.find((p) => p.slug === "")!;
const get = <T extends keyof typeof blockSchemas>(t: T) => blockSchemas[t].parse(home.blocks!.find((b) => b.block_type === t)!.content) as z.infer<(typeof blockSchemas)[T]>;
const env = (lang: "en" | "hi") => ({ tenantId: "t", tenantName: "S", lang, query: {}, basePath: "", canEnquire: false, disclosures: [], media: [], navPages: [] }) as never;
const D = (n: number) => parseStudio(`D${n}`)!;

describe("mission and vision, news and achievements board", () => {
  it("are 60 designs each and save like every other section", () => {
    for (const k of ["mv", "achv"] as const) expect(STUDIOS[k].layouts.length * STUDIOS[k].finishes.length).toBe(60);
    expect(cleanSectionChoices({ mv: "D12", achv: "D60", board: "CBSE" })).toMatchObject({ mv: "D12", achv: "D60" });
    expect(cleanSectionChoices({ mv: "D61", achv: "x" })).not.toHaveProperty("mv");
    expect(resolveSections({ mv: "D1" }).mv?.n).toBe(1);
  });

  it("the newest design migration accepts every key the site saves", () => {
    const files = readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).sort();
    const latest = files.filter((f) => readFileSync(`supabase/migrations/${f}`, "utf8").includes("function public.school_set_site_design")).pop()!;
    const allowed = /allowed constant text\[\] := array\[([^\]]+)\]/.exec(readFileSync(`supabase/migrations/${latest}`, "utf8"))![1]!.match(/'([a-z]+)'/g)!.map((x) => x.slice(1, -1));
    for (const k of SECTION_KEYS) expect(allowed, `${latest} misses ${k}`).toContain(k === "btn" ? "button" : k);
  });

  it("groups toppers by class, lowest class first, in both languages", () => {
    const g = groupToppers(get("faculty").toppers, "en");
    expect(g.map((x) => x.title)).toEqual(["Class X toppers", "Class XII toppers"]);
    expect(g[1]!.items.map((x) => x.detail)).toEqual(["Science", "Commerce"]);
    expect(groupToppers(get("faculty").toppers, "hi").map((x) => x.title)).toEqual(["कक्षा X के टॉपर्स", "कक्षा XII के टॉपर्स"]);
    expect(groupToppers([{ name: "A", exam: "JEE Main", score: "99", year: "2026" }], "en")[0]!.title).toBe("Board toppers");
  });

  it("show only the school's own content, and nothing when it is empty", () => {
    const desk = get("principal_desk");
    const mv = renderToStaticMarkup(createElement(MissionVision, { c: desk, design: D(1), env: env("en") }));
    expect(mv).toContain('id="mission"');
    expect(mv).toContain("Excellent teaching, strong values");
    expect(renderToStaticMarkup(createElement(MissionVision, { c: { ...desk, vision: undefined, mission: undefined }, design: D(1), env: env("en") }))).toBe("");
    const board = renderToStaticMarkup(createElement(AchievementsBoard, { notices: get("notice_board"), faculty: get("faculty"), design: D(1), env: env("hi") }));
    expect(board).toContain('id="notices"');
    expect(board).toContain('id="toppers"');
    expect(board).toContain("अवकाश");
    expect(renderToStaticMarkup(createElement(AchievementsBoard, { notices: { notices: [] }, faculty: { ...get("faculty"), toppers: [] }, design: D(1), env: env("en") }))).toBe("");
  });

  it("keep the page's rules: no inline styles, colours only from the palette, text-safe accent", () => {
    const tsx = readFileSync("components/site/sections/Showcase.tsx", "utf8");
    expect(tsx).not.toMatch(/style=\{\{/);
    const css = readFileSync("public/site-sections/showcase.css", "utf8");
    expect(css).not.toMatch(/#[0-9a-f]{6}\b/i); // no fixed brand colours
    expect(css).toContain("h2 em{font-style:normal;color:var(--accent-ink)}");
  });
});
