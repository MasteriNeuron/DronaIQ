import { assertCertificateStudent, assertIssuedCertificateScope } from "./campus";
import { pageInCampus } from "../campus-scope";
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/errors";
import { writeAuditLog } from "@/lib/modules/audit";
import {
  computeCertificateHash,
  DEFAULT_CERTIFICATE_TEMPLATES,
  generateVerificationCode,
  renderCertificateTemplate,
  toPublicVerificationResponse,
  validateCertificateTemplate,
  validateTcClearance,
  verifyCertificateHash,
} from "./engine";
import {
  batchCertificatesSchema,
  CERTIFICATE_PREFIXES,
  createCertificateSchema,
  createTemplateSchema,
  rejectCertificateSchema,
  revokeCertificateSchema,
  verificationCodeSchema,
  type CertificateType,
  type RecipientSnapshot,
} from "./schemas";
import { istToday } from "@/lib/admin/format";

export interface CertificateActor {
  tenantId: string;
  userId: string;
  role: string;
}

export function createCertificatesService(db: SupabaseClient) {
  async function resolveTemplateBody(tenantId: string, type: CertificateType, templateId?: string): Promise<string> {
    if (templateId) {
      const { data } = await db
        .from("certificate_templates")
        .select("body_template")
        .eq("tenant_id", tenantId)
        .eq("id", templateId)
        .maybeSingle();
      if (data?.body_template) return data.body_template as string;
    }

    const { data: def } = await db
      .from("certificate_templates")
      .select("body_template")
      .eq("tenant_id", tenantId)
      .eq("certificate_type", type)
      .eq("is_default", true)
      .maybeSingle();

    return (def?.body_template as string | undefined) ?? DEFAULT_CERTIFICATE_TEMPLATES[type];
  }

  async function issueExistingOrNew(
    actor: CertificateActor,
    cert: {
      id: string;
      certificate_type: CertificateType;
      academic_year_label: string;
      template_id: string | null;
      recipient_snapshot_json: RecipientSnapshot;
    },
  ) {
    const prefix = CERTIFICATE_PREFIXES[cert.certificate_type];
    // Reserved on the certificate row in one transaction: a retry gets the same serial, so there are no gaps or duplicates.
    const { data: serialNo, error: rpcErr } = await db.rpc("assign_certificate_serial", {
      p_tenant_id: actor.tenantId,
      p_certificate_id: cert.id,
      p_prefix: prefix,
    });

    if (rpcErr || typeof serialNo !== "string") {
      throw new ApiError(500, "serial_generation_failed");
    }

    const verificationCode = generateVerificationCode();
    const issuedAt = new Date().toISOString();
    const issueDate = issuedAt.slice(0, 10);

    const templateBody = await resolveTemplateBody(
      actor.tenantId,
      cert.certificate_type,
      cert.template_id ?? undefined,
    );
    const renderedBody = renderCertificateTemplate(templateBody, {
      student_name: cert.recipient_snapshot_json.full_name,
      father_name: cert.recipient_snapshot_json.father_name,
      mother_name: cert.recipient_snapshot_json.mother_name,
      admission_no: cert.recipient_snapshot_json.admission_no,
      class_label: cert.recipient_snapshot_json.class_label,
      academic_year: cert.academic_year_label,
      issue_date: issueDate,
      serial_no: serialNo,
      conduct: cert.recipient_snapshot_json.conduct,
      reason_for_leaving: cert.recipient_snapshot_json.reason_for_leaving,
    });

    const payloadSha256 = computeCertificateHash({
      tenant_id: actor.tenantId,
      serial_no: serialNo,
      certificate_type: cert.certificate_type,
      academic_year_label: cert.academic_year_label,
      recipient_snapshot_json: cert.recipient_snapshot_json,
    });

    const { data: updated, error: updErr } = await db
      .from("issued_certificates")
      .update({
        serial_no: serialNo,
        verification_code: verificationCode,
        rendered_body: renderedBody,
        payload_sha256: payloadSha256,
        status: "issued",
        approved_by: actor.userId,
        issued_at: issuedAt,
        updated_at: issuedAt,
      })
      .eq("tenant_id", actor.tenantId)
      .eq("id", cert.id)
      .select("*")
      .single();

    if (updErr || !updated) throw new ApiError(500, "server_error");

    await writeAuditLog(db, {
      tenantId: actor.tenantId,
      actorUserId: actor.userId,
      actorRole: actor.role,
      action: "certificate.issued",
      resourceType: "issued_certificates",
      resourceId: cert.id,
      metadata: { serial_no: serialNo, certificate_type: cert.certificate_type },
    });

    return updated;
  }

  /**
   * `fee_cleared` is never taken on the caller's word: for a Transfer Certificate it is recomputed from the student's open
   * invoices. Without a linked student it cannot be proven, so only a principal override can issue the certificate.
   */
  async function verifiedClearances<T extends Record<string, unknown>>(tenantId: string, type: CertificateType, studentRef: string | null | undefined, claimed: T): Promise<T> {
    if (type !== "tc") return claimed;
    let cleared = false;
    if (studentRef) {
      const { data } = await db.from("student_invoices").select("balance_paise").eq("tenant_id", tenantId).eq("student_id", studentRef).in("status", ["open", "partial"]);
      cleared = (data ?? []).every((r) => Number(r.balance_paise) <= 0);
    }
    return { ...claimed, fee_cleared: cleared };
  }

  return {
    async listTemplates(tenantId: string, type?: string) {
      let q = db.from("certificate_templates").select("*").eq("tenant_id", tenantId).order("certificate_type").order("name");
      if (type) q = q.eq("certificate_type", type);
      const { data, error } = await q;
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },

    async createTemplate(actor: CertificateActor, input: unknown) {
      const t = createTemplateSchema.parse(input);
      const problems = validateCertificateTemplate(t.body_template);
      if (problems.length > 0) throw new ApiError(422, "unsafe_template", problems.join("; "));
      if (t.is_default) {
        await db.from("certificate_templates").update({ is_default: false }).eq("tenant_id", actor.tenantId).eq("certificate_type", t.certificate_type);
      }
      const { data, error } = await db.from("certificate_templates").insert({ tenant_id: actor.tenantId, ...t }).select("*").single();
      if (error || !data) throw new ApiError(500, "server_error");
      await writeAuditLog(db, { tenantId: actor.tenantId, actorUserId: actor.userId, actorRole: actor.role, action: "certificate.template.created", resourceType: "certificate_templates", resourceId: data.id as string });
      return data;
    },

    async list(actor: CertificateActor, filters: { status?: string; certificate_type?: string; limit?: number }) {
      const limit = Math.min(200, Math.max(1, filters.limit ?? 50));
      const query = (from: number, to: number) => {
        let q = db
          .from("issued_certificates")
          .select("*")
          .eq("tenant_id", actor.tenantId)
          .order("created_at", { ascending: false })
          .range(from, to);
        if (filters.status) q = q.eq("status", filters.status);
        if (filters.certificate_type) q = q.eq("certificate_type", filters.certificate_type);
        return q;
      };
      return pageInCampus(db, actor, "student_ref_id", query, 0, limit);
    },

    async create(actor: CertificateActor, input: unknown) {
      const parsed = createCertificateSchema.parse(input);
      await assertCertificateStudent(db, actor, parsed.student_ref_id);
      const clearances = await verifiedClearances(actor.tenantId, parsed.certificate_type, parsed.student_ref_id, parsed.clearances_json);
      const clearanceCheck = validateTcClearance(parsed.certificate_type, clearances, actor.role);
      if (!clearanceCheck.ok) {
        throw new ApiError(422, "clearance_required", clearanceCheck.reason);
      }

      const issueNow = Boolean(parsed.issue_immediately) && (actor.role === "principal" || actor.role === "super_admin");
      const templateBody = await resolveTemplateBody(actor.tenantId, parsed.certificate_type, parsed.template_id);
      const renderedPreview = renderCertificateTemplate(templateBody, {
        student_name: parsed.recipient_snapshot_json.full_name,
        father_name: parsed.recipient_snapshot_json.father_name,
        mother_name: parsed.recipient_snapshot_json.mother_name,
        admission_no: parsed.recipient_snapshot_json.admission_no,
        class_label: parsed.recipient_snapshot_json.class_label,
        academic_year: parsed.academic_year_label,
        issue_date: istToday(),
        serial_no: "PENDING",
        conduct: parsed.recipient_snapshot_json.conduct,
        reason_for_leaving: parsed.recipient_snapshot_json.reason_for_leaving,
      });

      const { data: inserted, error } = await db
        .from("issued_certificates")
        .insert({
          tenant_id: actor.tenantId,
          template_id: parsed.template_id ?? null,
          certificate_type: parsed.certificate_type,
          academic_year_label: parsed.academic_year_label,
          student_ref_id: parsed.student_ref_id ?? null,
          recipient_snapshot_json: parsed.recipient_snapshot_json,
          clearances_json: clearances,
          rendered_body: renderedPreview,
          status: issueNow ? "pending_approval" : parsed.status,
          drafted_by: actor.userId,
        })
        .select("*")
        .single();

      if (error || !inserted) throw new ApiError(500, "server_error");

      if (issueNow) {
        return issueExistingOrNew(actor, {
          id: inserted.id as string,
          certificate_type: parsed.certificate_type,
          academic_year_label: parsed.academic_year_label,
          template_id: parsed.template_id ?? null,
          recipient_snapshot_json: parsed.recipient_snapshot_json,
        });
      }

      await writeAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "certificate.drafted",
        resourceType: "issued_certificates",
        resourceId: inserted.id as string,
        metadata: { certificate_type: parsed.certificate_type, status: parsed.status },
      });

      return inserted;
    },

    async approve(actor: CertificateActor, id: string) {
      await assertIssuedCertificateScope(db, actor, id);
      const { data: existing, error } = await db
        .from("issued_certificates")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("id", id)
        .maybeSingle();

      if (error) throw new ApiError(500, "server_error");
      if (!existing) throw new ApiError(404, "not_found");
      if (existing.status !== "draft" && existing.status !== "pending_approval") {
        throw new ApiError(409, "conflict", `Cannot approve certificate in status ${existing.status}`);
      }

      const certType = existing.certificate_type as CertificateType;
      const clearanceCheck = validateTcClearance(
        certType,
        await verifiedClearances(actor.tenantId, certType, existing.student_ref_id as string | null, (existing.clearances_json ?? {}) as Record<string, unknown>),
        actor.role,
      );
      if (!clearanceCheck.ok) {
        throw new ApiError(422, "clearance_required", clearanceCheck.reason);
      }

      return issueExistingOrNew(actor, {
        id,
        certificate_type: certType,
        academic_year_label: existing.academic_year_label as string,
        template_id: (existing.template_id as string | null) ?? null,
        recipient_snapshot_json: existing.recipient_snapshot_json as RecipientSnapshot,
      });
    },

    async reject(actor: CertificateActor, id: string, input: unknown) {
      await assertIssuedCertificateScope(db, actor, id);
      const parsed = rejectCertificateSchema.parse(input);
      const { data: existing, error: fetchErr } = await db
        .from("issued_certificates")
        .select("id, status")
        .eq("tenant_id", actor.tenantId)
        .eq("id", id)
        .maybeSingle();

      if (fetchErr) throw new ApiError(500, "server_error");
      if (!existing) throw new ApiError(404, "not_found");
      if (existing.status !== "draft" && existing.status !== "pending_approval") {
        throw new ApiError(409, "conflict", `Cannot reject certificate in status ${existing.status}`);
      }

      const { data, error } = await db
        .from("issued_certificates")
        .update({
          status: "rejected",
          rejection_reason: parsed.rejection_reason,
          updated_at: new Date().toISOString(),
        })
        .eq("tenant_id", actor.tenantId)
        .eq("id", id)
        .select("*")
        .single();

      if (error || !data) throw new ApiError(500, "server_error");

      await writeAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "certificate.rejected",
        resourceType: "issued_certificates",
        resourceId: id,
        metadata: { rejection_reason: parsed.rejection_reason },
      });

      return data;
    },

    async revoke(actor: CertificateActor, id: string, input: unknown) {
      await assertIssuedCertificateScope(db, actor, id);
      const parsed = revokeCertificateSchema.parse(input);
      const { data: existing, error: fetchErr } = await db
        .from("issued_certificates")
        .select("id, status, serial_no")
        .eq("tenant_id", actor.tenantId)
        .eq("id", id)
        .maybeSingle();

      if (fetchErr) throw new ApiError(500, "server_error");
      if (!existing) throw new ApiError(404, "not_found");
      if (existing.status !== "issued") {
        throw new ApiError(409, "conflict", "Only issued certificates can be revoked");
      }

      const nowIso = new Date().toISOString();
      const { data, error } = await db
        .from("issued_certificates")
        .update({
          status: "revoked",
          revoked_reason: parsed.revoked_reason,
          revoked_at: nowIso,
          updated_at: nowIso,
        })
        .eq("tenant_id", actor.tenantId)
        .eq("id", id)
        .select("*")
        .single();

      if (error || !data) throw new ApiError(500, "server_error");

      await writeAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "certificate.revoked",
        resourceType: "issued_certificates",
        resourceId: id,
        metadata: { serial_no: existing.serial_no, revoked_reason: parsed.revoked_reason },
      });

      return data;
    },

    async duplicate(actor: CertificateActor, originalId: string) {
      await assertIssuedCertificateScope(db, actor, originalId);
      const { data: original, error: fetchErr } = await db
        .from("issued_certificates")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("id", originalId)
        .maybeSingle();

      if (fetchErr) throw new ApiError(500, "server_error");
      if (!original) throw new ApiError(404, "not_found");
      if (original.status !== "issued") {
        throw new ApiError(409, "conflict", "Only an issued certificate can be duplicated");
      }

      const { data: inserted, error: insErr } = await db
        .from("issued_certificates")
        .insert({
          tenant_id: actor.tenantId,
          template_id: original.template_id ?? null,
          certificate_type: original.certificate_type,
          academic_year_label: original.academic_year_label,
          student_ref_id: original.student_ref_id ?? null,
          replaces_certificate_id: originalId,
          is_duplicate_copy: true,
          recipient_snapshot_json: original.recipient_snapshot_json,
          clearances_json: original.clearances_json ?? {},
          rendered_body: original.rendered_body,
          status: "pending_approval",
          drafted_by: actor.userId,
        })
        .select("*")
        .single();

      if (insErr || !inserted) throw new ApiError(500, "server_error");

      const issuedDuplicate = await issueExistingOrNew(actor, {
        id: inserted.id as string,
        certificate_type: original.certificate_type as CertificateType,
        academic_year_label: original.academic_year_label as string,
        template_id: (original.template_id as string | null) ?? null,
        recipient_snapshot_json: original.recipient_snapshot_json as RecipientSnapshot,
      });

      await writeAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "certificate.duplicated",
        resourceType: "issued_certificates",
        resourceId: issuedDuplicate.id as string,
        metadata: { replaces_certificate_id: originalId },
      });

      return issuedDuplicate;
    },

    async batchIssue(actor: CertificateActor, input: unknown) {
      const parsed = batchCertificatesSchema.parse(input);
      const issued: unknown[] = [];
      // the whole batch is checked first, so one outsider issues nothing
      for (const item of parsed.items) await assertCertificateStudent(db, actor, item.student_ref_id);

      for (const item of parsed.items) {
        const created = await this.create(actor, {
          template_id: parsed.template_id,
          certificate_type: parsed.certificate_type,
          academic_year_label: parsed.academic_year_label,
          student_ref_id: item.student_ref_id,
          recipient_snapshot_json: item.recipient_snapshot_json,
          clearances_json: {},
          issue_immediately: true,
        });
        issued.push(created);
      }

      return { count: issued.length, items: issued };
    },

    async getVerificationLogs(actor: CertificateActor, certificateId: string) {
      const tenantId = actor.tenantId;
      await assertIssuedCertificateScope(db, actor, certificateId);
      const { data: cert } = await db
        .from("issued_certificates")
        .select("id")
        .eq("tenant_id", tenantId)
        .eq("id", certificateId)
        .maybeSingle();

      if (!cert) throw new ApiError(404, "not_found");

      const { data, error } = await db
        .from("certificate_verification_logs")
        .select("id, certificate_id, verified_at, ip_hash, user_agent, hash_valid")
        .eq("tenant_id", tenantId)
        .eq("certificate_id", certificateId)
        .order("verified_at", { ascending: false })
        .limit(100);

      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },

    async verifyPublic(rawCode: string, ipHash: string | null, userAgent: string | null) {
      const code = verificationCodeSchema.parse(rawCode);
      const { data, error } = await db.rpc("verify_certificate_by_code", { p_code: code });

      if (error) throw new ApiError(500, "server_error");
      const row = Array.isArray(data) ? data[0] : data;
      if (!row) throw new ApiError(404, "not_found");

      const tamperFree = verifyCertificateHash({
        tenant_id: row.tenant_id as string,
        serial_no: row.serial_no as string,
        certificate_type: row.certificate_type as CertificateType,
        academic_year_label: row.academic_year_label as string,
        recipient_snapshot_json: row.recipient_snapshot_json as RecipientSnapshot,
        payload_sha256: row.payload_sha256 as string | null,
      });

      // Record the visit with the REAL tamper result (the database cannot recompute the canonical hash itself).
      await db.rpc("record_certificate_verification", {
        p_certificate_id: row.certificate_id as string,
        p_ip_hash: ipHash,
        p_user_agent: userAgent,
        p_hash_valid: tamperFree,
      });

      return toPublicVerificationResponse(
        {
          school_name: (row.school_name as string) ?? "School",
          certificate_type: row.certificate_type as CertificateType,
          serial_no: row.serial_no as string,
          academic_year_label: row.academic_year_label as string,
          is_duplicate_copy: Boolean(row.is_duplicate_copy),
          status: row.status as string,
          issued_at: (row.issued_at as string | null) ?? null,
          revoked_at: (row.revoked_at as string | null) ?? null,
          recipient_snapshot_json: row.recipient_snapshot_json as RecipientSnapshot,
        },
        tamperFree,
      );
    },
  };
}
