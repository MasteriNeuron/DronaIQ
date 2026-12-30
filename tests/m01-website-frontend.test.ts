import { describe, expect, it, vi, beforeEach } from "vitest";
import {
  formatBytes,
  formatDurationSeconds,
  isPrincipal,
  siteFetch,
  SiteApiError,
  validateDateRange,
} from "@/app/admin/(console)/website/_lib/api";

describe("Module 1 Website Frontend utilities & API contracts", () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it("identifies principal and super_admin roles for gated actions", () => {
    expect(isPrincipal("principal")).toBe(true);
    expect(isPrincipal("super_admin")).toBe(true);
    expect(isPrincipal("admin_staff")).toBe(false);
    expect(isPrincipal("teacher")).toBe(false);
    expect(isPrincipal("accountant")).toBe(false);
  });

  it("formats byte sizes cleanly", () => {
    expect(formatBytes(null)).toBe("—");
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(2048)).toBe("2.0 KB");
    expect(formatBytes(5 * 1024 * 1024)).toBe("5.00 MB");
  });

  it("formats queued durations cleanly", () => {
    expect(formatDurationSeconds(null)).toBe("None waiting");
    expect(formatDurationSeconds(42)).toBe("42s");
    expect(formatDurationSeconds(125)).toBe("2m 5s");
    expect(formatDurationSeconds(3665)).toBe("1h 1m");
  });

  it("validates analytics & attribution date ranges up to 366 days", () => {
    expect(validateDateRange("2026-11-01", "2026-11-30")).toBeNull();
    expect(validateDateRange("2026-01-01", "2027-01-02")).toBeNull();
    expect(validateDateRange("2026-11-30", "2026-11-01")).toContain("earlier");
    expect(validateDateRange("2025-01-01", "2026-12-31")).toContain("366");
    expect(validateDateRange("not-a-date", "2026-11-30")).toContain("YYYY-MM-DD");
  });

  it("returns parsed JSON from siteFetch on 2xx responses", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ items: [{ id: "1", hostname: "www.school.edu.in" }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const data = await siteFetch<{ items: Array<{ id: string; hostname: string }> }>("/api/v1/site/domains");
    expect(data.items).toHaveLength(1);
    expect(data.items[0]?.hostname).toBe("www.school.edu.in");
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/v1/site/domains",
      expect.objectContaining({ credentials: "same-origin" }),
    );
  });

  it("throws SiteApiError with server message on non-2xx responses", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: "forbidden", message: "Principal role required", code: "42501" }), {
          status: 403,
          headers: { "Content-Type": "application/json" },
        }),
      ),
    );

    await expect(siteFetch("/api/v1/site/domains", { method: "POST", body: JSON.stringify({ hostname: "a.edu.in" }) })).rejects.toMatchObject({
      name: "SiteApiError",
      status: 403,
      message: "Principal role required",
      code: "42501",
    });
  });

  it("handles non-JSON error responses safely", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("Service unavailable", { status: 503 })),
    );

    await expect(siteFetch("/api/v1/site/analytics/settings")).rejects.toBeInstanceOf(SiteApiError);
  });
});
