import { describe, expect, it, vi } from "vitest";
import {
  APPROVAL_ACTIONS,
  APP_STATUSES,
  ASSESSMENT_KINDS,
  AdmissionsApiError,
  FOLLOWUP_KINDS,
  FORM_FIELD_TYPES,
  GUARDIAN_RELATIONS,
  LEAD_STAGES,
  SOURCE_KINDS,
  admFetch,
  canEnrollRole,
  formatPaise,
  humanize,
  labelOf,
  makeIdempotencyKey,
  validateApplicantToken,
  validateMeritWeights,
  validatePhone,
  validateSnakeKey,
} from "@/app/admin/(console)/admissions/_lib/api";

describe("Module 2 — Admissions & Enquiry CRM Frontend Utilities", () => {
  it("exports exact backend-aligned M2 enums", () => {
    expect(LEAD_STAGES).toContain("visit_scheduled");
    expect(APP_STATUSES).toContain("handoff_pending");
    expect(FOLLOWUP_KINDS).toEqual(["call", "visit", "message", "task"]);
    expect(SOURCE_KINDS).toContain("walk_in");
    expect(FORM_FIELD_TYPES).toContain("long_text");
    expect(GUARDIAN_RELATIONS).toContain("mother");
    expect(APPROVAL_ACTIONS).toEqual([
      "approve_admission",
      "waive_application_fee",
      "override_capacity",
      "reinstate_application",
    ]);
    expect(ASSESSMENT_KINDS).toContain("entrance_test");
  });

  it("validates phones, snake_case keys, 43-char applicant tokens, and merit weights", () => {
    expect(validatePhone("+919876543210")).toBeNull();
    expect(validatePhone("9876543210")).toBeNull();
    expect(validatePhone("123")).toMatch(/10 to 15 digits/i);

    expect(validateSnakeKey("birth_certificate")).toBeNull();
    expect(validateSnakeKey("Birth Cert")).toMatch(/snake_case/i);

    expect(validateApplicantToken("a".repeat(43))).toBeNull();
    expect(validateApplicantToken("short-token")).toMatch(/43-character/i);

    expect(validateMeritWeights([60, 40])).toBeNull();
    expect(validateMeritWeights([50, 30])).toMatch(/100%/);
    expect(validateMeritWeights([])).toMatch(/at least one/i);
  });

  it("formats INR paise, roles, labels, and idempotency keys", () => {
    expect(formatPaise(50000)).toContain("500");
    expect(formatPaise(0)).toContain("0");
    expect(canEnrollRole("principal")).toBe(true);
    expect(canEnrollRole("super_admin")).toBe(true);
    expect(canEnrollRole("admin_staff")).toBe(false);
    expect(humanize("handoff_pending")).toBe("handoff pending");
    expect(labelOf({ "abcd1234-xxxx": "Grade 1" }, "abcd1234-xxxx")).toBe("Grade 1");
    expect(labelOf({}, "abcd1234-xxxx")).toBe("abcd1234…");

    const k1 = makeIdempotencyKey("lead");
    const k2 = makeIdempotencyKey("lead");
    expect(k1.startsWith("lead-")).toBe(true);
    expect(k1).not.toBe(k2);
  });

  it("attaches idempotency-key and x-applicant-token headers and maps errors to AdmissionsApiError", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        text: async () => JSON.stringify({ ok: true }),
      })
      .mockResolvedValueOnce({
        ok: false,
        status: 503,
        text: async () => JSON.stringify({ error: "documents_unavailable" }),
      });
    vi.stubGlobal("fetch", fetchMock);

    await admFetch("/api/public/demo/admissions/application", {
      method: "GET",
      idempotencyKey: "lead-12345678",
      applicantToken: "a".repeat(43),
    });
    const sentHeaders = fetchMock.mock.calls[0]?.[1]?.headers as Record<string, string>;
    expect(sentHeaders["idempotency-key"]).toBe("lead-12345678");
    expect(sentHeaders["x-applicant-token"]).toBe("a".repeat(43));

    await expect(admFetch("/api/v1/admissions-crm/applications/1/documents/2/attach", { method: "POST" })).rejects.toThrowError(
      new AdmissionsApiError(503, "documents_unavailable", "Document storage (Module 25) is not connected in this environment yet."),
    );

    vi.unstubAllGlobals();
  });
});
