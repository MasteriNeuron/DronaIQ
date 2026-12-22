"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Bell,
  CheckCircle2,
  FileCheck2,
  Link as LinkIcon,
  Plus,
  RefreshCw,
  Send,
  Settings,
  ShieldCheck,
} from "lucide-react";
import type { FamilyDirectory } from "../_lib/directory";
import {
  FamilyApiError,
  famFetch,
  formatDateTime,
  humanize,
  isPrincipalRole,
  labelOf,
  makeIdempotencyKey,
  validatePrivateStorageKey,
  validateSha256,
  type AdapterRow,
  type ConsentLedgerRow,
  type ConsentNoticeRow,
  type ConsentRequestRow,
  type DispatchRow,
} from "../_lib/api";
import {
  FamilyAlert,
  FamilyCard,
  FamilyEmpty,
  FamilyField,
  FamilyModal,
  FamilySkeleton,
  FamilyTable,
  FamilyTd,
  SegmentedTabs,
  StatusPill,
  m4BtnDanger,
  m4BtnGhost,
  m4BtnGold,
  m4BtnPrimary,
  m4Input,
  type PillTone,
} from "./FamilyUI";

type TabId = "notices" | "ledger" | "comms" | "settings";

function statusTone(status: string): PillTone {
  if (status === "published" || status === "granted" || status === "sent" || status === "acknowledged" || status === "available") {
    return "ok";
  }
  if (status === "draft" || status === "pending" || status === "queued") return "warn";
  if (status === "denied" || status === "revoked" || status === "failed" || status === "expired" || status === "unavailable") {
    return "bad";
  }
  return "neutral";
}

