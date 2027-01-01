import { expect, type Page, type Response } from "@playwright/test";

const BLOCKED_FONT_HOSTS = new Set([
  ["fonts", "googleapis", "com"].join("."),
  ["fonts", "gstatic", "com"].join("."),
]);

export interface RuntimeMonitor {
  consoleErrors: string[];
  pageErrors: string[];
  serverErrors: { url: string; status: number }[];
  externalFontRequests: string[];
  assertClean: () => void;
}

export function attachRuntimeMonitors(page: Page): RuntimeMonitor {
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  const serverErrors: { url: string; status: number }[] = [];
  const externalFontRequests: string[] = [];

  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => {
    pageErrors.push(err.message);
  });
  page.on("request", (req) => {
    try {
      const host = new URL(req.url()).hostname.toLowerCase();
      if (BLOCKED_FONT_HOSTS.has(host)) externalFontRequests.push(req.url());
    } catch {
      /* ignore non-URL request strings */
    }
  });
  page.on("response", (res: Response) => {
    if (res.status() >= 500) {
      serverErrors.push({ url: res.url(), status: res.status() });
    }
  });

  return {
    consoleErrors,
    pageErrors,
    serverErrors,
    externalFontRequests,
    assertClean() {
      expect(pageErrors, "Uncaught browser page errors").toEqual([]);
      expect(consoleErrors, "Browser console.error entries").toEqual([]);
      expect(serverErrors, "HTTP 5xx responses").toEqual([]);
      expect(externalFontRequests, "External Google Fonts requests (DEF-SHARED-001 regression)").toEqual([]);
    },
  };
}

export async function assertNoHorizontalOverflow(page: Page, contextLabel: string): Promise<void> {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    metrics.scrollWidth,
    `Horizontal overflow detected on ${contextLabel}: scrollWidth=${metrics.scrollWidth} > innerWidth=${metrics.innerWidth}`,
  ).toBeLessThanOrEqual(metrics.innerWidth + 1);
}

export async function signInAsAdmin(
  page: Page,
  email: string,
  password: string,
  nextPath = "/admin",
): Promise<void> {
  await page.goto(`/admin/login?next=${encodeURIComponent(nextPath)}`, { waitUntil: "domcontentloaded" });
  const passwordForm = page.locator("form").filter({ has: page.locator('input[name="password"]') });
  await expect(passwordForm).toBeVisible();
  await passwordForm.locator('input[name="email"]').fill(email);
  await passwordForm.locator('input[name="password"]').fill(password);
  await passwordForm.getByRole("button", { name: "Sign in" }).click();
}
