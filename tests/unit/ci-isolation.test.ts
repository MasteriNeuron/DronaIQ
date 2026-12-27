import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

/** Branch verification must run without production: no hosted project, no live site, no token while project code runs. */
describe("branch verification is isolated and least-privilege", () => {
  const workflow = readFileSync(".github/workflows/verify-branch.yml", "utf8");
  const [verify, publish] = workflow.split(/\n  publish:\n/) as [string, string];
  it("names no hosted project, live host or real key", () => {
    expect(workflow).not.toMatch(/(?!example\.)\b[a-z0-9]{20}\.supabase\.co|sb_(publishable|secret)_|dronaiq\.in|\$\{\{\s*secrets\./);
  });
  it("can only read while it installs and tests, and keeps no git credentials", () => {
    expect(verify).toMatch(/^permissions:\n  contents: read$/m);
    expect(verify).not.toMatch(/contents: write/);
    expect(verify).toMatch(/persist-credentials: false/);
  });
  it("writes only from a job that runs no project code", () => {
    expect(publish).toMatch(/contents: write/);
    expect(publish).not.toMatch(/npm |actions\/checkout|node /);
  });
  it("makes the smoke browser refuse every other host", () => {
    expect(readFileSync(".github/smoke/smoke.mjs", "utf8")).toMatch(/route\.abort\(\)/);
    expect(readFileSync(".github/smoke/smoke.mjs", "utf8")).toContain("MAP * ~NOTFOUND, EXCLUDE localhost");
  });
});
