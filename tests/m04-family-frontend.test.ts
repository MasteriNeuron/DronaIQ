import { describe, expect, it, vi } from "vitest";
import {
  CONTACT_CHANGE_STATUSES,
  FAM_CATEGORIES,
  FAM_CASE_KINDS,
  FAM_CHANNELS,
  FAM_EVIDENCE_KINDS,
  FAM_ID_PROOF_KINDS,
  FAM_ORDER_KINDS,
  FAM_RELATIONSHIPS,
  FAM_RESTRICTION_KINDS,
  FAM_STUDENT_RELATIONS,
  FamilyApiError,
  canCancelContactChange,
  canDecideContactChange,
  famFetch,
  humanize,
  isPrincipalRole,
  labelOf,
  makeIdempotencyKey,
  remainingVerifyAttempts,
  validateContactChangeInput,
  validateE164Phone,
  validateIndianPhone,
  validatePrivateStorageKey,
  validateSha256,
  validateSixDigitCode,
} from "@/app/admin/(console)/families/_lib/api";

describe("Module 4 — Parent & Guardian Frontend Utilities", () => {
  it("exports exact backend-aligned domain enums", () => {
    expect(FAM_CATEGORIES).toHaveLength(11);
    expect(FAM_RELATIONSHIPS).toContain("legal_guardian");
    expect(FAM_EVIDENCE_KINDS).toContain("birth_certificate");
    expect(FAM_ORDER_KINDS).toContain("court_order");
    expect(FAM_RESTRICTION_KINDS).toContain("category_block");
    expect(FAM_ID_PROOF_KINDS).toContain("aadhaar_last4");
    expect(FAM_CASE_KINDS).toContain("safeguarding_concern");
    expect(FAM_CHANNELS).toEqual(["sms", "whatsapp", "email", "push", "in_app"]);
    expect(FAM_STUDENT_RELATIONS).toContain("twin");
  });

  it("validates Indian mobile numbers and E.164 phone numbers", () => {
    expect(validateIndianPhone("")).toBeNull();
    expect(validateIndianPhone("+919876543210")).toBeNull();
    expect(validateIndianPhone("9876543210")).toMatch(/\+91/);
    expect(validateIndianPhone("+915123456789")).toMatch(/\+91/);

    expect(validateE164Phone("+919876543210")).toBeNull();
    expect(validateE164Phone("+14155552671")).toBeNull();
    expect(validateE164Phone("09876543210")).toMatch(/international phone/i);
  });

  it("validates private storage keys and rejects public URLs or path traversal", () => {
    expect(validatePrivateStorageKey("fam/evidence/2026/cert.pdf")).toBeNull();
    expect(validatePrivateStorageKey("https://example.com/cert.pdf")).toMatch(/private storage key/i);
    expect(validatePrivateStorageKey("/etc/passwd")).toMatch(/private storage key/i);
    expect(validatePrivateStorageKey("fam/../secret.pdf")).toMatch(/private storage key/i);
    expect(validatePrivateStorageKey("ab")).toMatch(/3–300/);
  });

  it("validates 64-char lowercase hex SHA-256 checksums", () => {
    expect(validateSha256("a".repeat(64))).toBeNull();
    expect(validateSha256("A".repeat(64))).toMatch(/lowercase/i);
    expect(validateSha256("abc123")).toMatch(/64-character/i);
  });

  it("correctly identifies Principal-level roles", () => {
    expect(isPrincipalRole("principal")).toBe(true);
    expect(isPrincipalRole("super_admin")).toBe(true);
    expect(isPrincipalRole("admin_staff")).toBe(false);
    expect(isPrincipalRole("parent")).toBe(false);
  });

  it("formats labels, humanized enum values, and unique idempotency keys", () => {
    expect(labelOf({ "12345678-aaaa": "Aarav Sharma" }, "12345678-aaaa")).toBe("Aarav Sharma");
    expect(labelOf({}, "12345678-aaaa")).toBe("12345678…");
    expect(labelOf({}, null)).toBe("—");
    expect(humanize("legal_guardian")).toBe("legal guardian");

    const k1 = makeIdempotencyKey("creq");
    const k2 = makeIdempotencyKey("creq");
    expect(k1.startsWith("creq-")).toBe(true);
    expect(k1.length).toBeGreaterThanOrEqual(8);
    expect(k1).not.toBe(k2);
  });

  it("maps HTTP errors to FamilyApiError with server message or friendly fallback", async () => {
    const fetchMock = vi.fn().mockResolvedValueOnce({
      ok: false,
      status: 409,
      text: async () => JSON.stringify({ error: "conflict", message: "Approver must differ from requester." }),
    });
    vi.stubGlobal("fetch", fetchMock);

    await expect(famFetch("/api/v1/family/guardians/links/1/decision", { method: "POST" })).rejects.toThrowError(
      new FamilyApiError(409, "conflict", "Approver must differ from requester."),
    );

    fetchMock.mockResolvedValueOnce({
      ok: false,
      status: 403,
      text: async () => "",
    });
    await expect(famFetch("/api/v1/family/guardians/custody-orders")).rejects.toMatchObject({
      status: 403,
      code: "http_403",
    });

    vi.unstubAllGlobals();
  });

  it("enforces maker-checker self-approval prevention and cancellation eligibility for contact changes", () => {
    expect(CONTACT_CHANGE_STATUSES).toEqual([
      "pending_approval",
      "awaiting_verification",
      "activated",
      "rejected",
      "cancelled",
      "expired",
    ]);

    // Self-approval blocked
    const selfCheck = canDecideContactChange({ status: "pending_approval", requested_by: "principal-1" }, "principal-1");
    expect(selfCheck.allowed).toBe(false);
    expect(selfCheck.reason).toMatch(/different Principal/i);

    // Second Principal allowed
    const peerCheck = canDecideContactChange({ status: "pending_approval", requested_by: "principal-1" }, "principal-2");
    expect(peerCheck.allowed).toBe(true);

    // Non-pending blocked
    expect(canDecideContactChange({ status: "awaiting_verification", requested_by: "principal-1" }, "principal-2").allowed).toBe(false);

    // Cancellation eligibility
    expect(canCancelContactChange("pending_approval")).toBe(true);
    expect(canCancelContactChange("awaiting_verification")).toBe(true);
    expect(canCancelContactChange("activated")).toBe(false);
    expect(canCancelContactChange("rejected")).toBe(false);
    expect(canCancelContactChange("cancelled")).toBe(false);
    expect(canCancelContactChange("expired")).toBe(false);
  });

  it("validates contact-change inputs, 6-digit verification codes, and remaining attempts", () => {
    expect(validateContactChangeInput({ field: "phone", new_value: "+919876543210", reason: "Parent changed SIM" })).toBeNull();
    expect(validateContactChangeInput({ field: "email", new_value: "parent@school.in", reason: "Updated email address" })).toBeNull();
    expect(validateContactChangeInput({ field: "phone", new_value: "9876543210", reason: "Parent changed SIM" })).toMatch(/\+91/);
    expect(validateContactChangeInput({ field: "email", new_value: "bad-email", reason: "Updated email address" })).toMatch(/valid email/i);
    expect(validateContactChangeInput({ field: "phone", new_value: "+919876543210", reason: "abc" })).toMatch(/5–300/);

    expect(validateSixDigitCode("123456")).toBe(true);
    expect(validateSixDigitCode("12345")).toBe(false);
    expect(validateSixDigitCode("12345a")).toBe(false);

    expect(remainingVerifyAttempts(0)).toBe(5);
    expect(remainingVerifyAttempts(3)).toBe(2);
    expect(remainingVerifyAttempts(5)).toBe(0);
    expect(remainingVerifyAttempts(9)).toBe(0);
  });
});
