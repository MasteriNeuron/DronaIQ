import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** Platform hardening: every cron route is scheduled in the deploy guide, is behind the cron secret, and the secret is documented. */
const CRON = join(process.cwd(), "app", "api", "cron");
const doc = readFileSync(join(process.cwd(), "docs", "DEPLOY_MILESWEB.md"), "utf8");
const routes = readdirSync(CRON, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);

describe("cron jobs", () => {
  it("there are routes to check", () => { expect(routes.length).toBeGreaterThanOrEqual(17); });
  it.each(routes)("%s is in the deploy guide, with a 5-field schedule where the guide uses a schedule table", (name) => {
    const re = new RegExp(`/api/cron/${name}(?![\\w-])`);
    const line = doc.split("\n").find((l) => re.test(l));
    expect(line, `no mention of /api/cron/${name}`).toBeTruthy();
    if (line!.trimStart().startsWith("|")) expect(line).toMatch(/\|\s*`(\S+ \S+ \S+ \S+ \S+)`[^|]*\|/);
  });
  it.each(routes)("%s refuses a request without the cron secret", (name) => {
    const src = readFileSync(join(CRON, name, "route.ts"), "utf8");
    expect(src).toMatch(/cronAuthorized\(|process\.env\.CRON_SECRET/); expect(src).toMatch(/401/);
  });
  it("the secret and the delivery settings the outbox needs are documented", () => {
    for (const v of ["CRON_SECRET", "AUDIT_IP_HASH_SECRET", "EMAIL_FROM"]) expect(doc).toContain(v);
  });
  it("the communication outbox job runs every minute, because Module 4 verification codes depend on it", () => {
    const row = doc.split("\n").find((l) => l.includes("/api/cron/comms-outbox"))!;
    expect(row).toMatch(/`\* \* \* \* \*`/);
  });
});
