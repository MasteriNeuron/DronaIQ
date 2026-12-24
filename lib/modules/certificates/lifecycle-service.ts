import { assertCertificateStudent, assertIssuedCertificateScope } from "./campus";
import { pageInCampus } from "../campus-scope";
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/errors";
import { writeAuditLog } from "@/lib/modules/audit";
import {
  compareHexDigestConstantTime,
  computeCertificateHash,
  DEFAULT_CERTIFICATE_TEMPLATES,
  formatDateInWords,
  generateSecureVerificationToken,
  hashVerificationToken,
  renderCertificateTemplateV2,
  toPublicVerificationV2Response,
  validateCertificateTemplateV2,
  verifyCertificateHash,
  type PublicDisclosureField,
  type PublicDisclosureMode,
} from "./engine";
import {
  allClearancesSettled,
  createDefaultClearanceAdapters,
  type ClearanceAdapter,
  type ClearanceDepartment,
} from "./clearance-adapters";
import { emitCertificateEvent } from "./events";
import {
  assertMakerChecker,
  assertTransitionRole,
  assertValidTransition,
  defaultDueAt,
  toBaseCertificateType,
  type CertificateCategory,
  type RequestStatus,
} from "./lifecycle-machine";
import {
  cancellationActionSchema,
  clearanceDecisionSchema,
  createCertificateRequestSchema,
  createTemplateVersionSchema,
  transitionRequestSchema,
  upsertCertificateTypeSchema,
  upsertSerialPolicySchema,
  verificationTokenV2Schema,
  type CertificateType,
  type RecipientSnapshot,
} from "./schemas";
import {
  createUnconfiguredSignatureProvider,
  type SignatureProvider,
} from "./signature-adapter";
import {
  isGuardianOfStudent,
  isSelfStudent,
  loadCanonicalStaffData,
  loadCanonicalStudentData,
} from "./sis-data-adapter";
import {
  clampSignedUrlTtl,
  computeBufferSha256,
  type CertificateVaultAdapter,
} from "./vault-adapter";

export interface LifecycleActor {
  tenantId: string;
  userId: string;
  role: string;
}

export interface LifecycleDeps {
  clearanceAdapters?: Partial<Record<ClearanceDepartment, ClearanceAdapter>>;
  signatureProvider?: SignatureProvider;
  vaultAdapter?: CertificateVaultAdapter;
}

/**
 * Full Module 25 certificate lifecycle service (requests, versioned templates,
 * serial policies/ledger, parallel No-Dues, maker-checker approval, signing,
 * private vault download URLs, immutable snapshots, duplicate/cancel/reissue,
 * and v2 public QR verification).
 */
