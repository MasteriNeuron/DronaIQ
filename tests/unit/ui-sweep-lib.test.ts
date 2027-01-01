import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { assertLoopbackUrl, findingsFor, pagesFromApp } from "../../scripts/qa/ui-sweep-lib.mjs";

describe("ui sweep: only ever talks to this computer", () => {
  it("accepts loopback addresses", () => {
    expect(assertLoopbackUrl("http://localhost:3000")).toBe("http://localhost:3000");
    expect(assertLoopbackUrl("http://127.0.0.1:3100/x")).toBe("http://127.0.0.1:3100");
  });
  it("refuses production, the database host, other machines and look-alikes", () => {
    for (const bad of ["https://dronaiq.in", "https://xqyzctohmtlvsaklcdfv.supabase.co", "http://192.168.1.20:3000", "http://localhost.evil.com", "not a url"]) {
      expect(() => assertLoopbackUrl(bad)).toThrow();
    }
  });
});

describe("ui sweep: which screens it opens", () => {
  it("drops route groups and dynamic or private folders, and skips non-school areas", () => {
    const root = mkdtempSync(join(tmpdir(), "app-"));
    const page = (...segs: string[]) => {
      const d = join(root, ...segs);
      mkdirSync(d, { recursive: true });
      writeFileSync(join(d, "page.tsx"), "export default function P(){return null}");
    };
    page("(app)", "dashboard");
    page("admin", "fees");
    page("admin", "fees", "[id]");
    page("admin", "_private");
    page("api", "v1", "x");
    page("hq", "billing");
    page("login");
    page("portal", "parent");
    expect(pagesFromApp(root)).toEqual(["/admin/fees", "/dashboard", "/portal/parent"]);
  });
});

describe("ui sweep: what counts as a finding", () => {
  const clean = { text: "Fee structures are listed below for the current year.", overflowX: null, status: 200, finalPath: "/a", wantedPath: "/a", consoleErrors: [], cspViolations: [], badApi: [], stuckLoading: false };
  it("a clean page has none", () => expect(findingsFor(clean)).toEqual([]));
  it("flags raw undefined, NaN and object text", () => {
    expect(findingsFor({ ...clean, text: "Total: NaN paid, 3 of undefined" }).join()).toMatch(/NaN|undefined/);
    expect(findingsFor({ ...clean, text: "Owner: [object Object] and more text here to pass length" }).join()).toMatch(/object Object/);
  });
  it("flags raw ids a person should not see", () => {
    const f = findingsFor({ ...clean, text: "Assigned to 3f2b8c1e-4a5d-4e6f-8a9b-0c1d2e3f4a5b in the table below, thanks" });
    expect(f.join()).toMatch(/raw id/);
  });
  it("flags sideways scroll on a phone, with the element that causes it", () => {
    const f = findingsFor({ ...clean, overflowX: { scroll: 820, client: 390, culprits: ["table.w-full to 820px"] } });
    expect(f.join()).toMatch(/820px wide in a 390px window.*table/);
  });
  it("flags a crashed page, an empty page, a lost session, CSP and failing API calls", () => {
    expect(findingsFor({ ...clean, status: 500 }).join()).toMatch(/500/);
    expect(findingsFor({ ...clean, text: "" }).join()).toMatch(/empty/);
    expect(findingsFor({ ...clean, finalPath: "/login", wantedPath: "/admin/x" }).join()).toMatch(/sign-in/);
    expect(findingsFor({ ...clean, cspViolations: ["style-src blocked inline"] }).join()).toMatch(/CSP/);
    expect(findingsFor({ ...clean, badApi: ["500 GET /api/v1/x"] }).join()).toMatch(/API 500/);
  });
});
