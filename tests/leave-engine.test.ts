import { describe, expect, it } from "vitest";
import {
  calculateLeaveDays,
  canCancelLeaveRequest,
  checkLeaveBalanceSufficiency,
  hasLeaveDateOverlap,
  type LeaveDateRange,
} from "@/lib/modules/leave/engine";

describe("leave engine", () => {
  it("calculates full-day inclusive counts and half-day leave counts", () => {
    expect(calculateLeaveDays("2026-11-10", "2026-11-10", false)).toEqual({ ok: true, days: 1 });
    expect(calculateLeaveDays("2026-11-10", "2026-11-12", false)).toEqual({ ok: true, days: 3 });
    expect(calculateLeaveDays("2026-11-10", "2026-11-10", true)).toEqual({ ok: true, days: 0.5 });

    // Half-day spanning multiple days rejected
    expect(calculateLeaveDays("2026-11-10", "2026-11-11", true).ok).toBe(false);
    // Inverted date range rejected
    expect(calculateLeaveDays("2026-11-15", "2026-11-10", false).ok).toBe(false);
  });

  it("detects overlapping leave date ranges while ignoring rejected/cancelled", () => {
    const existing: LeaveDateRange[] = [
      { id: "r1", starts_on: "2026-12-01", ends_on: "2026-12-03", status: "approved" },
      { id: "r2", starts_on: "2026-12-10", ends_on: "2026-12-12", status: "rejected" },
      { id: "r3", starts_on: "2026-12-15", ends_on: "2026-12-16", status: "cancelled" },
    ];

    expect(hasLeaveDateOverlap({ starts_on: "2026-12-03", ends_on: "2026-12-05" }, existing)).toBe(true);
    expect(hasLeaveDateOverlap({ starts_on: "2026-12-02", ends_on: "2026-12-02" }, existing)).toBe(true);
    expect(hasLeaveDateOverlap({ starts_on: "2026-12-04", ends_on: "2026-12-05" }, existing)).toBe(false);
    expect(hasLeaveDateOverlap({ starts_on: "2026-12-10", ends_on: "2026-12-11" }, existing)).toBe(false);
    expect(hasLeaveDateOverlap({ starts_on: "2026-12-15", ends_on: "2026-12-15" }, existing)).toBe(false);
  });

  it("checks balance sufficiency and allows lwp without quota", () => {
    expect(
      checkLeaveBalanceSufficiency({
        leaveType: "cl",
        requestedDays: 2.5,
        allocatedDays: 8,
        carriedForwardDays: 1,
        usedDays: 6,
      }),
    ).toEqual({ ok: true, remainingBefore: 3, remainingAfter: 0.5 });

    const insufficient = checkLeaveBalanceSufficiency({
      leaveType: "sl",
      requestedDays: 4,
      allocatedDays: 6,
      usedDays: 3,
    });
    expect(insufficient.ok).toBe(false);

    // LWP succeeds even with 0 allocated days
    expect(
      checkLeaveBalanceSufficiency({
        leaveType: "lwp",
        requestedDays: 10,
        allocatedDays: 0,
        usedDays: 0,
      }),
    ).toEqual({ ok: true, remainingBefore: null, remainingAfter: null });
  });

  it("enforces leave cancellation guard by role and status", () => {
    expect(canCancelLeaveRequest({ status: "pending", isOwner: true, actorRole: "teacher" }).ok).toBe(true);
    expect(canCancelLeaveRequest({ status: "approved", isOwner: true, actorRole: "teacher" })).toMatchObject({
      ok: false,
      statusCode: 403,
    });
    expect(canCancelLeaveRequest({ status: "approved", isOwner: false, actorRole: "principal" }).ok).toBe(true);
    expect(canCancelLeaveRequest({ status: "rejected", isOwner: true, actorRole: "principal" })).toMatchObject({
      ok: false,
      statusCode: 409,
    });
  });
});
