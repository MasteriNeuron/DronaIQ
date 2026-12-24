"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  deriveM34Capabilities,
  isTeacherSummaryProfile,
  m34SupportApi,
  M34ApiError,
  PROFILE_STATUSES,
  type MyDuty,
  type ProfileStatus,
  type SpOption,
  type SupportProfileView,
} from "../_lib/api";
import {
  DutyChipBar,
  EmptyState,
  ErrorBanner,
  GlassCard,
  NoticeBanner,
  StatusBadge,
  SupportHero,
} from "../_components/SupportUI";

export default function StudentSupportProfilesPage() {
  const [duties, setDuties] = useState<MyDuty[]>([]);
  const [profiles, setProfiles] = useState<SupportProfileView[]>([]);
  const [needOptions, setNeedOptions] = useState<SpOption[]>([]);
  const [statusFilter, setStatusFilter] = useState<ProfileStatus | "">("");
  const [campusFilter, setCampusFilter] = useState("");
  const [search, setSearch] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create form state
  const [showCreate, setShowCreate] = useState(false);
  const [studentId, setStudentId] = useState("");
  const [selectedCategories, setSelectedCategories] = useState<string[]>([]);
  const [supportSummary, setSupportSummary] = useState("");
  const [communicationPrefs, setCommunicationPrefs] = useState("");
  const [learningPrefs, setLearningPrefs] = useState("");
  const [teachingStrategies, setTeachingStrategies] = useState("");
  const [reviewDue, setReviewDue] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [myDuties, profs, opts] = await Promise.all([
        m34SupportApi.myDuties(),
        m34SupportApi.listProfiles({
          status: statusFilter || undefined,
          campus_id: campusFilter.trim() || undefined,
          limit: 100,
        }),
        m34SupportApi.listOptions("need_category").catch(() => []),
      ]);
      setDuties(myDuties);
      setProfiles(profs);
      setNeedOptions(opts.filter((o) => o.active));
    } catch (e) {
      setError(e instanceof M34ApiError ? e.message : "Failed to load support profiles.");
    } finally {
      setLoading(false);
    }
  }, [statusFilter, campusFilter]);

  useEffect(() => {
    const timer = setTimeout(() => {
      void load();
    }, 0);
    return () => clearTimeout(timer);
  }, [load]);

  const caps = deriveM34Capabilities(duties);

  const toggleCategory = (id: string) => {
    setSelectedCategories((prev) =>
      prev.includes(id) ? prev.filter((x) => x !== id) : prev.length < 12 ? [...prev, id] : prev,
    );
  };

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    setNotice(null);
    try {
      const created = await m34SupportApi.createProfile({
        student_id: studentId.trim(),
        need_category_ids: selectedCategories.length > 0 ? selectedCategories : undefined,
        support_summary: supportSummary.trim() || undefined,
        communication_preferences: communicationPrefs.trim() || undefined,
        learning_preferences: learningPrefs.trim() || undefined,
        teaching_strategies: teachingStrategies.trim() || undefined,
        review_due: reviewDue || undefined,
      });
      setNotice(`Support profile created for ${created.student_name || created.student_id}.`);
      setShowCreate(false);
      setStudentId("");
      setSelectedCategories([]);
      setSupportSummary("");
      setCommunicationPrefs("");
      setLearningPrefs("");
      setTeachingStrategies("");
      setReviewDue("");
      await load();
    } catch (err) {
      setError(err instanceof M34ApiError ? err.message : "Unable to create support profile.");
    } finally {
      setSubmitting(false);
    }
  }

  const filtered = profiles.filter((p) => {
    if (!search.trim()) return true;
    const q = search.toLowerCase();
    return (
      (p.student_name || "").toLowerCase().includes(q) ||
      (p.class_label || "").toLowerCase().includes(q) ||
      p.student_id.toLowerCase().includes(q)
    );
  });

  const optMap = new Map(needOptions.map((o) => [o.id, o.name]));

  return (
    <div className="sup-stack">
      <SupportHero
        title="Student Support Profiles"
        subtitle="Authorised student support records using school-configured support categories (no clinical labels). Participating teachers receive only classroom-ready preferences, strategies, and approved instructions."
        actions={
          caps.canCreateProfiles ? (
            <button
              type="button"
              className="sup-btn sup-btn-gold"
              onClick={() => setShowCreate((v) => !v)}
            >
              {showCreate ? "Close Form" : "New Support Profile"}
            </button>
          ) : null
        }
      />

      <DutyChipBar duties={duties} />
      <ErrorBanner message={error} />
      <NoticeBanner message={notice} />

      {showCreate && caps.canCreateProfiles ? (
        <GlassCard
          title="Create Student Support Profile"
          subtitle="One open profile per student. Support needs are chosen strictly from school-configured categories."
        >
          <form onSubmit={(e) => void handleCreate(e)} className="sup-stack">
            <div className="sup-form-grid">
              <div className="sup-field">
                <label className="sup-label" htmlFor="sup-student-id">
                  Student UUID (from M3 Student Directory) *
                </label>
                <input
                  id="sup-student-id"
                  required
                  className="sup-input"
                  placeholder="xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
                  value={studentId}
                  onChange={(e) => setStudentId(e.target.value)}
                />
              </div>
              <div className="sup-field">
                <label className="sup-label" htmlFor="sup-review-due">
                  Next Review Date
                </label>
                <input
                  id="sup-review-due"
                  type="date"
                  className="sup-input"
                  value={reviewDue}
                  onChange={(e) => setReviewDue(e.target.value)}
                />
              </div>
            </div>

            <div className="sup-field">
              <span className="sup-label">School-Configured Support Categories (max 12)</span>
              {needOptions.length === 0 ? (
                <div style={{ fontSize: "0.8rem", color: "#52627a" }}>
                  No active support categories configured yet. Add them under Duties &amp; Options.
                </div>
              ) : (
                <div style={{ display: "flex", flexWrap: "wrap", gap: "0.45rem" }}>
                  {needOptions.map((opt) => {
                    const active = selectedCategories.includes(opt.id);
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => toggleCategory(opt.id)}
                        className={`sup-btn sup-btn-sm ${active ? "sup-btn-primary" : "sup-btn-outline"}`}
                      >
                        {opt.name}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className="sup-grid-2">
              <div className="sup-field">
                <label className="sup-label" htmlFor="sup-summary">
                  Support Summary (team-only)
                </label>
                <textarea
                  id="sup-summary"
                  className="sup-textarea"
                  maxLength={1500}
                  value={supportSummary}
                  onChange={(e) => setSupportSummary(e.target.value)}
                />
              </div>
              <div className="sup-field">
                <label className="sup-label" htmlFor="sup-strategies">
                  Teaching Strategies (shared with team teachers)
                </label>
                <textarea
                  id="sup-strategies"
                  className="sup-textarea"
                  maxLength={1500}
                  value={teachingStrategies}
                  onChange={(e) => setTeachingStrategies(e.target.value)}
                />
              </div>
              <div className="sup-field">
                <label className="sup-label" htmlFor="sup-learning">
                  Learning Preferences
                </label>
                <textarea
                  id="sup-learning"
                  className="sup-textarea"
                  maxLength={600}
                  value={learningPrefs}
                  onChange={(e) => setLearningPrefs(e.target.value)}
                />
              </div>
              <div className="sup-field">
                <label className="sup-label" htmlFor="sup-comm">
                  Communication Preferences
                </label>
                <textarea
                  id="sup-comm"
                  className="sup-textarea"
                  maxLength={600}
                  value={communicationPrefs}
                  onChange={(e) => setCommunicationPrefs(e.target.value)}
                />
              </div>
            </div>

            <div className="sup-row-actions">
              <button type="submit" className="sup-btn sup-btn-primary" disabled={submitting}>
                {submitting ? "Creating…" : "Create Support Profile"}
              </button>
              <button type="button" className="sup-btn sup-btn-outline" onClick={() => setShowCreate(false)}>
                Cancel
              </button>
            </div>
          </form>
        </GlassCard>
      ) : null}

      <GlassCard
        title="Authorised Student Support Registry"
        actions={
          <div className="sup-row-actions">
            <input
              type="search"
              className="sup-input"
              style={{ width: "210px" }}
              placeholder="Search student or class…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <select
              className="sup-select"
              style={{ width: "145px" }}
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as ProfileStatus | "")}
            >
              <option value="">All Statuses</option>
              {PROFILE_STATUSES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </select>
            <input
              type="text"
              className="sup-input"
              style={{ width: "190px" }}
              placeholder="Campus UUID"
              value={campusFilter}
              onChange={(e) => setCampusFilter(e.target.value)}
            />
          </div>
        }
      >
        {loading ? (
          <EmptyState message="Loading authorised student support profiles…" />
        ) : filtered.length === 0 ? (
          <EmptyState message="No support profiles match your filter within your authorised scope." />
        ) : (
          <div className="sup-table-wrap">
            <table className="sup-table">
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Status</th>
                  <th>Support Categories / Scope</th>
                  <th>Review Date</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((p) => {
                  const teacherView = isTeacherSummaryProfile(p);
                  return (
                    <tr key={p.id}>
                      <td>
                        <div style={{ fontWeight: 600 }}>{p.student_name || p.student_id}</div>
                        <div style={{ fontSize: "0.75rem", color: "#52627a" }}>
                          {p.class_label || "—"} · <span className="sup-mono">{p.student_id.slice(0, 8)}</span>
                        </div>
                      </td>
                      <td>
                        <StatusBadge status={p.status} />
                      </td>
                      <td>
                        {teacherView ? (
                          <span className="sup-badge sup-badge-gold">
                            Teacher View ({p.accommodations.length} accommodations · {p.instructions.length} instructions)
                          </span>
                        ) : p.need_category_ids.length > 0 ? (
                          <div style={{ display: "flex", flexWrap: "wrap", gap: "0.3rem" }}>
                            {p.need_category_ids.map((cid) => (
                              <span key={cid} className="sup-badge sup-badge-navy">
                                {optMap.get(cid) || cid.slice(0, 8)}
                              </span>
                            ))}
                          </div>
                        ) : (
                          <span style={{ color: "#52627a" }}>None selected</span>
                        )}
                      </td>
                      <td className="sup-tabular">
                        {teacherView ? "—" : p.review_due || "Not scheduled"}
                      </td>
                      <td>
                        <Link
                          href={`/admin/student-support/profiles/${p.id}`}
                          className="sup-btn sup-btn-primary sup-btn-sm"
                        >
                          Open Workspace
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>
    </div>
  );
}
