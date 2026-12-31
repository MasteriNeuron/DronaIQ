"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  alumniApi,
  extractList,
  mapAlumniApiError,
  type AlumniRequestItem,
  type VolunteerOpportunity,
  type VolunteerSignup,
} from "../_lib/api";
import {
  BoundaryDisclosure,
  EmptyState,
  ErrorBanner,
  LoadingBlock,
  ModalShell,
  PageHeader,
  Panel,
  StatusBadge,
  SuccessBanner,
} from "../_components/AlumniUI";

interface StoryEntry {
  id?: string;
  title?: string;
  summary?: string;
  alumni_name?: string;
  kind?: string;
  published_at?: string;
}

export default function EngagementConsole() {
  const [opportunities, setOpportunities] = useState<VolunteerOpportunity[]>([]);
  const [achievementRequests, setAchievementRequests] = useState<AlumniRequestItem[]>([]);
  const [publishedStories, setPublishedStories] = useState<StoryEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [eventDate, setEventDate] = useState("");
  const [slots, setSlots] = useState("10");

  const [selectedOpp, setSelectedOpp] = useState<VolunteerOpportunity | null>(null);
  const [signups, setSignups] = useState<VolunteerSignup[]>([]);
  const [signupsLoading, setSignupsLoading] = useState(false);
  const [hoursBySignup, setHoursBySignup] = useState<Record<string, string>>({});

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [oppRes, achRes, storyReqRes, pubRes] = await Promise.all([
        alumniApi.listOpportunities(),
        alumniApi.listRequests({ kind: "achievement" }),
        alumniApi.listRequests({ kind: "success_story" }),
        alumniApi.getStories(),
      ]);
      setOpportunities(extractList<VolunteerOpportunity>(oppRes, ["opportunities", "items", "rows"]));
      const achs = extractList<AlumniRequestItem>(achRes, ["requests", "items", "rows"]);
      const stories = extractList<AlumniRequestItem>(storyReqRes, ["requests", "items", "rows"]);
      setAchievementRequests([...achs, ...stories]);
      setPublishedStories(extractList<StoryEntry>(pubRes, ["stories", "items", "rows"]));
    } catch (err) {
      setError(mapAlumniApiError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadData();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadData]);

  async function handleCreateOpportunity(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setError(null);
    setSuccess(null);
    try {
      await alumniApi.createOpportunity({
        title: title.trim(),
        description: description.trim() || undefined,
        event_date: eventDate || undefined,
        slots: slots ? Number(slots) : undefined,
      });
      setSuccess("Volunteer opportunity published.");
      setTitle("");
      setDescription("");
      setEventDate("");
      await loadData();
    } catch (err) {
      setError(mapAlumniApiError(err));
    }
  }

  async function handleSignup(oppId: string) {
    setError(null);
    setSuccess(null);
    try {
      await alumniApi.signupOpportunity(oppId);
      setSuccess("Volunteer signup submitted for staff approval.");
      await loadData();
    } catch (err) {
      setError(mapAlumniApiError(err));
    }
  }

  async function handleWithdraw(oppId: string) {
    setError(null);
    setSuccess(null);
    try {
      await alumniApi.withdrawOpportunitySignup(oppId);
      setSuccess("Volunteer signup withdrawn.");
      await loadData();
    } catch (err) {
      setError(mapAlumniApiError(err));
    }
  }

  async function openSignups(opp: VolunteerOpportunity) {
    setSelectedOpp(opp);
    setSignupsLoading(true);
    setError(null);
    try {
      const res = await alumniApi.listOpportunitySignups(opp.id);
      setSignups(extractList<VolunteerSignup>(res, ["signups", "items", "rows"]));
    } catch (err) {
      setError(mapAlumniApiError(err));
    } finally {
      setSignupsLoading(false);
    }
  }

  async function handleSignupDecision(
    signupId: string,
    decision: "approve" | "reject" | "complete",
  ) {
    setError(null);
    setSuccess(null);
    const hoursVal = hoursBySignup[signupId];
    try {
      await alumniApi.decideVolunteerSignup(signupId, {
        decision,
        hours_logged: hoursVal ? Number(hoursVal) : undefined,
      });
      setSuccess(`Volunteer signup marked ${decision}.`);
      if (selectedOpp) await openSignups(selectedOpp);
    } catch (err) {
      setError(mapAlumniApiError(err));
    }
  }

  async function handleStoryDecision(id: string, decision: "approve" | "reject", publish: boolean) {
    setError(null);
    setSuccess(null);
    try {
      await alumniApi.decideRequest(id, { decision, publish });
      setSuccess(
        decision === "reject"
          ? "Submission rejected."
          : publish
            ? "Verified and published to alumni stories."
            : "Verified internally (not yet published publicly).",
      );
      await loadData();
    } catch (err) {
      setError(mapAlumniApiError(err));
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Module 33 · Volunteering & Alumni Recognition"
        title="Volunteering & Achievements"
        subtitle="Manage alumni volunteer opportunities, log verified volunteer hours, and review achievements and success stories."
      />

      <BoundaryDisclosure
        title="Verification vs Publication Distinction"
        text="Alumni achievements and success stories move through three distinct states: Submitted (pending staff review), Verified (approved internally), and Published (explicitly cleared for the alumni stories feed)."
      />

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <Panel title="Create Volunteer Opportunity" subtitle="Career talks, mock interviews, event marshals, or library drives.">
          <form className="space-y-3" onSubmit={(e) => void handleCreateOpportunity(e)}>
            <div>
              <label className="alu-label" htmlFor="vol-title">Opportunity Title *</label>
              <input id="vol-title" className="alu-input" required value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="alu-label" htmlFor="vol-date">Event Date</label>
                <input id="vol-date" className="alu-input" type="date" value={eventDate} onChange={(e) => setEventDate(e.target.value)} />
              </div>
              <div>
                <label className="alu-label" htmlFor="vol-slots">Slots</label>
                <input id="vol-slots" className="alu-input" type="number" min={1} value={slots} onChange={(e) => setSlots(e.target.value)} />
              </div>
            </div>
            <div>
              <label className="alu-label" htmlFor="vol-desc">Description</label>
              <textarea id="vol-desc" className="alu-textarea" value={description} onChange={(e) => setDescription(e.target.value)} />
            </div>
            <button type="submit" className="alu-btn alu-btn-primary w-full">
              Create Opportunity
            </button>
          </form>
        </Panel>

        <Panel title="Volunteer Opportunities" subtitle="Sign up, withdraw, or review signups and log volunteer hours." className="lg:col-span-2">
          {loading ? (
            <LoadingBlock label="Loading volunteer opportunities..." />
          ) : opportunities.length === 0 ? (
            <EmptyState title="No volunteer opportunities" description="Create an opportunity to invite alumni participation." />
          ) : (
            <div className="alu-table-wrap">
              <table className="alu-table">
                <thead>
                  <tr>
                    <th>Opportunity</th>
                    <th>Date</th>
                    <th>Slots</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {opportunities.map((opp) => (
                    <tr key={opp.id}>
                      <td>
                        <div className="font-semibold text-[#10243D]">{opp.title}</div>
                        {opp.description ? <div className="text-xs text-[#52647C]">{opp.description}</div> : null}
                      </td>
                      <td className="text-xs text-[#52647C]">{opp.event_date ?? "Flexible"}</td>
                      <td className="alu-num">
                        {opp.signup_count ?? 0} / {opp.slots ?? "∞"}
                      </td>
                      <td>
                        <StatusBadge status={opp.status} />
                      </td>
                      <td>
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            className="alu-btn alu-btn-sm alu-btn-secondary"
                            onClick={() => void openSignups(opp)}
                          >
                            Signups
                          </button>
                          <button
                            type="button"
                            className="alu-btn alu-btn-sm alu-btn-primary"
                            onClick={() => void handleSignup(opp.id)}
                          >
                            Sign Up
                          </button>
                          <button
                            type="button"
                            className="alu-btn alu-btn-sm alu-btn-danger"
                            onClick={() => void handleWithdraw(opp.id)}
                          >
                            Withdraw
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Panel
          title="Achievements & Success Stories Review Queue"
          subtitle="Distinguishes Submitted (pending) vs Verified (internal) vs Published (public stories feed)."
        >
          {loading ? (
            <LoadingBlock />
          ) : achievementRequests.length === 0 ? (
            <EmptyState title="No submissions in queue" description="Alumni achievements and success stories submitted via self-service appear here." />
          ) : (
            <div className="alu-table-wrap">
              <table className="alu-table">
                <thead>
                  <tr>
                    <th>Type</th>
                    <th>Title / Alumnus</th>
                    <th>State</th>
                    <th>Decision</th>
                  </tr>
                </thead>
                <tbody>
                  {achievementRequests.map((r) => (
                    <tr key={r.id}>
                      <td>
                        <StatusBadge status={r.kind} />
                      </td>
                      <td>
                        <div className="font-semibold text-[#10243D]">{r.title ?? "Untitled"}</div>
                        <div className="text-xs text-[#52647C]">{r.alumni_name ?? r.profile_id ?? "—"}</div>
                      </td>
                      <td>
                        <StatusBadge status={r.published ? "published" : r.status} />
                      </td>
                      <td>
                        {r.status === "pending" ? (
                          <div className="flex flex-wrap gap-1.5">
                            <button
                              type="button"
                              className="alu-btn alu-btn-sm alu-btn-secondary"
                              onClick={() => void handleStoryDecision(r.id, "approve", false)}
                            >
                              Verify Only
                            </button>
                            <button
                              type="button"
                              className="alu-btn alu-btn-sm alu-btn-gold"
                              onClick={() => void handleStoryDecision(r.id, "approve", true)}
                            >
                              Verify & Publish
                            </button>
                            <button
                              type="button"
                              className="alu-btn alu-btn-sm alu-btn-danger"
                              onClick={() => void handleStoryDecision(r.id, "reject", false)}
                            >
                              Reject
                            </button>
                          </div>
                        ) : (
                          <span className="text-xs text-[#52647C]">
                            {r.published ? "Published" : r.status === "approved" ? "Verified (Unpublished)" : r.status}
                          </span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>

        <Panel title="Published Alumni Stories Feed" subtitle="Live output of GET /api/v1/alumni/stories.">
          {loading ? (
            <LoadingBlock />
          ) : publishedStories.length === 0 ? (
            <EmptyState title="No published stories yet" description="Use Verify & Publish in the review queue to feature alumni achievements." />
          ) : (
            <div className="space-y-3">
              {publishedStories.map((s, idx) => (
                <div key={s.id ?? idx} className="alu-kpi-card">
                  <div className="flex items-center justify-between gap-2">
                    <div className="font-bold text-[#10243D]">{s.title ?? "Alumni Story"}</div>
                    <StatusBadge status="published" />
                  </div>
                  <div className="text-xs text-[#8a6416] font-semibold mt-0.5">{s.alumni_name ?? "Alumnus"}</div>
                  {s.summary ? <p className="text-xs text-[#52647C] mt-1.5 mb-0">{s.summary}</p> : null}
                </div>
              ))}
            </div>
          )}
        </Panel>
      </div>

      <ModalShell
        open={Boolean(selectedOpp)}
        title={selectedOpp ? `Volunteer Signups · ${selectedOpp.title}` : "Volunteer Signups"}
        onClose={() => setSelectedOpp(null)}
      >
        {signupsLoading ? (
          <LoadingBlock label="Loading signups..." />
        ) : signups.length === 0 ? (
          <EmptyState title="No signups yet" description="Alumni who volunteer for this opportunity will appear here." />
        ) : (
          <div className="alu-table-wrap">
            <table className="alu-table">
              <thead>
                <tr>
                  <th>Volunteer</th>
                  <th>Status</th>
                  <th>Hours</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {signups.map((s) => (
                  <tr key={s.id}>
                    <td className="font-semibold text-[#10243D]">{s.full_name ?? s.profile_id ?? s.id}</td>
                    <td>
                      <StatusBadge status={s.status} />
                    </td>
                    <td>
                      <input
                        aria-label={`Hours for ${s.full_name ?? s.id}`}
                        className="alu-input w-20"
                        type="number"
                        min={0}
                        step="0.5"
                        value={hoursBySignup[s.id] ?? (s.hours_logged !== null && s.hours_logged !== undefined ? String(s.hours_logged) : "")}
                        onChange={(e) => setHoursBySignup((prev) => ({ ...prev, [s.id]: e.target.value }))}
                        placeholder="Hrs"
                      />
                    </td>
                    <td>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          className="alu-btn alu-btn-sm alu-btn-primary"
                          onClick={() => void handleSignupDecision(s.id, "approve")}
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          className="alu-btn alu-btn-sm alu-btn-gold"
                          onClick={() => void handleSignupDecision(s.id, "complete")}
                        >
                          Complete & Log
                        </button>
                        <button
                          type="button"
                          className="alu-btn alu-btn-sm alu-btn-danger"
                          onClick={() => void handleSignupDecision(s.id, "reject")}
                        >
                          Reject
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </ModalShell>
    </div>
  );
}
