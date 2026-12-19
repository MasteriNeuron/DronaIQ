import { describe, expect, it, vi } from "vitest";
import {
  applyApprovedModerations,
  applyRounding,
  computeCanonicalResult,
  generateReportCardVersionCode,
  postgresJsonbText,
  resolvePolicyGrade,
  sha256Hex,
  validateComponentWeights,
  validatePolicyGradingBands,
  verifyDigestConstantTime,
  type ResultPolicyConfig,
  type SubjectMarkInput,
} from "@/lib/modules/results/engine";
import { validateHandoffPayload } from "@/lib/modules/results/m9-handoff-adapter";
import { requestReportCardDocumentViaM25 } from "@/lib/modules/results/m25-document-adapter";
import { RESULT_EVENT_TYPES } from "@/lib/modules/results/events";
import { buildHandlers } from "@/core/events/handlers";
import { can } from "@/lib/auth/rbac";

const TENANT_A = "11111111-1111-4111-8111-111111111111";
const TENANT_B = "22222222-2222-4222-8222-222222222222";
const TERM_1 = "33333333-3333-4333-8333-333333333333";
const SESSION_1 = "44444444-4444-4444-8444-444444444444";
const SCHED_1 = "55555555-5555-4555-8555-555555555555";
const CLASS_1 = "66666666-6666-4666-8666-666666666666";
const SUBJ_MATH = "77777777-7777-4777-8777-777777777777";
const SUBJ_SCI = "88888888-8888-4888-8888-888888888888";
const SEC_1 = "99999999-9999-4999-8999-999999999999";
const STU_1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const LOCK_1 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";

const POLICY_BASE: ResultPolicyConfig = {
  id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc",
  policy_code: "term_standard",
  version_number: 1,
  grading_bands_json: [
    { grade: "A+", min_pct: 90.01, max_pct: 100, grade_point: 10, description: "Outstanding" },
    { grade: "A", min_pct: 75.01, max_pct: 90, grade_point: 9, description: "Excellent" },
    { grade: "B", min_pct: 60.01, max_pct: 75, grade_point: 8, description: "Very Good" },
    { grade: "C", min_pct: 40, max_pct: 60, grade_point: 6, description: "Pass" },
    { grade: "F", min_pct: 0, max_pct: 39.99, grade_point: 0, description: "Needs Improvement" },
  ],
  component_weights_json: [],
  rounding_mode: "half_up",
  precision_digits: 2,
  pass_percentage: 40,
  subject_min_pass_pct: 40,
  max_compartment_subjects: 1,
  require_attendance_min_pct: 75,
  exclude_exempt_from_total: true,
};

describe("Module 10 — rounding, bands, weights & integrity", () => {
  it("supports all rounding modes deterministically", () => {
    expect(applyRounding(2.5, "half_up", 0)).toBe(3);
    expect(applyRounding(2.5, "half_even", 0)).toBe(2);
    expect(applyRounding(3.5, "half_even", 0)).toBe(4);
    expect(applyRounding(89.999, "floor", 2)).toBe(89.99);
    expect(applyRounding(89.991, "ceil", 2)).toBe(90);
    expect(applyRounding(74.555, "half_up", 2)).toBe(74.56);
  });

  it("accepts decimal grading bands and catches overlaps or gaps", () => {
    expect(validatePolicyGradingBands(POLICY_BASE.grading_bands_json).valid).toBe(true);

    const overlap = [
      { grade: "A", min_pct: 50, max_pct: 100 },
      { grade: "B", min_pct: 0, max_pct: 60 },
    ];
    expect(validatePolicyGradingBands(overlap).valid).toBe(false);

    const gap = [
      { grade: "A", min_pct: 70, max_pct: 100 },
      { grade: "B", min_pct: 0, max_pct: 60 },
    ];
    expect(validatePolicyGradingBands(gap).valid).toBe(false);

    const incomplete = [{ grade: "A", min_pct: 10, max_pct: 90 }];
    expect(validatePolicyGradingBands(incomplete).valid).toBe(false);
  });

  it("resolves exact decimal grade-boundary edge cases", () => {
    expect(resolvePolicyGrade(90.01, POLICY_BASE.grading_bands_json)?.grade).toBe("A+");
    expect(resolvePolicyGrade(90, POLICY_BASE.grading_bands_json)?.grade).toBe("A");
    expect(resolvePolicyGrade(40, POLICY_BASE.grading_bands_json)?.grade).toBe("C");
    expect(resolvePolicyGrade(39.99, POLICY_BASE.grading_bands_json)?.grade).toBe("F");
    expect(resolvePolicyGrade(0, POLICY_BASE.grading_bands_json)?.grade).toBe("F");
  });

  it("validates component weights sum to 100%", () => {
    expect(validateComponentWeights([]).valid).toBe(true);
    expect(
      validateComponentWeights([
        { key: "theory", weight_pct: 70 },
        { key: "internal", weight_pct: 30 },
      ]).valid,
    ).toBe(true);
    expect(
      validateComponentWeights([
        { key: "theory", weight_pct: 60 },
        { key: "internal", weight_pct: 30 },
      ]).valid,
    ).toBe(false);
  });

  it("computes deterministic canonical SHA-256 and verifies in constant time", () => {
    const h1 = sha256Hex({ b: 2, a: 1 });
    const h2 = sha256Hex({ a: 1, b: 2 });
    expect(h1).toBe(h2);
    expect(verifyDigestConstantTime(h1, h2)).toBe(true);
    expect(verifyDigestConstantTime(h1, "0".repeat(64))).toBe(false);
    expect(verifyDigestConstantTime(h1, "short")).toBe(false);
    expect(verifyDigestConstantTime(h1, null)).toBe(false);
    expect(generateReportCardVersionCode()).toMatch(/^RCV-[A-Z2-9]{5}-[A-Z2-9]{5}$/);
  });
});

