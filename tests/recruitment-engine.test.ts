import { describe, expect, it } from "vitest";
import {
  canTransitionApplicationStage,
  validateOfferApproval,
  validateResumeStorageKey,
} from "@/lib/modules/recruitment/engine";

describe("recruitment engine", () => {
  it("enforces sequential human-in-the-loop stage transitions", () => {
    expect(canTransitionApplicationStage("applied", "screening").ok).toBe(true);
    expect(canTransitionApplicationStage("screening", "interview").ok).toBe(true);
    expect(canTransitionApplicationStage("interview", "offer_pending").ok).toBe(true);
    expect(canTransitionApplicationStage("offer_pending", "offered").ok).toBe(true);
    expect(canTransitionApplicationStage("offered", "hired").ok).toBe(true);
    expect(canTransitionApplicationStage("interview", "rejected").ok).toBe(true);

    // Skipping stages or moving backward rejected
    expect(canTransitionApplicationStage("applied", "offered").ok).toBe(false);
    expect(canTransitionApplicationStage("applied", "hired").ok).toBe(false);
    expect(canTransitionApplicationStage("hired", "rejected").ok).toBe(false);
  });

  it("accepts safe internal B2 resume storage keys and rejects external URLs or traversal", () => {
    expect(validateResumeStorageKey("tenant-1/resumes/candidate-abc.pdf").valid).toBe(true);
    expect(validateResumeStorageKey(null).valid).toBe(true);

    expect(validateResumeStorageKey("https://drive.google.com/file.pdf").valid).toBe(false);
    expect(validateResumeStorageKey("http://example.com/cv.pdf").valid).toBe(false);
    expect(validateResumeStorageKey("data:application/pdf;base64,AAA").valid).toBe(false);
    expect(validateResumeStorageKey("/var/www/cv.pdf").valid).toBe(false);
    expect(validateResumeStorageKey("tenant-1/../../etc/passwd").valid).toBe(false);
  });

  it("enforces principal-only offer approval gate", () => {
    expect(
      validateOfferApproval({
        currentStage: "offer_pending",
        actorRole: "admin_staff",
        offeredCtcPaise: 60_000_000,
      }),
    ).toMatchObject({ ok: false, statusCode: 403 });

    expect(
      validateOfferApproval({
        currentStage: "interview",
        actorRole: "principal",
        offeredCtcPaise: 60_000_000,
      }),
    ).toMatchObject({ ok: false, statusCode: 409 });

    expect(
      validateOfferApproval({
        currentStage: "offer_pending",
        actorRole: "principal",
        offeredCtcPaise: null,
      }),
    ).toMatchObject({ ok: false, statusCode: 422 });

    expect(
      validateOfferApproval({
        currentStage: "offer_pending",
        actorRole: "principal",
        offeredCtcPaise: 60_000_000,
      }),
    ).toEqual({ ok: true });
  });
});
