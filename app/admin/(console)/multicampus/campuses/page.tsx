import type { Metadata } from "next";
import { requireAdmin } from "@/lib/admin/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { TenantContext } from "@/lib/auth/rbac";
import { getCampusAccess, isSchoolWide } from "@/lib/modules/multicampus/access";
import { createMulticampusService } from "@/lib/modules/multicampus/service";
import {
  createCampusAction,
  setCampusAliasAction,
  setCampusStatusAction,
  setPrimaryCampusAction,
  updateCampusAction,
} from "../actions";
import { McActionForm } from "../_components/McForm";
import { campusStatusTone } from "../_lib/helpers";

export const metadata: Metadata = {
  title: "Campuses · Multi-Campus · DronaIQ",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

interface CampusRow {
  id: string;
  code: string;
  name: string;
  status: string;
  is_primary?: boolean;
  city?: string | null;
  state?: string | null;
  student_capacity?: number | null;
}

interface LegacyCodeRow {
  legacy_code?: string;
  source?: string;
  row_count?: number;
}

export default async function MulticampusCampusesPage() {
  const ctx = await requireAdmin("/admin/multicampus/campuses");
  const db = createAdminClient();
  const tenantCtx: TenantContext = {
    userId: ctx.userId,
    tenantId: ctx.tenantId,
    role: ctx.role,
    designation: ctx.designation,
  };
  const mc = createMulticampusService(db);

  const [accessRes, campusesRes] = await Promise.allSettled([
    getCampusAccess(db, ctx.tenantId, ctx.userId),
    mc.campuses(tenantCtx),
  ]);

  const access = accessRes.status === "fulfilled" ? accessRes.value : null;
  const canAuditLegacyCodes =
    access !== null &&
    isSchoolWide(access) &&
    ctx.role === "principal";

  const legacyRes = canAuditLegacyCodes
    ? await Promise.allSettled([mc.legacyCodes(tenantCtx)])
    : [];

  const campuses = campusesRes.status === "fulfilled" ? (campusesRes.value as CampusRow[]) : [];
  const legacyCodes =
    legacyRes[0]?.status === "fulfilled" ? (legacyRes[0].value as LegacyCodeRow[]) : [];

  return (
    <div className="mc-stack">
      <section className="mc-card" aria-labelledby="mc-camp-list">
        <div className="mc-card-head">
          <div>
            <h2 id="mc-camp-list" className="mc-card-title">
              School Campuses ({campuses.length})
            </h2>
            <p className="mc-card-sub">
              Each campus belongs strictly to one school. Suspended campuses remain read-only; closed
              campuses cannot accept new placements.
            </p>
          </div>
        </div>

        {campuses.length === 0 ? (
          <div className="mc-empty">No campuses found in your authorized scope.</div>
        ) : (
          <div className="mc-table-wrap">
            <table className="mc-table">
              <thead>
                <tr>
                  <th>Code &amp; ID</th>
                  <th>Name &amp; Location</th>
                  <th>Capacity</th>
                  <th>Status</th>
                  <th>Lifecycle Actions</th>
                </tr>
              </thead>
              <tbody>
                {campuses.map((c) => (
                  <tr key={c.id}>
                    <td>
                      <div className="mc-mono"><strong>{c.code}</strong></div>
                      <div className="mc-muted mc-mono">{c.id}</div>
                    </td>
                    <td>
                      <div>
                        <strong>{c.name}</strong>{" "}
                        {c.is_primary ? <span className="mc-pill mc-pill-gold">Primary</span> : null}
                      </div>
                      <div className="mc-muted">
                        {[c.city, c.state].filter(Boolean).join(", ") || "Location not set"}
                      </div>
                    </td>
                    <td>{c.student_capacity ?? "—"}</td>
                    <td>
                      <span className={`mc-pill mc-pill-${campusStatusTone(c.status)}`}>
                        {c.status}
                      </span>
                    </td>
                    <td>
                      <div className="mc-row">
                        {!c.is_primary && c.status === "active" ? (
                          <McActionForm
                            action={setPrimaryCampusAction}
                            submitLabel="Make primary"
                            buttonClassName="mc-btn mc-btn-secondary mc-btn-sm"
                            resetOnSuccess={false}
                            className="mc-row"
                          >
                            <input type="hidden" name="campus_id" value={c.id} />
                          </McActionForm>
                        ) : null}
                        <McActionForm
                          action={setCampusStatusAction}
                          submitLabel="Set status"
                          buttonClassName="mc-btn mc-btn-secondary mc-btn-sm"
                          resetOnSuccess={false}
                          className="mc-row"
                        >
                          <input type="hidden" name="campus_id" value={c.id} />
                          <select
                            aria-label={`Target status for ${c.name}`}
                            name="to"
                            defaultValue={c.status === "active" ? "suspended" : "active"}
                            className="mc-select"
                          >
                            <option value="active">active</option>
                            <option value="suspended">suspended</option>
                            <option value="closed">closed</option>
                          </select>
                        </McActionForm>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="mc-grid-2">
        <section className="mc-card" aria-labelledby="mc-camp-create">
          <h2 id="mc-camp-create" className="mc-card-title">Create New Campus</h2>
          <p className="mc-card-sub">School-wide principals only (enforced by database RPC).</p>
          <McActionForm action={createCampusAction} submitLabel="Create campus">
            <div className="mc-form-grid">
              <div className="mc-field">
                <label className="mc-label" htmlFor="mc-c-code">Code (slug)</label>
                <input id="mc-c-code" name="code" className="mc-input mc-mono" required placeholder="north-wing" />
              </div>
              <div className="mc-field">
                <label className="mc-label" htmlFor="mc-c-name">Campus name</label>
                <input id="mc-c-name" name="name" className="mc-input" required placeholder="North Campus" />
              </div>
              <div className="mc-field">
                <label className="mc-label" htmlFor="mc-c-city">City</label>
                <input id="mc-c-city" name="city" className="mc-input" placeholder="Optional" />
              </div>
              <div className="mc-field">
                <label className="mc-label" htmlFor="mc-c-state">State</label>
                <input id="mc-c-state" name="state" className="mc-input" placeholder="Optional" />
              </div>
              <div className="mc-field">
                <label className="mc-label" htmlFor="mc-c-pin">Pincode (6 digits)</label>
                <input id="mc-c-pin" name="pincode" className="mc-input" pattern="[0-9]{6}" placeholder="226001" />
              </div>
              <div className="mc-field">
                <label className="mc-label" htmlFor="mc-c-cap">Student capacity</label>
                <input id="mc-c-cap" name="student_capacity" type="number" min={1} max={100000} className="mc-input" />
              </div>
            </div>
            <label className="mc-row">
              <input type="checkbox" name="make_primary" />
              <span className="mc-muted">Set as primary campus</span>
            </label>
          </McActionForm>
        </section>

        <section className="mc-card" aria-labelledby="mc-camp-update">
          <h2 id="mc-camp-update" className="mc-card-title">Update Campus Details</h2>
          <McActionForm action={updateCampusAction} submitLabel="Save updates">
            <div className="mc-form-grid">
              <div className="mc-field mc-field-full">
                <label className="mc-label" htmlFor="mc-u-id">Campus</label>
                <select id="mc-u-id" name="campus_id" className="mc-select" required>
                  <option value="">Select campus…</option>
                  {campuses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.code})
                    </option>
                  ))}
                </select>
              </div>
              <div className="mc-field">
                <label className="mc-label" htmlFor="mc-u-name">New name</label>
                <input id="mc-u-name" name="name" className="mc-input" placeholder="Leave blank to keep" />
              </div>
              <div className="mc-field">
                <label className="mc-label" htmlFor="mc-u-city">City</label>
                <input id="mc-u-city" name="city" className="mc-input" />
              </div>
              <div className="mc-field">
                <label className="mc-label" htmlFor="mc-u-state">State</label>
                <input id="mc-u-state" name="state" className="mc-input" />
              </div>
              <div className="mc-field">
                <label className="mc-label" htmlFor="mc-u-cap">Student capacity</label>
                <input id="mc-u-cap" name="student_capacity" type="number" min={1} max={100000} className="mc-input" />
              </div>
            </div>
          </McActionForm>
        </section>
      </div>

      <section className="mc-card" aria-labelledby="mc-legacy-heading">
        <h2 id="mc-legacy-heading" className="mc-card-title">
          Unresolved Legacy Campus Codes &amp; Alias Mapping
        </h2>
        <p className="mc-card-sub">
          Free-text <span className="mc-mono">campus_code</span> values never guess a campus. Map
          unresolved legacy labels to a verified campus below.
        </p>
        {legacyCodes.length > 0 ? (
          <div className="mc-table-wrap">
            <table className="mc-table">
              <thead>
                <tr>
                  <th>Legacy Code</th>
                  <th>Source</th>
                  <th>Rows</th>
                </tr>
              </thead>
              <tbody>
                {legacyCodes.map((row, idx) => (
                  <tr key={idx}>
                    <td className="mc-mono">{row.legacy_code ?? "—"}</td>
                    <td>{row.source ?? "—"}</td>
                    <td>{row.row_count ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="mc-empty">No unresolved legacy campus codes detected.</div>
        )}

        <McActionForm action={setCampusAliasAction} submitLabel="Map legacy alias" buttonClassName="mc-btn mc-btn-secondary">
          <div className="mc-form-grid">
            <div className="mc-field">
              <label className="mc-label" htmlFor="mc-al-str">Legacy alias text</label>
              <input id="mc-al-str" name="alias" className="mc-input mc-mono" required placeholder="old-north-branch" />
            </div>
            <div className="mc-field">
              <label className="mc-label" htmlFor="mc-al-cid">Target campus</label>
              <select id="mc-al-cid" name="campus_id" className="mc-select" required>
                <option value="">Select campus…</option>
                {campuses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.code})
                  </option>
                ))}
              </select>
            </div>
          </div>
        </McActionForm>
      </section>
    </div>
  );
}
