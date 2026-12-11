import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * School pages put their colours (and the preview swatches) in a <style> carrying the request's CSP nonce. A client-side
 * navigation (next/link) to a page with different colours brings a new nonce that the already-loaded page's policy
 * rejects, so the colours and swatches go blank. Links that change the design must be plain links (full page loads).
 */
const src = (p: string) => readFileSync(join(process.cwd(), p), "utf8");

describe("links that change a page's design do full page loads", () => {
  it("components/site/SitePreview.tsx does not use next/link", () => {
    expect(src("components/site/SitePreview.tsx")).not.toMatch(/from ["']next\/link["']/);
    expect(src("components/site/SitePreview.tsx")).not.toMatch(/<Link\b/);
  });
});
