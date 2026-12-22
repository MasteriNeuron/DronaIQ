"use client";

import { useState } from "react";
import {
  CheckCircle2,
  FileText,
  GraduationCap,
  KeyRound,
  Plus,
  Save,
  Send,
  ShieldCheck,
  Trash2,
  XCircle,
} from "lucide-react";
import {
  AdmissionsApiError,
  GUARDIAN_RELATIONS,
  admFetch,
  humanize,
  validateApplicantToken,
  validatePhone,
  type ApplicationGuardian,
  type PublicApplicantApplication,
} from "@/app/admin/(console)/admissions/_lib/api";
import {
  AdmAlert,
  AdmCard,
  AdmField,
  AdmHero,
  StatusPill,
  m2BtnDanger,
  m2BtnGhost,
  m2BtnGold,
  m2BtnPrimary,
  m2Input,
} from "@/app/admin/(console)/admissions/_components/AdmissionsUI";

const STEPS = [
  "draft",
  "submitted",
  "under_review",
  "shortlisted",
  "offered",
  "accepted",
  "enrolled",
] as const;

export function ApplicantPortal({ tenantSlug, schoolName }: { tenantSlug: string; schoolName: string }) {
  const [token, setToken] = useState("");
  const [activeToken, setActiveToken] = useState("");
  const [app, setApp] = useState<PublicApplicantApplication | null>(null);
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error" | "info"; text: string } | null>(null);

  // Editable application fields (when status === "draft")
  const [fullName, setFullName] = useState("");
  const [dob, setDob] = useState("");
  const [gender, setGender] = useState("");
  const [guardians, setGuardians] = useState<ApplicationGuardian[]>([
    { relationship: "father", full_name: "", phone: "", email: "", occupation: "", is_primary: true },
  ]);
  const [answers, setAnswers] = useState<Record<string, string | number | boolean | null>>({});
  const [offerNote, setOfferNote] = useState("");

  async function loadApplication(tok: string) {
    const tokErr = validateApplicantToken(tok);
    if (tokErr) {
      setFeedback({ tone: "error", text: tokErr });
      return;
    }
    setLoading(true);
    setFeedback(null);
    try {
      const res = await admFetch<{ application: PublicApplicantApplication }>(
        `/api/public/${encodeURIComponent(tenantSlug)}/admissions/application`,
        { method: "GET", applicantToken: tok.trim() },
      );
      const loaded = res.application;
      setApp(loaded);
      setActiveToken(tok.trim());
      setFullName(loaded.applicant?.full_name ?? "");
      setDob(loaded.applicant?.dob ?? "");
      setGender(loaded.applicant?.gender ?? "");
      if (loaded.guardians && loaded.guardians.length > 0) {
        setGuardians(loaded.guardians);
      }
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof AdmissionsApiError ? err.message : "Could not open application." });
    } finally {
      setLoading(false);
    }
  }

  async function handleSaveOrSubmit(submit: boolean) {
    if (!activeToken || !app) return;
    if (!fullName.trim()) {
      setFeedback({ tone: "error", text: "Enter the student's full name." });
      return;
    }
    const primaryCount = guardians.filter((g) => g.is_primary).length;
    if (primaryCount !== 1) {
      setFeedback({ tone: "error", text: "Mark exactly one parent/guardian as primary." });
      return;
    }
    for (const g of guardians) {
      if (!g.full_name.trim()) {
        setFeedback({ tone: "error", text: "Every guardian entry must include a full name." });
        return;
      }
      const pErr = validatePhone(g.phone);
      if (pErr) {
        setFeedback({ tone: "error", text: `${g.full_name}: ${pErr}` });
        return;
      }
    }

    setSubmitting(true);
    setFeedback(null);
    try {
      await admFetch(`/api/public/${encodeURIComponent(tenantSlug)}/admissions/application`, {
        method: "PUT",
        applicantToken: activeToken,
        body: JSON.stringify({
          submit,
          data: {
            applicant: {
              full_name: fullName.trim(),
              dob: dob || undefined,
              gender: gender.trim() || undefined,
            },
            guardians: guardians.map((g) => ({
              relationship: g.relationship,
              full_name: g.full_name.trim(),
              phone: g.phone.trim(),
              email: g.email?.trim() || undefined,
              occupation: g.occupation?.trim() || undefined,
              is_primary: Boolean(g.is_primary),
            })),
            answers,
          },
        }),
      });
      setFeedback({
        tone: "success",
        text: submit ? "Application submitted to the school admissions office." : "Draft saved successfully.",
      });
      await loadApplication(activeToken);
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof AdmissionsApiError ? err.message : "Could not save application." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRespondOffer(accept: boolean) {
    if (!activeToken) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      await admFetch(`/api/public/${encodeURIComponent(tenantSlug)}/admissions/application`, {
        method: "POST",
        applicantToken: activeToken,
        body: JSON.stringify({ accept, note: offerNote.trim() || undefined }),
      });
      setFeedback({
        tone: "success",
        text: accept ? "Seat offer accepted! The admissions office will finalize onboarding." : "Seat offer declined.",
      });
      setOfferNote("");
      await loadApplication(activeToken);
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof AdmissionsApiError ? err.message : "Could not submit offer response." });
    } finally {
      setSubmitting(false);
    }
  }

  const stepIndex = app ? STEPS.indexOf(app.status as (typeof STEPS)[number]) : -1;
  const isDraft = app?.status === "draft";

  return (
    <div className="space-y-6">
      <AdmHero
        eyebrow={`${schoolName} · Admissions`}
        title="Parent Application Portal"
        subtitle="Open your child's secure admission application, complete the online form, track progress, and respond to seat offers."
        icon={<GraduationCap className="h-5 w-5" />}
      />

      {feedback ? (
        <AdmAlert tone={feedback.tone} onDismiss={() => setFeedback(null)}>
          {feedback.text}
        </AdmAlert>
      ) : null}

      {!app ? (
        <AdmCard
          title="Enter your secure application token"
          subtitle="For your family's privacy, your token is transmitted only in an encrypted request header and never in the browser URL."
          icon={<KeyRound className="h-4 w-4" />}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void loadApplication(token);
            }}
            className="space-y-4"
          >
            <AdmField label="43-character secure token" hint="Provided by the school admissions office via SMS, email, or WhatsApp.">
              <input
                value={token}
                onChange={(e) => setToken(e.target.value)}
                placeholder="Paste your 43-character token…"
                className={`${m2Input} font-mono text-xs`}
                required
              />
            </AdmField>
            <button type="submit" disabled={loading} className={m2BtnPrimary}>
              {loading ? "Opening application…" : "Open my application"}
            </button>
          </form>
        </AdmCard>
      ) : (
        <>
          {/* Progress Tracker */}
          <AdmCard
            title={`Application ${app.application_no}`}
            subtitle={`Current status: ${humanize(app.status)}`}
            icon={<ShieldCheck className="h-4 w-4" />}
            action={
              <button
                type="button"
                onClick={() => {
                  setApp(null);
                  setActiveToken("");
                }}
                className={m2BtnGhost}
              >
                Sign out of link
              </button>
            }
          >
            <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-7">
              {STEPS.map((st, idx) => {
                const done = stepIndex >= idx && stepIndex !== -1;
                return (
                  <li
                    key={st}
                    className={`rounded-xl border px-3 py-2.5 text-center text-xs font-medium capitalize ${
                      done
                        ? "border-adm-navy bg-adm-navy text-white"
                        : "border-slate-200 bg-slate-50 text-slate-500"
                    }`}
                  >
                    {humanize(st)}
                  </li>
                );
              })}
            </ol>
          </AdmCard>

          {/* Offer Decision Card */}
          {app.status === "offered" ? (
            <AdmCard
              title="Seat offer ready for your decision"
              subtitle="Accepting this offer confirms your child's seat (subject to application fee completion or waiver)."
              icon={<CheckCircle2 className="h-4 w-4" />}
            >
              <div className="space-y-3">
                <AdmField label="Optional note to admissions office">
                  <input value={offerNote} onChange={(e) => setOfferNote(e.target.value)} className={m2Input} />
                </AdmField>
                <div className="flex flex-wrap gap-2">
                  <button type="button" disabled={submitting} onClick={() => void handleRespondOffer(true)} className={m2BtnGold}>
                    <CheckCircle2 className="h-4 w-4" />
                    Accept seat offer
                  </button>
                  <button type="button" disabled={submitting} onClick={() => void handleRespondOffer(false)} className={m2BtnDanger}>
                    <XCircle className="h-4 w-4" />
                    Decline offer
                  </button>
                </div>
              </div>
            </AdmCard>
          ) : null}

          {/* Application Form */}
          <AdmCard
            title="Student & guardian details"
            subtitle={isDraft ? "Save your progress anytime, then submit when ready." : "This application is locked after submission."}
            icon={<FileText className="h-4 w-4" />}
          >
            <div className="space-y-5">
              <div className="grid gap-3 sm:grid-cols-3">
                <AdmField label="Student full name">
                  <input disabled={!isDraft} value={fullName} onChange={(e) => setFullName(e.target.value)} className={m2Input} required />
                </AdmField>
                <AdmField label="Date of birth">
                  <input type="date" disabled={!isDraft} value={dob} onChange={(e) => setDob(e.target.value)} className={m2Input} />
                </AdmField>
                <AdmField label="Gender (optional)">
                  <input disabled={!isDraft} value={gender} onChange={(e) => setGender(e.target.value)} className={m2Input} />
                </AdmField>
              </div>

              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    Parents / guardians (mark exactly one primary)
                  </span>
                  {isDraft && guardians.length < 4 ? (
                    <button
                      type="button"
                      onClick={() =>
                        setGuardians((prev) => [
                          ...prev,
                          { relationship: "mother", full_name: "", phone: "", email: "", occupation: "", is_primary: false },
                        ])
                      }
                      className={m2BtnGhost}
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add guardian
                    </button>
                  ) : null}
                </div>
                {guardians.map((g, idx) => (
                  <div key={idx} className="grid gap-3 rounded-xl border border-slate-200/80 bg-slate-50/50 p-3.5 sm:grid-cols-6">
                    <AdmField label="Relationship">
                      <select
                        disabled={!isDraft}
                        value={g.relationship}
                        onChange={(e) =>
                          setGuardians((prev) =>
                            prev.map((row, i) =>
                              i === idx
                                ? { ...row, relationship: e.target.value as (typeof GUARDIAN_RELATIONS)[number] }
                                : row,
                            ),
                          )
                        }
                        className={m2Input}
                      >
                        {GUARDIAN_RELATIONS.map((r) => (
                          <option key={r} value={r}>
                            {humanize(r)}
                          </option>
                        ))}
                      </select>
                    </AdmField>
                    <div className="sm:col-span-2">
                      <AdmField label="Full name">
                        <input
                          disabled={!isDraft}
                          value={g.full_name}
                          onChange={(e) =>
                            setGuardians((prev) =>
                              prev.map((row, i) => (i === idx ? { ...row, full_name: e.target.value } : row)),
                            )
                          }
                          className={m2Input}
                        />
                      </AdmField>
                    </div>
                    <AdmField label="Phone">
                      <input
                        disabled={!isDraft}
                        value={g.phone}
                        onChange={(e) =>
                          setGuardians((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, phone: e.target.value } : row)),
                          )
                        }
                        placeholder="+919876543210"
                        className={m2Input}
                      />
                    </AdmField>
                    <AdmField label="Email">
                      <input
                        type="email"
                        disabled={!isDraft}
                        value={g.email ?? ""}
                        onChange={(e) =>
                          setGuardians((prev) =>
                            prev.map((row, i) => (i === idx ? { ...row, email: e.target.value } : row)),
                          )
                        }
                        className={m2Input}
                      />
                    </AdmField>
                    <div className="flex items-end justify-between gap-2">
                      <label className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-700">
                        <input
                          type="radio"
                          name="primaryGuardian"
                          disabled={!isDraft}
                          checked={Boolean(g.is_primary)}
                          onChange={() =>
                            setGuardians((prev) => prev.map((row, i) => ({ ...row, is_primary: i === idx })))
                          }
                        />
                        Primary
                      </label>
                      {isDraft && guardians.length > 1 ? (
                        <button
                          type="button"
                          onClick={() => setGuardians((prev) => prev.filter((_, i) => i !== idx))}
                          className="rounded-lg p-1.5 text-rose-600 hover:bg-rose-50"
                          aria-label="Remove guardian"
                        >
                          <Trash2 className="h-4 w-4" />
                        </button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>

              {/* Dynamic School Form Fields */}
              {app.form && app.form.fields.length > 0 ? (
                <div className="space-y-3">
                  <div className="text-xs font-semibold uppercase tracking-wide text-slate-500">
                    School application questions (v{app.form.version})
                  </div>
                  <div className="grid gap-3 sm:grid-cols-2">
                    {app.form.fields.map((field) => (
                      <AdmField key={field.key} label={`${field.label}${field.required ? " *" : ""}`}>
                        {field.type === "boolean" ? (
                          <label className="inline-flex items-center gap-2 py-2 text-sm text-slate-700">
                            <input
                              type="checkbox"
                              disabled={!isDraft}
                              checked={Boolean(answers[field.key])}
                              onChange={(e) => setAnswers((prev) => ({ ...prev, [field.key]: e.target.checked }))}
                            />
                            Yes
                          </label>
                        ) : field.type === "select" && field.options ? (
                          <select
                            disabled={!isDraft}
                            value={String(answers[field.key] ?? "")}
                            onChange={(e) => setAnswers((prev) => ({ ...prev, [field.key]: e.target.value }))}
                            className={m2Input}
                          >
                            <option value="">Select…</option>
                            {field.options.map((opt) => (
                              <option key={opt} value={opt}>
                                {opt}
                              </option>
                            ))}
                          </select>
                        ) : field.type === "long_text" ? (
                          <textarea
                            rows={2}
                            disabled={!isDraft}
                            value={String(answers[field.key] ?? "")}
                            onChange={(e) => setAnswers((prev) => ({ ...prev, [field.key]: e.target.value }))}
                            className={m2Input}
                          />
                        ) : (
                          <input
                            type={field.type === "number" ? "number" : field.type === "date" ? "date" : "text"}
                            disabled={!isDraft}
                            value={String(answers[field.key] ?? "")}
                            onChange={(e) =>
                              setAnswers((prev) => ({
                                ...prev,
                                [field.key]: field.type === "number" ? Number(e.target.value) : e.target.value,
                              }))
                            }
                            className={m2Input}
                          />
                        )}
                      </AdmField>
                    ))}
                  </div>
                </div>
              ) : null}

              {isDraft ? (
                <div className="flex flex-wrap gap-2.5 pt-2">
                  <button type="button" disabled={submitting} onClick={() => void handleSaveOrSubmit(false)} className={m2BtnGhost}>
                    <Save className="h-4 w-4" />
                    Save draft
                  </button>
                  <button type="button" disabled={submitting} onClick={() => void handleSaveOrSubmit(true)} className={m2BtnPrimary}>
                    <Send className="h-4 w-4" />
                    Submit application
                  </button>
                </div>
              ) : null}
            </div>
          </AdmCard>

          <AdmAlert tone="info">
            <span className="font-medium">Documents & interview schedules:</span> Document verification and entrance
            assessment slots are currently coordinated directly by {schoolName}&apos;s admissions office.{" "}
            <StatusPill tone="neutral" dot={false}>
              Status: {humanize(app.status)}
            </StatusPill>
          </AdmAlert>
        </>
      )}
    </div>
  );
}
