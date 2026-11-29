import { describe, expect, it } from "vitest";
import { isValidStorageKey } from "@/lib/modules/campus-ops/storage-key";
import {
  detectOverstayVisitors,
  formatStudentPassNo,
  formatVisitorPassNo,
  hashPickupOtp,
  transitionVisitorStatus,
  validateEarlyPickupExit,
  validateIdProofLast4,
  verifyPickupOtp,
} from "@/lib/modules/gate/engine";
import { createVisitorSchema } from "@/lib/modules/gate/schemas";

describe("gate engine", () => {
  it("formats daily visitor and student pass numbers", () => {
    expect(formatVisitorPassNo("2026-11-29", 1)).toBe("VIS/2026-11-29/001");
    expect(formatVisitorPassNo("2026-11-29", 42)).toBe("VIS/2026-11-29/042");
    expect(formatStudentPassNo("2026-11-29", 7)).toBe("SGP/2026-11-29/007");
  });

  it("enforces visitor check-in / check-out state transitions", () => {
    expect(transitionVisitorStatus("pending_host_approval", "approve")).toEqual({
      ok: true,
      nextStatus: "checked_in",
    });
    expect(transitionVisitorStatus("pending_host_approval", "deny")).toEqual({
      ok: true,
      nextStatus: "denied",
    });
    expect(transitionVisitorStatus("checked_in", "checkout")).toEqual({
      ok: true,
      nextStatus: "checked_out",
    });

    // Invalid transitions blocked
    expect(transitionVisitorStatus("pending_host_approval", "checkout").ok).toBe(false);
    expect(transitionVisitorStatus("denied", "approve").ok).toBe(false);
    expect(transitionVisitorStatus("checked_out", "checkout").ok).toBe(false);
    expect(transitionVisitorStatus("checked_in", "approve").ok).toBe(false);
  });

  it("detects overstay visitors who exceed the max hours threshold", () => {
    const now = new Date("2026-11-29T14:00:00Z");
    const visitors = [
      {
        id: "v-overstay",
        pass_no: "VIS/2026-11-29/001",
        visitor_name: "Ramesh Vendor",
        status: "checked_in",
        checked_in_at: "2026-11-29T08:30:00Z", // 5h30m ago
        checked_out_at: null,
      },
      {
        id: "v-ok",
        pass_no: "VIS/2026-11-29/002",
        visitor_name: "Sita Parent",
        status: "checked_in",
        checked_in_at: "2026-11-29T12:00:00Z", // 2h ago
        checked_out_at: null,
      },
      {
        id: "v-out",
        pass_no: "VIS/2026-11-29/003",
        visitor_name: "Already Left",
        status: "checked_out",
        checked_in_at: "2026-11-29T07:00:00Z",
        checked_out_at: "2026-11-29T08:00:00Z",
      },
    ];

    const report = detectOverstayVisitors(visitors, now, 4);
    expect(report).toHaveLength(2);

    const overstay = report.find((r) => r.visitor.id === "v-overstay");
    const ok = report.find((r) => r.visitor.id === "v-ok");

    expect(overstay?.is_overstay).toBe(true);
    expect(overstay?.checked_in_minutes).toBe(330);
    expect(overstay?.overstay_minutes).toBe(90);

    expect(ok?.is_overstay).toBe(false);
    expect(ok?.overstay_minutes).toBe(0);
  });

  it("blocks student early-pickup exit before approval or valid verification", () => {
    // Pending approval blocked
    expect(
      validateEarlyPickupExit({
        status: "pending_approval",
        verification_method: "parent_phone_confirmed",
        approved_by: null,
        approved_at: null,
      }).ok,
    ).toBe(false);

    // Approved status without human approver metadata blocked
    expect(
      validateEarlyPickupExit({
        status: "approved",
        verification_method: "otp_verified",
        approved_by: null,
        approved_at: null,
      }).ok,
    ).toBe(false);

    // Missing/unknown verification method blocked
    expect(
      validateEarlyPickupExit({
        status: "approved",
        verification_method: "unverified_claim",
        approved_by: "user-principal-1",
        approved_at: "2026-11-29T06:00:00Z",
      }).ok,
    ).toBe(false);

    // Properly approved & verified exit allowed
    expect(
      validateEarlyPickupExit({
        status: "approved",
        verification_method: "guardian_in_person",
        approved_by: "user-principal-1",
        approved_at: "2026-11-29T06:00:00Z",
      }),
    ).toEqual({ ok: true });
  });

  it("hashes and verifies early-pickup OTP without storing plaintext", () => {
    const hash = hashPickupOtp("482910");
    expect(hash).toHaveLength(64);
    expect(hash).not.toContain("482910");
    expect(verifyPickupOtp("482910", hash)).toBe(true);
    expect(verifyPickupOtp("000000", hash)).toBe(false);
  });

  it("enforces DPDP id_proof_last4 minimization (max 4 chars) and safe internal storage keys", () => {
    expect(validateIdProofLast4("1234").valid).toBe(true);
    expect(validateIdProofLast4("9A8B").valid).toBe(true);
    expect(validateIdProofLast4(null).valid).toBe(true);

    // Full ID numbers rejected
    expect(validateIdProofLast4("12345").valid).toBe(false);
    expect(validateIdProofLast4("123456789012").valid).toBe(false);
    expect(validateIdProofLast4("AB-1").valid).toBe(false);

    // Zod schema rejects >4 chars and raw external URLs
    const badId = createVisitorSchema.safeParse({
      visitor_name: "Amit Kumar",
      phone: "+919876543210",
      visitor_type: "vendor",
      id_proof_type: "pan",
      id_proof_last4: "ABCDE1234F",
      purpose: "Printer repair",
    });
    expect(badId.success).toBe(false);

    expect(isValidStorageKey("tenant-1/gate/visitor-001.jpg")).toBe(true);
    expect(isValidStorageKey("https://evil.example.com/photo.jpg")).toBe(false);
    expect(isValidStorageKey("http://internal/photo.jpg")).toBe(false);
    expect(isValidStorageKey("data:image/png;base64,AAA")).toBe(false);
    expect(isValidStorageKey("/etc/passwd")).toBe(false);
    expect(isValidStorageKey("tenant-1/../secrets")).toBe(false);
  });
});
