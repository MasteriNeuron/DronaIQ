import { afterEach, describe, expect, it, vi } from "vitest";
import { todayIsoDate } from "@/app/admin/(console)/hostel/_lib/api";

describe("hostel screens: today is the Indian calendar day", () => {
  afterEach(() => vi.useRealTimers());
  it.each([
    ["2026-12-26T23:07:00Z", "2026-12-27"], // 04:37 IST, the hour GitHub run 237 failed in
    ["2026-12-26T18:29:59Z", "2026-12-26"],
    ["2026-12-26T18:30:00Z", "2026-12-27"],
  ])("%s is %s", (now, day) => {
    vi.useFakeTimers(); vi.setSystemTime(new Date(now));
    expect(todayIsoDate()).toBe(day);
  });
});
