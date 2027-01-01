import { describe, expect, it } from "vitest";
import { summariseDashboard } from "../../app/admin/(console)/cafeteria/_lib/dashboard";

describe("cafeteria dashboard summary", () => {
  it("reads the real server shape", () => {
    const s = summariseDashboard({
      today: "2027-01-01", closed_today: false,
      sales_today: { orders: 4, sales_paise: 12500 },
      meals_today: { lunch: 30, breakfast: 12 },
      open_shifts: [{ shift_id: "a" }, { shift_id: "b" }],
      productions_today: { planned: 1, ready: 2 },
      stock_short_for_today: ["Rice"],
      pending_refunds: 2, shifts_to_review: 1, enrolments_ending_7_days: 3, documents_expiring_30_days: 0,
    });
    expect(s).toMatchObject({ salesPaise: 12500, orders: 4, mealsIssued: 42, openShifts: 2, productions: 3, pendingRefunds: 2, shiftsToReview: 1 });
    expect(s.alerts.map((a) => a.kind)).toEqual(["Stock short", "Shifts to review", "Meal plans ending"]);
  });
  it("copes with hidden (null) sections and junk", () => {
    const s = summariseDashboard({ sales_today: null, meals_today: null, open_shifts: null, closed_today: true });
    expect(s).toMatchObject({ salesPaise: 0, mealsIssued: 0, openShifts: 0 });
    expect(s.alerts[0]?.kind).toBe("Closed today");
    expect(summariseDashboard(null).orders).toBe(0);
  });
});