describe("Module 10 — canonical result calculation engine", () => {
  const baseInputs: SubjectMarkInput[] = [
    {
      subject_id: SUBJ_MATH,
      exam_schedule_id: SCHED_1,
      max_theory_marks: 80,
      max_internal_marks: 20,
      schedule_pass_marks: 35,
      is_graded_only: false,
      theory_marks: 70,
      internal_marks: 18,
      attendance_flag: "present",
    },
    {
      subject_id: SUBJ_SCI,
      exam_schedule_id: SCHED_1,
      max_theory_marks: 80,
      max_internal_marks: 20,
      schedule_pass_marks: 35,
      is_graded_only: false,
      theory_marks: 65,
      internal_marks: 15,
      attendance_flag: "present",
    },
  ];

  it("produces reproducible results and identical hash on repeat calculation", () => {
    const r1 = computeCanonicalResult({
      studentId: STU_1,
      inputs: baseInputs,
      policy: POLICY_BASE,
      attendance: { total_days: 100, present_days: 92, percentage: 92 },
    });
    const r2 = computeCanonicalResult({
      studentId: STU_1,
      inputs: baseInputs,
      policy: POLICY_BASE,
      attendance: { total_days: 100, present_days: 92, percentage: 92 },
    });
    expect(r1.calculation_sha256).toBe(r2.calculation_sha256);
    expect(r1.total_obtained).toBe(168);
    expect(r1.total_max).toBe(200);
    expect(r1.overall_pct).toBe(84);
    expect(r1.overall_grade).toBe("A");
    expect(r1.result_status).toBe("pass");
    expect(r1.eligibility_status).toBe("eligible");
  });

  it("NEVER silently converts missing marks to zero; marks student incomplete", () => {
    const inputs: SubjectMarkInput[] = [
      baseInputs[0]!,
      { ...baseInputs[1]!, theory_marks: null },
    ];
    const r = computeCanonicalResult({ studentId: STU_1, inputs, policy: POLICY_BASE });
    expect(r.result_status).toBe("incomplete");
    expect(r.missing_subjects).toEqual([SUBJ_SCI]);
    expect(r.total_obtained).toBeNull();
    expect(r.overall_pct).toBeNull();
    expect(r.subjects[1]!.status).toBe("incomplete");
    expect(r.subjects[1]!.total_marks).toBeNull();
  });

  it("handles absent, medical_exempt (excluded vs included), and withheld explicitly", () => {
    const exemptRes = computeCanonicalResult({
      studentId: STU_1,
      inputs: [
        baseInputs[0]!,
        { ...baseInputs[1]!, theory_marks: null, internal_marks: null, attendance_flag: "medical_exempt" },
      ],
      policy: { ...POLICY_BASE, exclude_exempt_from_total: true },
    });
    expect(exemptRes.total_max).toBe(100);
    expect(exemptRes.overall_pct).toBe(88);
    expect(exemptRes.result_status).toBe("pass");

    const exemptIncluded = computeCanonicalResult({
      studentId: STU_1,
      inputs: [
        baseInputs[0]!,
        { ...baseInputs[1]!, theory_marks: null, internal_marks: null, attendance_flag: "medical_exempt" },
      ],
      policy: { ...POLICY_BASE, exclude_exempt_from_total: false },
    });
    expect(exemptIncluded.total_max).toBe(200);
    expect(exemptIncluded.overall_pct).toBe(44);

    const absentRes = computeCanonicalResult({
      studentId: STU_1,
      inputs: [
        baseInputs[0]!,
        { ...baseInputs[1]!, theory_marks: null, internal_marks: null, attendance_flag: "absent" },
      ],
      policy: POLICY_BASE,
    });
    expect(absentRes.result_status).toBe("compartment");
    expect(absentRes.compartment_subjects).toEqual([SUBJ_SCI]);

    const withheldRes = computeCanonicalResult({
      studentId: STU_1,
      inputs: [
        baseInputs[0]!,
        { ...baseInputs[1]!, attendance_flag: "withheld" },
      ],
      policy: POLICY_BASE,
    });
    expect(withheldRes.result_status).toBe("withheld");
    expect(withheldRes.total_obtained).toBeNull();
  });

  it("uses policy pass rules (not hardcoded thresholds) and attendance eligibility", () => {
    const strictFail = computeCanonicalResult({
      studentId: STU_1,
      inputs: [
        { ...baseInputs[0]!, theory_marks: 25, internal_marks: 10 }, // 35% < policy 40%
        { ...baseInputs[1]!, theory_marks: 25, internal_marks: 10 }, // 35% < policy 40%
      ],
      policy: { ...POLICY_BASE, max_compartment_subjects: 1 },
    });
    expect(strictFail.result_status).toBe("fail");

    const lenientPass = computeCanonicalResult({
      studentId: STU_1,
      inputs: [
        { ...baseInputs[0]!, theory_marks: 25, internal_marks: 10 }, // 35% >= 33%
        { ...baseInputs[1]!, theory_marks: 25, internal_marks: 10 },
      ],
      policy: { ...POLICY_BASE, subject_min_pass_pct: 33, pass_percentage: 33 },
    });
    expect(lenientPass.result_status).toBe("pass");

    const ineligible = computeCanonicalResult({
      studentId: STU_1,
      inputs: baseInputs,
      policy: POLICY_BASE,
      attendance: { total_days: 100, present_days: 60, percentage: 60 },
    });
    expect(ineligible.eligibility_status).toBe("ineligible");
    expect(ineligible.result_status).toBe("needs_improvement");
  });

  it("applies configured component weights and marks incomplete when a component is missing", () => {
    const weightedPolicy: ResultPolicyConfig = {
      ...POLICY_BASE,
      component_weights_json: [
        { key: "theory", weight_pct: 70 },
        { key: "practical", weight_pct: 30 },
      ],
    };
    const ok = computeCanonicalResult({
      studentId: STU_1,
      inputs: [
        {
          ...baseInputs[0]!,
          components: { theory: 80, practical: 100 },
        },
      ],
      policy: weightedPolicy,
    });
    // 80*0.7 + 100*0.3 = 56 + 30 = 86
    expect(ok.subjects[0]!.total_marks).toBe(86);

    const missing = computeCanonicalResult({
      studentId: STU_1,
      inputs: [
        {
          ...baseInputs[0]!,
          components: { theory: 80, practical: null },
        },
      ],
      policy: weightedPolicy,
    });
    expect(missing.result_status).toBe("incomplete");
  });
});

