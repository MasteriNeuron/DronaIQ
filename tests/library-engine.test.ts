import { describe, expect, it } from "vitest";
import {
  calculateOverdueFinePaise,
  checkLoanEligibility,
  exportOverdueLoansCsv,
  formatOpacBook,
} from "@/lib/modules/library/engine";

describe("library engine", () => {
  it("computes integer-paise overdue fines with grace days and max cap", () => {
    // Returned on or before due date -> 0 fine
    expect(
      calculateOverdueFinePaise({
        dueOn: "2026-11-20",
        returnedOn: "2026-11-20",
        finePerDayPaise: 500,
      }),
    ).toEqual({ days_late_raw: 0, chargeable_days: 0, fine_paise: 0 });

    // 7 days late, 2 grace days, ₹5/day (500 paise) -> 5 * 500 = 2500 paise
    expect(
      calculateOverdueFinePaise({
        dueOn: "2026-11-10",
        returnedOn: "2026-11-17",
        finePerDayPaise: 500,
        graceDays: 2,
      }),
    ).toEqual({ days_late_raw: 7, chargeable_days: 5, fine_paise: 2_500 });

    // Capped at ₹20 (2000 paise)
    expect(
      calculateOverdueFinePaise({
        dueOn: "2026-11-01",
        returnedOn: "2026-11-20",
        finePerDayPaise: 500,
        graceDays: 0,
        maxFinePaise: 2_000,
      }),
    ).toEqual({ days_late_raw: 19, chargeable_days: 19, fine_paise: 2_000 });
  });

  it("blocks reference-only books, zero availability, and borrowers over loan limits", () => {
    expect(
      checkLoanEligibility({
        isReferenceOnly: true,
        availableCopies: 4,
        borrowerType: "student",
        activeLoanCount: 0,
      }).ok,
    ).toBe(false);

    expect(
      checkLoanEligibility({
        isReferenceOnly: false,
        availableCopies: 0,
        borrowerType: "staff",
        activeLoanCount: 1,
      }).ok,
    ).toBe(false);

    // Student default limit = 3
    expect(
      checkLoanEligibility({
        isReferenceOnly: false,
        availableCopies: 2,
        borrowerType: "student",
        activeLoanCount: 3,
      }).ok,
    ).toBe(false);

    // Staff default limit = 5
    expect(
      checkLoanEligibility({
        isReferenceOnly: false,
        availableCopies: 2,
        borrowerType: "staff",
        activeLoanCount: 3,
      }),
    ).toEqual({ ok: true, limit: 5 });
  });

  it("formats OPAC availability status and defuses formula injection in overdue CSV", () => {
    const opac = formatOpacBook({
      id: "b1",
      isbn: "978-0131103627",
      title: "Oxford Dictionary",
      author: "Oxford Press",
      category: "reference",
      language: "en",
      shelf_location: "REF-1",
      total_copies: 2,
      available_copies: 2,
      is_reference_only: true,
      digital_storage_key: null,
    });
    expect(opac.can_borrow).toBe(false);
    expect(opac.availability_status).toBe("reference_only");

    const csv = exportOverdueLoansCsv([
      {
        loan_id: "loan-1",
        accession_no: "=ACC-001",
        book_title: "+CMD|' /C calc'!A0",
        borrower_type: "student",
        borrower_ref: "stu-1",
        due_on: "2026-11-15",
        days_overdue: 10,
        estimated_fine_paise: 5_000,
      },
    ]);
    expect(csv).toContain("'=ACC-001");
    expect(csv).toContain("'+CMD|' /C calc'!A0");
    expect(csv).toContain("50.00");
  });
});
