import { describe, expect, it } from "vitest";
import {
  formatDateInWords,
  generateSecureVerificationToken,
  hashVerificationToken,
  numberToWords,
  toPublicVerificationV2Response,
  validateCertificateTemplateV2,
  verifyCertificateHash,
  computeCertificateHash,
} from "@/lib/modules/certificates/engine";
import {
  assertMakerChecker,
  assertTransitionRole,
  assertValidTransition,
  isValidTransition,
  toBaseCertificateType,
} from "@/lib/modules/certificates/lifecycle-machine";
import {
  allClearancesSettled,
  createPendingHostelClearanceAdapter,
} from "@/lib/modules/certificates/clearance-adapters";
import {
  createLocalMockSignatureProvider,
  createUnconfiguredSignatureProvider,
} from "@/lib/modules/certificates/signature-adapter";
import {
  assertPrivateTenantStorageKey,
  clampSignedUrlTtl,
  createLocalMockVaultAdapter,
  validateVaultFileMeta,
} from "@/lib/modules/certificates/vault-adapter";
import { buildHandlers } from "@/core/events/handlers";

describe("Module 25 lifecycle state machine & maker-checker", () => {
  it("allows valid lifecycle edges and blocks invalid transitions", () => {
    expect(isValidTransition("draft", "submitted")).toBe(true);
    expect(isValidTransition("submitted", "under_review")).toBe(true);
    expect(isValidTransition("under_review", "awaiting_clearance")).toBe(true);
    expect(isValidTransition("awaiting_clearance", "approved")).toBe(true);
    expect(isValidTransition("approved", "generated")).toBe(true);
    expect(isValidTransition("generated", "signed")).toBe(true);
    expect(isValidTransition("signed", "issued")).toBe(true);
    expect(isValidTransition("issued", "cancelled")).toBe(true);

    expect(isValidTransition("draft", "issued")).toBe(false);
    expect(isValidTransition("rejected", "issued")).toBe(false);
    expect(isValidTransition("cancelled", "issued")).toBe(false);
    expect(() => assertValidTransition("draft", "issued")).toThrow();
  });

  it("enforces role boundaries and maker-checker self-approval prohibition", () => {
    expect(() => assertTransitionRole("approved", "admin_staff", false)).toThrow();
    expect(() => assertTransitionRole("approved", "principal", false)).not.toThrow();
    expect(() => assertTransitionRole("submitted", "parent", true)).not.toThrow();
    expect(() => assertTransitionRole("submitted", "parent", false)).toThrow();

    expect(() =>
      assertMakerChecker({
        requiresMakerChecker: true,
        requestedByUserId: "u-1",
        actorUserId: "u-1",
        actorRole: "principal",
      }),
    ).toThrow(/maker-checker/i);

    expect(() =>
      assertMakerChecker({
        requiresMakerChecker: true,
        requestedByUserId: "u-1",
        actorUserId: "u-2",
        actorRole: "principal",
      }),
    ).not.toThrow();
  });

  it("maps extended configurable types to safe legacy base types", () => {
    expect(toBaseCertificateType("slc")).toBe("tc");
    expect(toBaseCertificateType("conduct")).toBe("character");
    expect(toBaseCertificateType("sports")).toBe("achievement");
    expect(toBaseCertificateType("fee_paid")).toBe("study");
    expect(toBaseCertificateType("staff_experience")).toBe("study");
  });
});

describe("Module 25 No-Dues, signing, and private vault adapters", () => {
  it("never fabricates Hostel approval (Module 31 pending integration)", async () => {
    const hostel = createPendingHostelClearanceAdapter();
    const res = await hostel.check({ tenantId: "t-1", studentId: "s-1", staffId: null });
    expect(res.status).toBe("pending");
    expect(res.externalStatus).toBe("pending_integration");
    expect(allClearancesSettled([{ status: "cleared" }, res])).toBe(false);
    expect(allClearancesSettled([{ status: "cleared" }, { status: "waived" }, { status: "not_applicable" }])).toBe(true);
  });

  it("fails closed when signing provider is unconfigured and labels mock signers explicitly", async () => {
    const unconfigured = createUnconfiguredSignatureProvider();
    const failRes = await unconfigured.sign({
      tenantId: "t-1", certificateId: "c-1", artifactSha256: "a".repeat(64), signerUserId: "u-1", signerRole: "principal",
    });
    expect(failRes.status).toBe("failed");
    expect(failRes.isMock).toBe(false);

    const mockOk = createLocalMockSignatureProvider();
    const okRes = await mockOk.sign({
      tenantId: "t-1", certificateId: "c-1", artifactSha256: "a".repeat(64), signerUserId: "u-1", signerRole: "principal",
    });
    expect(okRes.status).toBe("signed");
    expect(okRes.isMock).toBe(true);
    expect(okRes.validationMetadata.legal_dsc_valid).toBe(false);

    const mockFail = createLocalMockSignatureProvider({ shouldFail: true });
    const simFail = await mockFail.sign({
      tenantId: "t-1", certificateId: "c-1", artifactSha256: "a".repeat(64), signerUserId: "u-1", signerRole: "principal",
    });
    expect(simFail.status).toBe("failed");
  });

  it("clamps signed URL TTLs to 5-15 min and enforces private tenant storage keys", async () => {
    expect(clampSignedUrlTtl(10)).toBe(300);
    expect(clampSignedUrlTtl(600)).toBe(600);
    expect(clampSignedUrlTtl(86_400)).toBe(900);

    expect(validateVaultFileMeta("application/pdf", 1024).ext).toBe("pdf");
    expect(() => validateVaultFileMeta("text/html", 100)).toThrow();
    expect(() => validateVaultFileMeta("application/pdf", 20 * 1024 * 1024)).toThrow();

    const tid = "00000000-0000-4000-8000-0000000000a1";
    const vault = createLocalMockVaultAdapter();
    const key = vault.createPrivateKey(tid, "application/pdf", "certificates");
    expect(key.startsWith(`tenants/${tid}/private/certificates/`)).toBe(true);
    expect(() => assertPrivateTenantStorageKey(tid, `tenants/${tid}/public/leak.pdf`)).toThrow();
    expect(() => assertPrivateTenantStorageKey(tid, `tenants/00000000-0000-4000-8000-0000000000b1/private/x.pdf`)).toThrow();
    expect(() => assertPrivateTenantStorageKey(tid, `tenants/${tid}/private/../x.pdf`)).toThrow();

    const down = createLocalMockVaultAdapter({ unavailable: true });
    await expect(down.presignDownload(tid, key)).rejects.toThrow(/unavailable/i);
  });
});

