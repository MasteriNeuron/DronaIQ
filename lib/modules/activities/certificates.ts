import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ApiError } from "@/lib/api/errors";
import { createCertificatesService } from "@/lib/modules/certificates/service";
import type { CampusOpsActor } from "@/lib/modules/campus-ops/shared";

type JsonRecord = Record<string, unknown>;

async function rpc<T>(db: SupabaseClient, name: string, args: JsonRecord): Promise<T> {
  const { data, error } = await db.rpc(name, args);
  if (error) {
    if (error.code === "P0503") throw new ApiError(503, "module_adapter_unavailable");
    if (error.code === "P0404") throw new ApiError(404, "not_found");
    if (error.code === "P0409" || error.code === "23505") throw new ApiError(409, "conflict");
    if (error.code === "42501") throw new ApiError(403, "forbidden");
    throw new ApiError(500, "server_error");
  }
  return data as T;
}

export function createEventCertificateAdapterV1(db: SupabaseClient) {
  return {
    async request(actor: CampusOpsActor, eventId: string, participationId: string) {
      const reservation = await rpc<{ issuance: JsonRecord; replayed: boolean }>(
        db,
        "activities_event_certificate_reserve_v1",
        {
          p_tenant_id: actor.tenantId,
          p_actor_id: actor.userId,
          p_event_id: eventId,
          p_participation_id: participationId,
        },
      );
      const issuance = reservation.issuance;
      if (reservation.replayed && typeof issuance.certificate_id === "string") {
        const { data, error } = await db.from("issued_certificates")
          .select("*").eq("tenant_id", actor.tenantId).eq("id", issuance.certificate_id).maybeSingle();
        if (error) throw new ApiError(500, "server_error");
        if (!data) throw new ApiError(503, "certificate_adapter_inconsistent");
        return { issuance, certificate: data, replayed: true };
      }
      if (reservation.replayed) throw new ApiError(409, "certificate_request_in_progress");

      const [eventResult, participationResult] = await Promise.all([
        db.from("school_events").select("academic_session_id").eq("tenant_id", actor.tenantId).eq("id", eventId).maybeSingle(),
        db.from("event_participations").select("student_id").eq("tenant_id", actor.tenantId).eq("event_id", eventId).eq("id", participationId).maybeSingle(),
      ]);
      if (eventResult.error || participationResult.error) throw new ApiError(500, "server_error");
      if (!eventResult.data || !participationResult.data?.student_id) throw new ApiError(404, "not_found");

      const [sessionResult, studentResult] = await Promise.all([
        db.from("academic_sessions").select("name").eq("tenant_id", actor.tenantId)
          .eq("id", eventResult.data.academic_session_id).maybeSingle(),
        db.from("students").select("full_name, admission_no, class_label").eq("tenant_id", actor.tenantId)
          .eq("id", participationResult.data.student_id).maybeSingle(),
      ]);
      if (sessionResult.error || studentResult.error) throw new ApiError(500, "server_error");
      if (!sessionResult.data || !studentResult.data) throw new ApiError(422, "invalid_reference");

      let certificate: JsonRecord;
      try {
        certificate = await createCertificatesService(db).create(actor, {
          certificate_type: "achievement",
          academic_year_label: sessionResult.data.name,
          student_ref_id: participationResult.data.student_id,
          recipient_snapshot_json: {
            full_name: studentResult.data.full_name,
            admission_no: studentResult.data.admission_no,
            class_label: studentResult.data.class_label,
            academic_year: sessionResult.data.name,
          },
          clearances_json: {},
          status: "pending_approval",
        }) as JsonRecord;
      } catch (error) {
        await rpc(db, "activities_event_certificate_finish_v1", {
          p_tenant_id: actor.tenantId,
          p_actor_id: actor.userId,
          p_issuance_id: issuance.id,
          p_certificate_id: null,
          p_failed: true,
        });
        throw error;
      }

      const linkedIssuance = await rpc<JsonRecord>(db, "activities_event_certificate_finish_v1", {
        p_tenant_id: actor.tenantId,
        p_actor_id: actor.userId,
        p_issuance_id: issuance.id,
        p_certificate_id: certificate.id,
        p_failed: false,
      });
      return { issuance: linkedIssuance, certificate, replayed: false };
    },
  };
}
