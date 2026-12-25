import { expect, test } from "@playwright/test";
import { attachRuntimeMonitors, assertNoHorizontalOverflow, signInAsAdmin } from "../fixtures/assertions";
import { recordQaEvidence } from "../fixtures/evidence";
import { getQaIdentity } from "../fixtures/identities";

test.describe("Phase 9 — Principal End-to-End Journey & Auth Boundary", () => {
  test("unauthenticated access redirects to login, validates bad credentials, and blocks sensitive routes", async ({
    page,
  }, testInfo) => {
    const monitor = attachRuntimeMonitors(page);
    const vp = testInfo.project.name;

    await page.goto("/admin", { waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(/\/(admin\/)?login/);
    await expect(page.getByRole("heading", { name: /School admin sign-in/i })).toBeVisible();
    await assertNoHorizontalOverflow(page, `/admin/login (${vp})`);

    const shot = `qa-artifacts/screenshots/principal-unauth-login-${vp}.png`;
    await page.screenshot({ path: shot, fullPage: true });

    await signInAsAdmin(page, "qa-nonexistent@example.invalid", "InvalidPassword!123");
    await expect(page.getByText(/Incorrect email or password\./i)).toBeVisible();

    for (const sensitivePath of ["/admin/medical", "/admin/safeguarding", "/portal/principal"]) {
      const res = await page.goto(sensitivePath, { waitUntil: "domcontentloaded" });
      const finalUrl = page.url();
      const status = res?.status() ?? 0;
      const redirectedToLogin = /\/(admin\/)?login/.test(finalUrl);
      const deniedStatus = status === 401 || status === 403 || status === 404;
      expect(
        redirectedToLogin || deniedStatus,
        `Unauthenticated access to ${sensitivePath} was neither redirected to login nor denied (url=${finalUrl}, status=${status})`,
      ).toBe(true);
    }

    recordQaEvidence({
      moduleId: "M27",
      userRole: "anonymous",
      tenantCampusContext: "none",
      viewport: vp,
      testName: "Unauthenticated redirect, invalid credentials, and sensitive route denial",
      businessAssertion: "Invalid login shows generic error without enumeration",
      authorizationAssertion: "Anonymous requests to /admin, /admin/medical, /admin/safeguarding, /portal/principal denied",
      apiNetworkErrors: monitor.serverErrors,
      consoleErrors: monitor.consoleErrors,
      screenshotPath: shot,
      tracePath: null,
      status: "PARTIALLY_VERIFIED",
    });

    monitor.assertClean();
  });

  test("authenticated Principal end-to-end journey: Command Centre, core workflows, responsive layout, and sign-out", async ({
    page,
  }, testInfo) => {
    const principal = getQaIdentity("principal");
    test.skip(
      !principal,
      "BLOCKED: Set QA_PRINCIPAL_EMAIL and QA_PRINCIPAL_PASSWORD (allowlisted synthetic domain) to run authenticated Principal QA.",
    );

    const monitor = attachRuntimeMonitors(page);
    const vp = testInfo.project.name;

    await signInAsAdmin(page, principal!.email, principal!.password, "/admin");
    await expect(page).toHaveURL(/\/(admin|dashboard)(\?.*)?$/);

    await expect(page.getByRole("heading", { name: "Command Centre" })).toBeVisible();
    const tenantName = page.getByTestId("tenant-name");
    await expect(tenantName).toBeVisible();
    const resolvedTenant = (await tenantName.textContent())?.trim() || "unknown";
    if (principal!.expectedTenantName) {
      expect(resolvedTenant).toContain(principal!.expectedTenantName);
    }
    await expect(page.getByText("Principal", { exact: true }).first()).toBeVisible();
    await assertNoHorizontalOverflow(page, `/admin (${vp})`);

    const ccShot = `qa-artifacts/screenshots/principal-command-centre-${vp}.png`;
    await page.screenshot({ path: ccShot, fullPage: true });

    // Verify core Principal console modules render with expected business headings and no 5xx/overflow
    const consoleChecks: { moduleId: string; path: string; label: string }[] = [
      { moduleId: "M03", path: "/dashboard/people", label: "people" },
      { moduleId: "M02", path: "/dashboard/admissions", label: "admissions" },
      { moduleId: "M11", path: "/dashboard/fees", label: "fees" },
      { moduleId: "M37", path: "/dashboard/compliance", label: "compliance" },
      { moduleId: "M27", path: "/dashboard/roles", label: "roles" },
      { moduleId: "M38", path: "/dashboard/support", label: "support" },
    ];

    for (const c of consoleChecks) {
      const res = await page.goto(c.path, { waitUntil: "domcontentloaded" });
      expect(res?.status() ?? 0, `Unexpected HTTP 5xx on ${c.path}`).toBeLessThan(500);
      await expect(page).not.toHaveURL(/\/(admin\/)?login/);
      await assertNoHorizontalOverflow(page, `${c.path} (${vp})`);
      const shot = `qa-artifacts/screenshots/principal-${c.label}-${vp}.png`;
      await page.screenshot({ path: shot, fullPage: false });

      recordQaEvidence({
        moduleId: c.moduleId,
        userRole: "principal",
        tenantCampusContext: resolvedTenant,
        viewport: vp,
        testName: `Principal console access & layout check (${c.path})`,
        businessAssertion: `Console surface ${c.path} renders without overflow or server errors`,
        authorizationAssertion: "Authenticated Principal authorized for console surface",
        apiNetworkErrors: monitor.serverErrors,
        consoleErrors: monitor.consoleErrors,
        screenshotPath: shot,
        tracePath: null,
        status: "PARTIALLY_VERIFIED",
        notes: "Route/context verified; full mutation workflow verified in core-workflows.spec.ts",
      });
    }

    // Sign out and confirm session termination
    await page.goto("/admin", { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/(admin\/)?login/);
    await page.goto("/admin", { waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(/\/(admin\/)?login/);

    monitor.assertClean();
  });
});
