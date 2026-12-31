import type { Metadata } from "next";
import { PersonField } from "@/components/admin/PersonField";
import { requireAdmin } from "@/lib/admin/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { TenantContext } from "@/lib/auth/rbac";
import { createMulticampusService } from "@/lib/modules/multicampus/service";
import {
  clearCampusScopeAction,
  mapLegacyScopeAction,
  placeStudentCampusAction,
  setCampusScopeAction,
} from "../actions";
import { McActionForm } from "../_components/McForm";

export const metadata: Metadata = {
  title: "Scopes & Placements · Multi-Campus · DronaIQ",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

interface ScopeRow {
  id?: string;
  membership_id: string;
  user_id?: string;
  role?: string;
  campus_id?: string | null;
  campus_name?: string | null;
  designation?: string | null;
  legacy_label?: string | null;
}

interface CampusRow {
  id: string;
  code: string;
  name: string;
}

export default async function MulticampusScopesPage() {
  const ctx = await requireAdmin("/admin/multicampus/scopes");
  const db = createAdminClient();
  const tenantCtx: TenantContext = {
    userId: ctx.userId,
    tenantId: ctx.tenantId,
    role: ctx.role,
    designation: ctx.designation,
  };
  const mc = createMulticampusService(db);

  const [campusesRes, scopesRes] = await Promise.allSettled([
    mc.campuses(tenantCtx),
    mc.scopes(tenantCtx, null),
  ]);

  const campuses = campusesRes.status === "fulfilled" ? (campusesRes.value as CampusRow[]) : [];
  const scopes = scopesRes.status === "fulfilled" ? (scopesRes.value as ScopeRow[]) : [];

  return (
    <div className="mc-stack">
      <div className="mc-banner mc-banner-info" role="status">
        <span>
          Campus scopes enforce least privilege across all modules. A user can never modify their
          own scope, and a campus-scoped principal cannot assign staff to campuses outside their
          own scope.
        </span>
      </div>

      <section className="mc-card" aria-labelledby="mc-sc-list">
        <div className="mc-card-head">
          <div>
            <h2 id="mc-sc-list" className="mc-card-title">
              Active Staff Campus Scope Assignments ({scopes.length})
            </h2>
            <p className="mc-card-sub">
              Lists memberships and their assigned campuses within your authorized boundary.
            </p>
          </div>
        </div>
        {scopes.length === 0 ? (
          <div className="mc-empty">No campus scope records returned in your authorized scope.</div>
        ) : (
          <div className="mc-table-wrap">
            <table className="mc-table">
              <thead>
                <tr>
                  <th>Membership ID</th>
                  <th>Role</th>
                  <th>Campus / Legacy Label</th>
                  <th>Campus Designation</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {scopes.map((s, idx) => (
                  <tr key={s.id ?? `${s.membership_id}-${idx}`}>
                    <td className="mc-mono">{s.membership_id}</td>
                    <td><span className="mc-pill mc-pill-navy">{s.role ?? "staff"}</span></td>
                    <td>
                      {s.campus_id ? (
                        <span>{s.campus_name ?? s.campus_id}</span>
                      ) : s.legacy_label ? (
                        <span className="mc-pill mc-pill-coral">Unresolved: {s.legacy_label}</span>
                      ) : (
                        <span className="mc-pill mc-pill-gold">School-wide (*)</span>
                      )}
                    </td>
                    <td>{s.designation ?? "—"}</td>
                    <td>
                      <McActionForm
                        action={clearCampusScopeAction}
                        submitLabel="Clear"
                        buttonClassName="mc-btn mc-btn-danger mc-btn-sm"
                        resetOnSuccess={false}
                        className="mc-row"
                      >
                        <input type="hidden" name="membership_id" value={s.membership_id} />
                        <input type="hidden" name="campus_id" value={s.campus_id ?? ""} />
                      </McActionForm>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="mc-grid-2">
        <section className="mc-card" aria-labelledby="mc-sc-set">
          <h2 id="mc-sc-set" className="mc-card-title">Assign Staff Campus Scope</h2>
          <McActionForm action={setCampusScopeAction} submitLabel="Assign scope">
            <div className="mc-form-grid">
              <div className="mc-field mc-field-full">
                <label className="mc-label" htmlFor="mc-s-mid">Membership UUID</label>
                <input id="mc-s-mid" name="membership_id" className="mc-input mc-mono" required placeholder="Target staff membership UUID" />
              </div>
              <div className="mc-field">
                <label className="mc-label" htmlFor="mc-s-cid">Campus (blank = school-wide)</label>
                <select id="mc-s-cid" name="campus_id" className="mc-select">
                  <option value="">School-wide (*)</option>
                  {campuses.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.code})
                    </option>
                  ))}
                </select>
              </div>
              <div className="mc-field">
                <label className="mc-label" htmlFor="mc-s-des">Campus designation (optional)</label>
                <input id="mc-s-des" name="designation" className="mc-input mc-mono" placeholder="e.g. receptionist" />
              </div>
            </div>
          </McActionForm>
        </section>

        <section className="mc-card" aria-labelledby="mc-sc-legacy">
          <h2 id="mc-sc-legacy" className="mc-card-title">Map Unresolved Legacy Scope</h2>
          <p className="mc-card-sub">Resolves a fail-closed legacy scope row to an active campus.</p>
          <McActionForm action={mapLegacyScopeAction} submitLabel="Resolve legacy scope" buttonClassName="mc-btn mc-btn-secondary">
            <div className="mc-form-grid">
              <div className="mc-field">
                <label className="mc-label" htmlFor="mc-ls-id">Scope Row UUID</label>
                <input id="mc-ls-id" name="scope_id" className="mc-input mc-mono" required />
              </div>
              <div className="mc-field">
                <label className="mc-label" htmlFor="mc-ls-cid">Target Campus</label>
                <select id="mc-ls-cid" name="campus_id" className="mc-select" required>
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

      <section className="mc-card" aria-labelledby="mc-stu-place">
        <h2 id="mc-stu-place" className="mc-card-title">Assign Student Campus Placement</h2>
        <p className="mc-card-sub">
          Records dated student campus placement via <span className="mc-mono">student_placement_assign_v1</span>.
        </p>
        <McActionForm action={placeStudentCampusAction} submitLabel="Record student placement">
          <div className="mc-form-grid">
            <div className="mc-field">
              <label className="mc-label" htmlFor="mc-sp-stu">Student UUID</label>
              <PersonField name="student_id" kind="student" id="mc-sp-stu" className="mc-input" required />
            </div>
            <div className="mc-field">
              <label className="mc-label" htmlFor="mc-sp-cid">Campus</label>
              <select id="mc-sp-cid" name="campus_id" className="mc-select" required>
                <option value="">Select campus…</option>
                {campuses.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.code})
                  </option>
                ))}
              </select>
            </div>
            <div className="mc-field">
              <label className="mc-label" htmlFor="mc-sp-date">Effective date (optional)</label>
              <input id="mc-sp-date" name="effective_on" type="date" className="mc-input" />
            </div>
          </div>
        </McActionForm>
      </section>
    </div>
  );
}
