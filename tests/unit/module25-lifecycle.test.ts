import { describe, expect, it } from "vitest";
import {
  compareHexDigestConstantTime,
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
  createFeesClearanceAdapter,
  createLibraryClearanceAdapter,
  createPendingHostelClearanceAdapter,
  createTransportClearanceAdapter,
} from "@/lib/modules/certificates/clearance-adapters";
import {
  createCertificateVerifyRateLimiter,
  certificateVerifyRateLimitHeaders,
  createUpstashRestRateLimitStore,
} from "@/lib/modules/certificates/rate-limit";
import { upsertCertificateTypeSchema } from "@/lib/modules/certificates/schemas";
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
    // Default minimum disclosure: NO student name or class exposed publicly
    const minimal = toPublicVerificationV2Response(base, true);
    expect(minimal.contract_version).toBe("2.0");
    expect(minimal.disclosure_mode).toBe("minimal");
    expect(minimal.valid).toBe(true);
    expect(minimal.verification_status).toBe("valid");
    expect(Object.keys(minimal)).not.toContain("recipient_name");
    expect(Object.keys(minimal)).not.toContain("class_label");
    expect(Object.keys(minimal)).not.toContain("father_name");
    expect(Object.keys(minimal)).not.toContain("date_of_birth");
    expect(Object.keys(minimal)).not.toContain("admission_no");
    expect(Object.keys(minimal)).not.toContain("revoked_reason");

    // Explicit opt-in exposes only allow-listed fields
    const named = toPublicVerificationV2Response(
      { ...base, public_disclosure_mode: "named_with_basis", public_disclosure_fields: ["recipient_name"] },
      true,
    );
    expect(named.disclosure_mode).toBe("named_with_basis");
    expect(named.recipient_name).toBe("Aarav Alpha");
    expect(Object.keys(named)).not.toContain("class_label");

    const cancelled = toPublicVerificationV2Response({ ...base, verification_status: "cancelled" }, true);
    expect(cancelled.valid).toBe(false);
    expect(cancelled.verification_status).toBe("cancelled");

    const superseded = toPublicVerificationV2Response({ ...base, verification_status: "superseded", superseded_by_serial: "TC/2026-27/0002" }, true);
    expect(superseded.valid).toBe(false);
    expect(superseded.superseded_by_serial).toBe("TC/2026-27/0002");

    const tampered = toPublicVerificationV2Response(
      { ...base, public_disclosure_mode: "named_with_basis", public_disclosure_fields: ["recipient_name", "class_label"] },
      false,
    );
    expect(tampered.valid).toBe(false);
    expect(tampered.verification_status).toBe("tampered");
    expect(Object.keys(tampered)).not.toContain("recipient_name");

    expect(compareHexDigestConstantTime(t1.tokenDigest, t1.tokenDigest)).toBe(true);
    expect(compareHexDigestConstantTime(t1.tokenDigest, t2.tokenDigest)).toBe(false);
    expect(compareHexDigestConstantTime(t1.tokenDigest, "bad")).toBe(false);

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

  it("handles truthful Transport, Fees, and Library clearance checks without fabricating dues", async () => {
    const makeDb = (rows: Record<string, unknown>[]) => ({
      from() {
        const chain = {
          select: () => chain,
          eq: () => chain,
          neq: () => chain,
          gt: () => chain,
          then: (resolve: (v: { data: Record<string, unknown>[]; error: null }) => unknown) => resolve({ data: rows, error: null }),
        };
        return chain;
      },
    });

    // Transport active assignment => pending_integration (NOT falsely verified dues)
    const activeTransport = await createTransportClearanceAdapter(makeDb([{ id: "ta-1", route_id: "r-1", status: "active" }]) as never)
      .check({ tenantId: "t-1", studentId: "s-1", staffId: null });
    expect(activeTransport.status).toBe("pending");
    expect(activeTransport.externalStatus).toBe("pending_integration");
    expect(activeTransport.metadata.transport_dues_source).toBe("unavailable");

    const noTransport = await createTransportClearanceAdapter(makeDb([]) as never)
      .check({ tenantId: "t-1", studentId: "s-1", staffId: null });
    expect(noTransport.status).toBe("not_applicable");
    expect(noTransport.externalStatus).toBe("verified");

    // Library returned loan with zero pending fine does NOT block clearance
    const libClear = await createLibraryClearanceAdapter(makeDb([{ id: "l-1", accession_no: "BK-1", status: "returned", fine_paise: 0, fine_status: "pending" }]) as never)
      .check({ tenantId: "t-1", studentId: "s-1", staffId: null });
    expect(libClear.status).toBe("cleared");

    // Library unpaid fine > 0 blocks clearance
    const libDue = await createLibraryClearanceAdapter(makeDb([{ id: "l-2", accession_no: "BK-2", status: "returned", fine_paise: 5000, fine_status: "pending" }]) as never)
      .check({ tenantId: "t-1", studentId: "s-1", staffId: null });
    expect(libDue.status).toBe("disputed");
    expect(libDue.metadata.pending_fine_paise).toBe(5000);

    // Fees uses authoritative balance_paise > 0 non-void invoices
    const feesDue = await createFeesClearanceAdapter(makeDb([{ id: "i-1", invoice_no: "INV-1", balance_paise: 25000, status: "open" }]) as never)
      .check({ tenantId: "t-1", studentId: "s-1", staffId: null });
    expect(feesDue.status).toBe("disputed");
    expect(feesDue.metadata.total_due_paise).toBe(25000);
  });

  it("enforces fail-closed Redis behaviour, tests Upstash /pipeline contract, and rejects free-text-only disclosure basis", async () => {
    const local = createCertificateVerifyRateLimiter({ limit: 2, windowMs: 60_000 });
    const r1 = await local.check("127.0.0.1");
    expect(r1.allowed).toBe(true);
    expect(r1.scope).toBe("process_local");
    expect(certificateVerifyRateLimitHeaders(r1)["X-RateLimit-Scope"]).toBe("process_local");

    // Simulated Upstash REST /pipeline endpoint via injected fetchImpl (no real Redis binary locally)
    let hits = 0;
    const fakeUpstash = createUpstashRestRateLimitStore({
      restUrl: "https://redis.local.test",
      restToken: "mock-token",
      fetchImpl: async (url, init) => {
        expect(String(url)).toBe("https://redis.local.test/pipeline");
        expect((init?.headers as Record<string, string>).Authorization).toBe("Bearer mock-token");
        const cmds = JSON.parse(String(init?.body)) as string[][];
        expect(cmds[0]![0]).toBe("INCR");
        expect(cmds[1]![0]).toBe("EXPIRE");
        hits += 1;
        return new Response(JSON.stringify([{ result: hits }, { result: 1 }]), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      },
    });
    const shared = createCertificateVerifyRateLimiter({
      limit: 2,
      windowMs: 60_000,
      distributedStore: fakeUpstash,
      onDistributedError: "fail_closed",
    });
    expect(await shared.check("127.0.0.1")).toMatchObject({ allowed: true, remaining: 1, scope: "distributed" });
    expect(await shared.check("127.0.0.1")).toMatchObject({ allowed: true, remaining: 0, scope: "distributed" });
    expect(await shared.check("127.0.0.1")).toMatchObject({ allowed: false, remaining: 0, scope: "distributed" });

    // Strict production fail-closed when configured Redis fails
    const failClosed = createCertificateVerifyRateLimiter({
      limit: 2,
      windowMs: 60_000,
      distributedStore: {
        scope: "distributed",
        async hit() {
          throw new Error("redis down");
        },
      },
      onDistributedError: "fail_closed",
    });
    const downRes = await failClosed.check("127.0.0.1");
    expect(downRes.allowed).toBe(false);
    expect(downRes.scope).toBe("distributed_unavailable");
    expect(downRes.storeUnavailable).toBe(true);
    expect(certificateVerifyRateLimitHeaders(downRes)["X-RateLimit-Scope"]).toBe("distributed_unavailable");

    // Non-production explicit opt-in fallback
    const devFallback = createCertificateVerifyRateLimiter({
      limit: 2,
      windowMs: 60_000,
      distributedStore: {
        scope: "distributed",
        async hit() {
          throw new Error("redis down");
        },
      },
      onDistributedError: "fallback_local",
    });
    expect((await devFallback.check("127.0.0.1")).scope).toBe("process_local");

    // Schema rejects free-text-only disclosure basis without basis_code + policy_ref + fields
    expect(upsertCertificateTypeSchema.safeParse({
      code: "tc",
      label: "Transfer Certificate",
      category: "student",
      prefix: "TC",
      public_disclosure_mode: "named_with_basis",
      public_disclosure_basis: "arbitrary free text only",
      public_disclosure_fields: ["recipient_name"],
    }).success).toBe(false);

    expect(upsertCertificateTypeSchema.safeParse({
      code: "tc",
      label: "Transfer Certificate",
      category: "student",
      prefix: "TC",
      public_disclosure_mode: "named_with_basis",
      public_disclosure_basis_code: "explicit_guardian_consent",
      public_disclosure_policy_ref: "POL-DPDP-2026-04",
      public_disclosure_basis: "Parent consent verified under school policy",
      public_disclosure_fields: ["recipient_name"],
    }).success).toBe(true);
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
