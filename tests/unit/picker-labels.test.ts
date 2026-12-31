import { readFileSync } from "node:fs";
import { globSync } from "node:fs";
import { describe, expect, it } from "vitest";

// A field that is a picker must not be labelled "UUID": people pick by name, they never see an id.
describe("picker labels", () => {
  const files = [...globSync("app/admin/**/*.tsx"), ...globSync("components/**/*.tsx")];
  it("no label says UUID right above a person, campus, session or device picker", () => {
    const bad: string[] = [];
    const re = /<(label|span)[^>]*>(?:[^<]|<(?!\/(?:label|span)))*?UUID(?:[^<]|<(?!\/(?:label|span)))*?<\/(?:label|span)>\s*(?:<[a-z][^>]*>\s*)?<(?:PersonSelect|CampusSelect|SessionSelect|AssetSelect|PersonField)\b/g;
    for (const f of files) if (re.test(readFileSync(f, "utf8"))) bad.push(f);
    expect(bad).toEqual([]);
  });
});
