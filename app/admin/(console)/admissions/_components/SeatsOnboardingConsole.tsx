"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Building2,
  CheckCircle2,
  FileCheck2,
  RefreshCw,
  Settings,
  ShieldAlert,
  UserCheck,
} from "lucide-react";
import type { AdmissionsDirectory } from "../_lib/directory";
import {
  AdmissionsApiError,
  admFetch,
  canEnrollRole,
  formatDateTime,
  formatPaise,
  humanize,
  labelOf,
  validateSnakeKey,
  type DashboardData,
} from "../_lib/api";
import {
  AdmAlert,
  AdmCard,
  AdmEmpty,
  AdmField,
  AdmSkeleton,
  AdmTable,
  AdmTd,
  SegmentedTabs,
  StatusPill,
  m2BtnDangerSolid,
  m2BtnGhost,
  m2BtnPrimary,
  m2Input,
  type PillTone,
} from "./AdmissionsUI";

type TabId = "seats" | "offers" | "onboarding" | "settings";

function statusTone(status: string): PillTone {
  if (status === "accepted" || status === "completed") return "ok";
  if (status === "offered" || status === "pending" || status === "claimed") return "warn";
  if (status === "declined" || status === "expired" || status === "withdrawn" || status === "dead") return "bad";
  return "neutral";
}

