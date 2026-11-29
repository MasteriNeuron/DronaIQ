import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/errors";
import { writeCampusAuditLog, type CampusOpsActor } from "@/lib/modules/campus-ops/shared";
import {
  calculateBmi,
  evaluateInfirmaryTriage,
  initialDisciplineStatus,
  validateDisciplineReview,
  validateScholarshipDecision,
} from "./engine";
import {
  createDisciplineSchema,
  createInfirmaryVisitSchema,
  createScholarshipSchema,
  decideScholarshipSchema,
  reviewDisciplineSchema,
  upsertHealthProfileSchema,
} from "./schemas";

const OFFICE_ROLES = new Set(["super_admin", "principal", "admin_staff"]);
const SCHOLARSHIP_OFFICE_ROLES = new Set(["super_admin", "principal", "admin_staff", "accountant"]);

export function createWelfareService(db: SupabaseClient) {
  async function getLinkedWardIds(tenantId: string, userId: string): Promise<string[]> {
    const { data: guardian } = await db
      .from("guardians")
      .select("id")
      .eq("tenant_id", tenantId)
      .eq("user_id", userId)
      .maybeSingle();

    if (!guardian) return [];

    const { data: links } = await db
      .from("student_guardians")
      .select("student_id")
      .eq("tenant_id", tenantId)
      .eq("guardian_id", guardian.id as string);

    return (links ?? []).map((l) => l.student_id as string);
  }

  return {
    // -----------------------------------------------------------------------
    // Student Health Profiles (Restricted minor medical data)
    // -----------------------------------------------------------------------
    async getHealthProfile(actor: CampusOpsActor, studentId: string) {
      if (OFFICE_ROLES.has(actor.role)) {
        // allowed
      } else if (actor.role === "parent") {
        const wards = await getLinkedWardIds(actor.tenantId, actor.userId);
        if (!wards.includes(studentId)) {
          throw new ApiError(403, "forbidden", "Parents may only access linked child health records");
        }
      } else {
        throw new ApiError(403, "forbidden", "Detailed student health profiles are restricted");
      }

      const { data, error } = await db
        .from("student_health_profiles")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("student_id", studentId)
        .maybeSingle();

      if (error) throw new ApiError(500, "server_error");
      if (!data) throw new ApiError(404, "not_found");

      return {
        profile: data,
        bmi: calculateBmi(
          data.height_cm != null ? Number(data.height_cm) : null,
          data.weight_kg != null ? Number(data.weight_kg) : null,
        ),
      };
    },

    async upsertHealthProfile(actor: CampusOpsActor, studentId: string, input: unknown, ipHash?: string) {
      const parsed = upsertHealthProfileSchema.parse(input);
      const nowIso = new Date().toISOString();

      const { data, error } = await db
        .from("student_health_profiles")
        .upsert(
          {
            tenant_id: actor.tenantId,
            student_id: studentId,
            blood_group: parsed.blood_group,
            allergies_text: parsed.allergies_text ?? null,
            chronic_conditions_text: parsed.chronic_conditions_text ?? null,
            emergency_contact_name: parsed.emergency_contact_name ?? null,
            emergency_contact_phone: parsed.emergency_contact_phone ?? null,
            doctor_name: parsed.doctor_name ?? null,
            doctor_phone: parsed.doctor_phone ?? null,
            last_checkup_on: parsed.last_checkup_on ?? null,
            height_cm: parsed.height_cm ?? null,
            weight_kg: parsed.weight_kg ?? null,
            updated_by: actor.userId,
            updated_at: nowIso,
          },
          { onConflict: "tenant_id,student_id", ignoreDuplicates: false },
        )
        .select("*")
        .single();

      if (error) {
        if (error.code === "23503") throw new ApiError(422, "invalid_reference", "Invalid student_id");
        throw new ApiError(500, "server_error");
      }

      await writeCampusAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "welfare.health_profile.upserted",
        resourceType: "student_health_profiles",
        resourceId: data.id as string,
        ipHash,
        metadata: { student_id: studentId },
      });

      return {
        profile: data,
        bmi: calculateBmi(
          data.height_cm != null ? Number(data.height_cm) : null,
          data.weight_kg != null ? Number(data.weight_kg) : null,
        ),
      };
    },

    // -----------------------------------------------------------------------
    // Infirmary Visits
    // -----------------------------------------------------------------------
    async listInfirmaryVisits(actor: CampusOpsActor, filters: { student_id?: string } = {}) {
      let query = db
        .from("infirmary_visits")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .order("visited_at", { ascending: false })
        .limit(200);

      if (OFFICE_ROLES.has(actor.role)) {
        if (filters.student_id) query = query.eq("student_id", filters.student_id);
      } else if (actor.role === "parent") {
        const wards = await getLinkedWardIds(actor.tenantId, actor.userId);
        if (wards.length === 0) return [];
        const scoped = filters.student_id ? wards.filter((id) => id === filters.student_id) : wards;
        if (scoped.length === 0) return [];
        query = query.in("student_id", scoped);
      } else {
        throw new ApiError(403, "forbidden", "Infirmary logs are restricted");
      }

      const { data, error } = await query;
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },

    async createInfirmaryVisit(actor: CampusOpsActor, input: unknown, ipHash?: string) {
      const parsed = createInfirmaryVisitSchema.parse(input);
      const triage = evaluateInfirmaryTriage({
        temperatureC: parsed.temperature_c ?? null,
        outcome: parsed.outcome,
      });

      const nowIso = new Date().toISOString();
      const { data, error } = await db
        .from("infirmary_visits")
        .insert({
          tenant_id: actor.tenantId,
          academic_session_id: parsed.academic_session_id,
          student_id: parsed.student_id,
          visited_at: parsed.visited_at ?? nowIso,
          chief_complaint: parsed.chief_complaint,
          temperature_c: parsed.temperature_c ?? null,
          treatment_given: parsed.treatment_given ?? null,
          medication_administered: parsed.medication_administered ?? null,
          outcome: parsed.outcome,
          parent_notified: parsed.parent_notified,
          parent_notified_at: parsed.parent_notified ? nowIso : null,
          recorded_by: actor.userId,
        })
        .select("*")
        .single();

      if (error) {
        if (error.code === "23503") throw new ApiError(422, "invalid_reference");
        throw new ApiError(500, "server_error");
      }

      await writeCampusAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "welfare.infirmary_visit.logged",
        resourceType: "infirmary_visits",
        resourceId: data.id as string,
        ipHash,
        metadata: {
          student_id: parsed.student_id,
          outcome: parsed.outcome,
          needs_immediate_parent_alert: triage.needs_immediate_parent_alert,
        },
      });

      return { visit: data, triage };
    },

    // -----------------------------------------------------------------------
    // Discipline Records
    // -----------------------------------------------------------------------
    async listDisciplineRecords(
      actor: CampusOpsActor,
      filters: { student_id?: string; status?: string } = {},
    ) {
      let query = db
        .from("student_discipline_records")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .order("incident_date", { ascending: false })
        .limit(200);

      if (OFFICE_ROLES.has(actor.role)) {
        if (filters.student_id) query = query.eq("student_id", filters.student_id);
      } else if (actor.role === "teacher") {
        query = query.eq("reported_by", actor.userId);
        if (filters.student_id) query = query.eq("student_id", filters.student_id);
      } else if (actor.role === "parent") {
        const wards = await getLinkedWardIds(actor.tenantId, actor.userId);
        if (wards.length === 0) return [];
        const scoped = filters.student_id ? wards.filter((id) => id === filters.student_id) : wards;
        if (scoped.length === 0) return [];
        query = query.eq("is_shared_with_parent", true).in("student_id", scoped);
      } else {
        throw new ApiError(403, "forbidden");
      }

      if (filters.status) query = query.eq("status", filters.status);

      const { data, error } = await query;
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },

    async createDisciplineRecord(actor: CampusOpsActor, input: unknown, ipHash?: string) {
      const parsed = createDisciplineSchema.parse(input);
      const initialStatus = initialDisciplineStatus(parsed.severity);

      const { data, error } = await db
        .from("student_discipline_records")
        .insert({
          tenant_id: actor.tenantId,
          academic_session_id: parsed.academic_session_id,
          student_id: parsed.student_id,
          incident_date: parsed.incident_date,
          category: parsed.category,
          severity: parsed.severity,
          description: parsed.description,
          action_taken: parsed.action_taken ?? null,
          status: initialStatus,
          is_shared_with_parent: parsed.is_shared_with_parent,
          reported_by: actor.userId,
        })
        .select("*")
        .single();

      if (error) {
        if (error.code === "23503") throw new ApiError(422, "invalid_reference");
        throw new ApiError(500, "server_error");
      }

      await writeCampusAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "welfare.discipline.logged",
        resourceType: "student_discipline_records",
        resourceId: data.id as string,
        ipHash,
        metadata: { student_id: parsed.student_id, severity: parsed.severity, status: initialStatus },
      });

      return data;
    },

    async reviewDisciplineRecord(actor: CampusOpsActor, recordId: string, input: unknown, ipHash?: string) {
      const parsed = reviewDisciplineSchema.parse(input);

      const { data: current, error: fetchErr } = await db
        .from("student_discipline_records")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("id", recordId)
        .maybeSingle();

      if (fetchErr) throw new ApiError(500, "server_error");
      if (!current) throw new ApiError(404, "not_found");

      const guard = validateDisciplineReview({
        currentStatus: current.status as string,
        nextStatus: parsed.status,
        severity: current.severity as string,
        actorRole: actor.role,
      });

      if (!guard.ok) {
        throw new ApiError(
          guard.statusCode,
          guard.statusCode === 403 ? "forbidden" : "invalid_transition",
          guard.reason,
        );
      }

      const nowIso = new Date().toISOString();
      const { data, error } = await db
        .from("student_discipline_records")
        .update({
          status: parsed.status,
          action_taken: parsed.action_taken !== undefined ? parsed.action_taken : current.action_taken,
          is_shared_with_parent:
            parsed.is_shared_with_parent !== undefined
              ? parsed.is_shared_with_parent
              : current.is_shared_with_parent,
          reviewed_by: actor.userId,
          reviewed_at: nowIso,
          updated_at: nowIso,
        })
        .eq("tenant_id", actor.tenantId)
        .eq("id", recordId)
        .select("*")
        .single();

      if (error) throw new ApiError(500, "server_error");

      await writeCampusAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "welfare.discipline.reviewed",
        resourceType: "student_discipline_records",
        resourceId: recordId,
        ipHash,
        metadata: { status: parsed.status },
      });

      return data;
    },

    // -----------------------------------------------------------------------
    // Scholarships
    // -----------------------------------------------------------------------
    async listScholarships(
      actor: CampusOpsActor,
      filters: { academic_session_id?: string; status?: string; student_id?: string } = {},
    ) {
      let query = db
        .from("student_scholarships")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .order("created_at", { ascending: false })
        .limit(200);

      if (SCHOLARSHIP_OFFICE_ROLES.has(actor.role)) {
        if (filters.student_id) query = query.eq("student_id", filters.student_id);
      } else if (actor.role === "parent") {
        const wards = await getLinkedWardIds(actor.tenantId, actor.userId);
        if (wards.length === 0) return [];
        const scoped = filters.student_id ? wards.filter((id) => id === filters.student_id) : wards;
        if (scoped.length === 0) return [];
        query = query.in("student_id", scoped);
      } else {
        throw new ApiError(403, "forbidden");
      }

      if (filters.academic_session_id) query = query.eq("academic_session_id", filters.academic_session_id);
      if (filters.status) query = query.eq("status", filters.status);

      const { data, error } = await query;
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },

    async createScholarship(actor: CampusOpsActor, input: unknown, ipHash?: string) {
      const parsed = createScholarshipSchema.parse(input);

      const { data, error } = await db
        .from("student_scholarships")
        .insert({
          tenant_id: actor.tenantId,
          academic_session_id: parsed.academic_session_id,
          student_id: parsed.student_id,
          scheme_name: parsed.scheme_name,
          scholarship_type: parsed.scholarship_type,
          amount_paise: parsed.amount_paise,
          supporting_doc_storage_key: parsed.supporting_doc_storage_key ?? null,
          status: "applied",
          requested_by: actor.userId,
        })
        .select("*")
        .single();

      if (error) {
        if (error.code === "23503") throw new ApiError(422, "invalid_reference");
        throw new ApiError(500, "server_error");
      }

      await writeCampusAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "welfare.scholarship.applied",
        resourceType: "student_scholarships",
        resourceId: data.id as string,
        ipHash,
        metadata: { student_id: parsed.student_id, amount_paise: parsed.amount_paise },
      });

      return data;
    },

    async decideScholarship(actor: CampusOpsActor, scholarshipId: string, input: unknown, ipHash?: string) {
      const parsed = decideScholarshipSchema.parse(input);

      const { data: current, error: fetchErr } = await db
        .from("student_scholarships")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("id", scholarshipId)
        .maybeSingle();

      if (fetchErr) throw new ApiError(500, "server_error");
      if (!current) throw new ApiError(404, "not_found");

      const guard = validateScholarshipDecision({
        currentStatus: current.status as string,
        decision: parsed.decision,
        actorRole: actor.role,
        decisionNote: parsed.decision_note,
      });

      if (!guard.ok) {
        throw new ApiError(
          guard.statusCode,
          guard.statusCode === 403 ? "forbidden" : guard.statusCode === 409 ? "invalid_transition" : "invalid_value",
          guard.reason,
        );
      }

      const nowIso = new Date().toISOString();
      const { data, error } = await db
        .from("student_scholarships")
        .update({
          status: guard.nextStatus,
          approved_by: actor.userId,
          decision_note: parsed.decision_note ?? current.decision_note,
          decided_at: nowIso,
          updated_at: nowIso,
        })
        .eq("tenant_id", actor.tenantId)
        .eq("id", scholarshipId)
        .select("*")
        .single();

      if (error) throw new ApiError(500, "server_error");

      await writeCampusAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: `welfare.scholarship.${guard.nextStatus}`,
        resourceType: "student_scholarships",
        resourceId: scholarshipId,
        ipHash,
      });

      return data;
    },
  };
}
