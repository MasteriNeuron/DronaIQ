import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** The owner's decision: the parent and student portals keep their own colours, not the navy-and-gold of DronaIQ's console. */
const walk = (d: string): string[] => readdirSync(d, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(join(d, e.name)) : [join(d, e.name)]));
const HEADERS = ["app/portal/parent/ParentHeaderAndChildSwitcher.tsx", "app/portal/student/StudentHeader.tsx"];

describe("parent and student portal colours", () => {
  it.each([...walk("components/family"), ...HEADERS])("%s has no navy or gold", (file) => {
    expect(readFileSync(file, "utf8")).not.toMatch(/#(0a2142|10243d|18365c|d2a64a|c19235|f6e1ad|e6c67a)|rgba\(210, 166, 74/i);
  });

  it("each header keeps its portal's accent, and the parent's child buttons keep the class", () => {
    const [parent, student] = HEADERS.map((f) => readFileSync(f, "utf8"));
    expect(parent).toContain("#1648C7");
    expect(student).toContain("#4F46E5");
    expect(parent).toContain("[child.class, child.section]");
  });
});
