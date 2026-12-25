import { describe, it, expect } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { redactSecrets } from "../app/admin/(console)/integrations/_lib/api";

const ROOT = path.resolve(__dirname, "..");
const INT_DIR = path.join(ROOT, "app", "admin", "(console)", "integrations");

function walk(dir: string): string[] {
  const out: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...walk(full));
    else out.push(full);
  }
  return out;
}

describe("M30 Integrations & External Services Frontend Assurance", () => {
  it("guards layout with requireAdmin() server-side", () => {
    const layout = fs.readFileSync(path.join(INT_DIR, "(hub)", "layout.tsx"), "utf8");
    expect(layout).toContain("requireAdmin");
    expect(layout).not.toContain('"use client"');
  });

  it("maps all 29 verified M30 backend routes under /api/v1/integrations/**", () => {
    const apiSrc = fs.readFileSync(path.join(INT_DIR, "_lib", "api.ts"), "utf8");
    const expectedPaths = [
      "/api/v1/integrations/catalogue",
      "/api/v1/integrations/catalogue/${encodeURIComponent(key)}",
      "/api/v1/integrations/connections",
      "/api/v1/integrations/connections/${encodeURIComponent(id)}",
      "/api/v1/integrations/connections/${encodeURIComponent(id)}/status",
      "/api/v1/integrations/connections/${encodeURIComponent(id)}/decision",
      "/api/v1/integrations/connections/${encodeURIComponent(id)}/test",
      "/api/v1/integrations/connections/${encodeURIComponent(id)}/credentials",
      "/api/v1/integrations/connections/${encodeURIComponent(id)}/credentials/revoke",
      "/api/v1/integrations/connections/${encodeURIComponent(id)}/endpoints",
      "/api/v1/integrations/connections/${encodeURIComponent(id)}/subscriptions",
      "/api/v1/integrations/connections/${encodeURIComponent(id)}/mappings",
      "/api/v1/integrations/connections/${encodeURIComponent(id)}/sync",
      "/api/v1/integrations/endpoints",
      "/api/v1/integrations/endpoints/${encodeURIComponent(id)}/status",
      "/api/v1/integrations/subscriptions",
      "/api/v1/integrations/subscriptions/${encodeURIComponent(id)}/status",
      "/api/v1/integrations/deliveries",
      "/api/v1/integrations/deliveries/${encodeURIComponent(id)}/requeue",
      "/api/v1/integrations/deliveries/${encodeURIComponent(id)}/discard",
      "/api/v1/integrations/inbound",
      "/api/v1/integrations/sync",
      "/api/v1/integrations/sync/${encodeURIComponent(id)}/run",
      "/api/v1/integrations/sync/${encodeURIComponent(id)}/runs",
      "/api/v1/integrations/mappings/preview",
      "/api/v1/integrations/health",
      "/api/v1/integrations/incidents",
      "/api/v1/integrations/usage",
      "/api/v1/integrations/events",
    ];
    for (const p of expectedPaths) {
      expect(apiSrc).toContain(p);
    }
  });

  it("enforces strict CSP (zero inline style={{}}, <style>, or dangerouslySetInnerHTML)", () => {
    const tsFiles = walk(INT_DIR).filter((f) => f.endsWith(".ts") || f.endsWith(".tsx"));
    expect(tsFiles.length).toBeGreaterThanOrEqual(10);
    for (const f of tsFiles) {
      const src = fs.readFileSync(f, "utf8");
      expect(src, `inline style in ${f}`).not.toMatch(/style\s*=\s*\{\{/);
      expect(src, `<style> tag in ${f}`).not.toMatch(/<style[\s>]/);
      expect(src, `dangerouslySetInnerHTML in ${f}`).not.toContain("dangerouslySetInnerHTML");
    }
  });

  it("redacts any secret, token, password, or signing secret fields before UI rendering", () => {
    const sample = {
      id: "conn-1",
      kind: "webhook_secret",
      api_key: "rzp_live_SUPERSECRET",
      webhook_secret: "whsec_123456",
      nested: { oauth_token: "ya29.secret", password: "pw", label: "Primary" },
    };
    const sanitized = redactSecrets(sample);
    expect(sanitized.kind).toBe("webhook_secret");
    expect(sanitized.api_key).toBe("[REDACTED]");
    expect(sanitized.webhook_secret).toBe("[REDACTED]");
    expect(sanitized.nested.oauth_token).toBe("[REDACTED]");
    expect(sanitized.nested.password).toBe("[REDACTED]");
    expect(sanitized.nested.label).toBe("Primary");
  });

  it("uses write-only password inputs and never calls createAdminClient directly", () => {
    const connSrc = fs.readFileSync(
      path.join(INT_DIR, "_components", "ConnectionsClient.tsx"),
      "utf8",
    );
    expect(connSrc).toContain('type="password"');
    expect(connSrc).toContain('autoComplete="new-password"');
    expect(connSrc).toContain('setCredSecret("")');

    const tsFiles = walk(INT_DIR).filter((f) => f.endsWith(".ts") || f.endsWith(".tsx"));
    for (const f of tsFiles) {
      const src = fs.readFileSync(f, "utf8");
      expect(src).not.toContain("createAdminClient");
    }
  });
});