export function createCertificateLifecycleService(db: SupabaseClient, deps: LifecycleDeps = {}) {
  const defaultClearances = createDefaultClearanceAdapters(db);
  const signatureProvider = deps.signatureProvider ?? createUnconfiguredSignatureProvider();
  const vaultAdapter = deps.vaultAdapter;

  async function recordHistory(input: {
    tenantId: string;
    requestId: string;
    fromStatus: string | null;
    toStatus: string;
    actor: LifecycleActor;
    reason?: string | null;
    metadata?: Record<string, unknown>;
  }) {
    const { error } = await db.from("certificate_request_history").insert({
      tenant_id: input.tenantId,
      request_id: input.requestId,
      from_status: input.fromStatus,
      to_status: input.toStatus,
      actor_user_id: input.actor.userId,
      actor_role: input.actor.role,
      reason: input.reason ?? null,
      metadata: input.metadata ?? {},
    });
    if (error) throw new ApiError(500, "history_write_failed");
  }

  async function getTypeConfig(tenantId: string, typeCode: string, campusCode = "") {
    if (campusCode) {
      const { data: campusMatch } = await db
        .from("certificate_type_configs")
        .select("*")
        .eq("tenant_id", tenantId)
        .eq("code", typeCode)
        .eq("campus_code", campusCode)
        .maybeSingle();
      if (campusMatch) return campusMatch;
    }
    const { data } = await db
      .from("certificate_type_configs")
      .select("*")
      .eq("tenant_id", tenantId)
      .eq("code", typeCode)
      .eq("campus_code", "")
      .maybeSingle();
    return data ?? null;
  }

  /** S13: staff act only on students at their own campuses (school-wide staff on all). A student outside that scope answers like a missing one. */
  async function assertStaffStudentScope(actor: LifecycleActor, studentId: string) {
    const { data, error } = await db.rpc("sis_student_in_scope_v1", { p_tenant_id: actor.tenantId, p_actor_id: actor.userId, p_student_id: studentId });
    if (error) throw new ApiError(500, "server_error");
    if (data !== true) throw new ApiError(404, "not_found");
  }

  async function assertSubjectAuthority(actor: LifecycleActor, subjectType: string, studentId?: string, staffId?: string) {
    if (actor.role === "super_admin" || actor.role === "principal" || actor.role === "admin_staff") {
      if (subjectType === "student" && studentId) await assertStaffStudentScope(actor, studentId);
      return;
    }
    if (subjectType === "student" && studentId) {
      if (actor.role === "parent" && (await isGuardianOfStudent(db, actor.tenantId, actor.userId, studentId))) return;
      if (actor.role === "student" && (await isSelfStudent(db, actor.tenantId, actor.userId, studentId))) return;
      if (actor.role === "teacher") { await assertStaffStudentScope(actor, studentId); return; }
    }
    if (subjectType === "staff" && staffId && actor.role !== "parent" && actor.role !== "student") {
      const { data } = await db
        .from("staff_profiles")
        .select("id")
        .eq("tenant_id", actor.tenantId)
        .eq("id", staffId)
        .eq("user_id", actor.userId)
        .maybeSingle();
      if (data) return;
    }
    throw new ApiError(403, "forbidden", "You are not authorised to request a certificate for this subject.");
  }

  /** Loads the request and applies the campus boundary before anything is read from it or changed. */
  async function getRequestOrThrow(actor: LifecycleActor, requestId: string) {
    const tenantId = actor.tenantId;
    const { data, error } = await db
      .from("certificate_requests")
      .select("*")
      .eq("tenant_id", tenantId)
      .eq("id", requestId)
      .maybeSingle();
    if (error) throw new ApiError(500, "server_error");
    if (!data) throw new ApiError(404, "not_found");
    await assertCertificateStudent(db, actor, data.student_id);
    return data;
  }

  async function assertRequestReadAccess(actor: LifecycleActor, req: Record<string, unknown>) {
    if (["super_admin", "principal", "admin_staff"].includes(actor.role)) {
      if (req.student_id) await assertStaffStudentScope(actor, String(req.student_id));
      return;
    }
    if (actor.role === "accountant" && (req.category === "financial" || req.status === "awaiting_clearance")) return;
    // a guardian who asked for a child's certificate keeps access only while the link does
    if (req.requested_by_user_id === actor.userId && !(actor.role === "parent" && req.student_id)) return;
    if (req.student_id && actor.role === "parent" && (await isGuardianOfStudent(db, actor.tenantId, actor.userId, String(req.student_id)))) return;
    if (req.student_id && actor.role === "student" && (await isSelfStudent(db, actor.tenantId, actor.userId, String(req.student_id)))) return;
    throw new ApiError(404, "not_found");
  }

  return {
    // -----------------------------------------------------------------------
    // 1. Configurable certificate types
    // -----------------------------------------------------------------------
    async seedDefaultTypes(actor: LifecycleActor) {
      const { data, error } = await db.rpc("seed_default_certificate_types", { p_tenant_id: actor.tenantId });
      if (error) throw new ApiError(500, "server_error");
      return { inserted: Number(data ?? 0) };
    },

    async listTypes(tenantId: string, category?: string) {
      let q = db
        .from("certificate_type_configs")
        .select("*")
        .eq("tenant_id", tenantId)
        .order("category")
        .order("code");
      if (category) q = q.eq("category", category);
      const { data, error } = await q;
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },

    async upsertType(actor: LifecycleActor, input: unknown) {
      if (!["super_admin", "principal"].includes(actor.role)) {
        throw new ApiError(403, "forbidden", "Only principal or super_admin may configure certificate types or public disclosure policy.");
      }
      const parsed = upsertCertificateTypeSchema.parse(input);
      const { data: prev } = await db
        .from("certificate_type_configs")
        .select("public_disclosure_mode, public_disclosure_fields, public_disclosure_basis_code, public_disclosure_policy_ref")
        .eq("tenant_id", actor.tenantId)
        .eq("code", parsed.code)
        .eq("campus_code", parsed.campus_code)
        .maybeSingle();

      const nowIso = new Date().toISOString();
      const disclosureChanged =
        !prev ||
        prev.public_disclosure_mode !== parsed.public_disclosure_mode ||
        JSON.stringify(prev.public_disclosure_fields ?? []) !== JSON.stringify(parsed.public_disclosure_fields) ||
        (prev.public_disclosure_basis_code ?? null) !== (parsed.public_disclosure_basis_code ?? null) ||
        (prev.public_disclosure_policy_ref ?? null) !== (parsed.public_disclosure_policy_ref ?? null);

      const { data, error } = await db
        .from("certificate_type_configs")
        .upsert(
          {
            tenant_id: actor.tenantId,
            ...parsed,
            board_code: parsed.board_code ?? null,
            default_expiry_days: parsed.default_expiry_days ?? null,
            public_disclosure_basis_code: parsed.public_disclosure_mode === "named_with_basis" ? parsed.public_disclosure_basis_code ?? null : null,
            public_disclosure_policy_ref: parsed.public_disclosure_mode === "named_with_basis" ? parsed.public_disclosure_policy_ref ?? null : null,
            public_disclosure_basis: parsed.public_disclosure_mode === "named_with_basis" ? parsed.public_disclosure_basis ?? null : null,
            ...(disclosureChanged && parsed.public_disclosure_mode === "named_with_basis"
              ? { public_disclosure_approved_by: actor.userId, public_disclosure_approved_at: nowIso }
              : {}),
            created_by: actor.userId,
            updated_at: nowIso,
          },
          { onConflict: "tenant_id,code,campus_code" },
        )
        .select("*")
        .single();
      if (error || !data) throw new ApiError(500, "server_error");
      await writeAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "certificate.type.upserted",
        resourceType: "certificate_type_configs",
        resourceId: String(data.id),
        metadata: { code: parsed.code, campus_code: parsed.campus_code, category: parsed.category },
      });
      if (disclosureChanged) {
        await writeAuditLog(db, {
          tenantId: actor.tenantId,
          actorUserId: actor.userId,
          actorRole: actor.role,
          action: "certificate.public_disclosure_policy.updated",
          resourceType: "certificate_type_configs",
          resourceId: String(data.id),
          metadata: {
            code: parsed.code,
            previous_mode: prev?.public_disclosure_mode ?? null,
            new_mode: parsed.public_disclosure_mode,
            new_fields: parsed.public_disclosure_fields,
            basis_code: parsed.public_disclosure_basis_code ?? null,
            policy_ref: parsed.public_disclosure_policy_ref ?? null,
          },
        });
      }
      return data;
    },

    // -----------------------------------------------------------------------
    // 2. Versioned & lockable templates
    // -----------------------------------------------------------------------
    async listTemplateVersions(tenantId: string, filters: { type_code?: string; approval_status?: string } = {}) {
      let q = db
        .from("certificate_template_versions")
        .select("*")
        .eq("tenant_id", tenantId)
        .order("type_code")
        .order("version_number", { ascending: false });
      if (filters.type_code) q = q.eq("type_code", filters.type_code);
      if (filters.approval_status) q = q.eq("approval_status", filters.approval_status);
      const { data, error } = await q;
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },

    async createTemplateVersion(actor: LifecycleActor, input: unknown) {
      const parsed = createTemplateVersionSchema.parse(input);
      const problems = validateCertificateTemplateV2(parsed.body_template);
      if (problems.length > 0) throw new ApiError(422, "unsafe_template", problems.join("; "));

      const { data: latest } = await db
        .from("certificate_template_versions")
        .select("version_number")
        .eq("tenant_id", actor.tenantId)
        .eq("type_code", parsed.type_code)
        .eq("campus_code", parsed.campus_code)
        .eq("locale", parsed.locale)
        .order("version_number", { ascending: false })
        .limit(1)
        .maybeSingle();

      const nextVersion = Number(latest?.version_number ?? 0) + 1;
      const { data, error } = await db
        .from("certificate_template_versions")
        .insert({
          tenant_id: actor.tenantId,
          template_id: parsed.template_id ?? null,
          type_code: parsed.type_code,
          campus_code: parsed.campus_code,
          board_code: parsed.board_code ?? null,
          academic_session_id: parsed.academic_session_id ?? null,
          version_number: nextVersion,
          name: parsed.name,
          locale: parsed.locale,
          body_template: parsed.body_template,
          field_schema: parsed.field_schema,
          date_format: parsed.date_format,
          number_format: parsed.number_format,
          approval_status: "draft",
          effective_from: parsed.effective_from ?? null,
          effective_to: parsed.effective_to ?? null,
          created_by: actor.userId,
        })
        .select("*")
        .single();
      if (error || !data) throw new ApiError(500, "server_error");
      await writeAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "certificate.template_version.created",
        resourceType: "certificate_template_versions",
        resourceId: String(data.id),
        metadata: { type_code: parsed.type_code, version_number: nextVersion },
      });
      return data;
    },

    async approveTemplateVersion(actor: LifecycleActor, versionId: string) {
      if (!["super_admin", "principal"].includes(actor.role)) {
        throw new ApiError(403, "forbidden", "Only principal or super_admin may approve template versions.");
      }
      const { data: existing } = await db
        .from("certificate_template_versions")
        .select("id, approval_status")
        .eq("tenant_id", actor.tenantId)
        .eq("id", versionId)
        .maybeSingle();
      if (!existing) throw new ApiError(404, "not_found");
      if (existing.approval_status === "archived") {
        throw new ApiError(409, "conflict", "Archived template version cannot be approved.");
      }
      const nowIso = new Date().toISOString();
      const { data, error } = await db
        .from("certificate_template_versions")
        .update({ approval_status: "approved", approved_by: actor.userId, approved_at: nowIso, updated_at: nowIso })
        .eq("tenant_id", actor.tenantId)
        .eq("id", versionId)
        .select("*")
        .single();
      if (error || !data) throw new ApiError(500, "server_error");
      await writeAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "certificate.template_version.approved",
        resourceType: "certificate_template_versions",
        resourceId: versionId,
      });
      return data;
    },

    // -----------------------------------------------------------------------
    // 3. Serial-number policies & ledger
    // -----------------------------------------------------------------------
    async listSerialPolicies(tenantId: string) {
      const { data, error } = await db
        .from("certificate_serial_policies")
        .select("*")
        .eq("tenant_id", tenantId)
        .order("type_code")
        .order("academic_year_label", { ascending: false });
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },

    async upsertSerialPolicy(actor: LifecycleActor, input: unknown) {
      const parsed = upsertSerialPolicySchema.parse(input);
      const { data, error } = await db
        .from("certificate_serial_policies")
        .upsert(
          {
            tenant_id: actor.tenantId,
            ...parsed,
            created_by: actor.userId,
            updated_at: new Date().toISOString(),
          },
          { onConflict: "tenant_id,campus_code,type_code,academic_year_label" },
        )
        .select("*")
        .single();
      if (error || !data) throw new ApiError(500, "server_error");
      return data;
    },

    async listSerialLedger(tenantId: string, typeCode?: string, limit = 100) {
      let q = db
        .from("certificate_serial_ledger")
        .select("*")
        .eq("tenant_id", tenantId)
        .order("created_at", { ascending: false })
        .limit(Math.min(200, Math.max(1, limit)));
      if (typeCode) q = q.eq("type_code", typeCode);
      const { data, error } = await q;
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },

    // -----------------------------------------------------------------------
    // 4. Certificate request lifecycle (idempotent, canonical data mapped)
    // -----------------------------------------------------------------------
    async listRequests(actor: LifecycleActor, filters: { status?: string; type_code?: string; limit?: number; offset?: number } = {}) {
      const limit = Math.min(200, Math.max(1, filters.limit ?? 50));
      const offset = Math.max(0, filters.offset ?? 0);
      const query = (from: number, to: number) => {
        let q = db
          .from("certificate_requests")
          .select("*")
          .eq("tenant_id", actor.tenantId)
          .order("created_at", { ascending: false })
          .range(from, to);
        if (filters.status) q = q.eq("status", filters.status);
        if (filters.type_code) q = q.eq("type_code", filters.type_code);
        if (!["super_admin", "principal", "admin_staff"].includes(actor.role)) {
          if (actor.role === "accountant") {
            q = q.in("status", ["awaiting_clearance", "under_review", "approved", "issued"]);
          } else {
            q = q.eq("requested_by_user_id", actor.userId);
          }
        }
        return q;
      };
      return { items: await pageInCampus(db, actor, "student_id", query, offset, limit), limit, offset };
    },

    async getRequestDetail(actor: LifecycleActor, requestId: string) {
      const req = await getRequestOrThrow(actor, requestId);
      await assertRequestReadAccess(actor, req);
      const [history, clearances, approvals] = await Promise.all([
        db.from("certificate_request_history").select("*").eq("tenant_id", actor.tenantId).eq("request_id", requestId).order("created_at", { ascending: true }),
        db.from("certificate_no_dues_clearances").select("*").eq("tenant_id", actor.tenantId).eq("request_id", requestId).order("department"),
        db.from("certificate_approvals").select("*").eq("tenant_id", actor.tenantId).eq("request_id", requestId).order("decided_at", { ascending: true }),
      ]);
      return {
        request: req,
        history: history.data ?? [],
        clearances: clearances.data ?? [],
        approvals: approvals.data ?? [],
      };
    },

    async createRequest(actor: LifecycleActor, input: unknown) {
      const parsed = createCertificateRequestSchema.parse(input);

      // Idempotency: return existing request for repeated client submission / retry
      const { data: existingByKey } = await db
        .from("certificate_requests")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("idempotency_key", parsed.idempotency_key)
        .maybeSingle();
      if (existingByKey) {
        await assertRequestReadAccess(actor, existingByKey);   // a replayed key must not show a request the caller could not open
        return { request: existingByKey, replayed: true };
      }

      if (parsed.subject_type === "student" && !parsed.student_id) {
        throw new ApiError(422, "validation_error", "student_id is required for student certificates");
      }
      if (parsed.subject_type === "staff" && !parsed.staff_id) {
        throw new ApiError(422, "validation_error", "staff_id is required for staff certificates");
      }

      await assertSubjectAuthority(actor, parsed.subject_type, parsed.student_id, parsed.staff_id);

      const typeCfg = await getTypeConfig(actor.tenantId, parsed.type_code, parsed.campus_code);
      if (typeCfg && !typeCfg.is_active) {
        throw new ApiError(422, "inactive_certificate_type", `Certificate type ${parsed.type_code} is inactive.`);
      }
      const isSelfRole = actor.role === "parent" || actor.role === "student";
      if (isSelfRole && typeCfg && !typeCfg.allow_self_request) {
        throw new ApiError(403, "forbidden", "Self-service requests are not enabled for this certificate type.");
      }

      // Duplicate/reissue validation
      if ((parsed.is_duplicate_request || parsed.is_reissue_request) && !parsed.original_certificate_id) {
        throw new ApiError(422, "validation_error", "original_certificate_id is required for duplicate or reissue requests.");
      }
      if (parsed.is_duplicate_request && typeCfg && !typeCfg.allow_duplicate) {
        throw new ApiError(422, "duplicate_not_allowed", "Duplicate issuance is disabled for this certificate type.");
      }
      if (parsed.original_certificate_id) {
        const { data: orig } = await db
          .from("issued_certificates")
          .select("id, status")
          .eq("tenant_id", actor.tenantId)
          .eq("id", parsed.original_certificate_id)
          .maybeSingle();
        if (!orig) throw new ApiError(404, "not_found", "Original certificate not found.");
        if (parsed.is_duplicate_request && orig.status !== "issued") {
          throw new ApiError(409, "conflict", "Only an issued certificate can have a duplicate copy requested.");
        }
      }

      // Pull canonical snapshot from owning modules (never duplicate canonical records)
      let canonical: Record<string, unknown> = { ...parsed.manual_fields, academic_year: parsed.academic_year_label };
      if (parsed.subject_type === "student" && parsed.student_id) {
        const sis = await loadCanonicalStudentData(db, actor.tenantId, parsed.student_id, parsed.academic_session_id);
        if (!sis) throw new ApiError(404, "not_found", "Student not found in this school.");
        canonical = {
          ...canonical,
          full_name: sis.fullName,
          admission_no: sis.admissionNo ?? canonical.admission_no,
          class_label: sis.classLabel ?? canonical.class_label,
          father_name: sis.fatherName ?? canonical.father_name,
          mother_name: sis.motherName ?? canonical.mother_name,
          date_of_birth: sis.dateOfBirth ?? canonical.date_of_birth,
          academic_session_name: sis.academicSessionName ?? parsed.academic_year_label,
          ...(sis.attendanceSummary ? { attendance_summary: sis.attendanceSummary } : {}),
        };
      } else if (parsed.subject_type === "staff" && parsed.staff_id) {
        const staff = await loadCanonicalStaffData(db, actor.tenantId, parsed.staff_id);
        if (!staff) throw new ApiError(404, "not_found", "Staff record not found in this school.");
        canonical = {
          ...canonical,
          full_name: staff.fullName,
          employee_code: staff.employeeCode ?? canonical.employee_code,
        };
      }

      const category = ((typeCfg?.category as CertificateCategory | undefined) ??
        (parsed.subject_type === "staff" ? "staff" : "student")) as CertificateCategory;
      const initialStatus: RequestStatus = parsed.submit_immediately ? "submitted" : "draft";
      const channel =
        actor.role === "parent" ? "parent_portal" : actor.role === "student" ? "student_portal" : actor.role === "admin_staff" ? "registrar" : "admin";
      const nowIso = new Date().toISOString();

      const { data: created, error } = await db
        .from("certificate_requests")
        .insert({
          tenant_id: actor.tenantId,
          idempotency_key: parsed.idempotency_key,
          type_code: parsed.type_code,
          category,
          campus_code: parsed.campus_code,
          academic_session_id: parsed.academic_session_id ?? null,
          academic_year_label: parsed.academic_year_label,
          subject_type: parsed.subject_type,
          student_id: parsed.student_id ?? null,
          staff_id: parsed.staff_id ?? null,
          requested_by_user_id: actor.userId,
          requested_by_role: actor.role,
          request_channel: channel,
          template_version_id: parsed.template_version_id ?? null,
          policy_pack_version: (typeCfg?.policy_pack_version as string | undefined) ?? "v1",
          reason: parsed.reason ?? null,
          supporting_documents: parsed.supporting_documents,
          canonical_data_snapshot: canonical,
          status: initialStatus,
          due_at: defaultDueAt(category),
          submitted_at: parsed.submit_immediately ? nowIso : null,
          original_certificate_id: parsed.original_certificate_id ?? null,
          is_duplicate_request: parsed.is_duplicate_request,
          is_reissue_request: parsed.is_reissue_request,
          correlation_id: parsed.correlation_id ?? null,
        })
        .select("*")
        .single();

      if (error || !created) {
        if ((error as { code?: string } | null)?.code === "23505") {
          const { data: winner } = await db
            .from("certificate_requests")
            .select("*")
            .eq("tenant_id", actor.tenantId)
            .eq("idempotency_key", parsed.idempotency_key)
            .single();
          if (winner) return { request: winner, replayed: true };
        }
        throw new ApiError(500, "server_error");
      }

      await recordHistory({
        tenantId: actor.tenantId,
        requestId: String(created.id),
        fromStatus: null,
        toStatus: initialStatus,
        actor,
        reason: parsed.reason ?? "Request created",
      });

      await emitCertificateEvent(db, {
        tenantId: actor.tenantId,
        eventType: "certificate.requested",
        idempotencyKey: `cert-req:${created.id}`,
        correlationId: parsed.correlation_id,
        payload: {
          request_id: created.id,
          type_code: parsed.type_code,
          category,
          status: initialStatus,
        },
      });

      await writeAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "certificate.request.created",
        resourceType: "certificate_requests",
        resourceId: String(created.id),
        metadata: { type_code: parsed.type_code, status: initialStatus, is_duplicate: parsed.is_duplicate_request, is_reissue: parsed.is_reissue_request },
      });

      return { request: created, replayed: false };
    },

    async transitionRequest(actor: LifecycleActor, requestId: string, input: unknown) {
      const parsed = transitionRequestSchema.parse(input);
      const req = await getRequestOrThrow(actor, requestId);
      const current = req.status as RequestStatus;
      const isRequester = req.requested_by_user_id === actor.userId;

      assertTransitionRole(parsed.to_status, actor.role, isRequester);
      assertValidTransition(current, parsed.to_status);

      if (parsed.expected_version !== undefined && Number(req.version) !== parsed.expected_version) {
        throw new ApiError(409, "version_conflict", "Certificate request was updated concurrently; refresh and retry.");
      }

      const nowIso = new Date().toISOString();
      const patch: Record<string, unknown> = {
        status: parsed.to_status,
        version: Number(req.version) + 1,
        updated_at: nowIso,
      };
      if (parsed.to_status === "submitted") patch.submitted_at = nowIso;
      if (parsed.to_status === "under_review") {
        patch.reviewed_at = nowIso;
        patch.assigned_reviewer_id = actor.userId;
      }
      if (parsed.to_status === "on_hold") patch.hold_reason = parsed.reason ?? null;
      if (parsed.to_status === "rejected") patch.rejection_reason = parsed.reason ?? null;
      if (parsed.to_status === "cancelled") patch.cancellation_reason = parsed.reason ?? null;
      if (parsed.override_reason && ["super_admin", "principal"].includes(actor.role)) {
        patch.override_reason = parsed.override_reason;
        patch.override_by = actor.userId;
        patch.override_at = nowIso;
      }

      const { data: updated, error } = await db
        .from("certificate_requests")
        .update(patch)
        .eq("tenant_id", actor.tenantId)
        .eq("id", requestId)
        .eq("version", Number(req.version))
        .select("*")
        .single();
      if (error || !updated) throw new ApiError(409, "version_conflict", "Concurrent update conflict.");

      await recordHistory({
        tenantId: actor.tenantId,
        requestId,
        fromStatus: current,
        toStatus: parsed.to_status,
        actor,
        reason: parsed.reason ?? parsed.override_reason ?? null,
      });

      if (parsed.to_status === "under_review") {
        await emitCertificateEvent(db, {
          tenantId: actor.tenantId,
          eventType: "certificate.review_requested",
          idempotencyKey: `cert-review:${requestId}:v${updated.version}`,
          correlationId: req.correlation_id as string | null,
          payload: { request_id: requestId, type_code: req.type_code },
        });
      }

      return updated;
    },

    // -----------------------------------------------------------------------
    // 5. Parallel multi-department No-Dues orchestration
    // -----------------------------------------------------------------------
    async requestClearances(actor: LifecycleActor, requestId: string, departments?: ClearanceDepartment[]) {
      if (!["super_admin", "principal", "admin_staff"].includes(actor.role)) {
        throw new ApiError(403, "forbidden", "Only office staff or principal may trigger No-Dues checks.");
      }
      const req = await getRequestOrThrow(actor, requestId);
      const typeCfg = await getTypeConfig(actor.tenantId, String(req.type_code), String(req.campus_code ?? ""));
      const targetDepts: ClearanceDepartment[] =
        departments && departments.length > 0
          ? departments
          : ((typeCfg?.required_clearances as ClearanceDepartment[] | undefined) ?? ["fees", "library", "transport"]);

      // Run all department checks in parallel via their owning module adapters
      const results = await Promise.all(
        targetDepts.map((dept) => {
          const adapter = deps.clearanceAdapters?.[dept] ?? defaultClearances[dept];
          return adapter.check({
            tenantId: actor.tenantId,
            studentId: (req.student_id as string | null) ?? null,
            staffId: (req.staff_id as string | null) ?? null,
          });
        }),
      );

      const nowIso = new Date().toISOString();
      const rows = [];
      for (const r of results) {
        const { data, error } = await db
          .from("certificate_no_dues_clearances")
          .upsert(
            {
              tenant_id: actor.tenantId,
              request_id: requestId,
              department: r.department,
              department_label: r.departmentLabel,
              source_module: r.sourceModule,
              external_status: r.externalStatus,
              status: r.status,
              requested_at: nowIso,
              decided_at: r.status !== "pending" ? nowIso : null,
              reason: r.reason,
              supporting_reference: r.supportingReference,
              metadata: r.metadata,
              updated_at: nowIso,
            },
            { onConflict: "tenant_id,request_id,department,department_label" },
          )
          .select("*")
          .single();
        if (error || !data) throw new ApiError(500, "clearance_upsert_failed");
        rows.push(data);
      }

      if (["submitted", "under_review"].includes(String(req.status))) {
        await db
          .from("certificate_requests")
          .update({ status: "awaiting_clearance", version: Number(req.version) + 1, updated_at: nowIso })
          .eq("tenant_id", actor.tenantId)
          .eq("id", requestId);
        await recordHistory({
          tenantId: actor.tenantId,
          requestId,
          fromStatus: String(req.status),
          toStatus: "awaiting_clearance",
          actor,
          reason: `Requested clearances: ${targetDepts.join(", ")}`,
        });
      }

      await emitCertificateEvent(db, {
        tenantId: actor.tenantId,
        eventType: allClearancesSettled(rows) ? "certificate.clearance_completed" : "certificate.clearance_requested",
        idempotencyKey: `cert-clr:${requestId}:${targetDepts.slice().sort().join(",")}:${rows.map((x) => x.status).join(",")}`,
        correlationId: req.correlation_id as string | null,
        payload: { request_id: requestId, departments: targetDepts, all_settled: allClearancesSettled(rows) },
      });

      return { request_id: requestId, clearances: rows, all_settled: allClearancesSettled(rows) };
    },

    async decideClearance(actor: LifecycleActor, requestId: string, input: unknown) {
      const parsed = clearanceDecisionSchema.parse(input);
      const isApprover = ["super_admin", "principal"].includes(actor.role);
      const isOffice = ["super_admin", "principal", "admin_staff"].includes(actor.role);
      const isFeeOfficer = actor.role === "accountant" && parsed.department === "fees";

      if (parsed.status === "waived" && !isApprover) {
        throw new ApiError(403, "forbidden", "Only principal or super_admin may waive a required clearance.");
      }
      if (!isOffice && !isFeeOfficer) {
        throw new ApiError(403, "forbidden", `Role ${actor.role} cannot decide ${parsed.department} clearance.`);
      }
      if (parsed.status === "waived" && (!parsed.waiver_reason || parsed.waiver_reason.trim().length < 3)) {
        throw new ApiError(422, "validation_error", "waiver_reason is required when waiving a clearance.");
      }

      const req = await getRequestOrThrow(actor, requestId);
      const label = parsed.department_label ?? `${parsed.department.charAt(0).toUpperCase()}${parsed.department.slice(1)} Clearance`;
      const nowIso = new Date().toISOString();

      const { data: existing } = await db
        .from("certificate_no_dues_clearances")
        .select("id, department_label")
        .eq("tenant_id", actor.tenantId)
        .eq("request_id", requestId)
        .eq("department", parsed.department)
        .limit(1)
        .maybeSingle();

      const payload = {
        tenant_id: actor.tenantId,
        request_id: requestId,
        department: parsed.department,
        department_label: existing ? String(existing.department_label) : label,
        source_module: `manual_${parsed.department}`,
        external_status: "manual",
        status: parsed.status,
        decided_at: nowIso,
        decided_by_user_id: actor.userId,
        decided_by_role: actor.role,
        reason: parsed.reason ?? null,
        supporting_reference: parsed.supporting_reference ?? null,
        waiver_reason: parsed.status === "waived" ? parsed.waiver_reason ?? null : null,
        waived_by: parsed.status === "waived" ? actor.userId : null,
        updated_at: nowIso,
      };

      const { data, error } = existing
        ? await db.from("certificate_no_dues_clearances").update(payload).eq("tenant_id", actor.tenantId).eq("id", existing.id).select("*").single()
        : await db.from("certificate_no_dues_clearances").insert(payload).select("*").single();
      if (error || !data) throw new ApiError(500, "server_error");

      const { data: allRows } = await db
        .from("certificate_no_dues_clearances")
        .select("status")
        .eq("tenant_id", actor.tenantId)
        .eq("request_id", requestId);

      const settled = allClearancesSettled(allRows ?? []);
      if (settled) {
        await emitCertificateEvent(db, {
          tenantId: actor.tenantId,
          eventType: "certificate.clearance_completed",
          idempotencyKey: `cert-clr-done:${requestId}:v${req.version}`,
          correlationId: req.correlation_id as string | null,
          payload: { request_id: requestId, type_code: req.type_code },
        });
      }

      await writeAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "certificate.clearance.decided",
        resourceType: "certificate_no_dues_clearances",
        resourceId: String(data.id),
        metadata: { request_id: requestId, department: parsed.department, status: parsed.status },
      });

      return { clearance: data, all_settled: settled };
    },

    // -----------------------------------------------------------------------
    // 6. Maker-checker approval
    // -----------------------------------------------------------------------
    async approveRequest(actor: LifecycleActor, requestId: string, opts: { overrideReason?: string; reason?: string } = {}) {
      if (!["super_admin", "principal"].includes(actor.role)) {
        throw new ApiError(403, "forbidden", "Principal or super_admin approval is required.");
      }
      const req = await getRequestOrThrow(actor, requestId);
      const current = req.status as RequestStatus;
      assertValidTransition(current, "approved");

      const typeCfg = await getTypeConfig(actor.tenantId, String(req.type_code), String(req.campus_code ?? ""));
      const requiresMakerChecker = typeCfg ? Boolean(typeCfg.requires_maker_checker) : true;
      assertMakerChecker({
        requiresMakerChecker,
        requestedByUserId: String(req.requested_by_user_id),
        actorUserId: actor.userId,
        actorRole: actor.role,
      });

      // Enforce No-Dues gate unless principal supplies an explicit documented override
      const requiresNoDues = typeCfg ? Boolean(typeCfg.requires_no_dues) : req.type_code === "tc" || req.type_code === "slc";
      const overrideReason = opts.overrideReason?.trim() || (req.override_reason ? String(req.override_reason).trim() : "");
      if (requiresNoDues) {
        const { data: clearances } = await db
          .from("certificate_no_dues_clearances")
          .select("department, status")
          .eq("tenant_id", actor.tenantId)
          .eq("request_id", requestId);
        const rows = clearances ?? [];
        const settled = rows.length > 0 && allClearancesSettled(rows);
        if (!settled && overrideReason.length < 3) {
          throw new ApiError(422, "clearance_required", "All required No-Dues clearances must be settled, or provide a documented override_reason.");
        }
      }

      const nowIso = new Date().toISOString();
      const { data: updated, error } = await db
        .from("certificate_requests")
        .update({
          status: "approved",
          approved_at: nowIso,
          approved_by: actor.userId,
          ...(overrideReason.length >= 3 ? { override_reason: overrideReason, override_by: actor.userId, override_at: nowIso } : {}),
          version: Number(req.version) + 1,
          updated_at: nowIso,
        })
        .eq("tenant_id", actor.tenantId)
        .eq("id", requestId)
        .select("*")
        .single();
      if (error || !updated) throw new ApiError(500, "server_error");

      await db.from("certificate_approvals").insert({
        tenant_id: actor.tenantId,
        request_id: requestId,
        stage: overrideReason.length >= 3 ? "exception_override" : req.is_duplicate_request ? "duplicate_review" : "principal_approval",
        decision: "approved",
        approver_user_id: actor.userId,
        approver_role: actor.role,
        reason: overrideReason.length >= 3 ? overrideReason : opts.reason ?? "Approved",
      });

      await recordHistory({
        tenantId: actor.tenantId,
        requestId,
        fromStatus: current,
        toStatus: "approved",
        actor,
        reason: overrideReason.length >= 3 ? `Override: ${overrideReason}` : opts.reason ?? "Approved",
      });

      await emitCertificateEvent(db, {
        tenantId: actor.tenantId,
        eventType: "certificate.approved",
        idempotencyKey: `cert-approved:${requestId}`,
        correlationId: req.correlation_id as string | null,
        payload: { request_id: requestId, type_code: req.type_code },
      });

      return updated;
    },

    // -----------------------------------------------------------------------
    // 7. Generate -> Sign (adapter) -> Allocate Serial -> Immutable Snapshot -> Issue
    // -----------------------------------------------------------------------
    async issueFromRequest(
      actor: LifecycleActor,
      requestId: string,
      opts: { requireSignature?: boolean; artifactBytes?: Uint8Array; artifactMimeType?: string } = {},
    ) {
      if (!["super_admin", "principal"].includes(actor.role)) {
        throw new ApiError(403, "forbidden", "Principal or super_admin authority is required to issue certificates.");
      }

      const req = await getRequestOrThrow(actor, requestId);
      if (req.status === "issued" && req.issued_certificate_id) {
        const { data: already } = await db
          .from("issued_certificates")
          .select("*")
          .eq("tenant_id", actor.tenantId)
          .eq("id", req.issued_certificate_id)
          .single();
        return { certificate: already, verification_token: null, replayed: true };
      }

      if (!["approved", "generated", "signed"].includes(String(req.status))) {
        throw new ApiError(409, "invalid_transition", `Request must be approved before issuance (current: ${req.status}).`);
      }

      const typeCfg = await getTypeConfig(actor.tenantId, String(req.type_code), String(req.campus_code ?? ""));
      const snap = (req.canonical_data_snapshot ?? {}) as Record<string, unknown>;

      // Validate required fields before statutory issuance
      const requiredFields: string[] = (typeCfg?.required_fields as string[] | undefined) ?? ["full_name"];
      const missing = requiredFields.filter((f) => {
        const v = snap[f];
        return v === undefined || v === null || String(v).trim().length === 0;
      });
      if (missing.length > 0) {
        throw new ApiError(422, "missing_required_fields", `Missing mandatory fields for ${req.type_code}: ${missing.join(", ")}`);
      }

      // Resolve & lock template version (if one is attached or approved)
      let templateVersion: Record<string, unknown> | null = null;
      if (req.template_version_id) {
        const { data: tv } = await db
          .from("certificate_template_versions")
          .select("*")
          .eq("tenant_id", actor.tenantId)
          .eq("id", req.template_version_id)
          .maybeSingle();
        if (!tv) throw new ApiError(404, "not_found", "Assigned template version not found.");
        templateVersion = tv;
      } else {
        const { data: tv } = await db
          .from("certificate_template_versions")
          .select("*")
          .eq("tenant_id", actor.tenantId)
          .eq("type_code", req.type_code)
          .eq("approval_status", "approved")
          .order("version_number", { ascending: false })
          .limit(1)
          .maybeSingle();
        templateVersion = tv ?? null;
      }

      const baseType: CertificateType = toBaseCertificateType(String(req.type_code));
      const prefix = String(typeCfg?.prefix ?? baseType.toUpperCase().slice(0, 3));
      const nowIso = new Date().toISOString();
      const issueDate = nowIso.slice(0, 10);

      // Concurrency-safe serial allocation with auditable ledger
      const { data: serialRows, error: serialErr } = await db.rpc("allocate_certificate_serial_v2", {
        p_tenant_id: actor.tenantId,
        p_type_code: String(req.type_code),
        p_year: String(req.academic_year_label),
        p_prefix: prefix,
        p_campus_code: String(req.campus_code ?? ""),
        p_request_id: requestId,
        p_certificate_id: null,
        p_actor_user_id: actor.userId,
      });
      const serialHit = Array.isArray(serialRows) ? serialRows[0] : serialRows;
      if (serialErr || !serialHit?.serial_no) {
        throw new ApiError(500, "serial_generation_failed");
      }
      const serialNo = String(serialHit.serial_no);

      const templateBody = templateVersion ? String(templateVersion.body_template) : DEFAULT_CERTIFICATE_TEMPLATES[baseType];
      const renderedBody = renderCertificateTemplateV2(templateBody, {
        student_name: String(snap.full_name ?? ""),
        father_name: snap.father_name ? String(snap.father_name) : "N/A",
        mother_name: snap.mother_name ? String(snap.mother_name) : "N/A",
        admission_no: String(snap.admission_no ?? ""),
        employee_code: snap.employee_code ? String(snap.employee_code) : undefined,
        class_label: String(snap.class_label ?? ""),
        academic_year: String(req.academic_year_label),
        issue_date: issueDate,
        issue_date_words: formatDateInWords(issueDate),
        dob: snap.date_of_birth ? String(snap.date_of_birth) : undefined,
        dob_words: snap.date_of_birth ? formatDateInWords(String(snap.date_of_birth)) : undefined,
        serial_no: serialNo,
        conduct: snap.conduct ? String(snap.conduct) : "Good",
        reason_for_leaving: snap.reason_for_leaving ? String(snap.reason_for_leaving) : "N/A",
        duplicate_banner: req.is_duplicate_request ? "DUPLICATE COPY" : "",
      });

      const hashSnapshot: RecipientSnapshot = {
        full_name: String(snap.full_name ?? ""),
        ...(snap.father_name ? { father_name: String(snap.father_name) } : {}),
        ...(snap.mother_name ? { mother_name: String(snap.mother_name) } : {}),
        admission_no: String(snap.admission_no ?? snap.employee_code ?? "N/A"),
        class_label: String(snap.class_label ?? req.category),
        academic_year: String(req.academic_year_label),
        ...(snap.conduct ? { conduct: String(snap.conduct) } : {}),
        ...(snap.reason_for_leaving ? { reason_for_leaving: String(snap.reason_for_leaving) } : {}),
      };

      const payloadSha256 = computeCertificateHash({
        tenant_id: actor.tenantId,
        serial_no: serialNo,
        certificate_type: baseType,
        academic_year_label: String(req.academic_year_label),
        recipient_snapshot_json: hashSnapshot,
      });

      const artifactSha256 = computeBufferSha256(opts.artifactBytes ?? renderedBody);

      // Signing step via pluggable provider adapter (fails closed when required and provider fails)
      let signatureRecordId: string | null = null;
      if (opts.requireSignature) {
        const sigRes = await signatureProvider.sign({
          tenantId: actor.tenantId,
          certificateId: requestId,
          artifactSha256,
          signerUserId: actor.userId,
          signerRole: actor.role,
          reason: `Certificate issuance ${serialNo}`,
        });

        const { data: sigRow } = await db
          .from("certificate_signature_records")
          .insert({
            tenant_id: actor.tenantId,
            request_id: requestId,
            provider_key: sigRes.providerKey,
            provider_category: sigRes.providerCategory,
            provider_reference: sigRes.providerReference,
            signer_user_id: actor.userId,
            signer_role: actor.role,
            status: sigRes.status,
            artifact_sha256: sigRes.artifactSha256,
            validation_metadata: sigRes.validationMetadata,
            failure_reason: sigRes.failureReason,
            is_mock: sigRes.isMock,
            signed_at: sigRes.signedAt,
          })
          .select("*")
          .single();

        if (sigRes.status !== "signed") {
          throw new ApiError(503, "signing_failed", sigRes.failureReason ?? "Digital signature provider failed.");
        }
        signatureRecordId = sigRow ? String(sigRow.id) : null;

        await emitCertificateEvent(db, {
          tenantId: actor.tenantId,
          eventType: "certificate.signed",
          idempotencyKey: `cert-signed:${requestId}`,
          correlationId: req.correlation_id as string | null,
          payload: { request_id: requestId, provider_key: sigRes.providerKey, is_mock: sigRes.isMock },
        });
      }

      // Generate unpredictable QR token (only SHA-256 digest is persisted in v2 token table)
      const { rawToken, tokenDigest, tokenPrefix } = generateSecureVerificationToken();
      const legacyCode = `DQ-${rawToken.slice(4, 8).toUpperCase().replace(/[^A-Z0-9]/g, "A")}-${rawToken.slice(8, 12).toUpperCase().replace(/[^A-Z0-9]/g, "B")}-${rawToken.slice(12, 16).toUpperCase().replace(/[^A-Z0-9]/g, "C")}`;

      const { data: certRow, error: certErr } = await db
        .from("issued_certificates")
        .insert({
          tenant_id: actor.tenantId,
          template_id: (templateVersion?.template_id as string | null) ?? null,
          certificate_type: baseType,
          academic_year_label: String(req.academic_year_label),
          serial_no: serialNo,
          verification_code: legacyCode,
          student_ref_id: (req.student_id as string | null) ?? null,
          replaces_certificate_id: (req.original_certificate_id as string | null) ?? null,
          is_duplicate_copy: Boolean(req.is_duplicate_request),
          recipient_snapshot_json: hashSnapshot,
          clearances_json: {},
          rendered_body: renderedBody,
          payload_sha256: payloadSha256,
          status: "issued",
          drafted_by: String(req.requested_by_user_id),
          approved_by: actor.userId,
          issued_at: nowIso,
        })
        .select("*")
        .single();
      if (certErr || !certRow) throw new ApiError(500, "certificate_insert_failed");

      const certificateId = String(certRow.id);

      // Lock template version permanently once used for issuance
      if (templateVersion) {
        await db
          .from("certificate_template_versions")
          .update({ is_locked: true, updated_at: nowIso })
          .eq("tenant_id", actor.tenantId)
          .eq("id", String(templateVersion.id));
      }

      // Attach certificate_id to serial ledger & transition status to issued
      await db
        .from("certificate_serial_ledger")
        .update({ certificate_id: certificateId, status: "issued", updated_at: nowIso })
        .eq("tenant_id", actor.tenantId)
        .eq("serial_no", serialNo);

      // Store private vault artifact metadata when vault adapter is wired
      let artifactId: string | null = null;
      if (vaultAdapter) {
        const mime = opts.artifactMimeType ?? "application/pdf";
        const key = vaultAdapter.createPrivateKey(actor.tenantId, mime, "certificates");
        const sizeBytes = opts.artifactBytes ? opts.artifactBytes.byteLength : Buffer.byteLength(renderedBody, "utf8");
        const { data: artRow } = await db
          .from("certificate_vault_artifacts")
          .insert({
            tenant_id: actor.tenantId,
            request_id: requestId,
            certificate_id: certificateId,
            campus_code: String(req.campus_code ?? ""),
            student_id: (req.student_id as string | null) ?? null,
            staff_id: (req.staff_id as string | null) ?? null,
            artifact_kind: signatureRecordId ? "signed_pdf" : "generated_pdf",
            storage_provider: vaultAdapter.providerName,
            storage_key: key,
            mime_type: mime,
            size_bytes: Math.max(1, sizeBytes),
            sha256_hash: artifactSha256,
            uploaded_by: actor.userId,
          })
          .select("id")
          .single();
        artifactId = artRow ? String(artRow.id) : null;
      }

      if (signatureRecordId) {
        await db
          .from("certificate_signature_records")
          .update({ certificate_id: certificateId, ...(artifactId ? { artifact_id: artifactId } : {}), updated_at: nowIso })
          .eq("tenant_id", actor.tenantId)
          .eq("id", signatureRecordId);
      }

      // Write strictly immutable statutory snapshot
      const { error: snapErr } = await db.from("certificate_issued_snapshots").insert({
        tenant_id: actor.tenantId,
        certificate_id: certificateId,
        request_id: requestId,
        template_version_id: templateVersion ? String(templateVersion.id) : null,
        type_code: String(req.type_code),
        category: String(req.category),
        campus_code: String(req.campus_code ?? ""),
        academic_year_label: String(req.academic_year_label),
        serial_no: serialNo,
        canonical_snapshot: hashSnapshot,
        rendered_body: renderedBody,
        payload_sha256: payloadSha256,
        artifact_sha256: artifactSha256,
        signature_record_id: signatureRecordId,
        is_duplicate_copy: Boolean(req.is_duplicate_request),
        replaces_certificate_id: (req.original_certificate_id as string | null) ?? null,
        duplicate_reason: req.is_duplicate_request ? (req.reason as string | null) : null,
        issuer_user_id: actor.userId,
        approver_user_id: String(req.approved_by ?? actor.userId),
        issued_at: nowIso,
      });
      if (snapErr) throw new ApiError(500, "snapshot_insert_failed");

      // Store SHA-256 verification token digest (rawToken is returned once for QR embedding)
      const expiryDays = typeCfg?.default_expiry_days as number | null | undefined;
      const expiresAt = expiryDays ? new Date(Date.now() + expiryDays * 86_400_000).toISOString() : null;
      await db.from("certificate_verification_tokens").insert({
        tenant_id: actor.tenantId,
        certificate_id: certificateId,
        token_digest: tokenDigest,
        token_prefix: tokenPrefix,
        verification_status: "valid",
        expires_at: expiresAt,
      });

      // If this request is a reissue of an original certificate, mark original tokens superseded
      if (req.is_reissue_request && req.original_certificate_id) {
        await db
          .from("certificate_verification_tokens")
          .update({ verification_status: "superseded", superseded_by_certificate_id: certificateId, updated_at: nowIso })
          .eq("tenant_id", actor.tenantId)
          .eq("certificate_id", String(req.original_certificate_id));
      }

      // Finalize request status
      await db
        .from("certificate_requests")
        .update({
          status: "issued",
          issued_certificate_id: certificateId,
          generated_at: nowIso,
          ...(signatureRecordId ? { signed_at: nowIso } : {}),
          issued_at: nowIso,
          version: Number(req.version) + 1,
          updated_at: nowIso,
        })
        .eq("tenant_id", actor.tenantId)
        .eq("id", requestId);

      await recordHistory({
        tenantId: actor.tenantId,
        requestId,
        fromStatus: String(req.status),
        toStatus: "issued",
        actor,
        reason: `Issued serial ${serialNo}`,
        metadata: { certificate_id: certificateId, serial_no: serialNo },
      });

      await emitCertificateEvent(db, {
        tenantId: actor.tenantId,
        eventType: req.is_reissue_request ? "certificate.reissued" : "certificate.issued",
        idempotencyKey: `cert-issued:${certificateId}`,
        correlationId: req.correlation_id as string | null,
        payload: {
          certificate_id: certificateId,
          request_id: requestId,
          type_code: req.type_code,
          serial_no: serialNo,
          is_duplicate_copy: Boolean(req.is_duplicate_request),
        },
      });

      await writeAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: req.is_reissue_request ? "certificate.reissued" : "certificate.issued",
        resourceType: "issued_certificates",
        resourceId: certificateId,
        metadata: { serial_no: serialNo, type_code: req.type_code, request_id: requestId },
      });

      return {
        certificate: certRow,
        verification_token: rawToken,
        artifact_id: artifactId,
        signature_record_id: signatureRecordId,
        replayed: false,
      };
    },

    // -----------------------------------------------------------------------
    // 8. Private vault download URL + audit log
    // -----------------------------------------------------------------------
    async getDownloadUrl(
      actor: LifecycleActor,
      certificateId: string,
      opts: { ttlSeconds?: number; ipHash?: string | null; userAgent?: string | null } = {},
    ) {
      if (!vaultAdapter) {
        throw new ApiError(503, "storage_not_configured", "Certificate private vault adapter is not configured.");
      }

      const { data: artifact } = await db
        .from("certificate_vault_artifacts")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("certificate_id", certificateId)
        .eq("status", "active")
        .order("created_at", { ascending: false })
        .limit(1)
        .maybeSingle();

      if (!artifact) throw new ApiError(404, "not_found");

      await assertCertificateStudent(db, actor, artifact.student_id);

      // Scope check for non-admin actors
      if (!["super_admin", "principal", "admin_staff"].includes(actor.role)) {
        const isParentOk = artifact.student_id && actor.role === "parent" && (await isGuardianOfStudent(db, actor.tenantId, actor.userId, String(artifact.student_id)));
        const isStudentOk = artifact.student_id && actor.role === "student" && (await isSelfStudent(db, actor.tenantId, actor.userId, String(artifact.student_id)));
        if (!isParentOk && !isStudentOk) throw new ApiError(404, "not_found");
      }

      const ttl = clampSignedUrlTtl(opts.ttlSeconds);
      const signed = await vaultAdapter.presignDownload(actor.tenantId, String(artifact.storage_key), ttl);

      await db.from("certificate_download_logs").insert({
        tenant_id: actor.tenantId,
        artifact_id: String(artifact.id),
        certificate_id: certificateId,
        actor_user_id: actor.userId,
        actor_role: actor.role,
        ip_hash: opts.ipHash ?? null,
        user_agent: opts.userAgent ? opts.userAgent.slice(0, 256) : null,
        signed_url_ttl_seconds: signed.expiresInSeconds,
      });

      await emitCertificateEvent(db, {
        tenantId: actor.tenantId,
        eventType: "certificate.downloaded",
        idempotencyKey: `cert-dl:${certificateId}:${actor.userId}:${Date.now()}`,
        payload: { certificate_id: certificateId, artifact_id: artifact.id },
      });

      return {
        download_url: signed.url,
        expires_in_seconds: signed.expiresInSeconds,
        mime_type: artifact.mime_type,
        sha256_hash: artifact.sha256_hash,
      };
    },

    // -----------------------------------------------------------------------
    // 9. Controlled cancellation & reissue workflow
    // -----------------------------------------------------------------------
    async handleCancellation(actor: LifecycleActor, certificateId: string, input: unknown) {
      const parsed = cancellationActionSchema.parse(input);
      const { data: cert } = await db
        .from("issued_certificates")
        .select("id, status, serial_no")
        .eq("tenant_id", actor.tenantId)
        .eq("id", certificateId)
        .maybeSingle();
      if (!cert) throw new ApiError(404, "not_found");
      await assertIssuedCertificateScope(db, actor, certificateId);

      if (parsed.action === "request") {
        if (!["super_admin", "principal", "admin_staff"].includes(actor.role)) {
          throw new ApiError(403, "forbidden");
        }
        if (cert.status !== "issued") {
          throw new ApiError(409, "conflict", "Only issued certificates can be queued for cancellation.");
        }
        const { data, error } = await db
          .from("certificate_cancellations")
          .insert({
            tenant_id: actor.tenantId,
            certificate_id: certificateId,
            original_serial_no: String(cert.serial_no),
            status: "requested",
            reason: parsed.reason,
            supporting_evidence: parsed.supporting_evidence,
            requested_by_user_id: actor.userId,
          })
          .select("*")
          .single();
        if (error || !data) throw new ApiError(500, "server_error");
        return data;
      }

      const { data: canc } = await db
        .from("certificate_cancellations")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("certificate_id", certificateId)
        .eq("id", parsed.cancellation_id)
        .maybeSingle();
      if (!canc) throw new ApiError(404, "not_found");

      const nowIso = new Date().toISOString();
      if (parsed.action === "review") {
        if (!["super_admin", "principal", "admin_staff"].includes(actor.role)) {
          throw new ApiError(403, "forbidden");
        }
        const { data, error } = await db
          .from("certificate_cancellations")
          .update({
            status: parsed.decision,
            reviewed_by_user_id: actor.userId,
            reviewed_at: nowIso,
          })
          .eq("tenant_id", actor.tenantId)
          .eq("id", parsed.cancellation_id)
          .select("*")
          .single();
        if (error || !data) throw new ApiError(500, "server_error");
        return data;
      }

      // action === "approve"
      if (!["super_admin", "principal"].includes(actor.role)) {
        throw new ApiError(403, "forbidden", "Principal or super_admin approval required to cancel an issued certificate.");
      }
      if (canc.status === "approved_cancelled") return canc;

      const { data: updatedCanc, error: updErr } = await db
        .from("certificate_cancellations")
        .update({
          status: "approved_cancelled",
          approved_by_user_id: actor.userId,
          replacement_certificate_id: parsed.replacement_certificate_id ?? null,
          cancelled_at: nowIso,
        })
        .eq("tenant_id", actor.tenantId)
        .eq("id", parsed.cancellation_id)
        .select("*")
        .single();
      if (updErr || !updatedCanc) throw new ApiError(500, "server_error");

      await db
        .from("issued_certificates")
        .update({ status: "revoked", revoked_reason: String(canc.reason), revoked_at: nowIso, updated_at: nowIso })
        .eq("tenant_id", actor.tenantId)
        .eq("id", certificateId);

      await db
        .from("certificate_serial_ledger")
        .update({ status: "cancelled", reason: String(canc.reason), updated_at: nowIso })
        .eq("tenant_id", actor.tenantId)
        .eq("certificate_id", certificateId);

      await db
        .from("certificate_verification_tokens")
        .update({
          verification_status: parsed.replacement_certificate_id ? "superseded" : "cancelled",
          superseded_by_certificate_id: parsed.replacement_certificate_id ?? null,
          revoked_at: nowIso,
          updated_at: nowIso,
        })
        .eq("tenant_id", actor.tenantId)
        .eq("certificate_id", certificateId);

      await emitCertificateEvent(db, {
        tenantId: actor.tenantId,
        eventType: "certificate.cancelled",
        idempotencyKey: `cert-cancelled:${certificateId}`,
        payload: {
          certificate_id: certificateId,
          original_serial_no: cert.serial_no,
          replacement_certificate_id: parsed.replacement_certificate_id ?? null,
        },
      });

      await writeAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "certificate.cancelled",
        resourceType: "issued_certificates",
        resourceId: certificateId,
        metadata: {
          cancellation_id: parsed.cancellation_id,
          serial_no: cert.serial_no,
          replacement_certificate_id: parsed.replacement_certificate_id ?? null,
        },
      });

      return updatedCanc;
    },

    // -----------------------------------------------------------------------
    // 10. Public QR verification v2 (token digest + constant-time hash check)
    // -----------------------------------------------------------------------
    async verifyPublicV2(rawToken: string, ipHash: string | null, userAgent: string | null) {
      const token = verificationTokenV2Schema.parse(rawToken);
      let row: Record<string, unknown> | null = null;

      if (token.startsWith("DQT_")) {
        const digest = hashVerificationToken(token);
        const { data, error } = await db.rpc("verify_certificate_token_v2", { p_token_digest: digest });
        if (error) throw new ApiError(500, "server_error");
        const candidate = (Array.isArray(data) ? data[0] : data) ?? null;
        // Defense-in-depth constant-time digest confirmation in Node.
        // Note: the PostgreSQL B-tree index lookup itself is NOT claimed to be constant-time;
        // token confidentiality relies on 256-bit random entropy + SHA-256 preimage hashing.
        if (candidate && candidate.token_digest && !compareHexDigestConstantTime(digest, String(candidate.token_digest))) {
          throw new ApiError(404, "not_found");
        }
        row = candidate;
      } else {
        const { data, error } = await db.rpc("verify_certificate_by_code", { p_code: token });
        if (error) throw new ApiError(500, "server_error");
        const legacy = Array.isArray(data) ? data[0] : data;
        if (legacy) {
          row = {
            certificate_id: legacy.certificate_id,
            tenant_id: legacy.tenant_id,
            school_name: legacy.school_name,
            type_code: legacy.certificate_type,
            category: "student",
            serial_no: legacy.serial_no,
            academic_year_label: legacy.academic_year_label,
            is_duplicate_copy: legacy.is_duplicate_copy,
            verification_status: legacy.status === "issued" ? "valid" : "revoked",
            issued_at: legacy.issued_at,
            revoked_at: legacy.revoked_at,
            expires_at: null,
            superseded_by_serial: null,
            payload_sha256: legacy.payload_sha256,
            canonical_snapshot: legacy.recipient_snapshot_json,
            public_disclosure_mode: "minimal",
            public_disclosure_fields: [],
          };
        }
      }

      if (!row) throw new ApiError(404, "not_found");

      const baseType = toBaseCertificateType(String(row.type_code ?? "study"));
      const snap = (row.canonical_snapshot ?? {}) as RecipientSnapshot;
      const tamperFree = verifyCertificateHash({
        tenant_id: String(row.tenant_id),
        serial_no: String(row.serial_no),
        certificate_type: baseType,
        academic_year_label: String(row.academic_year_label),
        recipient_snapshot_json: snap,
        payload_sha256: (row.payload_sha256 as string | null) ?? null,
      });

      await db.rpc("record_certificate_verification", {
        p_certificate_id: String(row.certificate_id),
        p_ip_hash: ipHash,
        p_user_agent: userAgent,
        p_hash_valid: tamperFree,
      });

      return toPublicVerificationV2Response(
        {
          school_name: String(row.school_name ?? "School"),
          type_code: String(row.type_code ?? "tc"),
          category: String(row.category ?? "student"),
          serial_no: String(row.serial_no ?? ""),
          academic_year_label: String(row.academic_year_label ?? ""),
          is_duplicate_copy: Boolean(row.is_duplicate_copy),
          verification_status: String(row.verification_status ?? "valid"),
          issued_at: (row.issued_at as string | null) ?? null,
          revoked_at: (row.revoked_at as string | null) ?? null,
          expires_at: (row.expires_at as string | null) ?? null,
          superseded_by_serial: (row.superseded_by_serial as string | null) ?? null,
          canonical_snapshot: snap as Record<string, unknown>,
          public_disclosure_mode: (row.public_disclosure_mode as PublicDisclosureMode | undefined) ?? "minimal",
          public_disclosure_fields: (row.public_disclosure_fields as PublicDisclosureField[] | undefined) ?? [],
        },
        tamperFree,
      );
    },
  };
}
