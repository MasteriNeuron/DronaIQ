import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";

const dir = "app/admin/(console)/it-assets";
describe("IT assets forms pick a device instead of pasting an id", () => {
  const files = readdirSync(dir, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => `${dir}/${d.name}/PageClient.tsx`).filter((p) => { try { readFileSync(p); return true; } catch { return false; } });
  it("no label asks for an Asset UUID or Campus UUID", () => {
    for (const p of files) expect(readFileSync(p, "utf8"), p).not.toMatch(/(Asset|Campus) UUID/);
  });
  it("device fields use AssetSelect", () => {
    for (const f of ["repairs", "assignments", "security", "warranty", "software", "classrooms"]) expect(readFileSync(`${dir}/${f}/PageClient.tsx`, "utf8"), f).toContain("<AssetSelect");
  });
  it("the picker searches the devices route and falls back to a text box", () => {
    const s = readFileSync("components/admin/AssetSelect.tsx", "utf8");
    expect(s).toContain("/api/v1/it-assets/assets");
    expect(s).toContain("failed");
  });
});
