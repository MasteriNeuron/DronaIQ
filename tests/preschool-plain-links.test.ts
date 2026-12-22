import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Each pre-school design page carries its own photo CSS in a <style> with the request's CSP nonce. A client-side
 * navigation (next/link) between designs would bring a new nonce that the loaded page rejects, so the gallery's design
 * links must be plain links (full page loads). Same reason as the school theme picker (site-nonce-navigation test).
 */
describe("the pre-school gallery's design links do full page loads", () => {
  it("app/demo/preschool/page.tsx does not use next/link", () => {
    const src = readFileSync(join(process.cwd(), "app/demo/preschool/page.tsx"), "utf8");
    expect(src).not.toMatch(/from ["']next\/link["']/);
    expect(src).not.toMatch(/<Link\b/);
  });
});
