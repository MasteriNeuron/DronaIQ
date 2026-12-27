import { describe, expect, it } from "vitest";
import { istToday } from "@/lib/admin/format";

describe("istToday (the school's calendar day)", () => {
  const at = (iso: string) => istToday(Date.parse(iso));
  it("is already the new day just after India's midnight, while UTC is still on the old one", () => {
    expect(at("2026-12-26T18:30:00Z")).toBe("2026-12-27"); // 00:00 IST
    expect(at("2026-12-26T18:29:59Z")).toBe("2026-12-26"); // 23:59:59 IST
  });
  it("does not change at 05:30 IST, when the UTC day rolls over", () => {
    expect(at("2026-12-26T23:59:59Z")).toBe("2026-12-27");
    expect(at("2026-12-27T00:00:00Z")).toBe("2026-12-27");
  });
  it("turns the month and the year at India's midnight", () => {
    expect(at("2027-02-28T18:30:00Z")).toBe("2027-03-01");
    expect(at("2026-12-31T18:30:00Z")).toBe("2027-01-01");
  });
});
