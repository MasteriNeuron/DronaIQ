"use client";

import { useCallback, useEffect, useState } from "react";
import { extApi, formatInr, formatLabel, type ExtProgramme } from "../_lib/api";
import { Banner, EmptyState, GlassCard, PageHero, StatusPill } from "../_components/ExtDayUI";

const TODAY = new Date().toISOString().slice(0, 10);
const DEFAULT_END = new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10);

export default function ProgrammesPage() {
  const [items, setItems] = useState<ExtProgramme[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [categoryFilter, setCategoryFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [campusId, setCampusId] = useState("");
  const [code, setCode] = useState("");
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("after_school");
  const [capacity, setCapacity] = useState("20");
  const [waitlistLimit, setWaitlistLimit] = useState("10");
  const [minStaffRatio, setMinStaffRatio] = useState("12");
  const [feeInr, setFeeInr] = useState("1500");
  const [billingCycle, setBillingCycle] = useState("monthly");
  const [startsOn, setStartsOn] = useState(TODAY);
  const [endsOn, setEndsOn] = useState(DEFAULT_END);
  const [scheduleSummary, setScheduleSummary] = useState("");
  const [venueLabel, setVenueLabel] = useState("");
  const [allowOverlap, setAllowOverlap] = useState(false);
  const [requiresApproval, setRequiresApproval] = useState(true);
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await extApi.listProgrammes({
        category: categoryFilter || undefined,
        status: statusFilter || undefined,
      });
      setItems(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load programmes");
    } finally {
      setLoading(false);
    }
  }, [categoryFilter, statusFilter]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(t);
  }, [load]);

  function startEdit(p: ExtProgramme) {
    setEditingId(p.id);
    setCampusId(p.campus_id);
    setCode(p.code);
    setTitle(p.title);
    setCategory(p.category);
    setCapacity(String(p.capacity));
    setWaitlistLimit(String(p.waitlist_limit));
    setMinStaffRatio(String(p.min_staff_ratio));
    setFeeInr(String(Math.round(p.fee_amount_paise / 100)));
    setBillingCycle(p.billing_cycle);
    setStartsOn(p.starts_on);
    setEndsOn(p.ends_on);
    setScheduleSummary(p.schedule_summary ?? "");
    setVenueLabel(p.venue_label ?? "");
    setAllowOverlap(p.allow_overlap);
    setRequiresApproval(p.requires_approval);
  }

  function resetForm() {
    setEditingId(undefined);
    setCode("");
    setTitle("");
    setScheduleSummary("");
    setVenueLabel("");
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const saved = await extApi.saveProgramme({
        id: editingId,
        campus_id: campusId.trim(),
        code: code.trim(),
        title: title.trim(),
        category,
        capacity: Number(capacity),
        waitlist_enabled: Number(waitlistLimit) > 0,
        waitlist_limit: Number(waitlistLimit),
        min_staff_ratio: Number(minStaffRatio),
        fee_amount_paise: Math.round(Number(feeInr || 0) * 100),
        billing_cycle: billingCycle,
        allow_overlap: allowOverlap,
        requires_approval: requiresApproval,
        starts_on: startsOn,
        ends_on: endsOn,
        schedule_summary: scheduleSummary.trim() || null,
        venue_label: venueLabel.trim() || null,
      });
      setNotice(`Programme ${saved.code} saved (v${saved.version}). Immutable version snapshot recorded.`);
      resetForm();
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save programme");
    } finally {
      setSaving(false);
    }
  }

  async function changeStatus(id: string, status: string) {
    setError(null);
    setNotice(null);
    try {
      await extApi.setProgrammeStatus(id, status);
      setNotice(`Programme status updated to ${formatLabel(status)}.`);
      void load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Status update failed");
    }
  }

  return (
    <div>
      <PageHero
        title="Extended-Day Programmes Catalogue"
        subtitle="Create, version, publish, pause, and close before-school, after-school, club-extended, enrichment, and holiday programmes with supervision ratios and capacity caps."
      />

      {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}
      {notice ? <Banner kind="success" message={notice} onDismiss={() => setNotice(null)} /> : null}

      <GlassCard
        title={editingId ? "Edit Programme (Creates New Immutable Version)" : "Create New Programme"}
        actions={
          editingId ? (
            <button type="button" className="ext-btn ext-btn-secondary ext-btn-sm" onClick={resetForm}>
              Cancel Edit
            </button>
          ) : null
        }
      >
        <form onSubmit={handleSave} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div className="ext-form-grid">
            <div className="ext-field">
              <label htmlFor="prog-campus">Campus UUID</label>
              <input id="prog-campus" className="ext-input" value={campusId} onChange={(e) => setCampusId(e.target.value)} required placeholder="Campus UUID" />
            </div>
            <div className="ext-field">
              <label htmlFor="prog-code">Programme Code</label>
              <input id="prog-code" className="ext-input" value={code} onChange={(e) => setCode(e.target.value)} required placeholder="EXT-AFTER-01" />
            </div>
            <div className="ext-field">
              <label htmlFor="prog-title">Title</label>
              <input id="prog-title" className="ext-input" value={title} onChange={(e) => setTitle(e.target.value)} required placeholder="After-School Robotics Studio" />
            </div>
            <div className="ext-field">
              <label htmlFor="prog-cat">Category</label>
              <select id="prog-cat" className="ext-select" value={category} onChange={(e) => setCategory(e.target.value)}>
                <option value="before_school">Before School</option>
                <option value="after_school">After School</option>
                <option value="club_extended">Club Extended</option>
                <option value="holiday">Holiday</option>
                <option value="enrichment">Enrichment</option>
                <option value="special_period">Special Period</option>
              </select>
            </div>
            <div className="ext-field">
              <label htmlFor="prog-cap">Capacity</label>
              <input id="prog-cap" type="number" min={1} max={500} className="ext-input" value={capacity} onChange={(e) => setCapacity(e.target.value)} required />
            </div>
            <div className="ext-field">
              <label htmlFor="prog-wl">Waitlist Limit</label>
              <input id="prog-wl" type="number" min={0} max={500} className="ext-input" value={waitlistLimit} onChange={(e) => setWaitlistLimit(e.target.value)} />
            </div>
            <div className="ext-field">
              <label htmlFor="prog-ratio">Students per Staff (Ratio)</label>
              <input id="prog-ratio" type="number" min={1} max={60} className="ext-input" value={minStaffRatio} onChange={(e) => setMinStaffRatio(e.target.value)} required />
            </div>
            <div className="ext-field">
              <label htmlFor="prog-fee">Fee (INR)</label>
              <input id="prog-fee" type="number" min={0} className="ext-input" value={feeInr} onChange={(e) => setFeeInr(e.target.value)} />
            </div>
            <div className="ext-field">
              <label htmlFor="prog-cycle">Billing Cycle</label>
              <select id="prog-cycle" className="ext-select" value={billingCycle} onChange={(e) => setBillingCycle(e.target.value)}>
                <option value="monthly">Monthly</option>
                <option value="term">Term</option>
                <option value="one_time">One Time</option>
                <option value="per_session">Per Session</option>
              </select>
            </div>
            <div className="ext-field">
              <label htmlFor="prog-start">Starts On</label>
              <input id="prog-start" type="date" className="ext-input" value={startsOn} onChange={(e) => setStartsOn(e.target.value)} required />
            </div>
            <div className="ext-field">
              <label htmlFor="prog-end">Ends On</label>
              <input id="prog-end" type="date" className="ext-input" value={endsOn} onChange={(e) => setEndsOn(e.target.value)} required />
            </div>
            <div className="ext-field">
              <label htmlFor="prog-sched">Schedule Summary</label>
              <input id="prog-sched" className="ext-input" value={scheduleSummary} onChange={(e) => setScheduleSummary(e.target.value)} placeholder="Mon–Fri 15:30–17:30" />
            </div>
            <div className="ext-field">
              <label htmlFor="prog-venue">Venue / Room</label>
              <input id="prog-venue" className="ext-input" value={venueLabel} onChange={(e) => setVenueLabel(e.target.value)} placeholder="STEM Lab B" />
            </div>
          </div>

          <div className="ext-actions">
            <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13 }}>
              <input type="checkbox" checked={requiresApproval} onChange={(e) => setRequiresApproval(e.target.checked)} />
              Guardian enrolment requires coordinator approval
            </label>
            <label style={{ display: "inline-flex", alignItems: "center", gap: 6, fontSize: 13 }}>
              <input type="checkbox" checked={allowOverlap} onChange={(e) => setAllowOverlap(e.target.checked)} />
              Allow overlapping same-category enrolments
            </label>
          </div>

          <div className="ext-actions">
            <button type="submit" className="ext-btn ext-btn-primary" disabled={saving}>
              {saving ? "Saving…" : editingId ? "Save New Version" : "Create Programme"}
            </button>
          </div>
        </form>
      </GlassCard>

      <GlassCard
        title="All Programmes"
        actions={
          <div className="ext-actions">
            <select className="ext-select" style={{ width: 165 }} value={categoryFilter} onChange={(e) => setCategoryFilter(e.target.value)}>
              <option value="">All Categories</option>
              <option value="before_school">Before School</option>
              <option value="after_school">After School</option>
              <option value="club_extended">Club Extended</option>
              <option value="holiday">Holiday</option>
              <option value="enrichment">Enrichment</option>
              <option value="special_period">Special Period</option>
            </select>
            <select className="ext-select" style={{ width: 145 }} value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
              <option value="">All Statuses</option>
              <option value="draft">Draft</option>
              <option value="published">Published</option>
              <option value="paused">Paused</option>
              <option value="closed">Closed</option>
              <option value="archived">Archived</option>
            </select>
          </div>
        }
      >
        {items.length === 0 ? (
          <EmptyState message={loading ? "Loading programmes…" : "No programmes match the selected filters."} />
        ) : (
          <div className="ext-table-wrap">
            <table className="ext-table">
              <thead>
                <tr>
                  <th>Code / Title</th>
                  <th>Category</th>
                  <th>Seats / Waitlist</th>
                  <th>Ratio</th>
                  <th>Fee</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map((p) => (
                  <tr key={p.id}>
                    <td>
                      <strong>{p.title}</strong>
                      <div style={{ fontSize: 11.5, color: "var(--ext-muted)" }}>
                        {p.code} · v{p.version} · {p.schedule_summary ?? `${p.starts_on} → ${p.ends_on}`}
                      </div>
                    </td>
                    <td>{formatLabel(p.category)}</td>
                    <td className="ext-tabular">
                      <strong>{p.active_enrolments}</strong> / {p.capacity}
                      {p.waitlisted_count > 0 ? <span style={{ color: "var(--ext-warn)" }}> (+{p.waitlisted_count} WL)</span> : null}
                    </td>
                    <td className="ext-tabular">1:{p.min_staff_ratio}</td>
                    <td className="ext-tabular">
                      {formatInr(p.fee_amount_paise)}
                      <div style={{ fontSize: 11, color: "var(--ext-muted)" }}>{formatLabel(p.billing_cycle)}</div>
                    </td>
                    <td>
                      <StatusPill status={p.status} />
                    </td>
                    <td>
                      <div className="ext-actions">
                        <button type="button" className="ext-btn ext-btn-secondary ext-btn-sm" onClick={() => startEdit(p)}>
                          Edit
                        </button>
                        {p.status !== "published" ? (
                          <button type="button" className="ext-btn ext-btn-primary ext-btn-sm" onClick={() => void changeStatus(p.id, "published")}>
                            Publish
                          </button>
                        ) : (
                          <button type="button" className="ext-btn ext-btn-secondary ext-btn-sm" onClick={() => void changeStatus(p.id, "paused")}>
                            Pause
                          </button>
                        )}
                        {p.status !== "closed" ? (
                          <button type="button" className="ext-btn ext-btn-secondary ext-btn-sm" onClick={() => void changeStatus(p.id, "closed")}>
                            Close
                          </button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>
    </div>
  );
}