describe("Module 25 public verification v2 contract & formatting", () => {
  it("formats Indian dates/numbers in words and validates v2 templates safely", () => {
    expect(numberToWords(2026)).toBe("Two Thousand Twenty Six");
    expect(formatDateInWords("2026-08-15")).toBe("Fifteen August Two Thousand Twenty Six");
    expect(validateCertificateTemplateV2("<p>{{student_name}} born {{dob_words}} {{duplicate_banner}}</p>")).toEqual([]);
    expect(validateCertificateTemplateV2("<script>alert(1)</script>").length).toBeGreaterThan(0);
    expect(validateCertificateTemplateV2("<p onclick='x'>{{student_name}}</p>").length).toBeGreaterThan(0);
  });

  it("generates unpredictable 256-bit tokens and excludes PII from public v2 response", () => {
    const t1 = generateSecureVerificationToken();
    const t2 = generateSecureVerificationToken();
    expect(t1.rawToken).not.toBe(t2.rawToken);
    expect(hashVerificationToken(t1.rawToken)).toBe(t1.tokenDigest);
    expect(t1.tokenDigest).toHaveLength(64);

    const base = {
      school_name: "Alpha School",
      type_code: "tc",
      category: "student",
      serial_no: "TC/2026-27/0001",
      academic_year_label: "2026-27",
      is_duplicate_copy: false,
      verification_status: "valid",
      issued_at: "2026-08-15T00:00:00.000Z",
      revoked_at: null,
      expires_at: null,
      superseded_by_serial: null,
      canonical_snapshot: {
        full_name: "Aarav Alpha",
        father_name: "Private Father",
        date_of_birth: "2012-01-01",
        admission_no: "ADM-999",
        class_label: "Class 10-A",
      },
    };
    const valid = toPublicVerificationV2Response(base, true);
    expect(valid.contract_version).toBe("2.0");
    expect(valid.valid).toBe(true);
    expect(valid.verification_status).toBe("valid");
    expect(Object.keys(valid)).not.toContain("father_name");
    expect(Object.keys(valid)).not.toContain("date_of_birth");
    expect(Object.keys(valid)).not.toContain("admission_no");
    expect(Object.keys(valid)).not.toContain("revoked_reason");

    const cancelled = toPublicVerificationV2Response({ ...base, verification_status: "cancelled" }, true);
    expect(cancelled.valid).toBe(false);
    expect(cancelled.verification_status).toBe("cancelled");

    const superseded = toPublicVerificationV2Response({ ...base, verification_status: "superseded", superseded_by_serial: "TC/2026-27/0002" }, true);
    expect(superseded.valid).toBe(false);
    expect(superseded.superseded_by_serial).toBe("TC/2026-27/0002");

    const tampered = toPublicVerificationV2Response(base, false);
    expect(tampered.valid).toBe(false);
    expect(tampered.verification_status).toBe("tampered");

    const hashInput = {
      tenant_id: "t-1",
      serial_no: "TC/2026-27/0001",
      certificate_type: "tc" as const,
      academic_year_label: "2026-27",
      recipient_snapshot_json: { full_name: "A", admission_no: "1", class_label: "10", academic_year: "2026-27" },
    };
    const sha = computeCertificateHash(hashInput);
    expect(verifyCertificateHash({ ...hashInput, payload_sha256: sha })).toBe(true);
    expect(verifyCertificateHash({ ...hashInput, payload_sha256: "0".repeat(64) })).toBe(false);
  });

  it("wires Module 25 domain event handlers through core/notifications without duplicating", async () => {
    const sent: Array<{ eventType: string; idempotencyKey: string }> = [];
    const handlers = buildHandlers({
      db: {} as never,
      captureLead: async () => undefined,
      notify: async (r) => {
        sent.push({ eventType: r.eventType, idempotencyKey: r.idempotencyKey });
        return [];
      },
    });
    await handlers["certificate.issued"]!({
      id: "ev-1",
      tenant_id: "t-1",
      event_type: "certificate.issued",
      payload: { type_code: "tc", serial_no: "TC/2026-27/0001" },
      attempts: 1,
    });
    expect(sent).toEqual([{ eventType: "certificate.issued", idempotencyKey: "event:ev-1" }]);
  });
});
