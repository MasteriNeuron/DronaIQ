import { call, type Rpc } from "@/lib/db/rpc";
import type { Paged } from "../common";
import type { Actor } from "../academics/service";
import { applicationCreate, applicationFilters, applicationPatch, enrollInput } from "./schemas";

type Row = Record<string, unknown>;
const compact = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));

export function createAdmissionsService(db: Rpc) {
  return {
    async create(a: Actor, input: unknown) {
      const i = applicationCreate.parse(input);
      return call<Row>(db, "admissions_create_application", {
        p_tenant_id: a.tenantId, p_actor: a.userId,
        p_data: compact({
          enquiry_id: i.enquiry_id, academic_session_id: i.academic_session_id, target_class_id: i.target_class_id, application_no: i.application_no,
          applicant_json: compact(i.applicant), guardian_json: compact(i.guardian), documents_checklist_json: i.documents,
          application_fee_status: i.application_fee_status, application_fee_amount_paise: i.application_fee_amount_paise, status: i.status,
        }),
      });
    },
    async update(a: Actor, id: string, input: unknown) {
      const p = applicationPatch.parse(input);
      return call<Row>(db, "admissions_update_application", {
        p_tenant_id: a.tenantId, p_actor: a.userId, p_id: id,
        p_patch: compact({
          status: p.status, applicant_json: p.applicant && compact(p.applicant), guardian_json: p.guardian && compact(p.guardian), documents_checklist_json: p.documents,
          application_fee_status: p.application_fee_status, application_fee_amount_paise: p.application_fee_amount_paise, allotted_section_id: p.allotted_section_id,
        }),
      });
    },
    get: async (tenantId: string, id: string) => call<Row | null>(db, "admissions_get_application", { p_tenant_id: tenantId, p_id: id }),
    async list(tenantId: string, filters: unknown, page = { limit: 50, offset: 0 }) {
      return call<Paged<Row>>(db, "admissions_list_applications", { p_tenant_id: tenantId, p_filters: compact(applicationFilters.parse(filters ?? {})), p_limit: page.limit, p_offset: page.offset });
    },
    /** Atomic and idempotent: student + guardian (sibling-aware) + enrolment in one transaction; a retry returns the same student. */
    async enroll(a: Actor, applicationId: string, input: unknown) {
      const i = enrollInput.parse(input);
      return call<{ application_id: string; student_id: string; guardian_id: string | null; guardian_reused?: boolean; idempotent: boolean }>(db, "convert_application_to_student", {
        p_tenant_id: a.tenantId, p_application_id: applicationId, p_section_id: i.section_id, p_admission_no: i.admission_no, p_roll_no: i.roll_no, p_actor_user_id: a.userId,
      });
    },
  };
}
export type AdmissionsService = ReturnType<typeof createAdmissionsService>;
