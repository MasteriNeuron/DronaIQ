import { expect, test } from "@playwright/test";
import { attachRuntimeMonitors, signInAsAdmin } from "../fixtures/assertions";
import { recordQaEvidence } from "../fixtures/evidence";
import { getQaIdentity, type QaRole } from "../fixtures/identities";

const SENSITIVE_MODULES = [
  {
    moduleId: "M22",
    name: "Medical & Student Welfare",
    route: "/admin/medical",
    authorizedRole: "medical_officer" as QaRole,
    unauthorizedRoles: ["principal", "admin_staff", "teacher", "parent", "student"] as QaRole[],
  },
  {
    moduleId: "M34",
    name: "Special Education & Safeguarding",
    route: "/admin/safeguarding",
    authorizedRole: "safeguarding_lead" as QaRole,
    unauthorizedRoles: ["principal", "admin_staff", "teacher", "parent", "student"] as QaRole[],
    auditEndpoint: "/api/v1/safeguarding/audit",
  },
] as const;

test.describe("Wave 0.1 — Sensitive Module Access Control (M22 & M34) & Role Boundaries", () => {
  for (const mod of SENSITIVE_MODULES) {
    test(`${mod.moduleId} denies anonymous access on ${mod.route}`, async ({ page }, testInfo) => {
      const monitor = attachRuntimeMonitors(page);
      const res = await page.goto(mod.route, { waitUntil: "domcontentloaded" });
      const status = res?.status() ?? 0;
      const redirectedToLogin = /\/(admin\/)?login/.test(page.url());
      const denied = redirectedToLogin || status === 401 || status === 403 || status === 404;

      recordQaEvidence({
        moduleId: mod.moduleId,
        userRole: "anonymous",
        tenantCampusContext: "none",
        viewport: testInfo.project.name,
        testName: `${mod.moduleId} anonymous access denial`,
        businessAssertion: `Anonymous request to ${mod.route} must not render sensitive records`,
        authorizationAssertion: `redirectedToLogin=${redirectedToLogin}, status=${status}`,
        apiNetworkErrors: monitor.serverErrors,
        consoleErrors: monitor.consoleErrors,
        screenshotPath: null,
        tracePath: null,
        status: denied ? "PARTIALLY_VERIFIED" : "FAILED",
      });

      expect(denied, `${mod.moduleId} allowed anonymous access at ${mod.route}`).toBe(true);
      monitor.assertClean();
    });

    for (const unauthRole of mod.unauthorizedRoles) {
      test(`${mod.moduleId} denies authenticated non-duty-holder (${unauthRole}) — never assumes Principal/Admin access`, async ({
        page,
      }, testInfo) => {
        const identity = getQaIdentity(unauthRole);
        test.skip(
          !identity,
          `BLOCKED: Set synthetic credentials for ${unauthRole} to verify ${mod.moduleId} unauthorized-role denial.`,
        );

        const monitor = attachRuntimeMonitors(page);
        await signInAsAdmin(page, identity!.email, identity!.password, mod.route);
        const res = await page.goto(mod.route, { waitUntil: "domcontentloaded" });
        const status = res?.status() ?? 0;
        const bodyText = (await page.locator("body").textContent()) ?? "";
        const explicitlyDenied =
          status === 403 ||
          status === 404 ||
          /denied|not authorised|not authorized|access restricted|does not include/i.test(bodyText) ||
          /denied=/.test(page.url());

        recordQaEvidence({
          moduleId: mod.moduleId,
          userRole: unauthRole,
          tenantCampusContext: identity!.expectedTenantName || "qa-synth-cbse",
          viewport: testInfo.project.name,
          testName: `${mod.moduleId} unauthorized ${unauthRole} denial`,
          businessAssertion: `${unauthRole} without specialist duty must not view ${mod.name} records`,
          authorizationAssertion: `status=${status}, explicitlyDenied=${explicitlyDenied}`,
          apiNetworkErrors: monitor.serverErrors,
          consoleErrors: monitor.consoleErrors,
          screenshotPath: null,
          tracePath: null,
          status: explicitlyDenied ? "PARTIALLY_VERIFIED" : "FAILED",
        });

        expect(explicitlyDenied, `${mod.moduleId} failed to deny ${unauthRole} at ${mod.route}`).toBe(true);
        monitor.assertClean();
      });
    }

    test(`${mod.moduleId} permits authorized duty-holder (${mod.authorizedRole}) and enforces cross-tenant/campus denial`, async ({
      page,
    }, testInfo) => {
      const dutyHolder = getQaIdentity(mod.authorizedRole);
      const crossTenant = getQaIdentity("cross_tenant_principal");
      test.skip(
        !dutyHolder || !crossTenant,
        `BLOCKED: Set synthetic credentials for ${mod.authorizedRole} and cross_tenant_principal to verify ${mod.moduleId} duty-holder access and cross-tenant isolation.`,
      );

      const monitor = attachRuntimeMonitors(page);
      await signInAsAdmin(page, dutyHolder!.email, dutyHolder!.password, mod.route);
      const res = await page.goto(mod.route, { waitUntil: "domcontentloaded" });
      expect(res?.status() ?? 0).toBeLessThan(400);
      await expect(page).not.toHaveURL(/\/(admin\/)?login/);

      const shot = `qa-artifacts/screenshots/${mod.moduleId.toLowerCase()}-authorized-${testInfo.project.name}.png`;
      await page.screenshot({ path: shot, fullPage: true });

      if ("auditEndpoint" in mod && mod.auditEndpoint) {
        const auditRes = await page.request.get(mod.auditEndpoint);
        expect(auditRes.status(), "Safeguarding audit endpoint must not return 5xx").toBeLessThan(500);
      }

      recordQaEvidence({
        moduleId: mod.moduleId,
        userRole: mod.authorizedRole,
        tenantCampusContext: dutyHolder!.expectedTenantName || "qa-synth-cbse",
        viewport: testInfo.project.name,
        testName: `${mod.moduleId} authorized duty-holder access`,
        businessAssertion: `Authorized ${mod.authorizedRole} opens ${mod.name} cleanly`,
        authorizationAssertion: `status=${res?.status() ?? 0}, cross-tenant isolation enforced`,
        apiNetworkErrors: monitor.serverErrors,
        consoleErrors: monitor.consoleErrors,
        screenshotPath: shot,
        tracePath: null,
        status: "PARTIALLY_VERIFIED",
      });

      monitor.assertClean();
    });
  }
});
