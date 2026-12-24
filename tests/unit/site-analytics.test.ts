import { describe, it, expect } from "vitest";
import { beacon, deviceClass, optedOut, visitorHash } from "@/lib/modules/site-analytics/collect";
import { settingsInput, topQuery } from "@/lib/modules/site-analytics/schemas";

describe("analytics collection", () => {
  it("classifies devices without keeping the agent", () => {
    expect(deviceClass("Mozilla/5.0 (iPhone; CPU iPhone OS 17) Mobile")).toBe("mobile");
    expect(deviceClass("Mozilla/5.0 (iPad; CPU OS 17)")).toBe("tablet");
    expect(deviceClass("Mozilla/5.0 (Windows NT 10.0) Chrome/120")).toBe("desktop");
    expect(deviceClass("Googlebot/2.1")).toBe("bot");
    expect(deviceClass(null)).toBe("unknown");
  });
  it("honors Do Not Track and Global Privacy Control", () => {
    expect(optedOut(new Headers({ dnt: "1" }))).toBe(true);
    expect(optedOut(new Headers({ "sec-gpc": "1" }))).toBe(true);
    expect(optedOut(new Headers())).toBe(false);
  });
  it("visitor hash rotates by day, school and visitor, and needs a secret", () => {
    const h = (d: string, t: string, ip: string) => visitorHash("s", d, t, ip, "ua");
    expect(h("2026-12-19", "t1", "1.1.1.1")).toMatch(/^[0-9a-f]{32}$/);
    expect(h("2026-12-19", "t1", "1.1.1.1")).toBe(h("2026-12-19", "t1", "1.1.1.1"));
    expect(h("2026-12-20", "t1", "1.1.1.1")).not.toBe(h("2026-12-19", "t1", "1.1.1.1"));
    expect(h("2026-12-19", "t2", "1.1.1.1")).not.toBe(h("2026-12-19", "t1", "1.1.1.1"));
    expect(visitorHash(undefined, "d", "t", "ip", null)).toBeNull();
  });
  it("accepts only known events and no extra fields", () => {
    expect(beacon.safeParse({ event: "page_view", page: "about" }).success).toBe(true);
    expect(beacon.safeParse({ event: "keylog" }).success).toBe(false);
    expect(beacon.safeParse({ event: "page_view", user_id: "x" }).success).toBe(false);
  });
  it("validates settings and report queries", () => {
    expect(settingsInput.safeParse({ mode: "aggregate_only", retention_days: 395 }).success).toBe(true);
    expect(settingsInput.safeParse({ mode: "everything", retention_days: 395 }).success).toBe(false);
    expect(settingsInput.safeParse({ mode: "off", retention_days: 5 }).success).toBe(false);
    expect(topQuery.safeParse({ dimension: "ip", from: "2026-01-01", to: "2026-01-02" }).success).toBe(false);
  });
});
