import { describe, expect, it } from "vitest";
import { interviewSchema, postingSchema, rescheduleSchema } from "@/lib/modules/recruitment/hiring";

const id = "11111111-1111-4111-8111-111111111111";

describe("hiring date windows", () => {
  it("rejects an interview that ends before it starts, with a plain message", () => {
    const r = interviewSchema.safeParse({ template_id: id, mode: "video", starts_at: "2027-01-05T10:00:00Z", ends_at: "2027-01-05T09:00:00Z", panel: [{ user_id: id }] });
    expect(r.success).toBe(false);
    expect(JSON.stringify(r.error?.issues)).toContain("must end after it starts");
  });
  it("accepts a normal interview window", () => {
    expect(interviewSchema.safeParse({ template_id: id, mode: "video", starts_at: "2027-01-05T09:00:00Z", ends_at: "2027-01-05T10:00:00Z", panel: [{ user_id: id }] }).success).toBe(true);
  });
  it("rejects a reschedule and a posting with a reversed window", () => {
    expect(rescheduleSchema.safeParse({ starts_at: "2027-01-05T10:00:00Z", ends_at: "2027-01-05T10:00:00Z", reason: "clash with exam", expected_version: 1 }).success).toBe(false);
    expect(postingSchema.safeParse({ requisition_id: id, jd_id: id, form_id: id, vacancies: 1, opens_at: "2027-01-10T00:00:00Z", closes_at: "2027-01-01T00:00:00Z" }).success).toBe(false);
  });
});
