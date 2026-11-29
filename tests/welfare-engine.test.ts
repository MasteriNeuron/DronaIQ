import { describe, expect, it } from "vitest";
import {
  calculateBmi,
  evaluateInfirmaryTriage,
  initialDisciplineStatus,
  validateDisciplineReview,
  validateScholarshipDecision,
} from "@/lib/modules/welfare/engine";
import { createScholarshipSchema } from "@/lib/modules/welfare/schemas";

describe("welfare engine", () => {
  it("calculates BMI accurately and returns null for missing/invalid inputs", () => {
    expect(calculateBmi(160, 51.2)).toEqual({ bmi: 20, category: "normal" });
    expect(calculateBmi(170, 50)).toEqual({ bmi: 17.3, category: "underweight" });
    expect(calculateBmi(165, 72)).toEqual({ bmi: 26.4, category: "overweight" });
    expect(calculateBmi(160, 82)).toEqual({ bmi: 32, category: "obese" });

    expect(calculateBmi(null, 50)).toBeNull();
    expect(calculateBmi(160, 0)).toBeNull();
  });

  it("flags high fever (>= 38.0°C) or hospital/home outcome for immediate parent alert", () => {
    expect(
      evaluateInfirmaryTriage({ temperatureC: 38.4, outcome: "rested_in_infirmary" }),
    ).toMatchObject({ needs_immediate_parent_alert: true });

    expect(
      evaluateInfirmaryTriage({ temperatureC: 37.0, outcome: "referred_to_hospital" }),
    ).toMatchObject({ needs_immediate_parent_alert: true });

    expect(
      evaluateInfirmaryTriage({ temperatureC: 36.8, outcome: "returned_to_class" }),
    ).toEqual({ needs_immediate_parent_alert: false, reasons: [] });
  });

  it("routes serious discipline incidents to principal review and blocks non-principal resolution", () => {
    expect(initialDisciplineStatus("serious")).toBe("under_principal_review");
    expect(initialDisciplineStatus("minor")).toBe("logged");

    expect(
      validateDisciplineReview({
        currentStatus: "under_principal_review",
        nextStatus: "resolved",
        severity: "serious",
        actorRole: "teacher",
      }),
    ).toMatchObject({ ok: false, statusCode: 403 });

    expect(
      validateDisciplineReview({
        currentStatus: "resolved",
        nextStatus: "dismissed",
        severity: "minor",
        actorRole: "principal",
      }),
    ).toMatchObject({ ok: false, statusCode: 409 });

    expect(
      validateDisciplineReview({
        currentStatus: "under_principal_review",
        nextStatus: "resolved",
        severity: "serious",
        actorRole: "principal",
      }),
    ).toEqual({ ok: true });
  });

  it("validates scholarship decisions and rejects external URLs in supporting documents", () => {
    expect(
      validateScholarshipDecision({
        currentStatus: "applied",
        decision: "approve",
        actorRole: "accountant",
      }),
    ).toMatchObject({ ok: false, statusCode: 403 });

    expect(
      validateScholarshipDecision({
        currentStatus: "applied",
        decision: "approve",
        actorRole: "principal",
      }),
    ).toEqual({ ok: true, nextStatus: "approved" });

    expect(
      validateScholarshipDecision({
        currentStatus: "approved",
        decision: "revoke",
        actorRole: "principal",
        decisionNote: "",
      }),
    ).toMatchObject({ ok: false, statusCode: 422 });

    expect(
      validateScholarshipDecision({
        currentStatus: "approved",
        decision: "revoke",
        actorRole: "principal",
        decisionNote: "Student transferred out of school",
      }),
    ).toEqual({ ok: true, nextStatus: "revoked" });

    const badDoc = createScholarshipSchema.safeParse({
      academic_session_id: "11111111-1111-4111-8111-111111111111",
      student_id: "22222222-2222-4222-8222-222222222222",
      scheme_name: "Merit Grant",
      scholarship_type: "merit",
      amount_paise: 500_000,
      supporting_doc_storage_key: "https://evil.example.com/doc.pdf",
    });
    expect(badDoc.success).toBe(false);
  });
});
