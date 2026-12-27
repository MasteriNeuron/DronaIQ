"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CheckCircle2,
  KeyRound,
  PhoneCall,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Trash2,
  UserCheck,
  XCircle,
} from "lucide-react";
import type { FamilyDirectory } from "../_lib/directory";
import {
  FAM_ID_PROOF_KINDS,
  FamilyApiError,
  famFetch,
  formatDate,
  humanize,
  labelOf,
  validateE164Phone,
  validatePrivateStorageKey,
  type EmergencyContactRow,
  type PickupPersonRow,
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
import { istToday } from "@/lib/admin/format";

type TabId = "emergency" | "pickup" | "gate";

function pickupTone(status: string): PillTone {
  if (status === "active" || status === "approved") return "ok";
  if (status === "pending") return "warn";
  if (status === "rejected" || status === "revoked" || status === "expired") return "bad";
  return "neutral";
}

export function SafetyConsole({ directory }: { directory: FamilyDirectory }) {
  const [tab, setTab] = useState<TabId>("emergency");
  const [contacts, setContacts] = useState<EmergencyContactRow[]>([]);
  const [pickups, setPickups] = useState<PickupPersonRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error" | "info"; text: string } | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [search, setSearch] = useState("");
  const [pickupStatusFilter, setPickupStatusFilter] = useState("all");

  // Emergency contact modal
  const [showAddContact, setShowAddContact] = useState(false);
  const [ecStudentId, setEcStudentId] = useState(directory.students[0]?.id ?? "");
  const [ecName, setEcName] = useState("");
  const [ecPhone, setEcPhone] = useState("");
  const [ecRelation, setEcRelation] = useState("");
  const [ecPriority, setEcPriority] = useState(1);
  const [ecGuardianId, setEcGuardianId] = useState("");
  const [ecNotes, setEcNotes] = useState("");

  // Pickup person modal
  const [showAddPickup, setShowAddPickup] = useState(false);
  const [pkStudentId, setPkStudentId] = useState(directory.students[0]?.id ?? "");
  const [pkName, setPkName] = useState("");
  const [pkPhone, setPkPhone] = useState("");
  const [pkRelation, setPkRelation] = useState("");
  const [pkIdKind, setPkIdKind] = useState<(typeof FAM_ID_PROOF_KINDS)[number]>("aadhaar_last4");
  const [pkIdHint, setPkIdHint] = useState("");
  const [pkPhotoRef, setPkPhotoRef] = useState("");
  const [pkValidFrom, setPkValidFrom] = useState(() => istToday());
  const [pkValidTo, setPkValidTo] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 90);
    return istToday(d.getTime());
  });

  // Revoke pickup modal
  const [revokingPickup, setRevokingPickup] = useState<PickupPersonRow | null>(null);
  const [revokeReason, setRevokeReason] = useState("");

  // Gate pickup check
  const [gateStudentId, setGateStudentId] = useState(directory.students[0]?.id ?? "");
  const [gateMode, setGateMode] = useState<"pickup" | "guardian">("pickup");
  const [gatePickupId, setGatePickupId] = useState("");
  const [gateGuardianId, setGateGuardianId] = useState(directory.guardians[0]?.id ?? "");
  const [gateIdVerified, setGateIdVerified] = useState(true);
  const [gateResult, setGateResult] = useState<Record<string, unknown> | null>(null);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [ecRes, pkRes] = await Promise.all([
        famFetch<{ items: EmergencyContactRow[] }>("/api/v1/family/guardians/lists/emergency_contacts?limit=250"),
        famFetch<{ items: PickupPersonRow[] }>("/api/v1/family/guardians/lists/pickup_persons?limit=250"),
      ]);
      setContacts(ecRes.items ?? []);
      setPickups(pkRes.items ?? []);
    } catch (e) {
      setError(e instanceof FamilyApiError ? e.message : "Could not load safety records.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadAll();
    });
    return () => {
      active = false;
    };
  }, [loadAll]);

  const filteredContacts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return contacts
      .filter((c) => {
        if (!q) return true;
        return (
          c.full_name.toLowerCase().includes(q) ||
          c.phone.toLowerCase().includes(q) ||
          labelOf(directory.studentLabels, c.student_id).toLowerCase().includes(q)
        );
      })
      .sort((a, b) => a.priority - b.priority);
  }, [contacts, search, directory]);

  const filteredPickups = useMemo(() => {
    const q = search.trim().toLowerCase();
    return pickups.filter((p) => {
      if (pickupStatusFilter !== "all" && p.status !== pickupStatusFilter) return false;
      if (!q) return true;
      return (
        p.person_name.toLowerCase().includes(q) ||
        labelOf(directory.studentLabels, p.student_id).toLowerCase().includes(q)
      );
    });
  }, [pickups, pickupStatusFilter, search, directory]);

  const studentPickups = useMemo(
    () => pickups.filter((p) => p.student_id === gateStudentId),
    [pickups, gateStudentId],
  );

  async function handleSaveContact(e: React.FormEvent) {
    e.preventDefault();
    const phoneErr = validateE164Phone(ecPhone);
    if (phoneErr) {
      setFeedback({ tone: "error", text: phoneErr });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      await famFetch(`/api/v1/family/guardians/students/${ecStudentId}/emergency-contacts`, {
        method: "POST",
        body: JSON.stringify({
          full_name: ecName.trim(),
          phone: ecPhone.trim(),
          relationship: ecRelation.trim(),
          priority: Number(ecPriority),
          guardian_id: ecGuardianId || null,
          notes: ecNotes.trim() || null,
        }),
      });
      setFeedback({ tone: "success", text: `Emergency contact ${ecName.trim()} saved.` });
      setShowAddContact(false);
      setEcName("");
      setEcPhone("");
      setEcRelation("");
      setEcNotes("");
      await loadAll();
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof FamilyApiError ? err.message : "Could not save emergency contact." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRemoveContact(id: string) {
    setSubmitting(true);
    setFeedback(null);
    try {
      await famFetch(`/api/v1/family/guardians/emergency-contacts/${id}`, { method: "DELETE" });
      setFeedback({ tone: "success", text: "Emergency contact removed." });
      await loadAll();
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof FamilyApiError ? err.message : "Could not remove contact." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRequestPickup(e: React.FormEvent) {
    e.preventDefault();
    const phoneErr = validateE164Phone(pkPhone);
    if (phoneErr) {
      setFeedback({ tone: "error", text: phoneErr });
      return;
    }
    if (pkPhotoRef.trim()) {
      const keyErr = validatePrivateStorageKey(pkPhotoRef);
      if (keyErr) {
        setFeedback({ tone: "error", text: keyErr });
        return;
      }
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      await famFetch(`/api/v1/family/guardians/students/${pkStudentId}/pickup-persons`, {
        method: "POST",
        body: JSON.stringify({
          person_name: pkName.trim(),
          phone: pkPhone.trim(),
          relationship: pkRelation.trim(),
          id_proof_kind: pkIdKind,
          id_proof_hint: pkIdHint.trim() || null,
          photo_ref: pkPhotoRef.trim() || null,
          valid_from: pkValidFrom || null,
          valid_to: pkValidTo,
        }),
      });
      setFeedback({ tone: "success", text: `Pickup authorization requested for ${pkName.trim()}.` });
      setShowAddPickup(false);
      setPkName("");
      setPkPhone("");
      setPkRelation("");
      setPkIdHint("");
      setPkPhotoRef("");
      await loadAll();
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof FamilyApiError ? err.message : "Could not request pickup person." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDecidePickup(id: string, decision: "approve" | "reject") {
    setSubmitting(true);
    setFeedback(null);
    try {
      await famFetch(`/api/v1/family/guardians/pickup-persons/${id}/decision`, {
        method: "POST",
        body: JSON.stringify({ decision }),
      });
      setFeedback({ tone: "success", text: `Pickup authorization ${decision === "approve" ? "approved" : "rejected"}.` });
      await loadAll();
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof FamilyApiError ? err.message : "Could not decide pickup authorization." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRevokePickup(e: React.FormEvent) {
    e.preventDefault();
    if (!revokingPickup) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      await famFetch(`/api/v1/family/guardians/pickup-persons/${revokingPickup.id}/revoke`, {
        method: "POST",
        body: JSON.stringify({ reason: revokeReason.trim() }),
      });
      setFeedback({ tone: "success", text: "Pickup authorization revoked." });
      setRevokingPickup(null);
      setRevokeReason("");
      await loadAll();
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof FamilyApiError ? err.message : "Could not revoke pickup authorization." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleGateCheck(e: React.FormEvent) {
    e.preventDefault();
    if (!gateStudentId) return;
    setSubmitting(true);
    setGateResult(null);
    setFeedback(null);
    try {
      const res = await famFetch<Record<string, unknown>>(
        `/api/v1/family/guardians/students/${gateStudentId}/pickup-check`,
        {
          method: "POST",
          body: JSON.stringify({
            pickup_id: gateMode === "pickup" ? gatePickupId || null : null,
            guardian_id: gateMode === "guardian" ? gateGuardianId || null : null,
            id_verified: gateIdVerified,
          }),
        },
      );
      setGateResult(res);
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof FamilyApiError ? err.message : "Pickup check failed." });
    } finally {
      setSubmitting(false);
    }
  }

  const gateAllowed = gateResult?.allowed === true || gateResult?.decision === "allow";

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SegmentedTabs
          ariaLabel="Safety and pickup sections"
          value={tab}
          onChange={setTab}
          items={[
            { id: "emergency", label: "Emergency contacts", icon: <PhoneCall className="h-4 w-4" />, count: contacts.length },
            { id: "pickup", label: "Authorized pickup", icon: <UserCheck className="h-4 w-4" />, count: pickups.length },
            { id: "gate", label: "Live gate check", icon: <KeyRound className="h-4 w-4" /> },
          ]}
        />
        <div className="flex flex-wrap items-center gap-2">
          <button type="button" onClick={() => void loadAll()} className={m4BtnGhost} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
            Refresh
          </button>
          {tab === "emergency" ? (
            <button type="button" onClick={() => setShowAddContact(true)} className={m4BtnPrimary}>
              <Plus className="h-4 w-4" />
              Add emergency contact
            </button>
          ) : null}
          {tab === "pickup" ? (
            <button type="button" onClick={() => setShowAddPickup(true)} className={m4BtnPrimary}>
              <Plus className="h-4 w-4" />
              Request pickup person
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

      {tab === "emergency" ? (
        <FamilyCard
          title="Emergency contacts"
          subtitle="Ordered by call priority (1 = first contact); custody restrictions that block emergency access are enforced automatically"
          icon={<PhoneCall className="h-4 w-4" />}
          action={
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search contact or student…"
                className={`${m4Input} w-56 pl-9 py-2`}
              />
            </div>
          }
        >
          {loading ? (
            <FamilySkeleton rows={4} />
          ) : filteredContacts.length === 0 ? (
            <FamilyEmpty
              icon={<PhoneCall className="h-5 w-5" />}
              title="No emergency contacts recorded"
              description="Add prioritized phone numbers for medical or campus emergencies."
            />
          ) : (
            <FamilyTable head={["Priority", "Student", "Contact Name", "Phone", "Relationship", ""]}>
              {filteredContacts.map((c) => (
                <tr key={c.id} className="hover:bg-slate-50/70">
                  <FamilyTd>
                    <StatusPill tone={c.priority === 1 ? "gold" : "neutral"} dot={false}>
                      P{c.priority}
                    </StatusPill>
                  </FamilyTd>
                  <FamilyTd className="font-medium text-adm-navy">
                    {labelOf(directory.studentLabels, c.student_id)}
                  </FamilyTd>
                  <FamilyTd>
                    <div className="font-medium text-slate-900">{c.full_name}</div>
                    {c.notes ? <div className="text-xs text-slate-500">{c.notes}</div> : null}
                  </FamilyTd>
                  <FamilyTd className="font-mono text-xs text-slate-700">{c.phone}</FamilyTd>
                  <FamilyTd className="text-slate-700">{c.relationship}</FamilyTd>
                  <FamilyTd className="text-right">
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void handleRemoveContact(c.id)}
                      className={m4BtnDanger}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Remove
                    </button>
                  </FamilyTd>
                </tr>
              ))}
            </FamilyTable>
          )}
        </FamilyCard>
      ) : null}

      {tab === "pickup" ? (
        <FamilyCard
          title="Authorized pickup persons"
          subtitle="Approve or revoke non-guardian pickup authorizations with ID proof and expiry dates"
          icon={<UserCheck className="h-4 w-4" />}
          action={
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search person or student…"
                  className={`${m4Input} w-48 pl-9 py-2`}
                />
              </div>
              <select
                aria-label="Filter pickup authorizations by status"
                value={pickupStatusFilter}
                onChange={(e) => setPickupStatusFilter(e.target.value)}
                className={`${m4Input} w-40 py-2`}
              >
                <option value="all">All statuses</option>
                <option value="pending">Pending</option>
                <option value="active">Active</option>
                <option value="rejected">Rejected</option>
                <option value="revoked">Revoked</option>
              </select>
            </div>
          }
        >
          {loading ? (
            <FamilySkeleton rows={4} />
          ) : filteredPickups.length === 0 ? (
            <FamilyEmpty
              icon={<UserCheck className="h-5 w-5" />}
              title="No pickup authorizations found"
              description="Submit a pickup person request with ID proof details and validity dates."
            />
          ) : (
            <FamilyTable head={["Student", "Authorized Person", "ID Proof", "Valid Window", "Status", ""]}>
              {filteredPickups.map((p) => (
                <tr key={p.id} className="hover:bg-slate-50/70">
                  <FamilyTd className="font-medium text-adm-navy">
                    {labelOf(directory.studentLabels, p.student_id)}
                  </FamilyTd>
                  <FamilyTd>
                    <div className="font-medium text-slate-900">{p.person_name}</div>
                    <div className="text-xs text-slate-500">{p.relationship}</div>
                  </FamilyTd>
                  <FamilyTd className="capitalize text-xs text-slate-600">
                    {p.id_proof_kind ? humanize(p.id_proof_kind) : "—"}
                  </FamilyTd>
                  <FamilyTd className="text-xs text-slate-600">
                    {formatDate(p.valid_from)} → {formatDate(p.valid_to)}
                  </FamilyTd>
                  <FamilyTd>
                    <StatusPill tone={pickupTone(p.status)}>{humanize(p.status)}</StatusPill>
                  </FamilyTd>
                  <FamilyTd className="text-right">
                    <div className="inline-flex flex-wrap justify-end gap-1.5">
                      {p.status === "pending" ? (
                        <>
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => void handleDecidePickup(p.id, "approve")}
                            className={m4BtnGold}
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => void handleDecidePickup(p.id, "reject")}
                            className={m4BtnDanger}
                          >
                            Reject
                          </button>
                        </>
                      ) : null}
                      {p.status === "active" || p.status === "approved" ? (
                        <button
                          type="button"
                          onClick={() => {
                            setRevokingPickup(p);
                            setRevokeReason("");
                          }}
                          className={m4BtnDanger}
                        >
                          Revoke
                        </button>
                      ) : null}
                    </div>
                  </FamilyTd>
                </tr>
              ))}
            </FamilyTable>
          )}
        </FamilyCard>
      ) : null}

      {tab === "gate" ? (
        <FamilyCard
          title="Live gate pickup verification"
          subtitle="Checks active custody restrictions, protective holds, guardian verification, and pickup validity in real time"
          icon={<ShieldCheck className="h-4 w-4" />}
        >
          <form onSubmit={handleGateCheck} className="space-y-4">
            <div className="grid gap-4 sm:grid-cols-2">
              <FamilyField label="Student">
                <select
                  value={gateStudentId}
                  onChange={(e) => {
                    setGateStudentId(e.target.value);
                    setGatePickupId("");
                  }}
                  className={m4Input}
                  required
                >
                  <option value="">Select student…</option>
                  {directory.students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.full_name} {s.admission_no ? `(${s.admission_no})` : ""}
                    </option>
                  ))}
                </select>
              </FamilyField>
              <FamilyField label="Person arriving at gate">
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={() => setGateMode("pickup")}
                    className={gateMode === "pickup" ? m4BtnPrimary : m4BtnGhost}
                  >
                    Authorized pickup
                  </button>
                  <button
                    type="button"
                    onClick={() => setGateMode("guardian")}
                    className={gateMode === "guardian" ? m4BtnPrimary : m4BtnGhost}
                  >
                    Guardian
                  </button>
                </div>
              </FamilyField>
            </div>

            {gateMode === "pickup" ? (
              <FamilyField label="Authorized pickup record">
                <select value={gatePickupId} onChange={(e) => setGatePickupId(e.target.value)} className={m4Input} required>
                  <option value="">Select authorized person…</option>
                  {studentPickups.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.person_name} ({p.relationship} · {p.status})
                    </option>
                  ))}
                </select>
              </FamilyField>
            ) : (
              <FamilyField label="Guardian">
                <select
                  value={gateGuardianId}
                  onChange={(e) => setGateGuardianId(e.target.value)}
                  className={m4Input}
                  required
                >
                  <option value="">Select guardian…</option>
                  {directory.guardians.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.full_name} {g.phone ? `· ${g.phone}` : ""}
                    </option>
                  ))}
                </select>
              </FamilyField>
            )}

            <label className="inline-flex items-center gap-2 text-sm font-medium text-slate-700">
              <input
                type="checkbox"
                checked={gateIdVerified}
                onChange={(e) => setGateIdVerified(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300"
              />
              Photo ID physically verified at campus gate
            </label>

            <div>
              <button type="submit" disabled={submitting || !gateStudentId} className={m4BtnPrimary}>
                {submitting ? "Checking clearance…" : "Run gate pickup check"}
              </button>
            </div>
          </form>

          {gateResult ? (
            <div
              className={`mt-5 rounded-2xl border p-5 ${
                gateAllowed
                  ? "border-emerald-200 bg-emerald-50/80 text-emerald-950"
                  : "border-rose-200 bg-rose-50/85 text-rose-950"
              }`}
            >
              <div className="flex items-center gap-2.5 text-base font-semibold">
                {gateAllowed ? (
                  <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                ) : (
                  <XCircle className="h-5 w-5 text-rose-600" />
                )}
                <span>{gateAllowed ? "RELEASE AUTHORIZED" : "RELEASE DENIED — HOLD STUDENT"}</span>
              </div>
              <pre className="mt-3 overflow-auto rounded-xl bg-white/80 p-3 text-xs text-slate-700">
                {JSON.stringify(gateResult, null, 2)}
              </pre>
            </div>
          ) : null}
        </FamilyCard>
      ) : null}

      {/* Add Emergency Contact Modal */}
      {showAddContact ? (
        <FamilyModal title="Add emergency contact" onClose={() => setShowAddContact(false)}>
          <form onSubmit={handleSaveContact} className="space-y-3.5">
            <FamilyField label="Student">
              <select value={ecStudentId} onChange={(e) => setEcStudentId(e.target.value)} className={m4Input} required>
                <option value="">Select student…</option>
                {directory.students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.full_name}
                  </option>
                ))}
              </select>
            </FamilyField>
            <div className="grid gap-3 sm:grid-cols-2">
              <FamilyField label="Full name">
                <input value={ecName} onChange={(e) => setEcName(e.target.value)} className={m4Input} required />
              </FamilyField>
              <FamilyField label="Phone (E.164)">
                <input
                  value={ecPhone}
                  onChange={(e) => setEcPhone(e.target.value)}
                  placeholder="+919876543210"
                  className={m4Input}
                  required
                />
              </FamilyField>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <FamilyField label="Relationship">
                <input
                  value={ecRelation}
                  onChange={(e) => setEcRelation(e.target.value)}
                  placeholder="Aunt / Neighbor / Grandparent"
                  className={m4Input}
                  required
                />
              </FamilyField>
              <FamilyField label="Call priority (1–9)">
                <input
                  type="number"
                  min={1}
                  max={9}
                  value={ecPriority}
                  onChange={(e) => setEcPriority(Number(e.target.value))}
                  className={m4Input}
                  required
                />
              </FamilyField>
            </div>
            <FamilyField label="Linked guardian (optional)">
              <select value={ecGuardianId} onChange={(e) => setEcGuardianId(e.target.value)} className={m4Input}>
                <option value="">Not linked to a guardian profile</option>
                {directory.guardians.map((g) => (
                  <option key={g.id} value={g.id}>
                    {g.full_name}
                  </option>
                ))}
              </select>
            </FamilyField>
            <FamilyField label="Notes (optional)">
              <input value={ecNotes} onChange={(e) => setEcNotes(e.target.value)} className={m4Input} />
            </FamilyField>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowAddContact(false)} className={m4BtnGhost}>
                Cancel
              </button>
              <button type="submit" disabled={submitting} className={m4BtnPrimary}>
                {submitting ? "Saving…" : "Save contact"}
              </button>
            </div>
          </form>
        </FamilyModal>
      ) : null}

      {/* Add Pickup Person Modal */}
      {showAddPickup ? (
        <FamilyModal title="Request authorized pickup person" onClose={() => setShowAddPickup(false)}>
          <form onSubmit={handleRequestPickup} className="space-y-3.5">
            <FamilyField label="Student">
              <select value={pkStudentId} onChange={(e) => setPkStudentId(e.target.value)} className={m4Input} required>
                <option value="">Select student…</option>
                {directory.students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.full_name}
                  </option>
                ))}
              </select>
            </FamilyField>
            <div className="grid gap-3 sm:grid-cols-2">
              <FamilyField label="Person full name">
                <input value={pkName} onChange={(e) => setPkName(e.target.value)} className={m4Input} required />
              </FamilyField>
              <FamilyField label="Phone (E.164)">
                <input
                  value={pkPhone}
                  onChange={(e) => setPkPhone(e.target.value)}
                  placeholder="+919876543210"
                  className={m4Input}
                  required
                />
              </FamilyField>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <FamilyField label="Relationship">
                <input
                  value={pkRelation}
                  onChange={(e) => setPkRelation(e.target.value)}
                  placeholder="Uncle / Driver / Grandparent"
                  className={m4Input}
                  required
                />
              </FamilyField>
              <FamilyField label="ID proof kind">
                <select
                  value={pkIdKind}
                  onChange={(e) => setPkIdKind(e.target.value as (typeof FAM_ID_PROOF_KINDS)[number])}
                  className={m4Input}
                >
                  {FAM_ID_PROOF_KINDS.map((k) => (
                    <option key={k} value={k}>
                      {humanize(k)}
                    </option>
                  ))}
                </select>
              </FamilyField>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <FamilyField label="ID proof hint (2–8 alphanumeric, optional)">
                <input value={pkIdHint} onChange={(e) => setPkIdHint(e.target.value)} placeholder="4821" className={m4Input} />
              </FamilyField>
              <FamilyField label="Private photo storage key (optional)">
                <input
                  value={pkPhotoRef}
                  onChange={(e) => setPkPhotoRef(e.target.value)}
                  placeholder="fam/pickup/photo-1.jpg"
                  className={m4Input}
                />
              </FamilyField>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <FamilyField label="Valid from">
                <input type="date" value={pkValidFrom} onChange={(e) => setPkValidFrom(e.target.value)} className={m4Input} />
              </FamilyField>
              <FamilyField label="Valid to">
                <input
                  type="date"
                  value={pkValidTo}
                  onChange={(e) => setPkValidTo(e.target.value)}
                  className={m4Input}
                  required
                />
              </FamilyField>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowAddPickup(false)} className={m4BtnGhost}>
                Cancel
              </button>
              <button type="submit" disabled={submitting} className={m4BtnPrimary}>
                {submitting ? "Submitting…" : "Submit pickup request"}
              </button>
            </div>
          </form>
        </FamilyModal>
      ) : null}

      {/* Revoke Pickup Modal */}
      {revokingPickup ? (
        <FamilyModal
          title="Revoke pickup authorization"
          subtitle={`Immediately revokes gate clearance for ${revokingPickup.person_name}.`}
          onClose={() => setRevokingPickup(null)}
        >
          <form onSubmit={handleRevokePickup} className="space-y-4">
            <FamilyField label="Revocation reason">
              <input
                value={revokeReason}
                onChange={(e) => setRevokeReason(e.target.value)}
                placeholder="Parent requested removal…"
                className={m4Input}
                required
              />
            </FamilyField>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRevokingPickup(null)} className={m4BtnGhost}>
                Cancel
              </button>
              <button type="submit" disabled={submitting || revokeReason.trim().length < 3} className={m4BtnDanger}>
                Revoke immediately
              </button>
            </div>
          </form>
        </FamilyModal>
      ) : null}
    </div>
  );
}
