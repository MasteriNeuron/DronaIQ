import type { Metadata } from "next";
import { PersonField } from "@/components/admin/PersonField";
import { requireAdmin } from "@/lib/admin/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { TenantContext } from "@/lib/auth/rbac";
import { createMulticampusService } from "@/lib/modules/multicampus/service";
import {
  cancelCampusRequestAction,
  createCampusRequestAction,
  decideCampusRequestAction,
} from "../actions";
import { McActionForm } from "../_components/McForm";
import { campusStatusTone, formatMcDateTime } from "../_lib/helpers";

export const metadata: Metadata = {
  title: "Change Requests · Multi-Campus · DronaIQ",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

interface CampusRow {
  id: string;
  code: string;
  name: string;
}

interface ChangeReqRow {
  id: string;
  kind: string;
  status: string;
  requested_by?: string;
  reason?: string | null;
  payload?: Record<string, unknown>;
  created_at?: string;
}

/** The change a request asks for, as "field: value" pairs; record ids are left out because they mean nothing to a reader. */
function summarisePayload(payload: unknown): string | null {
  if (!payload || typeof payload !== "object") return null;
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const parts = Object.entries(payload as Record<string, unknown>)
    .filter(([, v]) => v !== null && v !== undefined && v !== "" && !(typeof v === "string" && uuid.test(v)) && typeof v !== "object")
    .map(([k, v]) => `${k.replace(/_/g, " ")}: ${String(v)}`);
  return parts.length > 0 ? parts.join(" · ") : null;
}

export default async function MulticampusGovernancePage() {
  const ctx = await requireAdmin("/admin/multicampus/governance");
  const db = createAdminClient();
  const tenantCtx: TenantContext = {
    userId: ctx.userId,
    tenantId: ctx.tenantId,
    role: ctx.role,
    designation: ctx.designation,
  };
  const mc = createMulticampusService(db);

  const [campusesRes, reqsRes] = await Promise.allSettled([
    mc.campuses(tenantCtx),
    mc.requests(tenantCtx, null),
  ]);

  const campuses = campusesRes.status === "fulfilled" ? (campusesRes.value as CampusRow[]) : [];
  const requests = reqsRes.status === "fulfilled" ? (reqsRes.value as ChangeReqRow[]) : [];

  return (
    <div className="mc-stack">
      <div className="mc-banner mc-banner-info" role="status">
        <span>
          High-impact cross-campus changes (staff reassignments, student transfers, campus
          closures, and strict-scoping toggles) follow dual-control approval. Requesters can cancel
          their own pending request, but cannot approve it.
        </span>
      </div>

      <div className="mc-grid-2">
        <section className="mc-card" aria-labelledby="mc-req-transfer">
          <h2 id="mc-req-transfer" className="mc-card-title">Request Student Campus Transfer</h2>
          <McActionForm action={createCampusRequestAction} submitLabel="Submit student transfer">
            <input type="hidden" name="kind" value="student_transfer" />
            <div className="mc-form-grid">
              <div className="mc-field">
                <label className="mc-label" htmlFor="mc-tr-stu">Student</label>
                <PersonField name="student_id" kind="student" id="mc-tr-stu" className="mc-input" required />
              </div>
              <div className="mc-field">
                <label className="mc-label" htmlFor="mc-tr-to">Destination campus</label>
                <select id="mc-tr-to" name="to_campus_id" className="mc-select" required>
                  <option value="">Select campus…</option>
                  {campuses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.code})
                    </option>
                  ))}
                </select>
              </div>
              <div className="mc-field">
                <label className="mc-label" htmlFor="mc-tr-date">Effective date</label>
                <input id="mc-tr-date" name="effective_on" type="date" className="mc-input" />
              </div>
              <div className="mc-field">
                <label className="mc-label" htmlFor="mc-tr-rsn">Reason</label>
                <input id="mc-tr-rsn" name="reason" className="mc-input" placeholder="Parent relocation, etc." />
              </div>
            </div>
          </McActionForm>
        </section>

        <section className="mc-card" aria-labelledby="mc-req-staff">
          <h2 id="mc-req-staff" className="mc-card-title">Request Staff Reassignment</h2>
          <McActionForm action={createCampusRequestAction} submitLabel="Submit staff reassignment">
            <input type="hidden" name="kind" value="staff_reassign" />
            <div className="mc-form-grid">
              <div className="mc-field mc-field-full">
                <label className="mc-label" htmlFor="mc-sr-mem">Membership UUID</label>
                <input id="mc-sr-mem" name="membership_id" className="mc-input mc-mono" required />
              </div>
              <div className="mc-field">
                <label className="mc-label" htmlFor="mc-sr-from">From campus</label>
                <select id="mc-sr-from" name="from_campus_id" className="mc-select" required>
                  <option value="">Select campus…</option>
                  {campuses.map((c) => (
                    <option key={c.id} value={c.id}>{c.name} ({c.code})</option>
                  ))}
                </select>
              </div>
              <div className="mc-field">
                <label className="mc-label" htmlFor="mc-sr-to">To campus</label>
                <select id="mc-sr-to" name="to_campus_id" className="mc-select" required>
                  <option value="">Select campus…</option>
                  {campuses.map((c) => (
                    <option key={c.id} value={c.id}>{c.name} ({c.code})</option>
                  ))}
                </select>
              </div>
              <div className="mc-field mc-field-full">
                <label className="mc-label" htmlFor="mc-sr-rsn">Reason</label>
                <input id="mc-sr-rsn" name="reason" className="mc-input" placeholder="Operational transfer justification" />
              </div>
            </div>
          </McActionForm>
        </section>

        <section className="mc-card" aria-labelledby="mc-req-close">
          <h2 id="mc-req-close" className="mc-card-title">Request Campus Closure</h2>
          <McActionForm action={createCampusRequestAction} submitLabel="Submit closure request" buttonClassName="mc-btn mc-btn-danger">
            <input type="hidden" name="kind" value="campus_close" />
            <div className="mc-form-grid">
              <div className="mc-field">
                <label className="mc-label" htmlFor="mc-cl-cid">Campus</label>
                <select id="mc-cl-cid" name="campus_id" className="mc-select" required>
                  <option value="">Select campus…</option>
                  {campuses.map((c) => (
                    <option key={c.id} value={c.id}>{c.name} ({c.code})</option>
                  ))}
                </select>
              </div>
              <div className="mc-field">
                <label className="mc-label" htmlFor="mc-cl-rsn">Reason</label>
                <input id="mc-cl-rsn" name="reason" className="mc-input" placeholder="Board resolution / consolidation" />
              </div>
            </div>
          </McActionForm>
        </section>

        <section className="mc-card" aria-labelledby="mc-req-strict">
          <h2 id="mc-req-strict" className="mc-card-title">Request Strict Campus Scoping Toggle</h2>
          <McActionForm action={createCampusRequestAction} submitLabel="Submit strict-scope request" buttonClassName="mc-btn mc-btn-secondary">
            <input type="hidden" name="kind" value="strict_scope" />
            <div className="mc-form-grid">
              <div className="mc-field">
                <label className="mc-label" htmlFor="mc-ss-en">Strict scoping</label>
                <select id="mc-ss-en" name="enabled" className="mc-select">
                  <option value="true">Enable strict campus scoping (fail-closed for unassigned staff)</option>
                  <option value="false">Disable strict campus scoping</option>
                </select>
              </div>
              <div className="mc-field">
                <label className="mc-label" htmlFor="mc-ss-rsn">Reason</label>
                <input id="mc-ss-rsn" name="reason" className="mc-input" placeholder="Governance policy update" />
              </div>
            </div>
          </McActionForm>
        </section>
      </div>

      <section className="mc-card" aria-labelledby="mc-req-queue">
        <h2 id="mc-req-queue" className="mc-card-title">
          Cross-Campus Change Request Queue ({requests.length})
        </h2>
        {requests.length === 0 ? (
          <div className="mc-empty">No cross-campus change requests found.</div>
        ) : (
          <div className="mc-table-wrap">
            <table className="mc-table">
              <thead>
                <tr>
                  <th>Kind &amp; Payload</th>
                  <th>Reason</th>
                  <th>Status</th>
                  <th>Created</th>
                  <th>Decision</th>
                </tr>
              </thead>
              <tbody>
                {requests.map((r) => {
                  const isMine = r.requested_by === ctx.userId;
                  return (
                    <tr key={r.id}>
                      <td>
                        <div className="mc-row">
                          <span className="mc-pill mc-pill-navy">{r.kind}</span>
                          {isMine ? <span className="mc-pill mc-pill-gold">Yours</span> : null}
                        </div>
                        <div className="mc-muted mc-mono">
                          {summarisePayload(r.payload) ?? `Request ${r.id.slice(0, 8)}`}
                        </div>
                      </td>
                      <td>{r.reason ?? "—"}</td>
                      <td>
                        <span className={`mc-pill mc-pill-${campusStatusTone(r.status)}`}>
                          {r.status}
                        </span>
                      </td>
                      <td>{formatMcDateTime(r.created_at)}</td>
                      <td>
                        {r.status === "pending" ? (
                          <div className="mc-row">
                            {!isMine ? (
                              <>
                                <McActionForm
                                  action={decideCampusRequestAction}
                                  submitLabel="Approve"
                                  buttonClassName="mc-btn mc-btn-primary mc-btn-sm"
                                  resetOnSuccess={false}
                                  className="mc-row"
                                >
                                  <input type="hidden" name="request_id" value={r.id} />
                                  <input type="hidden" name="approve" value="true" />
                                </McActionForm>
                                <McActionForm
                                  action={decideCampusRequestAction}
                                  submitLabel="Reject"
                                  buttonClassName="mc-btn mc-btn-danger mc-btn-sm"
                                  resetOnSuccess={false}
                                  className="mc-row"
                                >
                                  <input type="hidden" name="request_id" value={r.id} />
                                  <input type="hidden" name="approve" value="false" />
                                </McActionForm>
                              </>
                            ) : (
                              <McActionForm
                                action={cancelCampusRequestAction}
                                submitLabel="Cancel"
                                buttonClassName="mc-btn mc-btn-secondary mc-btn-sm"
                                resetOnSuccess={false}
                                className="mc-row"
                              >
                                <input type="hidden" name="request_id" value={r.id} />
                              </McActionForm>
                            )}
                          </div>
                        ) : (
                          <span className="mc-muted">Finalized</span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
