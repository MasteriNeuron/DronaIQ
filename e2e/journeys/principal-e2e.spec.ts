import { expect, test } from "@playwright/test";
import { attachRuntimeMonitors, assertNoHorizontalOverflow, signInAsAdmin } from "../fixtures/assertions";
import { getQaIdentity } from "../fixtures/identities";

test.describe("Phase 9 — Principal End-to-End Journey & Auth Boundary", () => {
  test("unauthenticated access redirects to login, validates bad credentials, and blocks sensitive routes", async ({
    page,
  }, testInfo) => {
    const monitor = attachRuntimeMonitors(page);

    // 1. Unauthenticated /admin redirects to /admin/login (or /login)
    await page.goto("/admin", { waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(/\/(admin\/)?login/);
    await expect(page.getByRole("heading", { name: /School admin sign-in/i })).toBeVisible();
    await assertNoHorizontalOverflow(page, `/admin/login (${testInfo.project.name})`);

    await page.screenshot({
      path: `qa-artifacts/screenshots/principal-unauth-login-${testInfo.project.name}.png`,
      fullPage: true,
    });

    // 2. Invalid credentials produce generic error alert without account enumeration
    await signInAsAdmin(page, "qa-nonexistent@example.invalid", "InvalidPassword!123");
    await expect(page.getByText(/Incorrect email or password\./i)).toBeVisible();

    // 3. Sensitive routes (M22 Medical & M34 Safeguarding) must never expose data unauthenticated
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

    monitor.assertClean();
  });

  test("authenticated Principal journey across Command Centre, core console routes, responsive layout, and sign-out", async ({
    page,
  }, testInfo) => {
    const principal = getQaIdentity("principal");
    test.skip(
      !principal,
      "BLOCKED: Set QA_PRINCIPAL_EMAIL and QA_PRINCIPAL_PASSWORD for a synthetic staging Principal account to run authenticated QA.",
    );

    const monitor = attachRuntimeMonitors(page);
    const vp = testInfo.project.name;

    // 1. Authenticate via /admin/login
    await signInAsAdmin(page, principal!.email, principal!.password, "/admin");
    await expect(page).toHaveURL(/\/(admin|dashboard)(\?.*)?$/);

    // 2. Verify Command Centre, tenant context, and Principal role badge
    await expect(page.getByRole("heading", { name: "Command Centre" })).toBeVisible();
    const tenantName = page.getByTestId("tenant-name");
    await expect(tenantName).toBeVisible();
    if (principal!.expectedTenantName) {
      await expect(tenantName).toContainText(principal!.expectedTenantName);
    }
    await expect(page.getByText("Principal", { exact: true }).first()).toBeVisible();
    await assertNoHorizontalOverflow(page, `/admin (${vp})`);

    await page.screenshot({
      path: `qa-artifacts/screenshots/principal-command-centre-${vp}.png`,
      fullPage: true,
    });

    // 3. Traverse core Principal console surfaces and verify responsive layout + zero errors
    const routes: { path: string; label: string }[] = [
      { path: "/dashboard/people", label: "people" },
      { path: "/dashboard/admissions", label: "admissions" },
      { path: "/dashboard/fees", label: "fees" },
      { path: "/dashboard/compliance", label: "compliance" },
      { path: "/dashboard/roles", label: "roles" },
      { path: "/dashboard/support", label: "support" },
    ];

    for (const r of routes) {
      const res = await page.goto(r.path, { waitUntil: "domcontentloaded" });
      expect(res?.status() ?? 0, `Unexpected HTTP error on ${r.path}`).toBeLessThan(500);
      await expect(page).not.toHaveURL(/\/(admin\/)?login/);
      await assertNoHorizontalOverflow(page, `${r.path} (${vp})`);
      await page.screenshot({
        path: `qa-artifacts/screenshots/principal-${r.label}-${vp}.png`,
        fullPage: false,
      });
    }

    // 4. Sign out and verify session termination
    await page.goto("/admin", { waitUntil: "domcontentloaded" });
    await page.getByRole("button", { name: "Sign out" }).click();
    await expect(page).toHaveURL(/\/(admin\/)?login/);

    await page.goto("/admin", { waitUntil: "domcontentloaded" });
    await expect(page).toHaveURL(/\/(admin\/)?login/);

    monitor.assertClean();
  });
});
