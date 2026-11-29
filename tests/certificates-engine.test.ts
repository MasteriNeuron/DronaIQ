import { describe, expect, it } from "vitest";
import {
  computeCertificateHash,
  DEFAULT_CERTIFICATE_TEMPLATES,
  renderCertificateTemplate,
  toPublicVerificationResponse,
  validateTcClearance,
  verifyCertificateHash,
} from "@/lib/modules/certificates/engine";
import { createCertificatesService } from "@/lib/modules/certificates/service";
import type { RecipientSnapshot } from "@/lib/modules/certificates/schemas";

const BASE_SNAPSHOT: RecipientSnapshot = {
  full_name: "Aarav Sharma",
  father_name: "Rajesh Sharma",
  mother_name: "Meena Sharma",
  admission_no: "ADM-2026-042",
  class_label: "Class 10-A",
  academic_year: "2026-27",
  conduct: "Good",
};

describe("certificates engine", () => {
  it("escapes HTML in rendered certificate templates to prevent stored XSS", () => {
    const rendered = renderCertificateTemplate(DEFAULT_CERTIFICATE_TEMPLATES.bonafide, {
      student_name: '<script>alert("xss")</script>',
      father_name: 'R. & S. "Sharma"',
      mother_name: "Meena",
      admission_no: "ADM-1",
      class_label: "10-A",
      academic_year: "2026-27",
      issue_date: "2026-08-15",
      serial_no: "BON/2026-27/0001",
    });

    expect(rendered).not.toContain("<script>");
    expect(rendered).toContain("&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;");
    expect(rendered).toContain("R. &amp; S. &quot;Sharma&quot;");
  });

  it("detects even a 1-character mutation in recipient snapshot via canonical SHA-256", () => {
    const hash = computeCertificateHash({
      tenant_id: "tenant-1",
      serial_no: "TC/2026-27/0001",
      certificate_type: "tc",
      academic_year_label: "2026-27",
      recipient_snapshot_json: BASE_SNAPSHOT,
    });

    expect(hash).toHaveLength(64);
    expect(
      verifyCertificateHash({
        tenant_id: "tenant-1",
        serial_no: "TC/2026-27/0001",
        certificate_type: "tc",
        academic_year_label: "2026-27",
        recipient_snapshot_json: BASE_SNAPSHOT,
        payload_sha256: hash,
      }),
    ).toBe(true);

    // Mutate 1 character in full_name
    const tampered: RecipientSnapshot = { ...BASE_SNAPSHOT, full_name: "Aarav Sharmb" };
    expect(
      verifyCertificateHash({
        tenant_id: "tenant-1",
        serial_no: "TC/2026-27/0001",
        certificate_type: "tc",
        academic_year_label: "2026-27",
        recipient_snapshot_json: tampered,
        payload_sha256: hash,
      }),
    ).toBe(false);
  });

  it("enforces TC No-Dues gate unless overridden by a principal", () => {
    expect(validateTcClearance("tc", { fee_cleared: false }, "admin_staff").ok).toBe(false);
    expect(validateTcClearance("tc", { fee_cleared: false, override_reason: "Special waiver" }, "admin_staff").ok).toBe(false);
    expect(validateTcClearance("tc", { fee_cleared: true }, "admin_staff").ok).toBe(true);
    expect(validateTcClearance("tc", { fee_cleared: false, override_reason: "Principal waiver approved" }, "principal").ok).toBe(true);
    expect(validateTcClearance("bonafide", { fee_cleared: false }, "admin_staff").ok).toBe(true);
  });

  it("supports Maker-Checker approval, rejection, revocation, and duplicate copy lineage", async () => {
    const certs: Array<Record<string, unknown>> = [];
    const auditLogs: Array<Record<string, unknown>> = [];
    let seq = 0;

    const mockDb = {
      async rpc(fn: string, args?: Record<string, unknown>) {
        if (fn === "assign_certificate_serial") {
          // Idempotent per certificate, like the real RPC: a retry returns the same serial.
          const cert = certs.find((c) => c.id === args?.p_certificate_id);
          if (cert?.serial_no) return { data: cert.serial_no, error: null };
          seq += 1;
          const serial = `BON/2026-27/${String(seq).padStart(4, "0")}`;
          if (cert) cert.serial_no = serial;
          return { data: serial, error: null };
        }
        return { data: null, error: null };
      },
      from(table: string) {
        const filters: Array<[string, unknown]> = [];
        let pendingInsert: Record<string, unknown> | null = null;
        let pendingUpdate: Record<string, unknown> | null = null;

        const api = {
          select() { return api; },
          eq(col: string, val: unknown) { filters.push([col, val]); return api; },
          order() { return api; },
          limit() { return api; },
          insert(row: Record<string, unknown>) {
            if (table === "dpdp_audit_logs") {
              auditLogs.push(row);
              return Promise.resolve({ data: row, error: null });
            }
            pendingInsert = row;
            return api;
          },
          update(patch: Record<string, unknown>) { pendingUpdate = patch; return api; },
          async maybeSingle() {
            if (table === "certificate_templates") return { data: null, error: null };
            const hit = certs.find((c) => filters.every(([k, v]) => c[k] === v));
            return { data: hit ?? null, error: null };
          },
          async single() {
            if (pendingInsert) {
              const row = { id: `cert-${certs.length + 1}`, ...pendingInsert };
              certs.push(row);
              return { data: row, error: null };
            }
            if (pendingUpdate) {
              const hit = certs.find((c) => filters.every(([k, v]) => c[k] === v));
              if (hit) Object.assign(hit, pendingUpdate);
              return { data: hit ?? null, error: null };
            }
            return { data: null, error: null };
          },
        };
        return api;
      },
    };

    const svc = createCertificatesService(mockDb as unknown as Parameters<typeof createCertificatesService>[0]);
    const clerk = { tenantId: "t-1", userId: "clerk-1", role: "admin_staff" };
    const principal = { tenantId: "t-1", userId: "prin-1", role: "principal" };

    // 1. Maker drafts pending_approval
    const draft = await svc.create(clerk, {
      certificate_type: "bonafide",
      academic_year_label: "2026-27",
      recipient_snapshot_json: BASE_SNAPSHOT,
    });
    expect(draft.status).toBe("pending_approval");
    expect(draft.serial_no).toBeUndefined();

    // 2. Checker approves -> serial_no, verification_code, payload_sha256 assigned
    const issued = await svc.approve(principal, draft.id as string);
    expect(issued.status).toBe("issued");
    expect(issued.serial_no).toBe("BON/2026-27/0001");
    expect(issued.verification_code).toMatch(/^DQ-[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}$/);
    expect(issued.payload_sha256).toHaveLength(64);

    // 3. Duplicate Copy lineage
    const dup = await svc.duplicate(principal, issued.id as string);
    expect(dup.is_duplicate_copy).toBe(true);
    expect(dup.replaces_certificate_id).toBe(issued.id);
    expect(dup.serial_no).toBe("BON/2026-27/0002");
    expect(dup.verification_code).not.toBe(issued.verification_code);

    // 4. Revoke original
    const revoked = await svc.revoke(principal, issued.id as string, { revoked_reason: "Lost in transit" });
    expect(revoked.status).toBe("revoked");
    expect(revoked.revoked_reason).toBe("Lost in transit");

    // 5. Reject another draft
    const draft2 = await svc.create(clerk, {
      certificate_type: "bonafide",
      academic_year_label: "2026-27",
      recipient_snapshot_json: BASE_SNAPSHOT,
    });
    const rejected = await svc.reject(principal, draft2.id as string, { rejection_reason: "Incorrect class" });
    expect(rejected.status).toBe("rejected");
    expect(auditLogs.length).toBeGreaterThanOrEqual(5);
  });

  it("strips all PII and internal UUIDs from public verification responses", () => {
    const res = toPublicVerificationResponse(
      {
        school_name: "DronaIQ Public School",
        certificate_type: "tc",
        serial_no: "TC/2026-27/0001",
        academic_year_label: "2026-27",
        is_duplicate_copy: false,
        status: "issued",
        issued_at: "2026-08-15T10:00:00.000Z",
        revoked_at: null,
        recipient_snapshot_json: BASE_SNAPSHOT,
      },
      true,
    );

    expect(res).toEqual({
      valid: true,
      tamper_free: true,
      school_name: "DronaIQ Public School",
      certificate_type: "tc",
      serial_no: "TC/2026-27/0001",
      recipient_name: "Aarav Sharma",
      class_label: "Class 10-A",
      academic_year: "2026-27",
      is_duplicate_copy: false,
      status: "issued",
      issued_at: "2026-08-15T10:00:00.000Z",
      revoked_at: null,
    });
    expect(Object.keys(res)).not.toContain("father_name");
    expect(Object.keys(res)).not.toContain("mother_name");
    expect(Object.keys(res)).not.toContain("admission_no");
    expect(Object.keys(res)).not.toContain("tenant_id");
    expect(Object.keys(res)).not.toContain("certificate_id");
  });
});
