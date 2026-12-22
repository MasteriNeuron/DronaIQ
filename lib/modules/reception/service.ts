import { ApiError } from "@/lib/api/errors";
import { call, RpcError, type Rpc } from "@/lib/db/rpc";
import {
  analyticsQuery, auditQuery, campusQuery, cancelSchema, checkInSchema, decideSchema, docLinkSchema, emergencyMarkSchema, handoverSchema, hostQuery, idParam, liftSchema, pickupCandidatesQuery,
  pickupDecideSchema, pickupListQuery, pickupRequestSchema, rescheduleSchema, restrictionSchema, restrictionStatusQuery, studentQuery, verifyPassSchema, visitCreateSchema, visitListQuery,
} from "./schemas";

type Any = Record<string, unknown>;
export interface ReceptionCtx { tenantId: string; userId: string; role: string }

/** A database refusal becomes a safe API error. The 403 never says which rule refused (role, campus, guardian link or custody). */
export function mapReceptionError(e: unknown): never {
  if (e instanceof ApiError) throw e;
  if (e instanceof RpcError) {
    switch (e.code) {
      case "42501": throw new ApiError(403, "forbidden", "You do not have access to this record");
      case "P0404": throw new ApiError(404, "not_found", "That record was not found");
      case "P0409": throw new ApiError(409, "conflict", e.message.replace(/^.*?: /, ""));
      case "22023": throw new ApiError(422, "invalid_value", e.message.replace(/^.*?: /, ""));
      default: throw new ApiError(500, "server_error");
    }
  }
  throw e;
}

const NOT_PERMITTED = () => new ApiError(409, "visitor_not_permitted", "This visitor cannot be admitted. Ask the principal.");