export function ConsentConsole({ role, directory }: { role: string; directory: FamilyDirectory }) {
  const principal = isPrincipalRole(role);
  const [tab, setTab] = useState<TabId>("notices");

  const [notices, setNotices] = useState<ConsentNoticeRow[]>([]);
  const [requests, setRequests] = useState<ConsentRequestRow[]>([]);
  const [ledger, setLedger] = useState<ConsentLedgerRow[]>([]);
  const [dispatches, setDispatches] = useState<DispatchRow[]>([]);
  const [settingsConfig, setSettingsConfig] = useState<Record<string, unknown>>({});
  const [settingsVersion, setSettingsVersion] = useState(0);
  const [adapters, setAdapters] = useState<AdapterRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error" | "info"; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Draft Consent Notice modal
  const [showNewNotice, setShowNewNotice] = useState(false);
  const [ntPurpose, setNtPurpose] = useState("field_trip");
  const [ntTitle, setNtTitle] = useState("");
  const [ntSummary, setNtSummary] = useState("");
  const [ntSha, setNtSha] = useState("");
  const [ntScopeKind, setNtScopeKind] = useState<"standing" | "event">("standing");
  const [ntValidityDays, setNtValidityDays] = useState("365");

  // Request Consent modal
  const [showReqConsent, setShowReqConsent] = useState(false);
  const [rqStudentId, setRqStudentId] = useState(directory.students[0]?.id ?? "");
  const [rqGuardianId, setRqGuardianId] = useState("");
  const [rqPurpose, setRqPurpose] = useState("field_trip");
  const [rqScopeRef, setRqScopeRef] = useState("");
  const [rqExpiresDays, setRqExpiresDays] = useState(14);

  // Offline Consent modal
  const [showOffline, setShowOffline] = useState(false);
  const [offStudentId, setOffStudentId] = useState(directory.students[0]?.id ?? "");
  const [offGuardianId, setOffGuardianId] = useState(directory.guardians[0]?.id ?? "");
  const [offPurpose, setOffPurpose] = useState("field_trip");
  const [offScopeRef, setOffScopeRef] = useState("");
  const [offDecision, setOffDecision] = useState<"granted" | "denied">("granted");
  const [offEvidenceRef, setOffEvidenceRef] = useState("");
  const [offValidDays, setOffValidDays] = useState("365");

  // Chain verification
  const [chainStudentId, setChainStudentId] = useState(directory.students[0]?.id ?? "");
  const [chainResult, setChainResult] = useState<Record<string, unknown> | null>(null);

  // Send Family Notice modal
  const [showSendNotice, setShowSendNotice] = useState(false);
  const [snStudentId, setSnStudentId] = useState(directory.students[0]?.id ?? "");
  const [snGuardianId, setSnGuardianId] = useState("");
  const [snTemplateKey, setSnTemplateKey] = useState("family.general_notice");
  const [snMessage, setSnMessage] = useState("");
  const [snRequiresAck, setSnRequiresAck] = useState(true);
  const [snAckHours, setSnAckHours] = useState("48");

  // Editable settings
  const [maxGuardians, setMaxGuardians] = useState(4);
  const [maxEmergency, setMaxEmergency] = useState(5);
  const [maxPickup, setMaxPickup] = useState(5);
  const [pickupMaxDays, setPickupMaxDays] = useState(365);
  const [ackDeadlineHours, setAckDeadlineHours] = useState(48);
  const [disputeMode, setDisputeMode] = useState<"suspend" | "keep">("suspend");
  const [pickupOnVerify, setPickupOnVerify] = useState(true);
  const [accessLogAllows, setAccessLogAllows] = useState(false);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const base = await Promise.all([
        famFetch<{ items: ConsentNoticeRow[] }>("/api/v1/family/guardians/lists/consent_notices?limit=150"),
        famFetch<{ items: ConsentRequestRow[] }>("/api/v1/family/guardians/lists/consent_requests?limit=150"),
        famFetch<{ items: ConsentLedgerRow[] }>("/api/v1/family/guardians/lists/consents?limit=200"),
        famFetch<{ items: DispatchRow[] }>("/api/v1/family/guardians/lists/dispatches?limit=150"),
        famFetch<{ config: Record<string, unknown>; version: number }>("/api/v1/family/guardians/settings"),
      ]);
      setNotices(base[0].items ?? []);
      setRequests(base[1].items ?? []);
      setLedger(base[2].items ?? []);
      setDispatches(base[3].items ?? []);
      const cfg = base[4].config ?? {};
      setSettingsConfig(cfg);
      setSettingsVersion(base[4].version ?? 0);
      if (typeof cfg.max_guardians_per_student === "number") setMaxGuardians(cfg.max_guardians_per_student);
      if (typeof cfg.max_emergency_contacts === "number") setMaxEmergency(cfg.max_emergency_contacts);
      if (typeof cfg.max_pickup_persons === "number") setMaxPickup(cfg.max_pickup_persons);
      if (typeof cfg.pickup_max_validity_days === "number") setPickupMaxDays(cfg.pickup_max_validity_days);
      if (typeof cfg.ack_deadline_hours === "number") setAckDeadlineHours(cfg.ack_deadline_hours);
      if (cfg.dispute_access_mode === "suspend" || cfg.dispute_access_mode === "keep") {
        setDisputeMode(cfg.dispute_access_mode);
      }
      if (typeof cfg.pickup_on_verify === "boolean") setPickupOnVerify(cfg.pickup_on_verify);
      if (typeof cfg.access_log_allows === "boolean") setAccessLogAllows(cfg.access_log_allows);

      if (principal) {
        const adp = await famFetch<{ items: AdapterRow[] }>("/api/v1/family/guardians/lists/adapters?limit=50");
        setAdapters(adp.items ?? []);
      }
    } catch (e) {
      setError(e instanceof FamilyApiError ? e.message : "Could not load consent & communication records.");
    } finally {
      setLoading(false);
    }
  }, [principal]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadAll();
    });
    return () => {
      active = false;
    };
  }, [loadAll]);

  async function handleCreateNotice(e: React.FormEvent) {
    e.preventDefault();
    const shaErr = validateSha256(ntSha);
    if (shaErr) {
      setFeedback({ tone: "error", text: shaErr });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      await famFetch("/api/v1/family/guardians/consent-notices", {
        method: "POST",
        body: JSON.stringify({
          purpose: ntPurpose.trim(),
          title: ntTitle.trim(),
          summary: ntSummary.trim(),
          text_sha256: ntSha.trim().toLowerCase(),
          scope_kind: ntScopeKind,
          validity_days: ntValidityDays ? Number(ntValidityDays) : null,
        }),
      });
      setFeedback({ tone: "success", text: "Draft consent notice created." });
      setShowNewNotice(false);
      setNtTitle("");
      setNtSummary("");
      setNtSha("");
      await loadAll();
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof FamilyApiError ? err.message : "Could not create consent notice." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handlePublishNotice(id: string) {
    setSubmitting(true);
    setFeedback(null);
    try {
      await famFetch(`/api/v1/family/guardians/consent-notices/${id}/publish`, { method: "POST" });
      setFeedback({ tone: "success", text: "Consent notice published." });
      await loadAll();
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof FamilyApiError ? err.message : "Could not publish notice." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRequestConsent(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    try {
      await famFetch("/api/v1/family/guardians/consent-requests", {
        method: "POST",
        body: JSON.stringify({
          student_id: rqStudentId,
          guardian_id: rqGuardianId || null,
          purpose: rqPurpose.trim(),
          scope_ref: rqScopeRef.trim() || null,
          expires_in_days: Number(rqExpiresDays),
          idempotency_key: makeIdempotencyKey("creq"),
        }),
      });
      setFeedback({ tone: "success", text: "Digital consent request sent to parent portal." });
      setShowReqConsent(false);
      setRqScopeRef("");
      await loadAll();
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof FamilyApiError ? err.message : "Could not send consent request." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRecordOffline(e: React.FormEvent) {
    e.preventDefault();
    const keyErr = validatePrivateStorageKey(offEvidenceRef);
    if (keyErr) {
      setFeedback({ tone: "error", text: keyErr });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      await famFetch("/api/v1/family/guardians/consents/offline", {
        method: "POST",
        body: JSON.stringify({
          student_id: offStudentId,
          guardian_id: offGuardianId,
          purpose: offPurpose.trim(),
          scope_ref: offScopeRef.trim() || null,
          decision: offDecision,
          evidence_ref: offEvidenceRef.trim(),
          valid_days: offValidDays ? Number(offValidDays) : null,
        }),
      });
      setFeedback({ tone: "success", text: "Offline signed consent recorded to hash-chained ledger." });
      setShowOffline(false);
      setOffEvidenceRef("");
      await loadAll();
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof FamilyApiError ? err.message : "Could not record offline consent." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleVerifyChain() {
    if (!chainStudentId) return;
    setSubmitting(true);
    setChainResult(null);
    try {
      const res = await famFetch<Record<string, unknown>>(
        `/api/v1/family/guardians/students/${chainStudentId}/consent-chain`,
      );
      setChainResult(res);
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof FamilyApiError ? err.message : "Chain verification failed." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSendNotice(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    try {
      await famFetch(`/api/v1/family/guardians/students/${snStudentId}/notices`, {
        method: "POST",
        body: JSON.stringify({
          guardian_id: snGuardianId || null,
          template_key: snTemplateKey.trim(),
          payload: snMessage.trim() ? { message: snMessage.trim() } : {},
          requires_ack: snRequiresAck,
          ack_hours: snRequiresAck && snAckHours ? Number(snAckHours) : null,
          idempotency_key: makeIdempotencyKey("notice"),
        }),
      });
      setFeedback({ tone: "success", text: "Family notice queued for delivery." });
      setShowSendNotice(false);
      setSnMessage("");
      await loadAll();
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof FamilyApiError ? err.message : "Could not send family notice." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveSettings(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    try {
      await famFetch("/api/v1/family/guardians/settings", {
        method: "PUT",
        body: JSON.stringify({
          max_guardians_per_student: maxGuardians,
          max_emergency_contacts: maxEmergency,
          max_pickup_persons: maxPickup,
          pickup_max_validity_days: pickupMaxDays,
          ack_deadline_hours: ackDeadlineHours,
          dispute_access_mode: disputeMode,
          pickup_on_verify: pickupOnVerify,
          access_log_allows: accessLogAllows,
        }),
      });
      setFeedback({ tone: "success", text: "Module 4 settings updated." });
      await loadAll();
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof FamilyApiError ? err.message : "Could not save settings." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleToggleAdapter(adapter: AdapterRow) {
    setSubmitting(true);
    setFeedback(null);
    const nextStatus = adapter.status === "available" ? "unavailable" : "available";
    try {
      await famFetch(`/api/v1/family/guardians/adapters/${encodeURIComponent(adapter.adapter_key)}`, {
        method: "PUT",
        body: JSON.stringify({
          status: nextStatus,
          contract_version: adapter.contract_version || "v1",
          note: adapter.note,
        }),
      });
      setFeedback({ tone: "success", text: `Adapter ${adapter.adapter_key} marked ${nextStatus}.` });
      await loadAll();
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof FamilyApiError ? err.message : "Could not update adapter." });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedTabs
          ariaLabel="Consent and communication sections"
          value={tab}
          onChange={setTab}
          items={[
            { id: "notices", label: "Notices & requests", icon: <FileCheck2 className="h-4 w-4" />, count: notices.length },
            { id: "ledger", label: "Consent ledger", icon: <ShieldCheck className="h-4 w-4" />, count: ledger.length },
            { id: "comms", label: "Family dispatches", icon: <Bell className="h-4 w-4" />, count: dispatches.length },
            { id: "settings", label: "Settings & adapters", icon: <Settings className="h-4 w-4" /> },
          ]}
        />
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => void loadAll()} className={m4BtnGhost} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
          {tab === "notices" ? (
            <>
              <button type="button" onClick={() => setShowOffline(true)} className={m4BtnGhost}>
                Record offline
              </button>
              <button type="button" onClick={() => setShowReqConsent(true)} className={m4BtnGold}>
                <Send className="h-4 w-4" />
                Request consent
              </button>
              <button type="button" onClick={() => setShowNewNotice(true)} className={m4BtnPrimary}>
                <Plus className="h-4 w-4" />
                Draft notice
              </button>
            </>
          ) : null}
          {tab === "comms" ? (
            <button type="button" onClick={() => setShowSendNotice(true)} className={m4BtnPrimary}>
              <Send className="h-4 w-4" />
              Send family notice
            </button>
          ) : null}
        </div>
      </div>

      {feedback ? (
        <FamilyAlert tone={feedback.tone} onDismiss={() => setFeedback(null)}>
          {feedback.text}
        </FamilyAlert>
      ) : null}
      {error ? <FamilyAlert tone="error">{error}</FamilyAlert> : null}

      {tab === "notices" ? (
        <div className="space-y-6">
          <FamilyCard
            title="Versioned consent notices"
            subtitle="Draft notices and publish via Principal role before requesting digital consent"
            icon={<FileCheck2 className="h-4 w-4" />}
          >
            {loading ? (
              <FamilySkeleton rows={3} />
            ) : notices.length === 0 ? (
              <FamilyEmpty icon={<FileCheck2 className="h-5 w-5" />} title="No consent notices drafted yet" />
            ) : (
              <FamilyTable head={["Purpose & Version", "Title", "Scope", "Validity", "Status", ""]}>
                {notices.map((n) => (
                  <tr key={n.id} className="hover:bg-slate-50/70">
                    <FamilyTd>
                      <div className="font-mono text-xs font-semibold text-adm-navy">{n.purpose}</div>
                      <div className="text-[11px] text-slate-400">v{n.version}</div>
                    </FamilyTd>
                    <FamilyTd>
                      <div className="font-medium text-slate-900">{n.title}</div>
                      <div className="line-clamp-1 text-xs text-slate-500">{n.summary}</div>
                    </FamilyTd>
                    <FamilyTd className="capitalize text-xs text-slate-600">{n.scope_kind}</FamilyTd>
                    <FamilyTd className="text-xs text-slate-600">
                      {n.validity_days ? `${n.validity_days} days` : "No expiry"}
                    </FamilyTd>
                    <FamilyTd>
                      <StatusPill tone={statusTone(n.status)}>{n.status}</StatusPill>
                    </FamilyTd>
                    <FamilyTd className="text-right">
                      {n.status === "draft" && principal ? (
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => void handlePublishNotice(n.id)}
                          className={m4BtnGold}
                        >
                          Publish
                        </button>
                      ) : null}
                    </FamilyTd>
                  </tr>
                ))}
              </FamilyTable>
            )}
          </FamilyCard>

          <FamilyCard
            title="Consent requests"
            subtitle="Pending and completed digital consent requests sent to verified guardians"
            icon={<Send className="h-4 w-4" />}
          >
            {loading ? (
              <FamilySkeleton rows={3} />
            ) : requests.length === 0 ? (
              <FamilyEmpty icon={<Send className="h-5 w-5" />} title="No consent requests issued" />
            ) : (
              <FamilyTable head={["Student", "Guardian", "Purpose", "Status", "Expires"]}>
                {requests.map((r) => (
                  <tr key={r.id} className="hover:bg-slate-50/70">
                    <FamilyTd className="font-medium text-adm-navy">
                      {labelOf(directory.studentLabels, r.student_id)}
                    </FamilyTd>
                    <FamilyTd className="text-slate-700">
                      {r.guardian_id ? labelOf(directory.guardianLabels, r.guardian_id) : "Any eligible guardian"}
                    </FamilyTd>
                    <FamilyTd>
                      <span className="font-mono text-xs text-slate-800">{r.purpose}</span>
                      {r.scope_ref ? <span className="ml-1.5 text-xs text-slate-400">({r.scope_ref})</span> : null}
                    </FamilyTd>
                    <FamilyTd>
                      <StatusPill tone={statusTone(r.status)}>{r.status}</StatusPill>
                    </FamilyTd>
                    <FamilyTd className="text-xs text-slate-500">{formatDateTime(r.expires_at)}</FamilyTd>
                  </tr>
                ))}
              </FamilyTable>
            )}
          </FamilyCard>
        </div>
      ) : null}

      {tab === "ledger" ? (
        <div className="space-y-6">
          <FamilyCard
            title="Tamper-evident consent chain verifier"
            subtitle="Cryptographically verifies every receipt hash in a student's consent ledger"
            icon={<LinkIcon className="h-4 w-4" />}
          >
            <div className="flex flex-wrap items-end gap-3">
              <div className="min-w-[220px] flex-1">
                <FamilyField label="Student">
                  <select
                    value={chainStudentId}
                    onChange={(e) => setChainStudentId(e.target.value)}
                    className={m4Input}
                  >
                    <option value="">Select student…</option>
                    {directory.students.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.full_name}
                      </option>
                    ))}
                  </select>
                </FamilyField>
              </div>
              <button
                type="button"
                disabled={submitting || !chainStudentId}
                onClick={() => void handleVerifyChain()}
                className={m4BtnPrimary}
              >
                <CheckCircle2 className="h-4 w-4" />
                Verify hash chain
              </button>
            </div>
            {chainResult ? (
              <pre className="mt-4 overflow-auto rounded-xl border border-slate-200 bg-slate-50/90 p-3.5 text-xs text-slate-700">
                {JSON.stringify(chainResult, null, 2)}
              </pre>
            ) : null}
          </FamilyCard>

          <FamilyCard
            title="Immutable consent ledger"
            subtitle="Append-only DPDP consent receipts (digital and offline signed)"
            icon={<ShieldCheck className="h-4 w-4" />}
          >
            {loading ? (
              <FamilySkeleton rows={4} />
            ) : ledger.length === 0 ? (
              <FamilyEmpty icon={<ShieldCheck className="h-5 w-5" />} title="No consent ledger entries yet" />
            ) : (
              <FamilyTable head={["Student", "Guardian", "Purpose", "Decision", "Method", "Receipt Hash", "Recorded"]}>
                {ledger.map((row) => (
                  <tr key={row.id} className="hover:bg-slate-50/70">
                    <FamilyTd className="font-medium text-adm-navy">
                      {labelOf(directory.studentLabels, row.student_id)}
                    </FamilyTd>
                    <FamilyTd className="text-slate-700">
                      {labelOf(directory.guardianLabels, row.guardian_id)}
                    </FamilyTd>
                    <FamilyTd className="font-mono text-xs text-slate-800">
                      {row.purpose} (v{row.notice_version})
                    </FamilyTd>
                    <FamilyTd>
                      <StatusPill tone={statusTone(row.decision)}>{row.decision}</StatusPill>
                    </FamilyTd>
                    <FamilyTd className="capitalize text-xs text-slate-600">{humanize(row.method)}</FamilyTd>
                    <FamilyTd className="font-mono text-xs text-slate-500">{row.receipt_hash.slice(0, 14)}…</FamilyTd>
                    <FamilyTd className="text-xs text-slate-500">{formatDateTime(row.created_at)}</FamilyTd>
                  </tr>
                ))}
              </FamilyTable>
            )}
          </FamilyCard>
        </div>
      ) : null}

      {tab === "comms" ? (
        <FamilyCard
          title="Family notice dispatches"
          subtitle="Tracks delivery and guardian acknowledgement deadlines across Module 18 handoff"
          icon={<Bell className="h-4 w-4" />}
        >
          {loading ? (
            <FamilySkeleton rows={4} />
          ) : dispatches.length === 0 ? (
            <FamilyEmpty
              icon={<Bell className="h-5 w-5" />}
              title="No family notices dispatched"
              description="Send a notice to verified guardians with optional acknowledgement tracking."
            />
          ) : (
            <FamilyTable head={["Student", "Guardian", "Template", "Delivery", "Acknowledgement", "Sent"]}>
              {dispatches.map((d) => (
                <tr key={d.id} className="hover:bg-slate-50/70">
                  <FamilyTd className="font-medium text-adm-navy">
                    {labelOf(directory.studentLabels, d.student_id)}
                  </FamilyTd>
                  <FamilyTd className="text-slate-700">{labelOf(directory.guardianLabels, d.guardian_id)}</FamilyTd>
                  <FamilyTd className="font-mono text-xs text-slate-700">{d.template_key}</FamilyTd>
                  <FamilyTd>
                    <StatusPill tone={statusTone(d.status)}>{d.status}</StatusPill>
                  </FamilyTd>
                  <FamilyTd>
                    <StatusPill tone={statusTone(d.ack_state)}>{humanize(d.ack_state)}</StatusPill>
                  </FamilyTd>
                  <FamilyTd className="text-xs text-slate-500">{formatDateTime(d.created_at)}</FamilyTd>
                </tr>
              ))}
            </FamilyTable>
          )}
        </FamilyCard>
      ) : null}

      {tab === "settings" ? (
        <div className="space-y-6">
          <FamilyCard
            title="Module 4 governance settings"
            subtitle={`Config version v${settingsVersion} · ${principal ? "Principal can update limits and policies" : "Read-only (Principal required to edit)"}`}
            icon={<Settings className="h-4 w-4" />}
          >
            <form onSubmit={handleSaveSettings} className="space-y-4">
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <FamilyField label="Max guardians per student">
                  <input
                    type="number"
                    min={1}
                    max={20}
                    disabled={!principal}
                    value={maxGuardians}
                    onChange={(e) => setMaxGuardians(Number(e.target.value))}
                    className={m4Input}
                  />
                </FamilyField>
                <FamilyField label="Max emergency contacts">
                  <input
                    type="number"
                    min={1}
                    max={20}
                    disabled={!principal}
                    value={maxEmergency}
                    onChange={(e) => setMaxEmergency(Number(e.target.value))}
                    className={m4Input}
                  />
                </FamilyField>
                <FamilyField label="Max pickup persons">
                  <input
                    type="number"
                    min={1}
                    max={20}
                    disabled={!principal}
                    value={maxPickup}
                    onChange={(e) => setMaxPickup(Number(e.target.value))}
                    className={m4Input}
                  />
                </FamilyField>
                <FamilyField label="Pickup max validity (days)">
                  <input
                    type="number"
                    min={1}
                    max={1830}
                    disabled={!principal}
                    value={pickupMaxDays}
                    onChange={(e) => setPickupMaxDays(Number(e.target.value))}
                    className={m4Input}
                  />
                </FamilyField>
                <FamilyField label="Notice ack deadline (hours)">
                  <input
                    type="number"
                    min={1}
                    max={720}
                    disabled={!principal}
                    value={ackDeadlineHours}
                    onChange={(e) => setAckDeadlineHours(Number(e.target.value))}
                    className={m4Input}
                  />
                </FamilyField>
                <FamilyField label="Dispute access mode">
                  <select
                    disabled={!principal}
                    value={disputeMode}
                    onChange={(e) => setDisputeMode(e.target.value as "suspend" | "keep")}
                    className={m4Input}
                  >
                    <option value="suspend">Suspend link on dispute</option>
                    <option value="keep">Keep access until hold</option>
                  </select>
                </FamilyField>
              </div>
              <div className="flex flex-wrap gap-6 text-sm text-slate-700">
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    disabled={!principal}
                    checked={pickupOnVerify}
                    onChange={(e) => setPickupOnVerify(e.target.checked)}
                  />
                  Grant pickup flag automatically on link verification
                </label>
                <label className="inline-flex items-center gap-2">
                  <input
                    type="checkbox"
                    disabled={!principal}
                    checked={accessLogAllows}
                    onChange={(e) => setAccessLogAllows(e.target.checked)}
                  />
                  Log allowed portal reads (in addition to denials)
                </label>
              </div>
              {principal ? (
                <div>
                  <button type="submit" disabled={submitting} className={m4BtnPrimary}>
                    {submitting ? "Saving…" : "Save Module 4 settings"}
                  </button>
                </div>
              ) : null}
            </form>
            {Object.keys(settingsConfig).length > 0 ? (
              <details className="mt-4 text-xs text-slate-500">
                <summary className="cursor-pointer font-medium text-slate-600">View raw settings JSON</summary>
                <pre className="mt-2 overflow-auto rounded-xl bg-slate-50 p-3 text-slate-700">
                  {JSON.stringify(settingsConfig, null, 2)}
                </pre>
              </details>
            ) : null}
          </FamilyCard>

          {principal ? (
            <FamilyCard
              title="Cross-module integration adapters"
              subtitle="Toggle availability of downstream handoff adapters (e.g. Module 18 Communications, Safeguarding)"
              icon={<LinkIcon className="h-4 w-4" />}
            >
              {adapters.length === 0 ? (
                <FamilyEmpty icon={<LinkIcon className="h-5 w-5" />} title="No adapters configured" />
              ) : (
                <FamilyTable head={["Adapter Key", "Contract", "Status", "Note", ""]}>
                  {adapters.map((a) => (
                    <tr key={a.adapter_key} className="hover:bg-slate-50/70">
                      <FamilyTd className="font-mono text-xs font-semibold text-adm-navy">{a.adapter_key}</FamilyTd>
                      <FamilyTd className="text-xs text-slate-600">{a.contract_version}</FamilyTd>
                      <FamilyTd>
                        <StatusPill tone={statusTone(a.status)}>{a.status}</StatusPill>
                      </FamilyTd>
                      <FamilyTd className="text-xs text-slate-500">{a.note ?? "—"}</FamilyTd>
                      <FamilyTd className="text-right">
                        <button
                          type="button"
                          disabled={submitting}
                          onClick={() => void handleToggleAdapter(a)}
                          className={a.status === "available" ? m4BtnDanger : m4BtnGhost}
                        >
                          {a.status === "available" ? "Mark unavailable" : "Mark available"}
                        </button>
                      </FamilyTd>
                    </tr>
                  ))}
                </FamilyTable>
              )}
            </FamilyCard>
          ) : null}
        </div>
      ) : null}

      {/* Draft Notice Modal */}
      {showNewNotice ? (
        <FamilyModal title="Draft consent notice" onClose={() => setShowNewNotice(false)}>
          <form onSubmit={handleCreateNotice} className="space-y-3.5">
            <div className="grid gap-3 sm:grid-cols-2">
              <FamilyField label="Purpose key (snake_case)">
                <input
                  value={ntPurpose}
                  onChange={(e) => setNtPurpose(e.target.value)}
                  placeholder="field_trip"
                  className={`${m4Input} font-mono text-xs`}
                  required
                />
              </FamilyField>
              <FamilyField label="Scope kind">
                <select
                  value={ntScopeKind}
                  onChange={(e) => setNtScopeKind(e.target.value as "standing" | "event")}
                  className={m4Input}
                >
                  <option value="standing">Standing</option>
                  <option value="event">Event-specific</option>
                </select>
              </FamilyField>
            </div>
            <FamilyField label="Title">
              <input value={ntTitle} onChange={(e) => setNtTitle(e.target.value)} className={m4Input} required />
            </FamilyField>
            <FamilyField label="Summary (min 10 chars)">
              <textarea rows={3} value={ntSummary} onChange={(e) => setNtSummary(e.target.value)} className={m4Input} required />
            </FamilyField>
            <div className="grid gap-3 sm:grid-cols-2">
              <FamilyField label="Notice text SHA-256 (64 hex)">
                <input
                  value={ntSha}
                  onChange={(e) => setNtSha(e.target.value)}
                  className={`${m4Input} font-mono text-xs`}
                  required
                />
              </FamilyField>
              <FamilyField label="Validity days (optional)">
                <input
                  type="number"
                  min={1}
                  max={1830}
                  value={ntValidityDays}
                  onChange={(e) => setNtValidityDays(e.target.value)}
                  className={m4Input}
                />
              </FamilyField>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowNewNotice(false)} className={m4BtnGhost}>
                Cancel
              </button>
              <button type="submit" disabled={submitting} className={m4BtnPrimary}>
                {submitting ? "Creating…" : "Create draft"}
              </button>
            </div>
          </form>
        </FamilyModal>
      ) : null}

      {/* Request Consent Modal */}
      {showReqConsent ? (
        <FamilyModal title="Request digital consent" onClose={() => setShowReqConsent(false)}>
          <form onSubmit={handleRequestConsent} className="space-y-3.5">
            <FamilyField label="Student">
              <select value={rqStudentId} onChange={(e) => setRqStudentId(e.target.value)} className={m4Input} required>
                <option value="">Select student…</option>
                {directory.students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.full_name}
                  </option>
                ))}
              </select>
            </FamilyField>
            <FamilyField label="Guardian (optional — leave blank for eligible guardians)">
              <select value={rqGuardianId} onChange={(e) => setRqGuardianId(e.target.value)} className={m4Input}>
                <option value="">Any eligible guardian</option>
                {directory.guardians.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.full_name}
                  </option>
                ))}
              </select>
            </FamilyField>
            <div className="grid gap-3 sm:grid-cols-2">
              <FamilyField label="Published purpose key">
                <input value={rqPurpose} onChange={(e) => setRqPurpose(e.target.value)} className={m4Input} required />
              </FamilyField>
              <FamilyField label="Expires in days (1–180)">
                <input
                  type="number"
                  min={1}
                  max={180}
                  value={rqExpiresDays}
                  onChange={(e) => setRqExpiresDays(Number(e.target.value))}
                  className={m4Input}
                  required
                />
              </FamilyField>
            </div>
            <FamilyField label="Scope reference (optional, e.g. trip-2026-q1)">
              <input value={rqScopeRef} onChange={(e) => setRqScopeRef(e.target.value)} className={m4Input} />
            </FamilyField>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowReqConsent(false)} className={m4BtnGhost}>
                Cancel
              </button>
              <button type="submit" disabled={submitting} className={m4BtnPrimary}>
                {submitting ? "Sending…" : "Send request"}
              </button>
            </div>
          </form>
        </FamilyModal>
      ) : null}

      {/* Offline Consent Modal */}
      {showOffline ? (
        <FamilyModal title="Record signed offline consent" onClose={() => setShowOffline(false)}>
          <form onSubmit={handleRecordOffline} className="space-y-3.5">
            <div className="grid gap-3 sm:grid-cols-2">
              <FamilyField label="Student">
                <select value={offStudentId} onChange={(e) => setOffStudentId(e.target.value)} className={m4Input} required>
                  <option value="">Select student…</option>
                  {directory.students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.full_name}
                    </option>
                  ))}
                </select>
              </FamilyField>
              <FamilyField label="Guardian">
                <select
                  value={offGuardianId}
                  onChange={(e) => setOffGuardianId(e.target.value)}
                  className={m4Input}
                  required
                >
                  <option value="">Select guardian…</option>
                  {directory.guardians.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.full_name}
                    </option>
                  ))}
                </select>
              </FamilyField>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <FamilyField label="Purpose key">
                <input value={offPurpose} onChange={(e) => setOffPurpose(e.target.value)} className={m4Input} required />
              </FamilyField>
              <FamilyField label="Decision">
                <select
                  value={offDecision}
                  onChange={(e) => setOffDecision(e.target.value as "granted" | "denied")}
                  className={m4Input}
                >
                  <option value="granted">Granted</option>
                  <option value="denied">Denied</option>
                </select>
              </FamilyField>
            </div>
            <FamilyField label="Signed form private storage key">
              <input
                value={offEvidenceRef}
                onChange={(e) => setOffEvidenceRef(e.target.value)}
                placeholder="fam/consent/2026/signed-form.pdf"
                className={m4Input}
                required
              />
            </FamilyField>
            <div className="grid gap-3 sm:grid-cols-2">
              <FamilyField label="Scope reference (optional)">
                <input value={offScopeRef} onChange={(e) => setOffScopeRef(e.target.value)} className={m4Input} />
              </FamilyField>
              <FamilyField label="Valid days (optional)">
                <input
                  type="number"
                  min={1}
                  max={1830}
                  value={offValidDays}
                  onChange={(e) => setOffValidDays(e.target.value)}
                  className={m4Input}
                />
              </FamilyField>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowOffline(false)} className={m4BtnGhost}>
                Cancel
              </button>
              <button type="submit" disabled={submitting} className={m4BtnPrimary}>
                {submitting ? "Recording…" : "Record to ledger"}
              </button>
            </div>
          </form>
        </FamilyModal>
      ) : null}

      {/* Send Family Notice Modal */}
      {showSendNotice ? (
        <FamilyModal title="Send family notice" onClose={() => setShowSendNotice(false)}>
          <form onSubmit={handleSendNotice} className="space-y-3.5">
            <FamilyField label="Student">
              <select value={snStudentId} onChange={(e) => setSnStudentId(e.target.value)} className={m4Input} required>
                <option value="">Select student…</option>
                {directory.students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.full_name}
                  </option>
                ))}
              </select>
            </FamilyField>
            <FamilyField label="Guardian (optional — leave blank to follow contact plan)">
              <select value={snGuardianId} onChange={(e) => setSnGuardianId(e.target.value)} className={m4Input}>
                <option value="">Use student contact plan</option>
                {directory.guardians.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.full_name}
                  </option>
                ))}
              </select>
            </FamilyField>
            <FamilyField label="Template key">
              <input
                value={snTemplateKey}
                onChange={(e) => setSnTemplateKey(e.target.value)}
                placeholder="family.general_notice"
                className={`${m4Input} font-mono text-xs`}
                required
              />
            </FamilyField>
            <FamilyField label="Notice message (optional payload)">
              <textarea
                rows={3}
                value={snMessage}
                onChange={(e) => setSnMessage(e.target.value)}
                placeholder="Enter notice summary…"
                className={m4Input}
              />
            </FamilyField>
            <div className="flex flex-wrap items-center gap-4">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
                <input
                  type="checkbox"
                  checked={snRequiresAck}
                  onChange={(e) => setSnRequiresAck(e.target.checked)}
                />
                Require guardian acknowledgement
              </label>
              {snRequiresAck ? (
                <input
                  type="number"
                  min={1}
                  max={720}
                  value={snAckHours}
                  onChange={(e) => setSnAckHours(e.target.value)}
                  className={`${m4Input} w-28 py-1.5`}
                  aria-label="Acknowledgement deadline hours"
                />
              ) : null}
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowSendNotice(false)} className={m4BtnGhost}>
                Cancel
              </button>
              <button type="submit" disabled={submitting} className={m4BtnPrimary}>
                {submitting ? "Queueing…" : "Queue notice"}
              </button>
            </div>
          </form>
        </FamilyModal>
      ) : null}
    </div>
  );
}
