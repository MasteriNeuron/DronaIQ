import { describe, expect, it } from "vitest";
import { CafeteriaApiError, mapCafeteriaError } from "../../app/admin/(console)/cafeteria/_lib/api";

describe("cafeteria 409 messages", () => {
  it("shows the server's plain duplicate message", () => {
    const e = new CafeteriaApiError(409, "conflict", "That already exists. Change the code or name and try again.");
    expect(mapCafeteriaError(e)).toBe("That already exists. Change the code or name and try again.");
  });
  it("keeps the stale-version text when the server gave no reason", () => {
    expect(mapCafeteriaError(new CafeteriaApiError(409, "conflict", "Request failed (409)"))).toMatch(/modified by another user/);
    expect(mapCafeteriaError(new CafeteriaApiError(409, "version_conflict", "x"))).toMatch(/modified by another user/);
  });
});