/** Reception, gate and host workflows. The person comes from the session; every campus, child, guardian and host is checked by the database. */
export function createReceptionService(db: Rpc) {
  const run = async <T = Any>(fn: string, args: Record<string, unknown>): Promise<T> => { try { return await call<T>(db, fn, args); } catch (e) { return mapReceptionError(e); } };
  const base = (c: ReceptionCtx) => ({ p_tenant_id: c.tenantId, p_actor_id: c.userId });
  const id = (raw: unknown) => idParam.parse(raw);
  const clean = (o: Record<string, unknown>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined));
  return {
    dashboard: (c: ReceptionCtx, q: Record<string, string | undefined>) => run("reception_dashboard_v1", { ...base(c), p_campus_id: campusQuery.parse(q).campus_id ?? null }),
    hosts: (c: ReceptionCtx, q: Record<string, string | undefined>) => { const v = hostQuery.parse(q); return run("reception_hosts_v1", { ...base(c), p_q: v.q ?? null, p_campus_id: v.campus_id ?? null }).then((items) => ({ items })); },
    students: (c: ReceptionCtx, q: Record<string, string | undefined>) => run("reception_student_search_v1", { ...base(c), p_q: studentQuery.parse(q).q }).then((items) => ({ items })),
    visits: {
      list: (c: ReceptionCtx, q: Record<string, string | undefined>) => run("reception_visit_list_v1", { ...base(c), p_filters: clean(visitListQuery.parse(q)) }),
      get: (c: ReceptionCtx, visitId: string) => run("reception_visit_get_v1", { ...base(c), p_id: id(visitId) }),
      async create(c: ReceptionCtx, body: unknown) {
        const b = visitCreateSchema.parse(body);
        const r = await run<{ blocked: boolean; visit?: Any }>("reception_visit_create_v1", { ...base(c), p: clean(b) });
        if (r.blocked) throw NOT_PERMITTED();
        return r.visit as Any;
      },
      async checkIn(c: ReceptionCtx, visitId: string, body: unknown) {
        const r = await run<{ blocked: boolean; needs_approval?: boolean; visit?: Any }>("reception_visit_checkin_v1", { ...base(c), p_id: id(visitId), p: clean(checkInSchema.parse(body ?? {})) });
        if (r.blocked) throw NOT_PERMITTED();
        return { needs_approval: Boolean(r.needs_approval), visit: r.visit as Any };
      },
      decide: (c: ReceptionCtx, visitId: string, body: unknown) => { const b = decideSchema.parse(body); return run<{ visit: Any }>("reception_visit_decide_v1", { ...base(c), p_id: id(visitId), p_decision: b.decision, p_note: b.note ?? null, p_badge_no: b.badge_no ?? null }); },
      checkOut: (c: ReceptionCtx, visitId: string) => run<{ visit: Any }>("reception_visit_checkout_v1", { ...base(c), p_id: id(visitId) }),
      cancel: (c: ReceptionCtx, visitId: string, body: unknown) => run<{ visit: Any }>("reception_visit_cancel_v1", { ...base(c), p_id: id(visitId), p_reason: cancelSchema.parse(body).reason }),
      reschedule: (c: ReceptionCtx, visitId: string, body: unknown) => { const b = rescheduleSchema.parse(body); return run<{ visit: Any }>("reception_visit_reschedule_v1", { ...base(c), p_id: id(visitId), p_start: b.expected_start, p_end: b.expected_end ?? null }); },
      pass: (c: ReceptionCtx, visitId: string) => run("reception_pass_v1", { ...base(c), p_id: id(visitId) }),
      verifyPass: (c: ReceptionCtx, body: unknown) => run("reception_pass_verify_v1", { ...base(c), p_code: verifyPassSchema.parse(body).code }),
      mine: (c: ReceptionCtx) => run("reception_my_visitors_v1", base(c)),
      linkDocument: (c: ReceptionCtx, visitId: string, body: unknown) => { const b = docLinkSchema.parse(body); return run("reception_doc_link_v1", { ...base(c), p_visit_id: id(visitId), p_document_id: b.document_id, p_doc_kind: b.doc_kind, p_label: b.label }); },
      removeDocument: (c: ReceptionCtx, docId: string) => run("reception_doc_remove_v1", { ...base(c), p_id: id(docId) }),
    },
    restrictions: {
      list: (c: ReceptionCtx, q: Record<string, string | undefined>) => run("reception_block_list_v1", { ...base(c), p_status: restrictionStatusQuery.parse(q).status ?? "active" }).then((items) => ({ items })),
      create: (c: ReceptionCtx, body: unknown) => run("reception_block_save_v1", { ...base(c), p: clean(restrictionSchema.parse(body)) }),
      lift: (c: ReceptionCtx, rid: string, body: unknown) => run("reception_block_lift_v1", { ...base(c), p_id: id(rid), p_note: liftSchema.parse(body ?? {}).note ?? null }),
    },
    pickups: {
      list: (c: ReceptionCtx, q: Record<string, string | undefined>) => run("reception_pickup_list_v1", { ...base(c), p_filters: clean(pickupListQuery.parse(q)) }),
      candidates: (c: ReceptionCtx, q: Record<string, string | undefined>) => run("reception_pickup_candidates_v1", { ...base(c), p_student_id: pickupCandidatesQuery.parse(q).student_id }),
      async request(c: ReceptionCtx, body: unknown) {
        const r = await run<{ authorized: boolean; otp_sent?: boolean; pass?: Any }>("reception_pickup_request_v1", { ...base(c), p: clean(pickupRequestSchema.parse(body)) });
        if (!r.authorized) throw new ApiError(403, "pickup_not_authorized", "This person is not authorised to collect this student");
        return { otp_sent: Boolean(r.otp_sent), pass: r.pass as Any };
      },
      async decide(c: ReceptionCtx, passId: string, body: unknown) {
        const b = pickupDecideSchema.parse(body);
        const r = await run<{ approved: boolean; pass: Any }>("reception_pickup_decide_v1", { ...base(c), p_id: id(passId), p_decision: b.decision });
        if (b.decision === "approve" && !r.approved) throw new ApiError(403, "pickup_not_authorized", "This person is no longer authorised to collect this student");
        return r;
      },
      cancel: (c: ReceptionCtx, passId: string) => run("reception_pickup_cancel_v1", { ...base(c), p_id: id(passId) }),
      async handover(c: ReceptionCtx, passId: string, body: unknown) {
        const b = handoverSchema.parse(body ?? {});
        const r = await run<{ released: boolean; reason?: string; pass?: Any }>("reception_pickup_handover_v1", { ...base(c), p_id: id(passId), p_otp: b.otp ?? null, p_id_checked: b.id_checked ?? false });
        if (r.released) return r;
        if (r.reason === "authorization_changed") throw new ApiError(403, "pickup_not_authorized", "This person is no longer authorised to collect this student");
        if (r.reason === "otp_expired") throw new ApiError(422, "otp_expired", "The pickup code has expired or too many wrong codes were entered. Start a new pickup.");
        throw new ApiError(422, "invalid_otp", "The pickup code does not match");
      },
    },
    emergency: {
      report: (c: ReceptionCtx, q: Record<string, string | undefined>) => run("reception_emergency_v1", { ...base(c), p_campus_id: campusQuery.parse(q).campus_id ?? null }),
      mark: (c: ReceptionCtx, visitId: string, body: unknown) => run("reception_emergency_mark_v1", { ...base(c), p_id: id(visitId), p_state: emergencyMarkSchema.parse(body).state }),
    },
    analytics: (c: ReceptionCtx, q: Record<string, string | undefined>) => { const v = analyticsQuery.parse(q); return run("reception_analytics_v1", { ...base(c), p_from: v.from ?? null, p_to: v.to ?? null, p_campus_id: v.campus_id ?? null }); },
    audit: (c: ReceptionCtx, q: Record<string, string | undefined>) => run("reception_audit_list_v1", { ...base(c), p_filters: clean(auditQuery.parse(q)) }),
  };
}
