import { describe, expect, it } from "vitest";
import { lowerCode, ALL_DAYS } from "../../app/admin/(console)/cafeteria/_lib/codes";
import { windowSave, planSave, recipeSave, variantSave } from "../../lib/modules/cafeteria/schemas";

describe("cafeteria codes and days match the database", () => {
  it("lowerCode makes a database-safe code", () => {
    expect(lowerCode(" Lunch 1 ")).toBe("lunch_1");
    expect(lowerCode("HOSTEL-FULL")).toBe("hostel_full");
    expect(lowerCode("Rec.Dal!")).toBe("rec_dal");
  });
  it("days are 1 to 7", () => {
    expect(ALL_DAYS).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(windowSave.safeParse({ code: "lunch", days: [0] }).success).toBe(false);
    expect(windowSave.safeParse({ code: "lunch", days: [1, 7] }).success).toBe(true);
    expect(planSave.safeParse({ code: "hostel_full", days: [0, 1] }).success).toBe(false);
  });
  it("uppercase codes are refused with a reason, not a vague database error", () => {
    for (const r of [windowSave.safeParse({ code: "LUNCH" }), planSave.safeParse({ code: "HOSTEL-FULL" }), recipeSave.safeParse({ code: "REC-DAL" }), variantSave.safeParse({ code: "Big" })]) {
      expect(r.success).toBe(false);
    }
    expect(windowSave.safeParse({ code: "lunch", status: "retired" }).success).toBe(true);
  });
});
