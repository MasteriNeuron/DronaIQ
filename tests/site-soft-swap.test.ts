import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { sectionIdOf, softKey, withParam } from "@/lib/site/softSwap";

const read = (p: string) => readFileSync(p, "utf8");

describe("tabs and filters swap their section instead of reloading the page", () => {
  it("finds the section from the link or form address", () => {
    expect(sectionIdOf("/demo?stage=middle&layout=nova#academics")).toBe("academics");
    expect(sectionIdOf("/demo#notices")).toBe("notices");
    expect(sectionIdOf("/demo?stage=middle")).toBeNull();
    expect(sectionIdOf("/demo#a b<script>")).toBeNull();
  });

  it("changes only the one value the tab names, keeping the other sections' choices", () => {
    const u = withParam("https://dronaiq.in/demo?layout=nova&stage=middle#academics", "category", "Exams");
    expect(u.pathname + u.search + u.hash).toBe("/demo?layout=nova&stage=middle&category=Exams");
    const all = withParam("https://dronaiq.in/demo?layout=nova&album=Sports", "album", "");
    expect(all.search).toBe("?layout=nova");
    expect(softKey("stage")).toBe("stage");
    expect(softKey("x\"]")).toBeNull();
    expect(softKey(undefined)).toBeNull();
  });

  it("marks every reloading tab and filter, and mounts the swapper on school sites", () => {
    expect(read("components/site/blocks/AcademicsBlock.tsx")).toMatch(/<a key=\{s\.id\} data-soft="stage" /);
    expect(read("components/site/blocks/NoticeBoardBlock.tsx")).toMatch(/<a key=\{label\} data-soft=\{Object\.keys\(patch\)\[0\]\} /);
    expect(read("components/site/sections/Studio2.tsx")).toMatch(/<form method="get" data-soft=\{name\} action=\{`\$\{env\.basePath\}#\$\{hash\}`\}/);
    expect(read("components/site/SiteFrame.tsx")).toMatch(/<SoftSwap \/>/);
  });

  it("falls back to a normal page load when the swap fails, and never fetches another site", () => {
    const s = read("components/site/SoftSwap.tsx");
    expect(s).toMatch(/location\.assign/);
    expect(s).toMatch(/link\.origin !== location\.origin/);
    expect(s).not.toMatch(/innerHTML/);
  });
});
