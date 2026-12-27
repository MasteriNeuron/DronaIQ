import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/errors";
import { writeAuditLog } from "@/lib/modules/audit";
import { createScope, sectionKey } from "@/lib/modules/scope";
import { assertCampusScope, rowsInCampus } from "@/lib/modules/campus-scope";
import {
  computeCompletionSummary,
  evaluateSubmissionTiming,
  resolveLocalizedHomework,
  validateMarksAwarded,
  type HomeworkAssignmentRecord,
  type HomeworkSubmissionSummaryInput,
} from "./engine";
import {
  createHomeworkSchema,
  gradeSubmissionSchema,
  patchHomeworkSchema,
  submitHomeworkSchema,
} from "./schemas";
import { istToday } from "@/lib/admin/format";

export interface HomeworkActor {
  tenantId: string;
  userId: string;
  role: string;
}

const ADMIN_ROLES = new Set(["super_admin", "principal", "admin_staff"]);
const STAFF_CREATOR_ROLES = new Set(["super_admin", "principal", "admin_staff", "teacher"]);

export function createHomeworkService(db: SupabaseClient) {
  const scope = createScope(db);
  async function resolveStaffIdForUser(tenantId: string, userId: string): Promise<string | null> {
    const { data } = await db
      .from("staff_profiles")
      .select("id")
      .eq("tenant_id", tenantId)
      .eq("user_id", userId)
      .maybeSingle();
    return (data?.id as string | undefined) ?? null;
  }

  async function assertTeacherAssignedToSection(
    tenantId: string,
    staffId: string,
    academicSessionId: string,
    sectionId: string,
    subjectId?: string | null,
  ): Promise<void> {
    const { data } = await db
      .from("teacher_assignments")
      .select("id, subject_id")
      .eq("tenant_id", tenantId)
      .eq("staff_id", staffId)
      .eq("academic_session_id", academicSessionId)
      .eq("section_id", sectionId);

    if (!data || data.length === 0) {
      throw new ApiError(403, "forbidden", "Teacher is not assigned to this section");
    }
    // Module 20: an assignment for one subject covers that subject only; a class teacher or all-subjects assignment covers every subject.
    if (subjectId && !data.some((r) => r.subject_id === null || r.subject_id === subjectId)) {
      throw new ApiError(403, "forbidden", "Teacher is not assigned to this subject in this section");
    }
  }

  return {
    async list(
      actor: HomeworkActor,
      filters: {
        academic_session_id?: string;
        section_id?: string;
        subject_id?: string;
        status?: string;
        locale?: "en" | "hi";
      },
    ) {
      const locale = filters.locale === "hi" ? "hi" : "en";
      const isStaff = STAFF_CREATOR_ROLES.has(actor.role);

      let query = db
        .from("homework_assignments")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .order("due_at", { ascending: false });

      if (!isStaff) {
        query = query.in("status", ["published", "closed"]);
      } else if (filters.status) {
        query = query.eq("status", filters.status);
      }

      if (filters.academic_session_id) query = query.eq("academic_session_id", filters.academic_session_id);
      if (filters.section_id) query = query.eq("section_id", filters.section_id);
      if (filters.subject_id) query = query.eq("subject_id", filters.subject_id);

      const { data, error } = await query;
      if (error) throw new ApiError(500, "server_error");

      // The service role bypasses RLS: narrow to the sections this teacher teaches / this family belongs to.
      const keys = await scope.visibleSectionKeys(actor, "homework");
      const rows = ((data ?? []) as HomeworkAssignmentRecord[]).filter((r) => !keys || keys.has(sectionKey(r.academic_session_id, r.section_id)));
      return rows.map((row) => resolveLocalizedHomework(row, locale));
    },

    async getById(actor: HomeworkActor, id: string, locale: "en" | "hi" = "en") {
      const { data, error } = await db
        .from("homework_assignments")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("id", id)
        .maybeSingle();

      if (error) throw new ApiError(500, "server_error");
      if (!data) throw new ApiError(404, "not_found");

      const row = data as HomeworkAssignmentRecord;
      if (!STAFF_CREATOR_ROLES.has(actor.role) && row.status !== "published" && row.status !== "closed") {
        throw new ApiError(404, "not_found");
      }

      const keys = await scope.visibleSectionKeys(actor, "homework");
      if (keys && !keys.has(sectionKey(row.academic_session_id, row.section_id))) throw new ApiError(404, "not_found");

      return resolveLocalizedHomework(row, locale);
    },

    async create(actor: HomeworkActor, input: unknown) {
      if (!STAFF_CREATOR_ROLES.has(actor.role)) {
        throw new ApiError(403, "forbidden");
      }

      const parsed = createHomeworkSchema.parse(input);
      let staffId = parsed.assigned_by_staff_id ?? (await resolveStaffIdForUser(actor.tenantId, actor.userId));

      if (actor.role === "teacher") {
        const ownStaffId = await resolveStaffIdForUser(actor.tenantId, actor.userId);
        if (!ownStaffId) throw new ApiError(403, "forbidden", "Staff profile not linked");
        staffId = ownStaffId;
        await assertTeacherAssignedToSection(actor.tenantId, ownStaffId, parsed.academic_session_id, parsed.section_id, parsed.subject_id);
      }

      if (!staffId) {
        throw new ApiError(422, "invalid_request", "assigned_by_staff_id is required");
      }

      const { data, error } = await db
        .from("homework_assignments")
        .insert({
          tenant_id: actor.tenantId,
          academic_session_id: parsed.academic_session_id,
          section_id: parsed.section_id,
          subject_id: parsed.subject_id,
          assigned_by_staff_id: staffId,
          title: parsed.title,
          title_hi: parsed.title_hi ?? null,
          instructions: parsed.instructions,
          instructions_hi: parsed.instructions_hi ?? null,
          attachments_json: parsed.attachments_json,
          assigned_on: parsed.assigned_on ?? istToday(),
          due_at: parsed.due_at,
          max_marks: parsed.max_marks ?? null,
          allow_late_submission: parsed.allow_late_submission,
          status: parsed.status,
        })
        .select("*")
        .single();

      if (error || !data) {
        if (error?.code === "23503") throw new ApiError(422, "invalid_reference");
        throw new ApiError(500, "server_error");
      }

      await writeAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "homework.assignment.created",
        resourceType: "homework_assignments",
        resourceId: data.id as string,
        metadata: { section_id: parsed.section_id, subject_id: parsed.subject_id },
      });

      return data;
    },

    async update(actor: HomeworkActor, id: string, input: unknown) {
      if (!STAFF_CREATOR_ROLES.has(actor.role)) throw new ApiError(403, "forbidden");
      const parsed = patchHomeworkSchema.parse(input);

      const { data: existing, error: fetchErr } = await db
        .from("homework_assignments")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("id", id)
        .maybeSingle();

      if (fetchErr) throw new ApiError(500, "server_error");
      if (!existing) throw new ApiError(404, "not_found");

      if (actor.role === "teacher") {
        const ownStaffId = await resolveStaffIdForUser(actor.tenantId, actor.userId);
        if (!ownStaffId) throw new ApiError(403, "forbidden");
        await assertTeacherAssignedToSection(
          actor.tenantId,
          ownStaffId,
          existing.academic_session_id as string,
          existing.section_id as string,
          (existing as { subject_id?: string | null }).subject_id ?? null,
        );
      }

      const { data, error } = await db
        .from("homework_assignments")
        .update({ ...parsed, updated_at: new Date().toISOString() })
        .eq("tenant_id", actor.tenantId)
        .eq("id", id)
        .select("*")
        .single();

      if (error || !data) throw new ApiError(500, "server_error");

      await writeAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "homework.assignment.updated",
        resourceType: "homework_assignments",
        resourceId: id,
      });

      return data;
    },

    async remove(actor: HomeworkActor, id: string) {
      if (!STAFF_CREATOR_ROLES.has(actor.role)) throw new ApiError(403, "forbidden");

      const { data: existing, error: fetchErr } = await db
        .from("homework_assignments")
        .select("id, academic_session_id, section_id, subject_id")
        .eq("tenant_id", actor.tenantId)
        .eq("id", id)
        .maybeSingle();

      if (fetchErr) throw new ApiError(500, "server_error");
      if (!existing) throw new ApiError(404, "not_found");

      if (actor.role === "teacher") {
        const ownStaffId = await resolveStaffIdForUser(actor.tenantId, actor.userId);
        if (!ownStaffId) throw new ApiError(403, "forbidden");
        await assertTeacherAssignedToSection(
          actor.tenantId,
          ownStaffId,
          existing.academic_session_id as string,
          existing.section_id as string,
          (existing as { subject_id?: string | null }).subject_id ?? null,
        );
      }

      const { error } = await db
        .from("homework_assignments")
        .delete()
        .eq("tenant_id", actor.tenantId)
        .eq("id", id);

      if (error) throw new ApiError(500, "server_error");

      await writeAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "homework.assignment.deleted",
        resourceType: "homework_assignments",
        resourceId: id,
      });

      return { deleted: true, id };
    },

    async listSubmissions(actor: HomeworkActor, assignmentId: string) {
      if (!STAFF_CREATOR_ROLES.has(actor.role)) throw new ApiError(403, "forbidden");

      const { data: assignment, error: aErr } = await db
        .from("homework_assignments")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("id", assignmentId)
        .maybeSingle();

      if (aErr) throw new ApiError(500, "server_error");
      if (!assignment) throw new ApiError(404, "not_found");

      if (actor.role === "teacher") {
        const ownStaffId = await resolveStaffIdForUser(actor.tenantId, actor.userId);
        if (!ownStaffId) throw new ApiError(403, "forbidden");
        await assertTeacherAssignedToSection(
          actor.tenantId,
          ownStaffId,
          assignment.academic_session_id as string,
          assignment.section_id as string,
          (assignment as { subject_id?: string | null }).subject_id ?? null,
        );
      }

      const [subsRes, enrolledRes] = await Promise.all([
        db
          .from("homework_submissions")
          .select("*")
          .eq("tenant_id", actor.tenantId)
          .eq("assignment_id", assignmentId)
          .order("submitted_at", { ascending: false }),
        db
          .from("student_enrollments")
          .select("student_id", { count: "exact" })
          .eq("tenant_id", actor.tenantId)
          .eq("academic_session_id", assignment.academic_session_id)
          .eq("section_id", assignment.section_id)
          .eq("enrollment_status", "enrolled"),
      ]);

      if (subsRes.error || enrolledRes.error) throw new ApiError(500, "server_error");

      // A section has no campus of its own, so a campus-limited principal or admin sees only the students of their campuses, in the list and in the counts.
      const items = await rowsInCampus(db, actor, (subsRes.data ?? []) as Array<HomeworkSubmissionSummaryInput & { student_id?: string }>, "student_id");
      let enrolled = enrolledRes.count ?? 0;
      if (actor.role !== "teacher") {
        const roster = (enrolledRes.data ?? []) as Array<{ student_id: string }>;
        if (roster.length > 0) enrolled = (await rowsInCampus(db, actor, roster, "student_id")).length;
      }
      const summary = computeCompletionSummary(enrolled, items);

      return { assignment, summary, items };
    },

    async submit(actor: HomeworkActor, assignmentId: string, input: unknown) {
      const parsed = submitHomeworkSchema.parse(input);

      const { data: assignment, error: aErr } = await db
        .from("homework_assignments")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("id", assignmentId)
        .maybeSingle();

      if (aErr) throw new ApiError(500, "server_error");
      if (!assignment) throw new ApiError(404, "not_found");
      if (assignment.status !== "published") {
        throw new ApiError(409, "conflict", "Assignment is not open for submissions");
      }

      let studentId = parsed.student_id;
      if (actor.role === "student") {
        const { data: ownStudent } = await db
          .from("students")
          .select("id")
          .eq("tenant_id", actor.tenantId)
          .eq("user_id", actor.userId)
          .maybeSingle();
        if (!ownStudent) throw new ApiError(403, "forbidden", "Student profile not linked");
        if (studentId && studentId !== ownStudent.id) throw new ApiError(403, "forbidden");
        studentId = ownStudent.id as string;
      } else if (!ADMIN_ROLES.has(actor.role)) {
        throw new ApiError(403, "forbidden");
      }

      if (!studentId) throw new ApiError(422, "invalid_request", "student_id is required");
      if (!(await scope.isEnrolled(actor.tenantId, studentId, assignment.academic_session_id as string, assignment.section_id as string))) {
        throw new ApiError(403, "forbidden", "Student is not enrolled in this section");
      }

      const now = new Date();
      const timing = evaluateSubmissionTiming({
        dueAt: assignment.due_at as string,
        submittedAt: now,
        allowLateSubmission: Boolean(assignment.allow_late_submission),
      });
      if (!timing.allowed) {
        throw new ApiError(422, "late_submission_rejected", timing.reason);
      }

      const { data: existing } = await db
        .from("homework_submissions")
        .select("id")
        .eq("tenant_id", actor.tenantId)
        .eq("assignment_id", assignmentId)
        .eq("student_id", studentId)
        .maybeSingle();

      const nowIso = now.toISOString();

      if (existing) {
        const { data, error } = await db
          .from("homework_submissions")
          .update({
            submission_text: parsed.submission_text ?? null,
            attachments_json: parsed.attachments_json,
            submitted_at: nowIso,
            is_late: timing.is_late,
            status: "resubmitted",
            updated_at: nowIso,
          })
          .eq("tenant_id", actor.tenantId)
          .eq("id", existing.id)
          .select("*")
          .single();

        if (error || !data) throw new ApiError(500, "server_error");
        return data;
      }

      const { data, error } = await db
        .from("homework_submissions")
        .insert({
          tenant_id: actor.tenantId,
          assignment_id: assignmentId,
          student_id: studentId,
          submission_text: parsed.submission_text ?? null,
          attachments_json: parsed.attachments_json,
          submitted_at: nowIso,
          is_late: timing.is_late,
          status: "submitted",
        })
        .select("*")
        .single();

      if (error || !data) {
        if (error?.code === "23503") throw new ApiError(422, "invalid_reference");
        throw new ApiError(500, "server_error");
      }

      await writeAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "homework.submission.created",
        resourceType: "homework_submissions",
        resourceId: data.id as string,
        metadata: { assignment_id: assignmentId, is_late: timing.is_late },
      });

      return data;
    },

    async grade(actor: HomeworkActor, assignmentId: string, submissionId: string, input: unknown) {
      if (!STAFF_CREATOR_ROLES.has(actor.role)) throw new ApiError(403, "forbidden");
      const parsed = gradeSubmissionSchema.parse(input);

      const { data: assignment, error: aErr } = await db
        .from("homework_assignments")
        .select("id, academic_session_id, section_id, subject_id, max_marks")
        .eq("tenant_id", actor.tenantId)
        .eq("id", assignmentId)
        .maybeSingle();

      if (aErr) throw new ApiError(500, "server_error");
      if (!assignment) throw new ApiError(404, "not_found");

      const graderStaffId: string | null = await resolveStaffIdForUser(actor.tenantId, actor.userId);
      if (actor.role === "teacher") {
        if (!graderStaffId) throw new ApiError(403, "forbidden");
        await assertTeacherAssignedToSection(
          actor.tenantId,
          graderStaffId,
          assignment.academic_session_id as string,
          assignment.section_id as string,
          (assignment as { subject_id?: string | null }).subject_id ?? null,
        );
      }

      const maxMarks = assignment.max_marks !== null && assignment.max_marks !== undefined ? Number(assignment.max_marks) : null;
      const marksCheck = validateMarksAwarded(parsed.marks_awarded, maxMarks);
      if (!marksCheck.valid) {
        throw new ApiError(422, "invalid_marks", marksCheck.reason);
      }

      if (actor.role !== "teacher") {
        const { data: sub } = await db.from("homework_submissions").select("student_id").eq("tenant_id", actor.tenantId).eq("assignment_id", assignmentId).eq("id", submissionId).maybeSingle();
        if (!sub) throw new ApiError(404, "not_found");
        await assertCampusScope(db as never, actor, "student", (sub as { student_id: string }).student_id);
      }

      const nowIso = new Date().toISOString();
      const { data, error } = await db
        .from("homework_submissions")
        .update({
          status: parsed.status,
          marks_awarded: parsed.marks_awarded ?? null,
          teacher_feedback: parsed.teacher_feedback ?? null,
          graded_by_staff_id: graderStaffId,
          graded_at: nowIso,
          updated_at: nowIso,
        })
        .eq("tenant_id", actor.tenantId)
        .eq("assignment_id", assignmentId)
        .eq("id", submissionId)
        .select("*")
        .maybeSingle();

      if (error) throw new ApiError(500, "server_error");
      if (!data) throw new ApiError(404, "not_found");

      await writeAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "homework.submission.graded",
        resourceType: "homework_submissions",
        resourceId: submissionId,
        metadata: {
          assignment_id: assignmentId,
          status: parsed.status,
          marks_awarded: parsed.marks_awarded ?? null,
        },
      });

      return data;
    },
  };
}
