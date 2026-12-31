import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/errors";
import { writeCampusAuditLog, type CampusOpsActor } from "@/lib/modules/campus-ops/shared";
import {
  canTransitionApplicationStage,
  validateOfferApproval,
  validateResumeStorageKey,
} from "./engine";
import {
  approveOfferSchema,
  convertToStaffSchema,
  createApplicationSchema,
  createJobOpeningSchema,
  patchApplicationSchema,
  patchJobOpeningSchema,
  type ApplicationStage,
} from "./schemas";

export function createRecruitmentService(db: SupabaseClient) {
  return {
    async listOpenings(tenantId: string, filters: { status?: string } = {}) {
      let query = db
        .from("job_openings")
        .select("*")
        .eq("tenant_id", tenantId)
        .order("created_at", { ascending: false });

      if (filters.status) query = query.eq("status", filters.status);

      const { data, error } = await query;
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },

    async createOpening(actor: CampusOpsActor, input: unknown, ipHash?: string) {
      const parsed = createJobOpeningSchema.parse(input);

      const { data, error } = await db
        .from("job_openings")
        .insert({
          tenant_id: actor.tenantId,
          title: parsed.title,
          department: parsed.department ?? null,
          designation: parsed.designation ?? null,
          staff_category: parsed.staff_category,
          vacancies: parsed.vacancies,
          status: parsed.status,
          description: parsed.description ?? null,
          created_by: actor.userId,
        })
        .select("*")
        .single();

      if (error) throw new ApiError(500, "server_error");

      await writeCampusAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "hr.job_opening.created",
        resourceType: "job_openings",
        resourceId: data.id as string,
        ipHash,
      });

      return data;
    },

    async updateOpening(actor: CampusOpsActor, openingId: string, input: unknown, ipHash?: string) {
      const parsed = patchJobOpeningSchema.parse(input);

      const { data, error } = await db
        .from("job_openings")
        .update({ ...parsed, updated_at: new Date().toISOString() })
        .eq("tenant_id", actor.tenantId)
        .eq("id", openingId)
        .select("*")
        .maybeSingle();

      if (error) throw new ApiError(500, "server_error");
      if (!data) throw new ApiError(404, "not_found");

      await writeCampusAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "hr.job_opening.updated",
        resourceType: "job_openings",
        resourceId: openingId,
        ipHash,
      });

      return data;
    },

    async listApplications(
      tenantId: string,
      filters: { job_opening_id?: string; stage?: string } = {},
    ) {
      let query = db
        .from("job_applications")
        .select("*")
        .eq("tenant_id", tenantId)
        .order("created_at", { ascending: false })
        .limit(200);

      if (filters.job_opening_id) query = query.eq("job_opening_id", filters.job_opening_id);
      if (filters.stage) query = query.eq("stage", filters.stage);

      const { data, error } = await query;
      if (error) throw new ApiError(500, "server_error");
      return data ?? [];
    },

    async createApplication(actor: CampusOpsActor, input: unknown, ipHash?: string) {
      const parsed = createApplicationSchema.parse(input);
      const resumeCheck = validateResumeStorageKey(parsed.resume_storage_key);
      if (!resumeCheck.valid) {
        throw new ApiError(422, "invalid_storage_key", resumeCheck.reason);
      }

      const { data: opening, error: opErr } = await db
        .from("job_openings")
        .select("id, status")
        .eq("tenant_id", actor.tenantId)
        .eq("id", parsed.job_opening_id)
        .maybeSingle();

      if (opErr) throw new ApiError(500, "server_error");
      if (!opening) throw new ApiError(404, "not_found", "Job opening not found");
      if (opening.status === "closed") {
        throw new ApiError(409, "conflict", "Cannot apply to a closed job opening");
      }

      // The same person applying twice to one opening is almost always a double click or a re-entry: refuse it.
      if (parsed.email) {
        const { data: existing, error: dupErr } = await db
          .from("job_applications")
          .select("id")
          .eq("tenant_id", actor.tenantId)
          .eq("job_opening_id", parsed.job_opening_id)
          .eq("email", parsed.email)
          .not("stage", "in", "(rejected,withdrawn)")
          .limit(1);
        if (dupErr) throw new ApiError(500, "server_error");
        if (existing && existing.length > 0) {
          throw new ApiError(409, "conflict", "This candidate has already applied to this opening");
        }
      }

      const { data, error } = await db
        .from("job_applications")
        .insert({
          tenant_id: actor.tenantId,
          job_opening_id: parsed.job_opening_id,
          candidate_name: parsed.candidate_name,
          email: parsed.email ?? null,
          phone: parsed.phone ?? null,
          qualification: parsed.qualification ?? null,
          experience_years: parsed.experience_years ?? null,
          resume_storage_key: parsed.resume_storage_key ?? null,
          stage: "applied",
          interview_notes_json: parsed.interview_notes_json,
        })
        .select("*")
        .single();

      if (error) throw new ApiError(500, "server_error");

      await writeCampusAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "hr.job_application.created",
        resourceType: "job_applications",
        resourceId: data.id as string,
        ipHash,
      });

      return data;
    },

    async updateApplication(actor: CampusOpsActor, applicationId: string, input: unknown, ipHash?: string) {
      const parsed = patchApplicationSchema.parse(input);

      const { data: current, error: fetchErr } = await db
        .from("job_applications")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("id", applicationId)
        .maybeSingle();

      if (fetchErr) throw new ApiError(500, "server_error");
      if (!current) throw new ApiError(404, "not_found");

      if (parsed.stage) {
        const trans = canTransitionApplicationStage(
          current.stage as ApplicationStage,
          parsed.stage as ApplicationStage,
        );
        if (!trans.ok) {
          throw new ApiError(409, "invalid_transition", trans.reason);
        }
      }

      const { data, error } = await db
        .from("job_applications")
        .update({ ...parsed, updated_at: new Date().toISOString() })
        .eq("tenant_id", actor.tenantId)
        .eq("id", applicationId)
        .select("*")
        .single();

      if (error) throw new ApiError(500, "server_error");

      await writeCampusAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "hr.job_application.updated",
        resourceType: "job_applications",
        resourceId: applicationId,
        ipHash,
        metadata: { stage: parsed.stage ?? current.stage },
      });

      return data;
    },

    async approveOffer(actor: CampusOpsActor, applicationId: string, input: unknown, ipHash?: string) {
      const parsed = approveOfferSchema.parse(input ?? {});

      const { data: current, error: fetchErr } = await db
        .from("job_applications")
        .select("*")
        .eq("tenant_id", actor.tenantId)
        .eq("id", applicationId)
        .maybeSingle();

      if (fetchErr) throw new ApiError(500, "server_error");
      if (!current) throw new ApiError(404, "not_found");

      const finalCtc =
        parsed.offered_ctc_paise !== undefined
          ? parsed.offered_ctc_paise
          : (current.offered_ctc_paise as number | null);

      const guard = validateOfferApproval({
        currentStage: current.stage as string,
        actorRole: actor.role,
        offeredCtcPaise: finalCtc,
      });

      if (!guard.ok) {
        throw new ApiError(
          guard.statusCode,
          guard.statusCode === 403 ? "forbidden" : guard.statusCode === 409 ? "invalid_transition" : "invalid_value",
          guard.reason,
        );
      }

      const { data, error } = await db
        .from("job_applications")
        .update({
          stage: "offered",
          offered_ctc_paise: finalCtc,
          offer_approved_by: actor.userId,
          updated_at: new Date().toISOString(),
        })
        .eq("tenant_id", actor.tenantId)
        .eq("id", applicationId)
        .select("*")
        .single();

      if (error) throw new ApiError(500, "server_error");

      await writeCampusAuditLog(db, {
        tenantId: actor.tenantId,
        actorUserId: actor.userId,
        actorRole: actor.role,
        action: "hr.recruitment.offer_approved",
        resourceType: "job_applications",
        resourceId: applicationId,
        ipHash,
        metadata: { offered_ctc_paise: finalCtc },
      });

      return data;
    },

    async convertToStaff(actor: CampusOpsActor, applicationId: string, input: unknown) {
      const parsed = convertToStaffSchema.parse(input ?? {});

      const { data, error } = await db.rpc("convert_candidate_to_staff", {
        p_tenant_id: actor.tenantId,
        p_application_id: applicationId,
        p_employee_code: parsed.employee_code ?? null,
        p_joining_date: parsed.joining_date ?? null,
        p_actor_user_id: actor.userId,
      });

      if (error) {
        if (error.code === "P0422") throw new ApiError(410, "retired", "Direct conversion is retired. Use the Module 14 onboarding handoff to Module 13.");
        if (error.code === "P0404") throw new ApiError(404, "not_found", error.message);
        if (error.code === "P0403") throw new ApiError(403, "forbidden", error.message);
        if (error.code === "P0409") throw new ApiError(409, "invalid_transition", error.message);
        if (error.code === "23505") throw new ApiError(409, "conflict", "Employee code already exists");
        throw new ApiError(500, "server_error");
      }

      return data;
    },
  };
}
