import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/errors";
import { writeAuditLog } from "@/lib/modules/audit";
import {
  applyApprovedModerations,
  computeCanonicalResult,
  generateReportCardVersionCode,
  sha256Hex,
  validateComponentWeights,
  validatePolicyGradingBands,
  type ApprovedModerationInput,
  type AttendanceSummaryInput,
  type ResultPolicyConfig,
  type SubjectMarkInput,
} from "./engine";
import { requestReportCardDocumentViaM25 } from "./m25-document-adapter";
import { createModule9AckAdapter, validateHandoffPayload, type UpstreamHandoffValidator } from "./m9-handoff-adapter";
import {
  createAmendmentBatchSchema,
  createResultBatchSchema,
  createResultPolicySchema,
  ingestHandoffEnvelopeSchema,
  moderationDecisionSchema,
  moderationProposalSchema,
  rejectBatchSchema,
  updateRemarksSchema,
} from "./schemas";

export interface ResultsActor {
  tenantId: string;
  userId: string;
  role: string;
}

const ADMIN_ROLES = new Set(["super_admin", "principal", "admin_staff"]);
const APPROVER_ROLES = new Set(["super_admin", "principal"]);

export function createResultsService(
  db: SupabaseClient,
  deps: { m9AckAdapter?: UpstreamHandoffValidator } = {},
) {
  const m9Ack = deps.m9AckAdapter ?? createModule9AckAdapter(db);

  async function recordBatchHistory(input: {
    tenantId: string;
    batchId: string;
    fromStatus: string | null;
    toStatus: string;
    actor: ResultsActor;
    reason?: string | null;
    metadata?: Record<string, unknown>;
  }) {
    const { error } = await db.from("result_batch_history").insert({
      tenant_id: input.tenantId,
      batch_id: input.batchId,
      from_status: input.fromStatus,
      to_status: input.toStatus,
      actor_user_id: input.actor.userId,
      actor_role: input.actor.role,
      reason: input.reason ?? null,
      metadata: input.metadata ?? {},
    });
    if (error) throw new ApiError(500, "history_write_failed");
  }

  async function getBatchOrThrow(tenantId: string, batchId: string) {
    const { data, error } = await db
      .from("result_batches")
      .select("*")
      .eq("tenant_id", tenantId)
      .eq("id", batchId)
      .maybeSingle();
    if (error) throw new ApiError(500, "server_error");
    if (!data) throw new ApiError(404, "not_found");
    return data;
  }

  async function loadPolicy(tenantId: string, policyId: string): Promise<ResultPolicyConfig> {
    const { data, error } = await db
      .from("result_policy_versions")
      .select("*")
      .eq("tenant_id", tenantId)
      .eq("id", policyId)
      .maybeSingle();
    if (error) throw new ApiError(500, "server_error");
    if (!data) throw new ApiError(404, "not_found", "Result policy version not found.");
    return {
      id: String(data.id),
      policy_code: String(data.policy_code),
      version_number: Number(data.version_number),
      grading_bands_json: data.grading_bands_json as ResultPolicyConfig["grading_bands_json"],
      component_weights_json: (data.component_weights_json ?? []) as ResultPolicyConfig["component_weights_json"],
      rounding_mode: data.rounding_mode as ResultPolicyConfig["rounding_mode"],
      precision_digits: Number(data.precision_digits),
      pass_percentage: data.pass_percentage !== null ? Number(data.pass_percentage) : null,
      subject_min_pass_pct: data.subject_min_pass_pct !== null ? Number(data.subject_min_pass_pct) : null,
      max_compartment_subjects: Number(data.max_compartment_subjects ?? 0),
      require_attendance_min_pct: data.require_attendance_min_pct !== null ? Number(data.require_attendance_min_pct) : null,
      exclude_exempt_from_total: Boolean(data.exclude_exempt_from_total),
    };
  }

  async function resolveAccessibleStudentIds(actor: ResultsActor): Promise<string[]> {
    if (actor.role === "parent") {
      const { data: g } = await db.from("guardians").select("id").eq("tenant_id", actor.tenantId).eq("user_id", actor.userId);
      const gids = (g ?? []).map((x) => String(x.id));
      if (gids.length === 0) return [];
      const { data: links } = await db.from("student_guardians").select("student_id").eq("tenant_id", actor.tenantId).in("guardian_id", gids);
      return [...new Set((links ?? []).map((l) => String(l.student_id)))];
    }
    if (actor.role === "student") {
      const { data: s } = await db.from("students").select("id").eq("tenant_id", actor.tenantId).eq("user_id", actor.userId);
      return (s ?? []).map((x) => String(x.id));
    }
    return [];
  }

  async function isTeacherOfSection(actor: ResultsActor, sectionId: string, academicSessionId: string): Promise<boolean> {
    const { data: sp } = await db
      .from("staff_profiles")
      .select("id")
      .eq("tenant_id", actor.tenantId)
      .eq("user_id", actor.userId)
      .maybeSingle();
    if (!sp) return false;
    const { data: ta } = await db
      .from("teacher_assignments")
      .select("id")
      .eq("tenant_id", actor.tenantId)
      .eq("staff_id", sp.id)
      .eq("section_id", sectionId)
      .eq("academic_session_id", academicSessionId)
      .limit(1)
      .maybeSingle();
    return Boolean(ta);
  }

  async function loadAttendanceSummary(tenantId: string, studentId: string): Promise<AttendanceSummaryInput | null> {
    const { data } = await db
      .from("student_attendance_records")
      .select("status")
      .eq("tenant_id", tenantId)
      .eq("student_id", studentId);
    if (!data || data.length === 0) return null;
    const totalDays = data.length;
    const presentDays = data.filter((r) => r.status === "present" || r.status === "late").length;
    return {
      total_days: totalDays,
      present_days: presentDays,
      percentage: Math.round((presentDays / totalDays) * 10000) / 100,
    };
  }

  return {
    // -----------------------------------------------------------------------
    // 1. Versioned result policy configurations
    // -----------------------------------------------------------------------
    async listPolicies(tenantId: string, policyCode?: string) {
      let q = db
        .from("result_policy_versions")
        .select("*")
        .eq("tenant_id", tenantId)
        .order("policy_code")
        .order("version_number", { ascending: false });
      if (policyCode) q = q.eq("policy_code", policyCode);
      const { data, error } = await q;
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },

    async createPolicyVersion(actor: ResultsActor, input: unknown) {
      const parsed = createResultPolicySchema.parse(input);
      const bandsCheck = validatePolicyGradingBands(parsed.grading_bands_json);
      if (!bandsCheck.valid) throw new ApiError(422, "invalid_grading_bands", bandsCheck.errors.join("; "));
      const weightsCheck = validateComponentWeights(parsed.component_weights_json);
      if (!weightsCheck.valid) throw new ApiError(422, "invalid_component_weights", weightsCheck.errors.join("; "));

      const { data: latest } = await db
        .from("result_policy_versions")
        .select("version_number")
        .eq("tenant_id", actor.tenantId)
        .eq("policy_code", parsed.policy_code)
        .eq("campus_code", parsed.campus_code)
        .order("version_number", { ascending: false })
        .limit(1)
        .maybeSingle();

      const nextVersion = Number(latest?.version_number ?? 0) + 1;
      const { data, error } = await db
        .from("result_policy_versions")
        .insert({
          tenant_id: actor.tenantId,
          ...parsed,
          academic_session_id: parsed.academic_session_id ?? null,
          exam_term_id: parsed.exam_term_id ?? null,
          class_id: parsed.class_id ?? null,
          subject_id: parsed.subject_id ?? null,
          pass_percentage: parsed.pass_percentage ?? null,
          subject_min_pass_pct: parsed.subject_min_pass_pct ?? null,
          require_attendance_min_pct: parsed.require_attendance_min_pct ?? null,
          version_number: nextVersion,
          approval_status: "draft",
          created_by: actor.userId,
        })
        .select("*")
        .single();
      if (error || !data) throw new ApiError(500, "server_error");
      await writeAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "results.policy_version.created",
        resourceType: "result_policy_versions",
        resourceId: String(data.id),
        metadata: { policy_code: parsed.policy_code, version_number: nextVersion },
      });
      return data;
    },

    async approvePolicyVersion(actor: ResultsActor, policyId: string) {
      if (!APPROVER_ROLES.has(actor.role)) {
        throw new ApiError(403, "forbidden", "Principal or super_admin approval is required for result policies.");
      }
      const { data: existing } = await db
        .from("result_policy_versions")
        .select("id, approval_status")
        .eq("tenant_id", actor.tenantId)
        .eq("id", policyId)
        .maybeSingle();
      if (!existing) throw new ApiError(404, "not_found");
      if (existing.approval_status === "archived") {
        throw new ApiError(409, "conflict", "Archived policy version cannot be approved.");
      }
      const nowIso = new Date().toISOString();
      const { data, error } = await db
        .from("result_policy_versions")
        .update({ approval_status: "approved", approved_by: actor.userId, approved_at: nowIso, updated_at: nowIso })
        .eq("tenant_id", actor.tenantId)
        .eq("id", policyId)
        .select("*")
        .single();
      if (error || !data) throw new ApiError(500, "server_error");
      await writeAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "results.policy_version.approved",
        resourceType: "result_policy_versions",
        resourceId: policyId,
      });
      return data;
    },

    // -----------------------------------------------------------------------
    // 2. Module 9 handoff consumer (`exam-results-handoff.v1`)
    // -----------------------------------------------------------------------
    async ingestHandoff(actor: ResultsActor, input: unknown) {
      const env = ingestHandoffEnvelopeSchema.parse(input);
      const payload = validateHandoffPayload({
        sessionTenantId: actor.tenantId,
        rawPayload: env.payload,
        claimedSha256: env.payload_sha256,
      });

      const idemKey = env.idempotency_key ?? `m9-handoff:${payload.exam_schedule_id}:v${env.source_version}:${env.payload_sha256.toLowerCase()}`;

      // Duplicate delivery -> return existing ingestion record idempotently
      const { data: dup } = await db
        .from("result_handoff_ingestions")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("idempotency_key", idemKey)
        .maybeSingle();
      if (dup) {
        return { ingestion: dup, replayed: true };
      }

      // Check existing version for same exam_schedule_id
      const { data: sameVer } = await db
        .from("result_handoff_ingestions")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("exam_schedule_id", payload.exam_schedule_id)
        .eq("source_version", env.source_version)
        .maybeSingle();
      if (sameVer) {
        if (sameVer.payload_sha256 === env.payload_sha256.toLowerCase()) {
          return { ingestion: sameVer, replayed: true };
        }
        throw new ApiError(409, "handoff_version_conflict", `Source version ${env.source_version} already exists with a different payload SHA-256.`);
      }

      // Verify authoritative schedule/term/class/subject/session mapping inside tenant
      const { data: sched } = await db
        .from("exam_schedules")
        .select("id, exam_term_id, class_id, subject_id")
        .eq("tenant_id", actor.tenantId)
        .eq("id", payload.exam_schedule_id)
        .maybeSingle();
      if (!sched) throw new ApiError(422, "invalid_schedule", "exam_schedule_id does not exist in this tenant.");
      if (
        sched.exam_term_id !== payload.exam_term_id ||
        sched.class_id !== payload.class_id ||
        sched.subject_id !== payload.subject_id
      ) {
        throw new ApiError(422, "mapping_mismatch", "Handoff payload term/class/subject does not match canonical exam schedule.");
      }

      const { data: inserted, error } = await db
        .from("result_handoff_ingestions")
        .insert({
          tenant_id: actor.tenantId,
          handoff_id: env.handoff_id ?? null,
          contract_version: payload.contract,
          exam_term_id: payload.exam_term_id,
          exam_schedule_id: payload.exam_schedule_id,
          academic_session_id: payload.academic_session_id,
          class_id: payload.class_id,
          subject_id: payload.subject_id,
          campus_code: env.campus_code,
          source_version: env.source_version,
          lock_id: payload.lock.lock_id,
          lock_level: payload.lock.level,
          payload_json: payload,
          payload_sha256: env.payload_sha256.toLowerCase(),
          idempotency_key: idemKey,
          status: "validated",
          ack_status: "pending",
          received_by: actor.userId,
          processed_at: new Date().toISOString(),
        })
        .select("*")
        .single();
      if (error || !inserted) throw new ApiError(500, "handoff_insert_failed");

      // Mark older source versions as superseded preserving full lineage
      await db
        .from("result_handoff_ingestions")
        .update({ status: "superseded", superseded_by_id: inserted.id, updated_at: new Date().toISOString() })
        .eq("tenant_id", actor.tenantId)
        .eq("exam_schedule_id", payload.exam_schedule_id)
        .lt("source_version", env.source_version)
        .neq("status", "superseded");

      let ackOutcome: { ackStatus: string; detail: string } = { ackStatus: "pending", detail: "Upstream ack not requested." };
      if (env.ack_upstream && env.handoff_id) {
        ackOutcome = await m9Ack.verifyAndAck({
          tenantId: actor.tenantId,
          handoffId: env.handoff_id,
          outcome: "acknowledged",
        });
        await db
          .from("result_handoff_ingestions")
          .update({
            ack_status: ackOutcome.ackStatus === "acknowledged" ? "acknowledged" : ackOutcome.ackStatus === "failed" ? "failed" : "pending",
            acknowledged_at: ackOutcome.ackStatus === "acknowledged" ? new Date().toISOString() : null,
            updated_at: new Date().toISOString(),
          })
          .eq("tenant_id", actor.tenantId)
          .eq("id", inserted.id);
      }

      await writeAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "results.handoff.ingested",
        resourceType: "result_handoff_ingestions",
        resourceId: String(inserted.id),
        metadata: { exam_schedule_id: payload.exam_schedule_id, source_version: env.source_version, ack_status: ackOutcome.ackStatus },
      });

      return { ingestion: inserted, replayed: false, upstream_ack: ackOutcome };
    },

    async listHandoffs(tenantId: string, filters: { exam_term_id?: string; exam_schedule_id?: string; status?: string } = {}) {
      let q = db
        .from("result_handoff_ingestions")
        .select("*")
        .eq("tenant_id", tenantId)
        .order("created_at", { ascending: false })
        .limit(100);
      if (filters.exam_term_id) q = q.eq("exam_term_id", filters.exam_term_id);
      if (filters.exam_schedule_id) q = q.eq("exam_schedule_id", filters.exam_schedule_id);
      if (filters.status) q = q.eq("status", filters.status);
      const { data, error } = await q;
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },

    // -----------------------------------------------------------------------
    // 3. Result batches & reproducible calculation
    // -----------------------------------------------------------------------
    async listBatches(
      tenantId: string,
      filters: { exam_term_id?: string; section_id?: string; status?: string } = {},
    ) {
      let q = db
        .from("result_batches")
        .select("*")
        .eq("tenant_id", tenantId)
        .order("created_at", { ascending: false })
        .limit(100);
      if (filters.exam_term_id) q = q.eq("exam_term_id", filters.exam_term_id);
      if (filters.section_id) q = q.eq("section_id", filters.section_id);
      if (filters.status) q = q.eq("status", filters.status);
      const { data, error } = await q;
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },

    async createBatch(actor: ResultsActor, input: unknown) {
      const parsed = createResultBatchSchema.parse(input);
      const { data: existing } = await db
        .from("result_batches")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("idempotency_key", parsed.idempotency_key)
        .maybeSingle();
      if (existing) return { batch: existing, replayed: true };

      const policy = await loadPolicy(actor.tenantId, parsed.policy_version_id);
      const { data: prev } = await db
        .from("result_batches")
        .select("batch_version")
        .eq("tenant_id", actor.tenantId)
        .eq("exam_term_id", parsed.exam_term_id)
        .eq("section_id", parsed.section_id)
        .order("batch_version", { ascending: false })
        .limit(1)
        .maybeSingle();

      const nextVer = Number(prev?.batch_version ?? 0) + 1;
      const { data: batch, error } = await db
        .from("result_batches")
        .insert({
          tenant_id: actor.tenantId,
          ...parsed,
          policy_version_id: policy.id,
          batch_version: nextVer,
          status: "draft",
          prepared_by: actor.userId,
          correlation_id: parsed.correlation_id ?? null,
        })
        .select("*")
        .single();
      if (error || !batch) throw new ApiError(500, "server_error");

      await recordBatchHistory({
        tenantId: actor.tenantId,
        batchId: String(batch.id),
        fromStatus: null,
        toStatus: "draft",
        actor,
        reason: "Batch created",
      });

      return { batch, replayed: false };
    },

    async calculateBatch(actor: ResultsActor, batchId: string, opts: { expectedOptimisticVersion?: number } = {}) {
      const batch = await getBatchOrThrow(actor.tenantId, batchId);
      if (!["draft", "processing", "in_review", "rejected"].includes(String(batch.status))) {
        throw new ApiError(409, "invalid_transition", `Cannot recalculate batch in status ${batch.status}.`);
      }
      if (
        opts.expectedOptimisticVersion !== undefined &&
        Number(batch.optimistic_version) !== opts.expectedOptimisticVersion
      ) {
        throw new ApiError(409, "stale_version", "Result batch was modified concurrently; reload and retry.");
      }

      const policy = await loadPolicy(actor.tenantId, String(batch.policy_version_id));

      // Load enrolled students in section
      const { data: enrollments } = await db
        .from("student_enrollments")
        .select("student_id")
        .eq("tenant_id", actor.tenantId)
        .eq("section_id", String(batch.section_id))
        .eq("academic_session_id", String(batch.academic_session_id))
        .eq("enrollment_status", "enrolled");
      const studentIds = (enrollments ?? []).map((e) => String(e.student_id));
      if (studentIds.length === 0) throw new ApiError(422, "no_students", "No enrolled students found in this section.");

      // Prefer validated Module 9 handoff ingestions attached to the batch; otherwise read exam_schedules + exam_marks
      const handoffIds = (batch.source_handoff_ids ?? []) as string[];
      const inputsByStudent = new Map<string, SubjectMarkInput[]>();
      for (const sid of studentIds) inputsByStudent.set(sid, []);

      if (handoffIds.length > 0) {
        const { data: ingestions } = await db
          .from("result_handoff_ingestions")
          .select("*")
          .eq("tenant_id", actor.tenantId)
          .in("id", handoffIds)
          .in("status", ["validated", "processed"]);
        if (!ingestions || ingestions.length === 0) {
          throw new ApiError(422, "no_valid_handoffs", "No validated handoff ingestions found for this batch.");
        }
        for (const ing of ingestions) {
          const p = ing.payload_json as {
            exam_schedule_id: string;
            subject_id: string;
            max_theory_marks: number;
            max_internal_marks: number;
            pass_marks?: number | null;
            is_graded_only?: boolean;
            candidates: Array<{
              student_id: string;
              section_id: string;
              theory_marks: number | null;
              internal_marks: number | null;
              attendance_flag: "present" | "absent" | "medical_exempt" | "withheld";
            }>;
          };
          const candMap = new Map(p.candidates.map((c) => [c.student_id, c]));
          for (const sid of studentIds) {
            const c = candMap.get(sid);
            // Missing candidate record is recorded explicitly as null marks -> 'incomplete', NEVER 0!
            inputsByStudent.get(sid)!.push({
              subject_id: p.subject_id,
              exam_schedule_id: p.exam_schedule_id,
              max_theory_marks: Number(p.max_theory_marks),
              max_internal_marks: Number(p.max_internal_marks),
              schedule_pass_marks: p.pass_marks !== undefined && p.pass_marks !== null ? Number(p.pass_marks) : null,
              is_graded_only: Boolean(p.is_graded_only),
              theory_marks: c ? c.theory_marks : null,
              internal_marks: c ? c.internal_marks : null,
              attendance_flag: c ? c.attendance_flag : "present",
            });
          }
        }
      } else {
        const { data: schedules } = await db
          .from("exam_schedules")
          .select("*")
          .eq("tenant_id", actor.tenantId)
          .eq("exam_term_id", String(batch.exam_term_id))
          .eq("class_id", String(batch.class_id));
        if (!schedules || schedules.length === 0) {
          throw new ApiError(422, "no_schedules", "No exam schedules found for this term and class.");
        }
        const schedIds = schedules.map((s) => String(s.id));
        const { data: marks } = await db
          .from("exam_marks")
          .select("*")
          .eq("tenant_id", actor.tenantId)
          .in("exam_schedule_id", schedIds)
          .in("student_id", studentIds);
        const markKeyMap = new Map<string, Record<string, unknown>>();
        for (const m of marks ?? []) markKeyMap.set(`${m.student_id}:${m.exam_schedule_id}`, m);
        for (const sid of studentIds) {
          for (const s of schedules) {
            const m = markKeyMap.get(`${sid}:${s.id}`);
            inputsByStudent.get(sid)!.push({
              subject_id: String(s.subject_id),
              exam_schedule_id: String(s.id),
              max_theory_marks: Number(s.max_theory_marks),
              max_internal_marks: Number(s.max_internal_marks),
              schedule_pass_marks: s.pass_marks !== null ? Number(s.pass_marks) : null,
              is_graded_only: Boolean(s.is_graded_only),
              theory_marks: m && m.theory_marks !== null ? Number(m.theory_marks) : null,
              internal_marks: m && m.internal_marks !== null ? Number(m.internal_marks) : null,
              attendance_flag: (m?.attendance_flag as SubjectMarkInput["attendance_flag"]) ?? "present",
            });
          }
        }
      }

      // Load approved moderation proposals to apply deterministically onto copies of inputs
      const { data: approvedModRows } = await db
        .from("result_moderation_proposals")
        .select("id, student_id, subject_id, scope, proposal_type, proposed_delta, proposed_value")
        .eq("tenant_id", actor.tenantId)
        .eq("batch_id", batchId)
        .eq("status", "approved")
        .order("decided_at", { ascending: true });
      const approvedMods: ApprovedModerationInput[] = (approvedModRows ?? []).map((m) => ({
        id: String(m.id),
        student_id: m.student_id ? String(m.student_id) : null,
        subject_id: m.subject_id ? String(m.subject_id) : null,
        scope: m.scope as ApprovedModerationInput["scope"],
        proposal_type: m.proposal_type as ApprovedModerationInput["proposal_type"],
        proposed_delta: m.proposed_delta !== null ? Number(m.proposed_delta) : null,
        proposed_value: m.proposed_value ? String(m.proposed_value) : null,
      }));
      const appliedModIdSet = new Set<string>();

      const nowIso = new Date().toISOString();
      const computedRows = [];
      for (const sid of studentIds) {
        const attendance = await loadAttendanceSummary(actor.tenantId, sid);
        const rawInputs = inputsByStudent.get(sid) ?? [];
        const modOut = applyApprovedModerations(sid, rawInputs, approvedMods);
        for (const mid of modOut.appliedIds) appliedModIdSet.add(mid);
        const res = computeCanonicalResult({ studentId: sid, inputs: modOut.adjustedInputs, policy, attendance });
        const finalStatus = modOut.statusOverride ?? res.result_status;
        computedRows.push({
          tenant_id: actor.tenantId,
          batch_id: batchId,
          academic_session_id: String(batch.academic_session_id),
          exam_term_id: String(batch.exam_term_id),
          class_id: String(batch.class_id),
          section_id: String(batch.section_id),
          student_id: sid,
          subject_results_json: res.subjects,
          input_snapshot_json: {
            inputs: rawInputs,
            applied_moderation_ids: modOut.appliedIds,
            ...(modOut.statusOverride ? { status_override: modOut.statusOverride } : {}),
          },
          policy_snapshot_json: policy,
          attendance_summary_json: attendance,
          total_obtained: res.total_obtained,
          total_max: res.total_max,
          overall_pct: res.overall_pct,
          overall_grade: res.overall_grade,
          gpa: res.gpa,
          result_status: finalStatus,
          eligibility_status: res.eligibility_status,
          missing_subjects: res.missing_subjects,
          compartment_subjects: res.compartment_subjects,
          ...(modOut.remarkOverride ? { principal_remarks: modOut.remarkOverride } : {}),
          calculation_sha256: res.calculation_sha256,
          updated_at: nowIso,
        });
      }

      const { error: upsertErr } = await db
        .from("result_student_records")
        .upsert(computedRows, { onConflict: "tenant_id,batch_id,student_id" });
      if (upsertErr) throw new ApiError(500, "calculation_write_failed");

      if (handoffIds.length > 0) {
        await db
          .from("result_handoff_ingestions")
          .update({ status: "processed", updated_at: nowIso })
          .eq("tenant_id", actor.tenantId)
          .in("id", handoffIds)
          .eq("status", "validated");
      }

      const appliedModIds = [...appliedModIdSet];
      const nextOptimisticHint = Number(batch.optimistic_version) + 1;
      if (appliedModIds.length > 0) {
        await db.rpc("mark_result_moderations_applied", {
          p_tenant_id: actor.tenantId,
          p_batch_id: batchId,
          p_proposal_ids: appliedModIds,
          p_actor_user_id: actor.userId,
          p_optimistic_version: nextOptimisticHint,
        });
      }

      const { data: txData, error: txErr } = await db.rpc("transition_result_batch_status", {
        p_tenant_id: actor.tenantId,
        p_batch_id: batchId,
        p_to_status: "in_review",
        p_actor_user_id: actor.userId,
        p_actor_role: actor.role,
        p_expected_version: Number(batch.optimistic_version),
        p_reason: `Calculated ${computedRows.length} student result(s)` + (appliedModIds.length ? ` with ${appliedModIds.length} moderation(s)` : ""),
        p_event_payload: { student_count: computedRows.length, applied_moderation_count: appliedModIds.length },
      });
      if (txErr) {
        const code = (txErr as { code?: string }).code;
        if (code === "P0409") throw new ApiError(409, "conflict", txErr.message);
        throw new ApiError(500, "calculation_transition_failed");
      }

      return {
        batch_id: batchId,
        status: "in_review",
        student_count: computedRows.length,
        applied_moderation_count: appliedModIds.length,
        optimistic_version: Number((txData as { optimistic_version?: number } | null)?.optimistic_version ?? nextOptimisticHint),
      };
    },

    // -----------------------------------------------------------------------
    // 4. Moderation, maker-checker approval, rejection & remarks
    // -----------------------------------------------------------------------
    async submitForModeration(
      actor: ResultsActor,
      batchId: string,
      reason?: string,
      expectedOptimisticVersion?: number,
    ) {
      const batch = await getBatchOrThrow(actor.tenantId, batchId);
      const { data: txData, error } = await db.rpc("transition_result_batch_status", {
        p_tenant_id: actor.tenantId,
        p_batch_id: batchId,
        p_to_status: "moderation_requested",
        p_actor_user_id: actor.userId,
        p_actor_role: actor.role,
        p_expected_version: expectedOptimisticVersion ?? Number(batch.optimistic_version),
        p_reason: reason ?? "Submitted for moderation and approval",
        p_event_payload: {},
      });
      if (error) {
        const code = (error as { code?: string }).code;
        if (code === "P0404") throw new ApiError(404, "not_found");
        if (code === "P0409") throw new ApiError(409, "invalid_transition", error.message);
        throw new ApiError(500, "server_error");
      }
      return {
        ...batch,
        status: "moderation_requested",
        optimistic_version: Number((txData as { optimistic_version?: number } | null)?.optimistic_version ?? Number(batch.optimistic_version) + 1),
      };
    },

    async proposeModeration(actor: ResultsActor, batchId: string, input: unknown) {
      const parsed = moderationProposalSchema.parse(input);
      const batch = await getBatchOrThrow(actor.tenantId, batchId);
      if (["published", "superseded", "cancelled"].includes(String(batch.status))) {
        throw new ApiError(409, "conflict", "Published/closed batches cannot accept moderation proposals; create an amendment batch.");
      }

      // Bind proposal to current batch optimistic_version and student calculation SHA-256 so stale proposals cannot be approved.
      let baseCalcSha: string | null = null;
      let originalValueJson: Record<string, unknown> | null = null;
      if (parsed.student_id) {
        const { data: rec } = await db
          .from("result_student_records")
          .select("calculation_sha256, total_obtained, total_max, overall_pct, result_status, overall_grade")
          .eq("tenant_id", actor.tenantId)
          .eq("batch_id", batchId)
          .eq("student_id", parsed.student_id)
          .maybeSingle();
        if (rec) {
          baseCalcSha = String(rec.calculation_sha256);
          originalValueJson = {
            total_obtained: rec.total_obtained,
            total_max: rec.total_max,
            overall_pct: rec.overall_pct,
            overall_grade: rec.overall_grade,
            result_status: rec.result_status,
          };
        }
      }

      const { data, error } = await db
        .from("result_moderation_proposals")
        .insert({
          tenant_id: actor.tenantId,
          batch_id: batchId,
          student_id: parsed.student_id ?? null,
          subject_id: parsed.subject_id ?? null,
          scope: parsed.scope,
          proposal_type: parsed.proposal_type,
          proposed_delta: parsed.proposed_delta ?? null,
          proposed_value: parsed.proposed_value ?? null,
          reason: parsed.reason,
          proposed_by: actor.userId,
          base_optimistic_version: Number(batch.optimistic_version),
          base_calculation_sha256: baseCalcSha,
          original_value_json: originalValueJson,
        })
        .select("*")
        .single();
      if (error || !data) throw new ApiError(500, "server_error");
      return data;
    },

    async decideModeration(actor: ResultsActor, proposalId: string, input: unknown) {
      if (!APPROVER_ROLES.has(actor.role)) {
        throw new ApiError(403, "forbidden", "Principal or super_admin approval is required for moderation decisions.");
      }
      const parsed = moderationDecisionSchema.parse(input);
      const { data: prop } = await db
        .from("result_moderation_proposals")
        .select("id, batch_id, student_id")
        .eq("tenant_id", actor.tenantId)
        .eq("id", proposalId)
        .maybeSingle();
      if (!prop) throw new ApiError(404, "not_found");

      let currentCalcSha: string | null = null;
      if (prop.student_id) {
        const { data: rec } = await db
          .from("result_student_records")
          .select("calculation_sha256")
          .eq("tenant_id", actor.tenantId)
          .eq("batch_id", String(prop.batch_id))
          .eq("student_id", String(prop.student_id))
          .maybeSingle();
        if (rec) currentCalcSha = String(rec.calculation_sha256);
      }

      const { data, error } = await db.rpc("decide_result_moderation_proposal", {
        p_tenant_id: actor.tenantId,
        p_proposal_id: proposalId,
        p_actor_user_id: actor.userId,
        p_actor_role: actor.role,
        p_decision: parsed.decision,
        p_decision_reason: parsed.decision_reason,
        p_current_calc_sha256: currentCalcSha,
      });
      if (error) {
        const code = (error as { code?: string }).code;
        if (code === "P0404") throw new ApiError(404, "not_found");
        if (code === "P0403") throw new ApiError(403, "self_approval_forbidden", error.message);
        if (code === "P0409") throw new ApiError(409, "conflict", error.message);
        throw new ApiError(500, "server_error");
      }
      if ((data as { stale?: boolean } | null)?.stale) {
        throw new ApiError(409, "stale_moderation_proposal", "Source result version or hash changed; proposal marked stale.");
      }
      return data;
    },

    async updateRemarks(actor: ResultsActor, batchId: string, input: unknown) {
      const parsed = updateRemarksSchema.parse(input);
      const batch = await getBatchOrThrow(actor.tenantId, batchId);
      if (["published", "superseded", "cancelled"].includes(String(batch.status))) {
        throw new ApiError(409, "conflict", "Cannot edit remarks on a published batch; create an amendment batch.");
      }
      if (parsed.principal_remarks !== undefined && !APPROVER_ROLES.has(actor.role)) {
        throw new ApiError(403, "forbidden", "Only principal or super_admin may set principal remarks.");
      }
      const patch: Record<string, unknown> = { updated_at: new Date().toISOString() };
      if (parsed.teacher_remarks !== undefined) patch.teacher_remarks = parsed.teacher_remarks;
      if (parsed.principal_remarks !== undefined) patch.principal_remarks = parsed.principal_remarks;
      const { data, error } = await db
        .from("result_student_records")
        .update(patch)
        .eq("tenant_id", actor.tenantId)
        .eq("batch_id", batchId)
        .eq("student_id", parsed.student_id)
        .select("*")
        .single();
      if (error || !data) throw new ApiError(404, "not_found");
      return data;
    },

    async approveBatch(
      actor: ResultsActor,
      batchId: string,
      reason?: string,
      expectedOptimisticVersion?: number,
    ) {
      if (!APPROVER_ROLES.has(actor.role)) {
        throw new ApiError(403, "forbidden", "Principal or super_admin approval is required to approve results.");
      }
      const batch = await getBatchOrThrow(actor.tenantId, batchId);
      const { data: txData, error } = await db.rpc("transition_result_batch_status", {
        p_tenant_id: actor.tenantId,
        p_batch_id: batchId,
        p_to_status: "approved",
        p_actor_user_id: actor.userId,
        p_actor_role: actor.role,
        p_expected_version: expectedOptimisticVersion ?? Number(batch.optimistic_version),
        p_reason: reason ?? "Approved for publication",
        p_event_payload: { exam_term_id: batch.exam_term_id, section_id: batch.section_id },
      });
      if (error) {
        const code = (error as { code?: string }).code;
        if (code === "P0404") throw new ApiError(404, "not_found");
        if (code === "P0403") throw new ApiError(403, "self_approval_forbidden", error.message);
        if (code === "P0422") throw new ApiError(422, "pending_moderation", error.message);
        if (code === "P0409") throw new ApiError(409, "invalid_transition", error.message);
        throw new ApiError(500, "server_error");
      }
      return {
        ...batch,
        status: "approved",
        optimistic_version: Number((txData as { optimistic_version?: number } | null)?.optimistic_version ?? Number(batch.optimistic_version) + 1),
      };
    },

    async rejectBatch(actor: ResultsActor, batchId: string, input: unknown) {
      if (!APPROVER_ROLES.has(actor.role)) {
        throw new ApiError(403, "forbidden");
      }
      const parsed = rejectBatchSchema.parse(input);
      const batch = await getBatchOrThrow(actor.tenantId, batchId);
      const { data: txData, error } = await db.rpc("transition_result_batch_status", {
        p_tenant_id: actor.tenantId,
        p_batch_id: batchId,
        p_to_status: "rejected",
        p_actor_user_id: actor.userId,
        p_actor_role: actor.role,
        p_expected_version: parsed.expected_optimistic_version ?? Number(batch.optimistic_version),
        p_reason: parsed.reason,
        p_event_payload: {},
      });
      if (error) {
        const code = (error as { code?: string }).code;
        if (code === "P0404") throw new ApiError(404, "not_found");
        if (code === "P0409") throw new ApiError(409, "invalid_transition", error.message);
        throw new ApiError(500, "server_error");
      }
      return {
        ...batch,
        status: "rejected",
        rejection_reason: parsed.reason,
        optimistic_version: Number((txData as { optimistic_version?: number } | null)?.optimistic_version ?? Number(batch.optimistic_version) + 1),
      };
    },

    // -----------------------------------------------------------------------
    // 5. Atomic publication & amendment lineage
    // -----------------------------------------------------------------------
    async publishBatch(actor: ResultsActor, batchId: string, opts: { expectedOptimisticVersion?: number } = {}) {
      if (!APPROVER_ROLES.has(actor.role)) {
        throw new ApiError(403, "forbidden", "Principal or super_admin authority is required to publish official results.");
      }
      const batch = await getBatchOrThrow(actor.tenantId, batchId);
      if (batch.status === "published") {
        return { batch_id: batchId, status: "published", replayed: true };
      }
      if (batch.status !== "approved") {
        throw new ApiError(409, "invalid_transition", `Batch must be approved before publication (current: ${batch.status}).`);
      }

      const [tenantRes, sessionRes, termRes, classRes, secRes, recsRes] = await Promise.all([
        db.from("tenants").select("id, name, slug, board").eq("id", actor.tenantId).maybeSingle(),
        db.from("academic_sessions").select("id, name").eq("tenant_id", actor.tenantId).eq("id", String(batch.academic_session_id)).maybeSingle(),
        db.from("exam_terms").select("id, name, term_code").eq("tenant_id", actor.tenantId).eq("id", String(batch.exam_term_id)).maybeSingle(),
        db.from("classes").select("id, name, code").eq("tenant_id", actor.tenantId).eq("id", String(batch.class_id)).maybeSingle(),
        db.from("sections").select("id, name").eq("tenant_id", actor.tenantId).eq("id", String(batch.section_id)).maybeSingle(),
        db.from("result_student_records").select("*").eq("tenant_id", actor.tenantId).eq("batch_id", batchId),
      ]);

      const records = recsRes.data ?? [];
      if (records.length === 0) throw new ApiError(422, "no_results", "Batch has no calculated student results.");

      const schoolSnap = {
        name: tenantRes.data?.name ?? "",
        slug: tenantRes.data?.slug ?? "",
        board: tenantRes.data?.board ?? "",
      };
      const academicSnap = {
        academic_session: sessionRes.data?.name ?? "",
        term_name: termRes.data?.name ?? "",
        term_code: termRes.data?.term_code ?? "",
        class_name: classRes.data?.name ?? "",
        section_name: secRes.data?.name ?? "",
      };

      const cards = records.map((r) => {
        const resultSnap = {
          student_id: r.student_id,
          subjects: r.subject_results_json,
          total_obtained: r.total_obtained,
          total_max: r.total_max,
          overall_pct: r.overall_pct,
          overall_grade: r.overall_grade,
          gpa: r.gpa,
          result_status: r.result_status,
          eligibility_status: r.eligibility_status,
          missing_subjects: r.missing_subjects,
          compartment_subjects: r.compartment_subjects,
        };
        const payloadSha = sha256Hex({
          tenant_id: actor.tenantId,
          batch_id: batchId,
          school: schoolSnap,
          academic: academicSnap,
          policy: r.policy_snapshot_json,
          result: resultSnap,
          attendance: r.attendance_summary_json ?? null,
          teacher_remarks: r.teacher_remarks ?? null,
          principal_remarks: r.principal_remarks ?? null,
        });
        return {
          student_id: r.student_id,
          verification_code: generateReportCardVersionCode(),
          policy_snapshot_json: r.policy_snapshot_json,
          result_snapshot_json: resultSnap,
          attendance_snapshot_json: r.attendance_summary_json ?? null,
          report_card_json: resultSnap,
          teacher_remarks: r.teacher_remarks ?? null,
          principal_remarks: r.principal_remarks ?? null,
          payload_sha256: payloadSha,
        };
      });

      // Atomic SQL RPC: locks batch & policy, writes immutable snapshots + versioned report cards,
      // supersedes prior versions, and emits outbox events INSIDE the same transaction.
      const { data, error } = await db.rpc("publish_result_batch", {
        p_tenant_id: actor.tenantId,
        p_batch_id: batchId,
        p_actor_user_id: actor.userId,
        p_actor_role: actor.role,
        p_school_snap: schoolSnap,
        p_academic_snap: academicSnap,
        p_cards: cards,
        p_expected_version: opts.expectedOptimisticVersion ?? Number(batch.optimistic_version),
      });
      if (error) {
        const code = (error as { code?: string }).code;
        if (code === "P0409") throw new ApiError(409, "conflict", error.message);
        if (code === "P0422") throw new ApiError(422, "pending_moderation", error.message);
        if (code === "P0404") throw new ApiError(404, "not_found", error.message);
        throw new ApiError(500, "publish_failed");
      }
      return data;
    },

    async createAmendmentBatch(actor: ResultsActor, publishedBatchId: string, input: unknown) {
      if (!ADMIN_ROLES.has(actor.role)) throw new ApiError(403, "forbidden");
      const parsed = createAmendmentBatchSchema.parse(input);
      const orig = await getBatchOrThrow(actor.tenantId, publishedBatchId);
      if (orig.status !== "published") {
        throw new ApiError(409, "conflict", "Only a published result batch can be amended.");
      }

      const { data: dup } = await db
        .from("result_batches")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("idempotency_key", parsed.idempotency_key)
        .maybeSingle();
      if (dup) return { batch: dup, replayed: true };

      const { data: latest } = await db
        .from("result_batches")
        .select("batch_version")
        .eq("tenant_id", actor.tenantId)
        .eq("exam_term_id", String(orig.exam_term_id))
        .eq("section_id", String(orig.section_id))
        .order("batch_version", { ascending: false })
        .limit(1)
        .maybeSingle();

      const { data: created, error } = await db
        .from("result_batches")
        .insert({
          tenant_id: actor.tenantId,
          idempotency_key: parsed.idempotency_key,
          academic_session_id: String(orig.academic_session_id),
          exam_term_id: String(orig.exam_term_id),
          class_id: String(orig.class_id),
          section_id: String(orig.section_id),
          campus_code: String(orig.campus_code ?? ""),
          policy_version_id: parsed.policy_version_id ?? String(orig.policy_version_id),
          source_handoff_ids: parsed.source_handoff_ids ?? (orig.source_handoff_ids as string[]),
          status: "draft",
          batch_version: Number(latest?.batch_version ?? 0) + 1,
          amendment_of_batch_id: publishedBatchId,
          amendment_reason: parsed.amendment_reason,
          prepared_by: actor.userId,
          correlation_id: parsed.correlation_id ?? null,
        })
        .select("*")
        .single();
      if (error || !created) throw new ApiError(500, "server_error");

      await recordBatchHistory({
        tenantId: actor.tenantId,
        batchId: String(created.id),
        fromStatus: null,
        toStatus: "draft",
        actor,
        reason: `Amendment of batch ${publishedBatchId}: ${parsed.amendment_reason}`,
      });
      return { batch: created, replayed: false };
    },

    // -----------------------------------------------------------------------
    // 6. Report-card version access (student/guardian/section-teacher/admin scoped)
    // -----------------------------------------------------------------------
    async listReportCardVersions(
      actor: ResultsActor,
      filters: { exam_term_id?: string; section_id?: string; student_id?: string } = {},
    ) {
      let q = db
        .from("report_card_versions")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .order("published_at", { ascending: false })
        .limit(100);

      if (ADMIN_ROLES.has(actor.role)) {
        if (filters.student_id) q = q.eq("student_id", filters.student_id);
      } else if (actor.role === "teacher") {
        if (filters.section_id && filters.exam_term_id) {
          const { data: term } = await db.from("exam_terms").select("academic_session_id").eq("tenant_id", actor.tenantId).eq("id", filters.exam_term_id).maybeSingle();
          if (!term || !(await isTeacherOfSection(actor, filters.section_id, String(term.academic_session_id)))) return [];
        }
        const { data: sp } = await db.from("staff_profiles").select("id").eq("tenant_id", actor.tenantId).eq("user_id", actor.userId).maybeSingle();
        if (!sp) return [];
        const { data: ta } = await db.from("teacher_assignments").select("section_id").eq("tenant_id", actor.tenantId).eq("staff_id", sp.id);
        const secIds = [...new Set((ta ?? []).map((x) => String(x.section_id)))];
        if (secIds.length === 0) return [];
        q = q.in("section_id", secIds);
      } else if (actor.role === "parent" || actor.role === "student") {
        const allowed = await resolveAccessibleStudentIds(actor);
        if (allowed.length === 0) return [];
        const target = filters.student_id ? allowed.filter((id) => id === filters.student_id) : allowed;
        if (target.length === 0) return [];
        q = q.eq("status", "published").in("student_id", target);
      } else {
        throw new ApiError(403, "forbidden");
      }

      if (filters.exam_term_id) q = q.eq("exam_term_id", filters.exam_term_id);
      if (filters.section_id) q = q.eq("section_id", filters.section_id);
      const { data, error } = await q;
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },

    async getReportCardVersion(actor: ResultsActor, versionId: string) {
      const { data, error } = await db
        .from("report_card_versions")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("id", versionId)
        .maybeSingle();
      if (error) throw new ApiError(500, "server_error");
      if (!data) throw new ApiError(404, "not_found");

      if (ADMIN_ROLES.has(actor.role)) return data;
      if (actor.role === "teacher") {
        if (!(await isTeacherOfSection(actor, String(data.section_id), String(data.academic_session_id)))) {
          throw new ApiError(404, "not_found");
        }
        return data;
      }
      if (actor.role === "parent" || actor.role === "student") {
        if (data.status !== "published") throw new ApiError(404, "not_found");
        const allowed = await resolveAccessibleStudentIds(actor);
        if (!allowed.includes(String(data.student_id))) throw new ApiError(404, "not_found");
        return data;
      }
      throw new ApiError(403, "forbidden");
    },

    async requestDocumentHandoff(actor: ResultsActor, versionId: string) {
      if (!ADMIN_ROLES.has(actor.role)) throw new ApiError(403, "forbidden");
      const rc = await this.getReportCardVersion(actor, versionId);
      const outcome = requestReportCardDocumentViaM25({
        tenantId: actor.tenantId,
        reportCardVersionId: String(rc.id),
        studentId: String(rc.student_id),
        versionNumber: Number(rc.version_number),
        payloadSha256: String(rc.payload_sha256),
      });
      await db
        .from("report_card_versions")
        .update({ document_handoff_status: "pending_m25_contract" })
        .eq("tenant_id", actor.tenantId)
        .eq("id", versionId);
      return outcome;
    },
  };
}
