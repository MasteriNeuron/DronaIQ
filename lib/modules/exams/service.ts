import { assertCampusScope, rowsInCampus } from "../campus-scope";
import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError, dbFailure } from "@/lib/api/errors";
import { writeAuditLog } from "@/lib/modules/audit";
import {
  CBSE_8_POINT_SCALE,
  computeReportCardHash,
  computeSectionAnalytics,
  computeStudentTermResult,
  generateReportCardCode,
  validateGradingScale,
  validateMarkEntry,
  type GradingBand,
  type MarkRecord,
  type ScheduleRecord,
} from "./engine";
import {
  createExamMarksSchema,
  createExamScheduleSchema,
  createExamTermSchema,
  createGradingScaleSchema,
  patchExamTermSchema,
  publishReportCardsSchema,
} from "./schemas";

export interface ExamsActor {
  tenantId: string;
  userId: string;
  role: string;
}

const ADMIN_ROLES = new Set(["super_admin", "principal", "admin_staff"]);
const STAFF_ROLES = new Set(["super_admin", "principal", "admin_staff", "trustee", "teacher", "accountant"]);

export function createExamsService(db: SupabaseClient) {
  async function resolveStaffIdForUser(tenantId: string, userId: string): Promise<string | null> {
    const { data } = await db
      .from("staff_profiles")
      .select("id")
      .eq("tenant_id", tenantId)
      .eq("user_id", userId)
      .maybeSingle();
    return (data?.id as string | undefined) ?? null;
  }

  /**
   * A term with its grading scale. The scale is read separately: the link is a composite (tenant, scale) key, which PostgREST
   * cannot embed by a single column name, so the old embedded select failed for every term (marks entry, report cards, analytics).
   */
  async function loadTermWithScale(tenantId: string, termId: string, columns: string) {
    const { data: term, error } = await db.from("exam_terms").select(columns).eq("tenant_id", tenantId).eq("id", termId).maybeSingle();
    if (error || !term) return { term: null as Record<string, unknown> | null, error };
    const row = term as unknown as Record<string, unknown>;
    let scale: Record<string, unknown> | null = null;
    if (row.grading_scale_id) {
      const { data } = await db.from("grading_scales").select("*").eq("tenant_id", tenantId).eq("id", row.grading_scale_id as string).maybeSingle();
      scale = (data as Record<string, unknown> | null) ?? null;
    }
    return { term: { ...row, grading_scales: scale }, error: null };
  }

  /** Who a student or guardian may see, by kind of information: a custody restriction or a revoked link (Module 4) hides a child from the portals. */
  async function resolveAccessibleStudentIds(actor: ExamsActor, category: "results" | "report_cards"): Promise<string[]> {
    if (actor.role !== "student" && actor.role !== "parent") return [];
    const { data, error } = await db.rpc("family_student_ids_v1", { p_tenant_id: actor.tenantId, p_actor_id: actor.userId, p_category: category });
    if (error) return [];   // fail closed
    return (data as string[] | null) ?? [];
  }

  async function resolveGradingBands(
    tenantId: string,
    termScale: Record<string, unknown> | null,
  ): Promise<GradingBand[]> {
    const raw = termScale?.bands_json;
    if (Array.isArray(raw) && raw.length > 0) {
      return raw as GradingBand[];
    }

    const { data: defScale } = await db
      .from("grading_scales")
      .select("bands_json")
      .eq("tenant_id", tenantId)
      .eq("is_default", true)
      .limit(1)
      .maybeSingle();

    if (defScale && Array.isArray(defScale.bands_json) && defScale.bands_json.length > 0) {
      return defScale.bands_json as GradingBand[];
    }

    return CBSE_8_POINT_SCALE;
  }

  return {
    // -----------------------------------------------------------------------
    // Grading Scales
    // -----------------------------------------------------------------------
    async listGradingScales(tenantId: string) {
      const { data, error } = await db
        .from("grading_scales")
        .select("*")
        .eq("tenant_id", tenantId)
        .order("created_at", { ascending: false });

      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },

    async createGradingScale(actor: ExamsActor, input: unknown) {
      const parsed = createGradingScaleSchema.parse(input);
      const check = validateGradingScale(parsed.bands_json);
      if (!check.valid) {
        throw new ApiError(422, "invalid_grading_scale", check.errors.join("; "));
      }

      const { data, error } = await db
        .from("grading_scales")
        .insert({
          tenant_id: actor.tenantId,
          name: parsed.name,
          is_default: parsed.is_default,
          bands_json: parsed.bands_json,
        })
        .select("*")
        .single();

      if (error) {
        if (error.code === "23505") throw new ApiError(409, "conflict");
        throw new ApiError(500, "server_error");
      }

      await writeAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "exams.grading_scale.created",
        resourceType: "grading_scales",
        resourceId: data.id as string,
      });

      return data;
    },

    // -----------------------------------------------------------------------
    // Exam Terms
    // -----------------------------------------------------------------------
    async listTerms(actor: ExamsActor, filters: { academic_session_id?: string } = {}) {
      let query = db
        .from("exam_terms")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .order("created_at", { ascending: false });

      if (!STAFF_ROLES.has(actor.role)) {
        query = query.in("status", ["published", "locked"]);
      }

      if (filters.academic_session_id) {
        query = query.eq("academic_session_id", filters.academic_session_id);
      }

      const { data, error } = await query;
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },

    async createTerm(actor: ExamsActor, input: unknown) {
      const parsed = createExamTermSchema.parse(input);

      const { data, error } = await db
        .from("exam_terms")
        .insert({
          tenant_id: actor.tenantId,
          academic_session_id: parsed.academic_session_id,
          grading_scale_id: parsed.grading_scale_id ?? null,
          name: parsed.name,
          term_code: parsed.term_code,
          weightage_pct: parsed.weightage_pct,
          starts_on: parsed.starts_on ?? null,
          ends_on: parsed.ends_on ?? null,
          created_by: actor.userId,
        })
        .select("*")
        .single();

      if (error) {
        if (error.code === "23505") throw new ApiError(409, "conflict", "Term code already exists for this session");
        if (error.code === "23503") throw new ApiError(422, "invalid_reference", "Invalid session or grading scale reference");
        throw new ApiError(500, "server_error");
      }

      await writeAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "exams.term.created",
        resourceType: "exam_terms",
        resourceId: data.id as string,
      });

      return data;
    },

    async updateTerm(actor: ExamsActor, termId: string, input: unknown) {
      const parsed = patchExamTermSchema.parse(input);

      const { data: existing, error: fetchErr } = await db
        .from("exam_terms")
        .select("status")
        .eq("tenant_id", actor.tenantId)
        .eq("id", termId)
        .maybeSingle();

      if (fetchErr) throw new ApiError(500, "server_error");
      if (!existing) throw new ApiError(404, "not_found");
      if (existing.status === "locked") {
        throw new ApiError(409, "conflict", "Cannot update a locked term");
      }

      const { data, error } = await db
        .from("exam_terms")
        .update({ ...parsed, updated_at: new Date().toISOString() })
        .eq("tenant_id", actor.tenantId)
        .eq("id", termId)
        .select("*")
        .single();

      if (error) {
        if (error.code === "23505") throw new ApiError(409, "conflict");
        throw new ApiError(500, "server_error");
      }

      await writeAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "exams.term.updated",
        resourceType: "exam_terms",
        resourceId: termId,
      });

      return data;
    },

    // -----------------------------------------------------------------------
    // Exam Schedules
    // -----------------------------------------------------------------------
    async listSchedules(tenantId: string, termId: string) {
      const { data, error } = await db
        .from("exam_schedules")
        .select("*")
        .eq("tenant_id", tenantId)
        .eq("exam_term_id", termId)
        .order("class_id")
        .order("subject_id");

      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },

    async createSchedule(actor: ExamsActor, termId: string, input: unknown) {
      const parsed = createExamScheduleSchema.parse(input);
      if (parsed.exam_term_id && parsed.exam_term_id !== termId) {
        throw new ApiError(422, "invalid_value", "exam_term_id in body does not match route parameter");
      }

      const { data: term, error: termErr } = await db
        .from("exam_terms")
        .select("status")
        .eq("tenant_id", actor.tenantId)
        .eq("id", termId)
        .maybeSingle();

      if (termErr) throw new ApiError(500, "server_error");
      if (!term) throw new ApiError(404, "not_found", "Exam term not found");
      if (term.status === "locked") {
        throw new ApiError(409, "conflict", "Cannot add schedules to a locked term");
      }

      const { data, error } = await db
        .from("exam_schedules")
        .insert({
          tenant_id: actor.tenantId,
          exam_term_id: termId,
          class_id: parsed.class_id,
          subject_id: parsed.subject_id,
          exam_date: parsed.exam_date ?? null,
          start_time: parsed.start_time ?? null,
          duration_minutes: parsed.duration_minutes ?? null,
          max_theory_marks: parsed.max_theory_marks,
          max_internal_marks: parsed.max_internal_marks,
          pass_marks: parsed.pass_marks,
          is_graded_only: parsed.is_graded_only,
        })
        .select("*")
        .single();

      if (error) {
        if (error.code === "23505") throw new ApiError(409, "conflict", "Schedule already exists for this class and subject");
        if (error.code === "23503") throw new ApiError(422, "invalid_reference", "Invalid class or subject reference");
        throw new ApiError(500, "server_error");
      }

      await writeAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "exams.schedule.created",
        resourceType: "exam_schedules",
        resourceId: data.id as string,
      });

      return data;
    },

    // -----------------------------------------------------------------------
    // Marks Entry & Retrieval
    // -----------------------------------------------------------------------
    async getMarks(actor: ExamsActor, scheduleId: string) {
      const { data: schedule, error: schedErr } = await db
        .from("exam_schedules")
        .select("id, exam_term_id, exam_terms!inner(status, academic_session_id)")
        .eq("tenant_id", actor.tenantId)
        .eq("id", scheduleId)
        .maybeSingle();

      if (schedErr) throw new ApiError(500, "server_error");
      if (!schedule) throw new ApiError(404, "not_found", "Exam schedule not found");

      const termJoin = schedule.exam_terms as unknown as { status: string; academic_session_id: string };

      if (ADMIN_ROLES.has(actor.role)) {
        const { data, error } = await db
          .from("exam_marks")
          .select("*")
          .eq("tenant_id", actor.tenantId)
          .eq("exam_schedule_id", scheduleId)
          .order("student_id");

        if (error) throw new ApiError(500, "server_error");
        return rowsInCampus(db, actor, (data ?? []) as Array<{ student_id: string }>, "student_id");
      }

      if (actor.role === "teacher") {
        const staffId = await resolveStaffIdForUser(actor.tenantId, actor.userId);
        if (!staffId) return [];

        const { data: assignments } = await db
          .from("teacher_assignments")
          .select("section_id")
          .eq("tenant_id", actor.tenantId)
          .eq("staff_id", staffId)
          .eq("academic_session_id", termJoin.academic_session_id);

        const sectionIds = [...new Set((assignments ?? []).map((a) => a.section_id as string))];
        if (sectionIds.length === 0) return [];

        const { data, error } = await db
          .from("exam_marks")
          .select("*")
          .eq("tenant_id", actor.tenantId)
          .eq("exam_schedule_id", scheduleId)
          .in("section_id", sectionIds)
          .order("student_id");

        if (error) throw new ApiError(500, "server_error");
        return data ?? [];
      }

      if (actor.role === "parent" || actor.role === "student") {
        if (termJoin.status !== "published" && termJoin.status !== "locked") {
          return [];
        }
        const studentIds = await resolveAccessibleStudentIds(actor, "results");
        if (studentIds.length === 0) return [];

        const { data, error } = await db
          .from("exam_marks")
          .select("*")
          .eq("tenant_id", actor.tenantId)
          .eq("exam_schedule_id", scheduleId)
          .in("student_id", studentIds)
          .order("student_id");

        if (error) throw new ApiError(500, "server_error");
        return data ?? [];
      }

      throw new ApiError(403, "forbidden");
    },

    async enterMarks(actor: ExamsActor, scheduleId: string, input: unknown) {
      if (!ADMIN_ROLES.has(actor.role) && actor.role !== "teacher") {
        throw new ApiError(403, "forbidden");
      }

      const parsed = createExamMarksSchema.parse(input);
      if (parsed.exam_schedule_id && parsed.exam_schedule_id !== scheduleId) {
        throw new ApiError(422, "invalid_value", "exam_schedule_id in body does not match route parameter");
      }

      const { data: schedule, error: schedErr } = await db
        .from("exam_schedules")
        .select("id, exam_term_id, subject_id, max_theory_marks, max_internal_marks, pass_marks, is_graded_only")
        .eq("tenant_id", actor.tenantId)
        .eq("id", scheduleId)
        .maybeSingle();

      if (schedErr) throw new ApiError(500, "server_error");
      if (!schedule) throw new ApiError(404, "not_found", "Exam schedule not found");

      const { term, error: termErr } = await loadTermWithScale(actor.tenantId, schedule.exam_term_id as string, "status, academic_session_id, grading_scale_id");

      if (termErr) throw new ApiError(500, "server_error");
      if (!term) throw new ApiError(404, "not_found");
      if (term.status === "locked") {
        throw new ApiError(409, "conflict", "Cannot enter marks for a locked term");
      }

      const staffId = await resolveStaffIdForUser(actor.tenantId, actor.userId);

      // Teachers may only enter marks for sections they are assigned to in this session
      if (actor.role === "teacher") {
        if (!staffId) throw new ApiError(403, "forbidden", "Staff profile not found");
        const uniqueSections = [...new Set(parsed.marks.map((m) => m.section_id))];
        const { data: assignments } = await db
          .from("teacher_assignments")
          .select("section_id, subject_id")
          .eq("tenant_id", actor.tenantId)
          .eq("staff_id", staffId)
          .eq("academic_session_id", term.academic_session_id as string)
          .in("section_id", uniqueSections);

        // Module 20: an assignment for one subject covers that subject only; a class teacher or all-subjects assignment covers every subject.
        const examSubject = (schedule as { subject_id?: string | null }).subject_id ?? null;
        const assignedSet = new Set((assignments ?? []).filter((a) => !examSubject || a.subject_id === null || a.subject_id === examSubject).map((a) => a.section_id as string));
        for (const sec of uniqueSections) {
          if (!assignedSet.has(sec)) {
            throw new ApiError(403, "forbidden", `Teacher is not assigned to section ${sec}`);
          }
        }
        // Module 20: only students at a campus this teacher works at (Module 28).
        const { data: blocked, error: blockedErr } = await db.rpc("teacher_blocked_students_v1", { p_tenant_id: actor.tenantId, p_actor_id: actor.userId, p_student_ids: [...new Set(parsed.marks.map((m) => m.student_id))] });
        if (blockedErr || (Array.isArray(blocked) && blocked.length > 0)) throw new ApiError(403, "forbidden", "Teacher may not enter marks for some of these students");
      }

      // Every student must actually be enrolled in the section they are being graded in (this session).
      const studentIds = [...new Set(parsed.marks.map((m) => m.student_id))];
      const { data: enrolled } = await db
        .from("student_enrollments")
        .select("student_id, section_id")
        .eq("tenant_id", actor.tenantId)
        .eq("academic_session_id", term.academic_session_id as string)
        .in("student_id", studentIds)
        .not("enrollment_status", "in", "(transferred,withdrawn)");
      const enrolledPairs = new Set((enrolled ?? []).map((e) => `${e.student_id}|${e.section_id}`));
      const stray = parsed.marks.filter((m) => !enrolledPairs.has(`${m.student_id}|${m.section_id}`));
      if (stray.length > 0) {
        throw new ApiError(422, "student_not_enrolled", `${stray.length} student(s) are not enrolled in the given section`);
      }

      const scheduleInfo = {
        max_theory_marks: Number(schedule.max_theory_marks),
        max_internal_marks: Number(schedule.max_internal_marks),
        pass_marks: Number(schedule.pass_marks),
        is_graded_only: Boolean(schedule.is_graded_only),
      };

      const allErrors: string[] = [];
      for (const mark of parsed.marks) {
        const check = validateMarkEntry(
          {
            theory_marks: mark.theory_marks ?? null,
            internal_marks: mark.internal_marks ?? null,
            attendance_flag: mark.attendance_flag,
          },
          scheduleInfo,
        );
        if (!check.valid) {
          allErrors.push(`Student ${mark.student_id}: ${check.errors.join(", ")}`);
        }
      }
      if (allErrors.length > 0) {
        throw new ApiError(422, "invalid_marks", allErrors.join("; "));
      }

      // Marks already under review, rejected or verified are corrected through the marks ledger, which asks for a reason and keeps the trail.
      const { data: existingMarks } = await db
        .from("exam_marks")
        .select("student_id, verification_status")
        .eq("tenant_id", actor.tenantId)
        .eq("exam_schedule_id", scheduleId)
        .in("student_id", studentIds);
      const reviewed = ((existingMarks ?? []) as { student_id: string; verification_status: string }[]).filter((x) => ["rejected", "verified", "moderated"].includes(x.verification_status));
      if (reviewed.length > 0) {
        throw new ApiError(409, "conflict", `${reviewed.length} mark(s) are already verified or were sent back for correction. Correct them in the marks ledger, which records the reason.`);
      }

      const rows = parsed.marks.map((m) => {
        const isAbsent = m.attendance_flag === "absent" || m.attendance_flag === "medical_exempt";
        const theory = isAbsent ? null : (m.theory_marks ?? 0);
        const internal = isAbsent ? null : (m.internal_marks ?? 0);
        const total = isAbsent ? null : (theory ?? 0) + (internal ?? 0);

        return {
          tenant_id: actor.tenantId,
          exam_schedule_id: scheduleId,
          section_id: m.section_id,
          student_id: m.student_id,
          theory_marks: theory,
          internal_marks: internal,
          total_marks: total,
          attendance_flag: m.attendance_flag,
          remarks: m.remarks ?? null,
          entered_by_staff_id: staffId,
          entered_by_user_id: actor.userId,
        };
      });

      const { data, error } = await db
        .from("exam_marks")
        .upsert(rows, {
          onConflict: "tenant_id,exam_schedule_id,student_id",
          ignoreDuplicates: false,
        })
        .select("*");

      if (error) {
        if (error.code === "23503") throw new ApiError(422, "invalid_reference", "Invalid student or section reference");
        throw dbFailure(error, "exams.marks");
      }

      await writeAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "exams.marks.entered",
        resourceType: "exam_marks",
        resourceId: scheduleId,
        metadata: { count: parsed.marks.length },
      });

      return data ?? [];
    },

    // -----------------------------------------------------------------------
    // Report Cards
    // -----------------------------------------------------------------------
    async publishReportCards(actor: ExamsActor, termId: string, input: unknown) {
      const parsed = publishReportCardsSchema.parse(input);

      const { term, error: termErr } = await loadTermWithScale(actor.tenantId, termId, "*");

      if (termErr) throw new ApiError(500, "server_error");
      if (!term) throw new ApiError(404, "not_found", "Exam term not found");
      if (term.status === "locked") {
        throw new ApiError(409, "conflict", "Term is already locked");
      }

      const gradingBands = await resolveGradingBands(
        actor.tenantId,
        (term.grading_scales as Record<string, unknown> | null) ?? null,
      );

      // Resolve section's class_id so we only score schedules belonging to this class
      const { data: section, error: secErr } = await db
        .from("sections")
        .select("id, class_id")
        .eq("tenant_id", actor.tenantId)
        .eq("id", parsed.section_id)
        .maybeSingle();

      if (secErr) throw new ApiError(500, "server_error");
      if (!section) throw new ApiError(404, "not_found", "Section not found");

      const { data: schedules, error: schedErr } = await db
        .from("exam_schedules")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("exam_term_id", termId)
        .eq("class_id", section.class_id as string);

      if (schedErr) throw new ApiError(500, "server_error");
      if (!schedules || schedules.length === 0) {
        throw new ApiError(422, "no_schedules", "No exam schedules found for this term and class");
      }

      const { data: enrollments, error: enrollErr } = await db
        .from("student_enrollments")
        .select("student_id, section_id")
        .eq("tenant_id", actor.tenantId)
        .eq("section_id", parsed.section_id)
        .eq("academic_session_id", parsed.academic_session_id)
        .eq("enrollment_status", "enrolled");

      if (enrollErr) throw new ApiError(500, "server_error");
      if (!enrollments || enrollments.length === 0) {
        throw new ApiError(422, "no_students", "No enrolled students found in this section");
      }

      const studentIds = enrollments.map((e) => e.student_id as string);
      const scheduleIds = schedules.map((s) => s.id as string);

      const { data: allMarks, error: marksErr } = await db
        .from("exam_marks")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .in("exam_schedule_id", scheduleIds)
        .in("student_id", studentIds);

      if (marksErr) throw new ApiError(500, "server_error");

      const markRecords: MarkRecord[] = (allMarks ?? []).map((m) => ({
        student_id: m.student_id as string,
        exam_schedule_id: m.exam_schedule_id as string,
        theory_marks: m.theory_marks != null ? Number(m.theory_marks) : null,
        internal_marks: m.internal_marks != null ? Number(m.internal_marks) : null,
        attendance_flag: m.attendance_flag as string,
      }));

      const scheduleRecords: ScheduleRecord[] = schedules.map((s) => ({
        id: s.id as string,
        subject_id: s.subject_id as string,
        max_theory_marks: Number(s.max_theory_marks),
        max_internal_marks: Number(s.max_internal_marks),
        pass_marks: Number(s.pass_marks),
        is_graded_only: Boolean(s.is_graded_only),
      }));

      const publishedAt = new Date().toISOString();
      const reportCardRows = [];
      const studentResults = [];

      for (const studentId of studentIds) {
        const studentMarks = markRecords.filter((m) => m.student_id === studentId);
        const result = computeStudentTermResult({
          studentId,
          marks: studentMarks,
          schedules: scheduleRecords,
          gradingBands,
        });
        studentResults.push(result);

        const verificationCode = generateReportCardCode();
        const snapshot = {
          student_id: studentId,
          term_id: termId,
          academic_session_id: parsed.academic_session_id,
          section_id: parsed.section_id,
          subjects: result.subjects,
          total_obtained: result.total_obtained,
          total_max: result.total_max,
          overall_pct: result.overall_pct,
          overall_grade: result.overall_grade,
          cgpa: result.cgpa,
          result_status: result.result_status,
          compartment_subjects: result.compartment_subjects,
        };
        const payloadSha256 = computeReportCardHash(snapshot);

        reportCardRows.push({
          tenant_id: actor.tenantId,
          academic_session_id: parsed.academic_session_id,
          exam_term_id: termId,
          student_id: studentId,
          section_id: parsed.section_id,
          verification_code: verificationCode,
          snapshot_json: snapshot,
          overall_pct: result.overall_pct,
          overall_grade: result.overall_grade,
          result_status: result.result_status,
          payload_sha256: payloadSha256,
          status: "published",
          published_by: actor.userId,
          published_at: publishedAt,
          updated_at: publishedAt,
        });
      }

      const { data: inserted, error: insertErr } = await db
        .from("report_cards")
        .upsert(reportCardRows, {
          onConflict: "tenant_id,exam_term_id,student_id",
          ignoreDuplicates: false,
        })
        .select("id, student_id, verification_code, overall_pct, overall_grade, result_status");

      if (insertErr) throw new ApiError(500, "server_error");

      await db
        .from("exam_terms")
        .update({ status: "published", published_at: publishedAt, updated_at: publishedAt })
        .eq("tenant_id", actor.tenantId)
        .eq("id", termId);

      await writeAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "exams.report_cards.published",
        resourceType: "report_cards",
        resourceId: termId,
        metadata: { section_id: parsed.section_id, count: reportCardRows.length },
      });

      return {
        report_cards: inserted ?? [],
        analytics: computeSectionAnalytics(studentResults),
      };
    },

    async getTermAnalytics(actor: ExamsActor, termId: string) {
      const { term, error: termErr } = await loadTermWithScale(actor.tenantId, termId, "*");

      if (termErr) throw new ApiError(500, "server_error");
      if (!term) throw new ApiError(404, "not_found");

      const gradingBands = await resolveGradingBands(
        actor.tenantId,
        (term.grading_scales as Record<string, unknown> | null) ?? null,
      );

      const { data: schedules, error: schedErr } = await db
        .from("exam_schedules")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("exam_term_id", termId);

      if (schedErr) throw new ApiError(500, "server_error");
      if (!schedules || schedules.length === 0) {
        return { analytics: computeSectionAnalytics([]) };
      }

      const scheduleIds = schedules.map((s) => s.id as string);
      const { data: allMarks, error: marksErr } = await db
        .from("exam_marks")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .in("exam_schedule_id", scheduleIds);

      if (marksErr) throw new ApiError(500, "server_error");

      const markRecords: MarkRecord[] = (allMarks ?? []).map((m) => ({
        student_id: m.student_id as string,
        exam_schedule_id: m.exam_schedule_id as string,
        theory_marks: m.theory_marks != null ? Number(m.theory_marks) : null,
        internal_marks: m.internal_marks != null ? Number(m.internal_marks) : null,
        attendance_flag: m.attendance_flag as string,
      }));

      const scheduleRecords: ScheduleRecord[] = schedules.map((s) => ({
        id: s.id as string,
        subject_id: s.subject_id as string,
        max_theory_marks: Number(s.max_theory_marks),
        max_internal_marks: Number(s.max_internal_marks),
        pass_marks: Number(s.pass_marks),
        is_graded_only: Boolean(s.is_graded_only),
      }));

      const uniqueStudentIds = [...new Set(markRecords.map((m) => m.student_id))];
      const studentResults = uniqueStudentIds.map((sid) => {
        const studentMarks = markRecords.filter((m) => m.student_id === sid);
        return computeStudentTermResult({
          studentId: sid,
          marks: studentMarks,
          schedules: scheduleRecords,
          gradingBands,
        });
      });

      return { analytics: computeSectionAnalytics(studentResults) };
    },

    async listReportCards(
      actor: ExamsActor,
      filters: { exam_term_id?: string; section_id?: string; student_id?: string },
    ) {
      let query = db
        .from("report_cards")
        .select(
          "id, student_id, section_id, exam_term_id, academic_session_id, verification_code, overall_pct, overall_grade, result_status, status, published_at",
        )
        .eq("tenant_id", actor.tenantId)
        .order("published_at", { ascending: false });

      if (ADMIN_ROLES.has(actor.role)) {
        if (filters.student_id) query = query.eq("student_id", filters.student_id);
      } else if (actor.role === "teacher") {
        const staffId = await resolveStaffIdForUser(actor.tenantId, actor.userId);
        if (!staffId) return [];
        const { data: assignments } = await db
          .from("teacher_assignments")
          .select("section_id")
          .eq("tenant_id", actor.tenantId)
          .eq("staff_id", staffId);
        const sectionIds = [...new Set((assignments ?? []).map((a) => a.section_id as string))];
        if (sectionIds.length === 0) return [];
        query = query.in("section_id", sectionIds);
        if (filters.student_id) query = query.eq("student_id", filters.student_id);
      } else if (actor.role === "parent" || actor.role === "student") {
        const studentIds = await resolveAccessibleStudentIds(actor, "report_cards");
        if (studentIds.length === 0) return [];
        const targetIds = filters.student_id
          ? studentIds.filter((id) => id === filters.student_id)
          : studentIds;
        if (targetIds.length === 0) return [];
        query = query.eq("status", "published").in("student_id", targetIds);
      } else {
        throw new ApiError(403, "forbidden");
      }

      if (filters.exam_term_id) query = query.eq("exam_term_id", filters.exam_term_id);
      if (filters.section_id) query = query.eq("section_id", filters.section_id);

      const { data, error } = await query;
      if (error) throw new ApiError(500, "server_error");
      return ADMIN_ROLES.has(actor.role) ? rowsInCampus(db, actor, (data ?? []) as Array<{ student_id: string }>, "student_id") : data ?? [];
    },

    async getReportCard(actor: ExamsActor, reportCardId: string) {
      const { data, error } = await db
        .from("report_cards")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("id", reportCardId)
        .maybeSingle();

      if (error) throw new ApiError(500, "server_error");
      if (!data) throw new ApiError(404, "not_found");

      if (ADMIN_ROLES.has(actor.role)) {
        await assertCampusScope(db, actor, "student", data.student_id);
        return data;
      }

      if (actor.role === "teacher") {
        const staffId = await resolveStaffIdForUser(actor.tenantId, actor.userId);
        if (!staffId) throw new ApiError(403, "forbidden");
        const { data: ta } = await db
          .from("teacher_assignments")
          .select("id")
          .eq("tenant_id", actor.tenantId)
          .eq("staff_id", staffId)
          .eq("section_id", data.section_id as string)
          .eq("academic_session_id", data.academic_session_id as string)
          .limit(1)
          .maybeSingle();
        if (!ta) throw new ApiError(403, "forbidden");
        return data;
      }

      if (actor.role === "parent" || actor.role === "student") {
        if (data.status !== "published") throw new ApiError(404, "not_found");
        const studentIds = await resolveAccessibleStudentIds(actor, "report_cards");
        if (!studentIds.includes(data.student_id as string)) {
          throw new ApiError(403, "forbidden");
        }
        return data;
      }

      throw new ApiError(403, "forbidden");
    },
  };
}