describe("Module 10 — Module 9 handoff consumer validation", () => {
  const validPayload = () => ({
    contract: "exam-results-handoff.v1" as const,
    tenant_id: TENANT_A,
    exam_term_id: TERM_1,
    term_code: "T1",
    academic_session_id: SESSION_1,
    exam_schedule_id: SCHED_1,
    class_id: CLASS_1,
    subject_id: SUBJ_MATH,
    max_theory_marks: 80,
    max_internal_marks: 20,
    pass_marks: 35,
    is_graded_only: false,
    lock: { lock_id: LOCK_1, level: "final" as const },
    candidates: [
      {
        student_id: STU_1,
        section_id: SEC_1,
        theory_marks: 70,
        internal_marks: 18,
        total_marks: 88,
        attendance_flag: "present" as const,
        mark_version: 2,
        verification_status: "verified" as const,
        moderation_ids: [],
      },
    ],
  });

  it("accepts a valid finally-locked verified handoff payload", () => {
    const p = validPayload();
    const out = validateHandoffPayload({
      sessionTenantId: TENANT_A,
      rawPayload: p,
      claimedSha256: sha256Hex(p),
    });
    expect(out.candidates).toHaveLength(1);
  });

  it("accepts real Module 9 moderated status and Postgres jsonb::text SHA-256", () => {
    const p = validPayload();
    p.candidates[0]!.verification_status = "moderated" as "verified";
    const pgDigest = sha256Hex(postgresJsonbText(p));
    const out = validateHandoffPayload({
      sessionTenantId: TENANT_A,
      rawPayload: p,
      claimedSha256: pgDigest,
    });
    expect(out.candidates[0]!.verification_status).toBe("moderated");
  });

  it("applies approved moderations without mutating raw inputs", () => {
    const raw: SubjectMarkInput[] = [
      {
        subject_id: SUBJ_MATH,
        exam_schedule_id: SCHED_1,
        max_theory_marks: 80,
        max_internal_marks: 20,
        schedule_pass_marks: 35,
        is_graded_only: false,
        theory_marks: 78,
        internal_marks: 18,
        attendance_flag: "present",
      },
    ];
    const modRes = applyApprovedModerations(STU_1, raw, [
      {
        id: LOCK_1,
        student_id: STU_1,
        subject_id: SUBJ_MATH,
        scope: "student",
        proposal_type: "grace_marks",
        proposed_delta: 5,
        proposed_value: null,
      },
    ]);
    expect(raw[0]!.theory_marks).toBe(78); // raw untouched
    expect(modRes.adjustedInputs[0]!.theory_marks).toBe(80); // clamped to max_theory_marks
    expect(modRes.appliedIds).toEqual([LOCK_1]);
  });

  it("rejects wrong contract version", () => {
    const p = { ...validPayload(), contract: "exam-results-handoff.v2" };
    expect(() =>
      validateHandoffPayload({ sessionTenantId: TENANT_A, rawPayload: p, claimedSha256: sha256Hex(p) }),
    ).toThrow(/invalid_handoff_contract|exam-results-handoff\.v1/);
  });

  it("rejects cross-tenant payload", () => {
    const p = validPayload();
    expect(() =>
      validateHandoffPayload({ sessionTenantId: TENANT_B, rawPayload: p, claimedSha256: sha256Hex(p) }),
    ).toThrow(/tenant_id/i);
  });

  it("rejects non-final exam lock", () => {
    const p = { ...validPayload(), lock: { lock_id: LOCK_1, level: "soft" } };
    expect(() =>
      validateHandoffPayload({ sessionTenantId: TENANT_A, rawPayload: p, claimedSha256: sha256Hex(p) }),
    ).toThrow(/final/i);
  });

  it("rejects unverified (entered/rejected) candidate marks", () => {
    const p = validPayload();
    p.candidates[0]!.verification_status = "entered" as "verified";
    expect(() =>
      validateHandoffPayload({ sessionTenantId: TENANT_A, rawPayload: p, claimedSha256: sha256Hex(p) }),
    ).toThrow(/unverified/i);

    p.candidates[0]!.verification_status = "rejected" as "verified";
    expect(() =>
      validateHandoffPayload({ sessionTenantId: TENANT_A, rawPayload: p, claimedSha256: sha256Hex(p) }),
    ).toThrow(/unverified/i);
  });

  it("rejects tampered payload SHA-256", () => {
    const p = validPayload();
    expect(() =>
      validateHandoffPayload({ sessionTenantId: TENANT_A, rawPayload: p, claimedSha256: "f".repeat(64) }),
    ).toThrow(/SHA-256/i);
  });
});

