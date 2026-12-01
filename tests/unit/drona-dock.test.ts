import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { isCurrentHref } from "@/components/nav/current";
import { PORTAL_DOCK } from "@/components/portal-nav/dock";

const ROOT = process.cwd();
/** /dashboard/x is served by app/admin/(console)/x; /portal/x by app/portal/x */
const pageFor = (path: string) => {
  const clean = path.split("#")[0]!;
  const rel = clean.startsWith("/dashboard") ? clean.replace(/^\/dashboard/, "admin/(console)") : clean.slice(1);
  return join(ROOT, "app", rel, "page.tsx");
};

describe("phone dock", () => {
  it("gives every role portal four tabs, starting at its home, each pointing at a real page", () => {
    for (const [home, tabs] of Object.entries(PORTAL_DOCK)) {
      expect(tabs.length, home).toBe(4);
      expect(tabs[0]!.href).toBe(home);
      for (const t of tabs) {
        expect(existsSync(pageFor(t.href)), `${home} -> ${t.href}`).toBe(true);
        expect(t.label.length, t.href).toBeLessThanOrEqual(10);
      }
    }
  });

  it("marks the current tab: home only on itself, sections never, sub-pages under their page", () => {
    expect(isCurrentHref("/portal/parent", "/portal/parent", "/portal/parent")).toBe(true);
    expect(isCurrentHref("/portal/parent/fees", "/portal/parent", "/portal/parent")).toBe(false);
    expect(isCurrentHref("/portal/parent/fees", "/portal/parent/fees", "/portal/parent")).toBe(true);
    expect(isCurrentHref("/portal/parent", "/portal/parent#circulars", "/portal/parent")).toBe(false);
    expect(isCurrentHref("/dashboard/people/new", "/dashboard/people", "/dashboard")).toBe(true);
    expect(isCurrentHref("/dashboard/people", "/dashboard", "/dashboard")).toBe(false);
  });

  it("replaces the old hamburger drawer and the per-page bottom bars, and never uses inline styles (the CSP blocks them)", () => {
    const shell = readFileSync(join(ROOT, "components/portal/PortalShell.tsx"), "utf8");
    expect(shell).toContain("<DronaDock");
    expect(shell).not.toContain("Open navigation menu");
    for (const f of ["app/portal/parent/ParentDashboardClient.tsx", "app/portal/student/StudentDashboardClient.tsx"]) expect(readFileSync(join(ROOT, f), "utf8")).not.toMatch(/quick sections/);
    expect(readFileSync(join(ROOT, "components/nav/DronaDock.tsx"), "utf8")).not.toMatch(/style=\{/);
  });

  it("keeps the fixture pages behind DQ_UI_FIXTURES", () => {
    expect(readFileSync(join(ROOT, "app/dev/dock/[view]/page.tsx"), "utf8")).toMatch(/DQ_UI_FIXTURES !== "1"\) notFound\(\)/);
  });
});