export function SeatsOnboardingConsole({ role, directory }: { role: string; directory: AdmissionsDirectory }) {
  const canEnroll = canEnrollRole(role);
  const [tab, setTab] = useState<TabId>("seats");
  const [seats, setSeats] = useState<DashboardData["seats"]>([]);
  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error" | "info"; text: string } | null>(null);

  // Seat Matrix Editor
  const [seatSession, setSeatSession] = useState(directory.sessions.find((s) => s.is_current)?.id ?? directory.sessions[0]?.id ?? "");
  const [seatClass, setSeatClass] = useState(directory.classes[0]?.id ?? "");
  const [seatCategory, setSeatCategory] = useState("general");
  const [seatCount, setSeatCount] = useState(30);

  // Settings
  const [feeRupees, setFeeRupees] = useState(String(Math.round(directory.settings.application_fee_paise / 100)));
  const [offerHours, setOfferHours] = useState(String(directory.settings.offer_valid_hours));
  const [linkHours, setLinkHours] = useState(String(directory.settings.applicant_link_hours));

  // DPDP Erasure
  const [eraseTarget, setEraseTarget] = useState<"application" | "lead">("application");
  const [eraseId, setEraseId] = useState("");
  const [eraseReason, setEraseReason] = useState("");

  const loadSeats = useCallback(async () => {
    setLoading(true);
    try {
      const url = seatSession
        ? `/api/v1/admissions-crm/dashboard?session=${encodeURIComponent(seatSession)}`
        : "/api/v1/admissions-crm/dashboard";
      const res = await admFetch<DashboardData>(url);
      setSeats(res.seats ?? []);
    } catch (e) {
      setFeedback({ tone: "error", text: e instanceof AdmissionsApiError ? e.message : "Could not load seat availability." });
    } finally {
      setLoading(false);
    }
  }, [seatSession]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadSeats();
    });
    return () => {
      active = false;
    };
  }, [loadSeats]);

  async function handleSaveSeats(e: React.FormEvent) {
    e.preventDefault();
    const catErr = validateSnakeKey(seatCategory);
    if (catErr) {
      setFeedback({ tone: "error", text: `Category: ${catErr}` });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      await admFetch("/api/v1/admissions-crm/seats", {
        method: "PUT",
        body: JSON.stringify({
          session: seatSession,
          class: seatClass,
          category: seatCategory.trim(),
          seats: Number(seatCount),
        }),
      });
      setFeedback({ tone: "success", text: "Class seat capacity updated." });
      await loadSeats();
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof AdmissionsApiError ? err.message : "Could not update seats." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    try {
      await admFetch("/api/v1/admissions-crm/settings", {
        method: "PUT",
        body: JSON.stringify({
          application_fee_paise: Math.max(0, Math.round(Number(feeRupees || 0) * 100)),
          offer_valid_hours: Number(offerHours),
          applicant_link_hours: Number(linkHours),
        }),
      });
      setFeedback({ tone: "success", text: "Admissions settings saved." });
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof AdmissionsApiError ? err.message : "Could not save settings." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleErase(e: React.FormEvent) {
    e.preventDefault();
    if (!eraseId.trim() || !eraseReason.trim()) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      await admFetch("/api/v1/admissions-crm/privacy/erase", {
        method: "POST",
        body: JSON.stringify({
          [eraseTarget]: eraseId.trim(),
          reason: eraseReason.trim(),
        }),
      });
      setFeedback({ tone: "success", text: "Personal data erased per DPDP request." });
      setEraseId("");
      setEraseReason("");
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof AdmissionsApiError ? err.message : "Erasure failed." });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedTabs
          ariaLabel="Seats, offers, and onboarding sections"
          value={tab}
          onChange={setTab}
          items={[
            { id: "seats", label: "Seat matrix", icon: <Building2 className="h-4 w-4" />, count: seats.length },
            { id: "offers", label: "Offer letters", icon: <FileCheck2 className="h-4 w-4" />, count: directory.offers.length },
            { id: "onboarding", label: "SIS onboarding", icon: <UserCheck className="h-4 w-4" />, count: directory.handoffs.length },
            { id: "settings", label: "Settings & privacy", icon: <Settings className="h-4 w-4" /> },
          ]}
        />
        <button type="button" onClick={() => void loadSeats()} className={m2BtnGhost} disabled={loading}>
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          Refresh
        </button>
      </div>

      {feedback ? (
        <AdmAlert tone={feedback.tone} onDismiss={() => setFeedback(null)}>
          {feedback.text}
        </AdmAlert>
      ) : null}

      {tab === "seats" ? (
        <div className="grid gap-6 lg:grid-cols-3">
          <AdmCard
            title="Class-wise seat availability"
            subtitle="Live seats, held offers/enrolments, and active waitlist"
            icon={<Building2 className="h-4 w-4" />}
            className="lg:col-span-2"
          >
            {loading ? (
              <AdmSkeleton rows={4} />
            ) : seats.length === 0 ? (
              <AdmEmpty title="No seats configured for this session" />
            ) : (
              <AdmTable head={["Class", "Category", "Capacity", "Utilization", "Waitlist"]}>
                {seats.map((s, idx) => {
                  const pct = s.seats > 0 ? Math.min(100, Math.round((s.held / s.seats) * 100)) : 0;
                  const open = Math.max(0, s.seats - s.held);
                  return (
                    <tr key={`${s.class_id}-${s.category}-${idx}`} className="hover:bg-slate-50/70">
                      <AdmTd className="font-medium text-adm-navy">{labelOf(directory.classLabels, s.class_id)}</AdmTd>
                      <AdmTd className="capitalize text-xs text-slate-600">{humanize(s.category)}</AdmTd>
                      <AdmTd className="tabular-nums text-xs text-slate-700">
                        {s.held} / {s.seats} ({open} open)
                      </AdmTd>
                      <AdmTd>
                        <div className="w-28">
                          <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                            <div
                              className={`h-full rounded-full ${pct >= 95 ? "bg-rose-500" : pct >= 75 ? "bg-amber-500" : "bg-emerald-500"}`}
                              style={{ width: `${pct}%` }}
                            />
                          </div>
                        </div>
                      </AdmTd>
                      <AdmTd>
                        <StatusPill tone={s.waiting > 0 ? "warn" : "neutral"}>{s.waiting}</StatusPill>
                      </AdmTd>
                    </tr>
                  );
                })}
              </AdmTable>
            )}
          </AdmCard>

          <AdmCard
            title="Set class seat capacity"
            subtitle={canEnroll ? "Principal / admissions:enroll permission" : "Requires Principal role"}
            icon={<CheckCircle2 className="h-4 w-4" />}
          >
            <form onSubmit={handleSaveSeats} className="space-y-3.5">
              <AdmField label="Session">
                <select disabled={!canEnroll} value={seatSession} onChange={(e) => setSeatSession(e.target.value)} className={m2Input}>
                  {directory.sessions.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </AdmField>
              <AdmField label="Class">
                <select disabled={!canEnroll} value={seatClass} onChange={(e) => setSeatClass(e.target.value)} className={m2Input}>
                  {directory.classes.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </AdmField>
              <AdmField label="Category (snake_case)">
                <input
                  disabled={!canEnroll}
                  value={seatCategory}
                  onChange={(e) => setSeatCategory(e.target.value)}
                  placeholder="general"
                  className={`${m2Input} font-mono text-xs`}
                  required
                />
              </AdmField>
              <AdmField label="Total seats">
                <input
                  type="number"
                  min={0}
                  max={5000}
                  disabled={!canEnroll}
                  value={seatCount}
                  onChange={(e) => setSeatCount(Number(e.target.value))}
                  className={m2Input}
                  required
                />
              </AdmField>
              <button type="submit" disabled={!canEnroll || submitting} className={m2BtnPrimary}>
                Save seat limit
              </button>
            </form>
          </AdmCard>
        </div>
      ) : null}

      {tab === "offers" ? (
        <AdmCard
          title="Issued seat offers & confirmations"
          subtitle="Tracks offer status, expiry deadlines, and parent/staff confirmations"
          icon={<FileCheck2 className="h-4 w-4" />}
        >
          {directory.offers.length === 0 ? (
            <AdmEmpty title="No seat offers issued yet" description="Issue offers from Applications & Docs or via Merit Allocation." />
          ) : (
            <AdmTable head={["Application", "Category", "Status", "Expires", "Issued"]}>
              {directory.offers.map((o) => (
                <tr key={o.id} className="hover:bg-slate-50/70">
                  <AdmTd className="font-medium text-adm-navy">{labelOf(directory.appLabels, o.application_id)}</AdmTd>
                  <AdmTd className="capitalize text-xs text-slate-600">{humanize(o.category)}</AdmTd>
                  <AdmTd>
                    <StatusPill tone={statusTone(o.status)}>{humanize(o.status)}</StatusPill>
                  </AdmTd>
                  <AdmTd className="text-xs text-slate-500">{formatDateTime(o.expires_at)}</AdmTd>
                  <AdmTd className="text-xs text-slate-500">{formatDateTime(o.created_at)}</AdmTd>
                </tr>
              ))}
            </AdmTable>
          )}
        </AdmCard>
      ) : null}

      {tab === "onboarding" ? (
        <AdmCard
          title="Student onboarding handoff queue (Module 3)"
          subtitle="Approved enrolments enter the durable sis.admission_handoff.v1 queue; completion requires the Module 3 SIS port"
          icon={<UserCheck className="h-4 w-4" />}
        >
          {directory.handoffs.length === 0 ? (
            <AdmEmpty
              title="No student handoffs queued yet"
              description="Approve enrolment on an accepted application to enqueue student onboarding."
            />
          ) : (
            <AdmTable head={["Application", "Handoff Status", "Attempts", "Last Error", "Queued"]}>
              {directory.handoffs.map((h) => (
                <tr key={h.id} className="hover:bg-slate-50/70">
                  <AdmTd className="font-medium text-adm-navy">{labelOf(directory.appLabels, h.application_id)}</AdmTd>
                  <AdmTd>
                    <StatusPill tone={statusTone(h.status)}>{humanize(h.status)}</StatusPill>
                  </AdmTd>
                  <AdmTd className="tabular-nums text-xs text-slate-700">{h.attempts}</AdmTd>
                  <AdmTd className="text-xs text-slate-500">{h.last_error ?? "—"}</AdmTd>
                  <AdmTd className="text-xs text-slate-500">{formatDateTime(h.created_at)}</AdmTd>
                </tr>
              ))}
            </AdmTable>
          )}
        </AdmCard>
      ) : null}

      {tab === "settings" ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <AdmCard
            title="Admissions policy settings"
            subtitle={`Current application fee: ${formatPaise(directory.settings.application_fee_paise)}`}
            icon={<Settings className="h-4 w-4" />}
          >
            <form onSubmit={handleSaveSettings} className="space-y-3.5">
              <AdmField label="Application fee (INR)">
                <input
                  type="number"
                  min={0}
                  max={100000}
                  disabled={!canEnroll}
                  value={feeRupees}
                  onChange={(e) => setFeeRupees(e.target.value)}
                  className={m2Input}
                />
              </AdmField>
              <AdmField label="Offer validity window (hours, 1–720)">
                <input
                  type="number"
                  min={1}
                  max={720}
                  disabled={!canEnroll}
                  value={offerHours}
                  onChange={(e) => setOfferHours(e.target.value)}
                  className={m2Input}
                />
              </AdmField>
              <AdmField label="Parent application link TTL (hours, 1–720)">
                <input
                  type="number"
                  min={1}
                  max={720}
                  disabled={!canEnroll}
                  value={linkHours}
                  onChange={(e) => setLinkHours(e.target.value)}
                  className={m2Input}
                />
              </AdmField>
              {canEnroll ? (
                <button type="submit" disabled={submitting} className={m2BtnPrimary}>
                  Save settings
                </button>
              ) : null}
            </form>
          </AdmCard>

          <AdmCard
            title="DPDP personal data erasure"
            subtitle="Principal-only irreversible blanking of non-enrolled lead or application PII"
            icon={<ShieldAlert className="h-4 w-4" />}
          >
            <form onSubmit={handleErase} className="space-y-3.5">
              <AdmField label="Subject type">
                <select
                  disabled={!canEnroll}
                  value={eraseTarget}
                  onChange={(e) => setEraseTarget(e.target.value as "application" | "lead")}
                  className={m2Input}
                >
                  <option value="application">Application UUID</option>
                  <option value="lead">Lead UUID</option>
                </select>
              </AdmField>
              <AdmField label="Record UUID">
                <input
                  disabled={!canEnroll}
                  value={eraseId}
                  onChange={(e) => setEraseId(e.target.value)}
                  placeholder="00000000-0000-0000-0000-000000000000"
                  className={`${m2Input} font-mono text-xs`}
                  required
                />
              </AdmField>
              <AdmField label="Written erasure reason">
                <input
                  disabled={!canEnroll}
                  value={eraseReason}
                  onChange={(e) => setEraseReason(e.target.value)}
                  placeholder="Parent DPDP erasure request #…"
                  className={m2Input}
                  required
                />
              </AdmField>
              {canEnroll ? (
                <button type="submit" disabled={submitting} className={m2BtnDangerSolid}>
                  Erase personal data
                </button>
              ) : null}
            </form>
          </AdmCard>
        </div>
      ) : null}
    </div>
  );
}
