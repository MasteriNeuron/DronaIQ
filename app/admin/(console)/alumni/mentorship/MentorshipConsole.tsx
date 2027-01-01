"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  alumniApi,
  mapAlumniApiError,
  type MentoringCandidate,
  type MentorshipRecord,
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

export default function MentorshipConsole() {
  const [candidates, setCandidates] = useState<MentoringCandidate[]>([]);
  const [mentorships, setMentorships] = useState<MentorshipRecord[]>([]);
  const [q, setQ] = useState("");
  const [topicFilter, setTopicFilter] = useState("");

  // Settings form
  const [willingToMentor, setWillingToMentor] = useState(false);
  const [seekingMentor, setSeekingMentor] = useState(false);
  const [topicsInput, setTopicsInput] = useState("");

  // Request mentorship modal
  const [requestTarget, setRequestTarget] = useState<MentoringCandidate | null>(null);
  const [reqTopic, setReqTopic] = useState("");
  const [reqNote, setReqNote] = useState("");

  // Detail & session log modal
  const [activeMentorship, setActiveMentorship] = useState<MentorshipRecord | null>(null);
  const [sessDate, setSessDate] = useState("");
  const [sessMinutes, setSessMinutes] = useState("45");
  const [sessNotes, setSessNotes] = useState("");

  const [candidateNote, setCandidateNote] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // Matching needs the signed-in person to be an alumnus who has turned matching on, so a school user without
      // a profile still sees the mentorship list, with a plain note in place of the candidates.
      const [candRes, mentRes] = await Promise.allSettled([
        alumniApi.listMentoringCandidates({ role: "mentor", topic: topicFilter || undefined }),
        alumniApi.listMentorships(),
      ]);
      if (mentRes.status === "rejected") throw mentRes.reason;
      const needle = q.trim().toLowerCase();
      const found = candRes.status === "fulfilled" ? candRes.value : [];
      setCandidates(
        needle
          ? found.filter((c) => [c.full_name, c.employer, c.job_title, c.programme].some((v) => (v ?? "").toLowerCase().includes(needle)))
          : found,
      );
      setMentorships(mentRes.value);
      if (candRes.status === "rejected") {
        setCandidateNote(
          "Mentor matching is available to verified alumni who have turned it on in their mentoring settings. Your mentorship list is shown below.",
        );
      } else {
        setCandidateNote(null);
      }
    } catch (err) {
      setError(mapAlumniApiError(err));
    } finally {
      setLoading(false);
    }
  }, [q, topicFilter]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadData();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadData]);

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    const topics = topicsInput
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    try {
      await alumniApi.updateMentoringSettings({
        willing_to_mentor: willingToMentor,
        seeking_mentor: seekingMentor,
        topics,
      });
      setSuccess("Mentoring preferences saved.");
      await loadData();
    } catch (err) {
      setError(mapAlumniApiError(err));
    }
  }

  async function handleRequestMentorship(e: React.FormEvent) {
    e.preventDefault();
    if (!requestTarget || !reqTopic.trim()) return;
    setError(null);
    setSuccess(null);
    try {
      await alumniApi.createMentorship({
        mentor_profile_id: requestTarget.profile_id,
        topic: reqTopic.trim(),
        note: reqNote.trim() || undefined,
      });
      setSuccess(`Mentorship request sent to ${requestTarget.full_name}. Contact details remain hidden until accepted.`);
      setRequestTarget(null);
      setReqTopic("");
      setReqNote("");
      await loadData();
    } catch (err) {
      setError(mapAlumniApiError(err));
    }
  }

  async function openMentorshipDetail(id: string) {
    setError(null);
    try {
      const detail = await alumniApi.getMentorship(id);
      setActiveMentorship(detail);
    } catch (err) {
      setError(mapAlumniApiError(err));
    }
  }

  async function handleRespond(id: string, decision: "accept" | "decline") {
    setError(null);
    setSuccess(null);
    try {
      await alumniApi.respondMentorship(id, { decision });
      setSuccess(`Mentorship request ${decision === "accept" ? "accepted" : "declined"}.`);
      await loadData();
      if (activeMentorship?.id === id) {
        await openMentorshipDetail(id);
      }
    } catch (err) {
      setError(mapAlumniApiError(err));
    }
  }

  async function handleEnd(id: string) {
    setError(null);
    setSuccess(null);
    try {
      await alumniApi.endMentorship(id, { outcome: "achieved" });
      setSuccess("Mentorship ended. Contact visibility has been revoked.");
      setActiveMentorship(null);
      await loadData();
    } catch (err) {
      setError(mapAlumniApiError(err));
    }
  }

  async function handleLogSession(e: React.FormEvent) {
    e.preventDefault();
    if (!activeMentorship || !sessDate) return;
    setError(null);
    setSuccess(null);
    try {
      await alumniApi.logMentorshipSession(activeMentorship.id, {
        session_date: sessDate,
        duration_minutes: Number(sessMinutes) || 30,
        notes: sessNotes.trim() || undefined,
      });
      setSuccess("Mentorship session logged.");
      setSessDate("");
      setSessNotes("");
      await openMentorshipDetail(activeMentorship.id);
    } catch (err) {
      setError(mapAlumniApiError(err));
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Module 33 · Safeguarding & Dual-Consent Mentorship"
        title="Alumni Mentorship"
        subtitle="Alumni-to-alumni mentorship discovery, explicit dual-consent matching, and session logging."
      />

      <BoundaryDisclosure
        title="Safeguarding & Contact Privacy Boundary"
        text="M33 mentorship is strictly alumni-to-alumni; current school students are not supported as mentees for safeguarding reasons. Candidate search never returns personal email or phone numbers — contact details appear ONLY on an active mentorship where both alumni have agreed."
      />

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <Panel title="My Dual-Consent Settings" subtitle="Opt in as a mentor and/or mentee.">
          <form className="space-y-3" onSubmit={(e) => void handleSaveSettings(e)}>
            <label className="flex items-center gap-2 text-xs font-semibold text-[#10243D]">
              <input type="checkbox" checked={willingToMentor} onChange={(e) => setWillingToMentor(e.target.checked)} />
              Willing to mentor fellow alumni
            </label>
            <label className="flex items-center gap-2 text-xs font-semibold text-[#10243D]">
              <input type="checkbox" checked={seekingMentor} onChange={(e) => setSeekingMentor(e.target.checked)} />
              Seeking an alumni mentor
            </label>
            <div>
              <label className="alu-label" htmlFor="ment-topics">Topics (comma-separated)</label>
              <input
                id="ment-topics"
                className="alu-input"
                value={topicsInput}
                onChange={(e) => setTopicsInput(e.target.value)}
                placeholder="Product Management, Higher Studies, Medicine"
              />
            </div>
            <button type="submit" className="alu-btn alu-btn-primary w-full">
              Save Mentoring Settings
            </button>
          </form>
        </Panel>

        <Panel
          title="Mentor Candidate Search"
          subtitle="Zero personal contact details shown during discovery."
          className="lg:col-span-2"
          actions={
            <div className="flex gap-2">
              <input
                aria-label="Search candidates"
                className="alu-input w-40"
                value={q}
                onChange={(e) => setQ(e.target.value)}
                placeholder="Name or company..."
              />
              <input
                aria-label="Filter by topic"
                className="alu-input w-36"
                value={topicFilter}
                onChange={(e) => setTopicFilter(e.target.value)}
                placeholder="Topic..."
              />
              <button type="button" className="alu-btn alu-btn-sm alu-btn-secondary" onClick={() => void loadData()}>
                Search
              </button>
            </div>
          }
        >
          {loading ? (
            <LoadingBlock label="Loading mentor candidates..." />
          ) : candidates.length === 0 ? (
            <EmptyState
              title="No mentor candidates found"
              description={candidateNote ?? "Alumni who opt in as mentors will appear here."}
            />
          ) : (
            <div className="alu-table-wrap">
              <table className="alu-table">
                <thead>
                  <tr>
                    <th>Mentor</th>
                    <th>Batch & Role</th>
                    <th>Topics</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {candidates.map((c) => (
                    <tr key={c.profile_id}>
                      <td className="font-semibold text-[#10243D]">{c.full_name}</td>
                      <td className="text-xs text-[#52647C]">
                        Class of {c.passing_year ?? "—"} · {[c.job_title, c.employer].filter(Boolean).join(" at ") || "—"}
                      </td>
                      <td className="text-xs text-[#52647C]">{(c.topics ?? []).join(", ") || "General"}</td>
                      <td>
                        <button
                          type="button"
                          className="alu-btn alu-btn-sm alu-btn-gold"
                          onClick={() => setRequestTarget(c)}
                        >
                          Request
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>

      <Panel title="Mentorships & Active Pairs" subtitle="Contact details are released only when status is Active (both parties agreed).">
        {loading ? (
          <LoadingBlock label="Loading mentorships..." />
        ) : mentorships.length === 0 ? (
          <EmptyState title="No mentorships yet" description="Request a mentor above or accept incoming mentorship requests." />
        ) : (
          <div className="alu-table-wrap">
            <table className="alu-table">
              <thead>
                <tr>
                  <th>Mentor</th>
                  <th>Mentee</th>
                  <th>Topic</th>
                  <th>Status</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {mentorships.map((m) => (
                  <tr key={m.id}>
                    <td className="font-semibold text-[#10243D]">{m.mentor_name ?? m.mentor_profile_id ?? "—"}</td>
                    <td>{m.mentee_name ?? m.mentee_profile_id ?? "—"}</td>
                    <td>{m.topic ?? "—"}</td>
                    <td>
                      <StatusBadge status={m.status} />
                    </td>
                    <td>
                      <div className="flex flex-wrap gap-1.5">
                        <button
                          type="button"
                          className="alu-btn alu-btn-sm alu-btn-secondary"
                          onClick={() => void openMentorshipDetail(m.id)}
                        >
                          Open
                        </button>
                        {m.status === "requested" || m.status === "pending" ? (
                          <>
                            <button
                              type="button"
                              className="alu-btn alu-btn-sm alu-btn-primary"
                              onClick={() => void handleRespond(m.id, "accept")}
                            >
                              Accept
                            </button>
                            <button
                              type="button"
                              className="alu-btn alu-btn-sm alu-btn-danger"
                              onClick={() => void handleRespond(m.id, "decline")}
                            >
                              Decline
                            </button>
                          </>
                        ) : null}
                        {m.status === "active" ? (
                          <button
                            type="button"
                            className="alu-btn alu-btn-sm alu-btn-danger"
                            onClick={() => void handleEnd(m.id)}
                          >
                            End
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
      </Panel>

      <ModalShell
        open={Boolean(requestTarget)}
        title={requestTarget ? `Request Mentorship · ${requestTarget.full_name}` : "Request Mentorship"}
        onClose={() => setRequestTarget(null)}
      >
        <form className="space-y-3" onSubmit={(e) => void handleRequestMentorship(e)}>
          <div>
            <label className="alu-label" htmlFor="mr-topic">Mentoring Topic *</label>
            <input id="mr-topic" className="alu-input" required value={reqTopic} onChange={(e) => setReqTopic(e.target.value)} />
          </div>
          <div>
            <label className="alu-label" htmlFor="mr-note">Introduction Note</label>
            <textarea id="mr-note" className="alu-textarea" value={reqNote} onChange={(e) => setReqNote(e.target.value)} />
          </div>
          <button type="submit" className="alu-btn alu-btn-primary">
            Send Request
          </button>
        </form>
      </ModalShell>

      <ModalShell
        open={Boolean(activeMentorship)}
        title="Mentorship Detail & Sessions"
        onClose={() => setActiveMentorship(null)}
      >
        {activeMentorship ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="font-bold text-[#10243D]">
                {activeMentorship.mentor_name ?? "Mentor"} ↔ {activeMentorship.mentee_name ?? "Mentee"}
              </div>
              <StatusBadge status={activeMentorship.status} />
            </div>

            {activeMentorship.status === "active" ? (
              <div className="alu-alert alu-alert-success">
                <div>
                  <strong>Active Dual-Consent Contact:</strong> Mentor:{" "}
                  {activeMentorship.mentor_contact?.email ?? "Hidden"} · Mentee:{" "}
                  {activeMentorship.mentee_contact?.email ?? "Hidden"}
                </div>
              </div>
            ) : (
              <div className="alu-alert alu-alert-warning">
                Contact details are hidden because this mentorship is not currently active.
              </div>
            )}

            {activeMentorship.status === "active" ? (
              <form className="space-y-3 pt-2 border-t border-[#10243D]/10" onSubmit={(e) => void handleLogSession(e)}>
                <div className="alu-label">Log Mentoring Session</div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <input className="alu-input" type="date" required value={sessDate} onChange={(e) => setSessDate(e.target.value)} />
                  <input
                    className="alu-input"
                    type="number"
                    min={5}
                    max={480}
                    value={sessMinutes}
                    onChange={(e) => setSessMinutes(e.target.value)}
                    placeholder="Duration (minutes)"
                  />
                </div>
                <textarea
                  className="alu-textarea"
                  value={sessNotes}
                  onChange={(e) => setSessNotes(e.target.value)}
                  placeholder="Key takeaways or next steps"
                />
                <button type="submit" className="alu-btn alu-btn-primary alu-btn-sm">
                  Log Session
                </button>
              </form>
            ) : null}
          </div>
        ) : null}
      </ModalShell>
    </div>
  );
}
