import { describe, expect, it } from "vitest";
import {
  computeCompletionSummary,
  evaluateSubmissionTiming,
  isValidStorageKey,
  resolveLocalizedHomework,
  validateMarksAwarded,
  type HomeworkAssignmentRecord,
} from "@/lib/modules/homework/engine";
import { homeworkAttachmentSchema } from "@/lib/modules/homework/schemas";

function makeHomework(overrides: Partial<HomeworkAssignmentRecord> = {}): HomeworkAssignmentRecord {
  return {
    id: "hw-1",
    tenant_id: "t-1",
    academic_session_id: "sess-1",
    section_id: "sec-1",
    subject_id: "sub-1",
    assigned_by_staff_id: "staff-1",
    title: "Quadratic Equations Worksheet",
    title_hi: "द्विघात समीकरण कार्यपत्रक",
    instructions: "Solve problems 1 to 10 in your notebook.",
    instructions_hi: "अपनी कॉपी में प्रश्न 1 से 10 हल करें।",
    attachments_json: [],
    assigned_on: "2026-08-10",
    due_at: "2026-08-15T18:00:00.000Z",
    max_marks: 20,
    allow_late_submission: true,
    status: "published",
    ...overrides,
  };
}

describe("homework engine", () => {
  it("resolves Hindi title/instructions when available and falls back to English when missing", () => {
    const bilingual = makeHomework();
    const hiRes = resolveLocalizedHomework(bilingual, "hi");
    expect(hiRes.locale_resolved).toBe("hi");
    expect(hiRes.localized_title).toBe("द्विघात समीकरण कार्यपत्रक");
    expect(hiRes.localized_instructions).toContain("प्रश्न 1 से 10");

    const enOnly = makeHomework({ title_hi: null, instructions_hi: "  " });
    const fallback = resolveLocalizedHomework(enOnly, "hi");
    expect(fallback.locale_resolved).toBe("en");
    expect(fallback.localized_title).toBe("Quadratic Equations Worksheet");
    expect(fallback.localized_instructions).toBe("Solve problems 1 to 10 in your notebook.");
  });

  it("blocks raw external URLs and path traversal in attachment storage_key", () => {
    expect(isValidStorageKey("tenants/t1/homework/2026/sheet.pdf")).toBe(true);
    expect(isValidStorageKey("https://cdn.evil.com/file.pdf")).toBe(false);
    expect(isValidStorageKey("http://internal/file.pdf")).toBe(false);
    expect(isValidStorageKey("tenants/t1/../../etc/passwd")).toBe(false);
    expect(isValidStorageKey("/absolute/path/file.pdf")).toBe(false);

    const invalidParsed = homeworkAttachmentSchema.safeParse({
      name: "Homework.pdf",
      storage_key: "https://example.com/public.pdf",
      mime_type: "application/pdf",
      size_bytes: 2048,
    });
    expect(invalidParsed.success).toBe(false);

    const validParsed = homeworkAttachmentSchema.safeParse({
      name: "Homework.pdf",
      storage_key: "tenants/t1/homework/2026/hw1.pdf",
      mime_type: "application/pdf",
      size_bytes: 2048,
    });
    expect(validParsed.success).toBe(true);
  });

  it("enforces allow_late_submission and flags is_late when past due_at", () => {
    const dueAt = "2026-08-15T18:00:00.000Z";

    const onTime = evaluateSubmissionTiming({
      dueAt,
      submittedAt: "2026-08-15T17:59:00.000Z",
      allowLateSubmission: false,
    });
    expect(onTime).toEqual({ allowed: true, is_late: false });

    const lateRejected = evaluateSubmissionTiming({
      dueAt,
      submittedAt: "2026-08-15T18:05:00.000Z",
      allowLateSubmission: false,
    });
    expect(lateRejected.allowed).toBe(false);
    expect(lateRejected.is_late).toBe(true);

    const lateAllowed = evaluateSubmissionTiming({
      dueAt,
      submittedAt: "2026-08-15T18:05:00.000Z",
      allowLateSubmission: true,
    });
    expect(lateAllowed).toEqual({ allowed: true, is_late: true });
  });

  it("validates marks_awarded against max_marks", () => {
    expect(validateMarksAwarded(18.5, 20).valid).toBe(true);
    expect(validateMarksAwarded(20, 20).valid).toBe(true);
    expect(validateMarksAwarded(21, 20).valid).toBe(false);
    expect(validateMarksAwarded(-1, 20).valid).toBe(false);
    expect(validateMarksAwarded(15, null).valid).toBe(true);
  });

  it("computes submission completion summary and percentage accurately", () => {
    const summary = computeCompletionSummary(40, [
      { is_late: false, status: "graded" },
      { is_late: false, status: "graded" },
      { is_late: true, status: "submitted" },
      { is_late: false, status: "resubmitted" },
      { is_late: true, status: "returned" },
    ]);

    expect(summary).toEqual({
      total_students: 40,
      submitted_count: 5,
      late_count: 2,
      graded_count: 2,
      pending_count: 35,
      completion_pct: 12.5,
    });
  });
});