describe("Module 10 — RBAC, M25 adapter & event handlers", () => {
  it("enforces principal-only RBAC for configure, approve, and publish", () => {
    for (const perm of ["results:configure", "results:approve", "results:publish"] as const) {
      expect(can("principal", perm), `principal ${perm}`).toBe(true);
      expect(can("super_admin", perm), `super_admin ${perm}`).toBe(true);
      for (const role of ["admin_staff", "teacher", "accountant", "trustee", "parent", "student"]) {
        expect(can(role, perm), `${role} ${perm}`).toBe(false);
      }
    }
    expect(can("admin_staff", "results:process")).toBe(true);
    expect(can("teacher", "results:submit")).toBe(true);
    expect(can("teacher", "results:moderate")).toBe(true);
    expect(can("teacher", "results:process")).toBe(false);
    expect(can("parent", "results:process")).toBe(false);
    expect(can("student", "results:process")).toBe(false);
  });

  it("keeps Module 25 document integration safely disabled pending report-card-document.v1", () => {
    const res = requestReportCardDocumentViaM25({
      tenantId: TENANT_A,
      reportCardVersionId: STU_1,
      studentId: STU_1,
      versionNumber: 1,
      payloadSha256: "a".repeat(64),
    });
    expect(res.enabled).toBe(false);
    expect(res.status).toBe("pending_m25_contract");
    expect(res.contract).toBe("report-card-document.v1");
  });

  it("registers handlers for all 7 Module 10 event types", async () => {
    const handlers = buildHandlers({
      db: {} as never,
      notify: vi.fn().mockResolvedValue([]),
      captureLead: vi.fn().mockResolvedValue(undefined),
    });
    for (const evt of RESULT_EVENT_TYPES) {
      expect(handlers[evt], `handler for ${evt}`).toBeTypeOf("function");
    }
  });
});
