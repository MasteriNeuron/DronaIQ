"use client";

import { useCallback, useEffect, useState } from "react";
import {
  Bell,
  CheckCircle2,
  FileCheck2,
  HeartHandshake,
  History,
  PhoneCall,
  Plus,
  RefreshCw,
  Trash2,
  UserCheck,
  Users,
  XCircle,
} from "lucide-react";
import {
  FAM_ID_PROOF_KINDS,
  FamilyApiError,
  famFetch,
  formatDate,
  formatDateTime,
  humanize,
  validateE164Phone,
  type ConsentRequestRow,
  type DispatchRow,
  type EmergencyContactRow,
  type MyAccessHistoryRow,
  type MyChildRow,
  type MyConsentStateRow,
  type PickupPersonRow,
} from "@/app/admin/(console)/families/_lib/api";
import {
  FamilyAlert,
  FamilyCard,
  FamilyEmpty,
  FamilyField,
  FamilyHero,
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
} from "@/app/admin/(console)/families/_components/FamilyUI";
import { ContactChangeVerifySection } from "./ContactChangeVerifySection";
import { istToday } from "@/lib/admin/format";

type ParentTab = "consents" | "safety" | "notices" | "history";

function unwrapList<T>(res: T[] | { items?: T[] } | null | undefined): T[] {
  if (!res) return [];
  return Array.isArray(res) ? res : (res.items ?? []);
}

function statusTone(status: string): PillTone {
  if (status === "granted" || status === "active" || status === "approved" || status === "acknowledged" || status === "allow") {
    return "ok";
  }
  if (status === "pending") return "warn";
  if (status === "denied" || status === "revoked" || status === "rejected" || status === "deny") return "bad";
  return "neutral";
}

export function ParentFamilyPortal({
  schoolName,
  initialContactChangeIds = [],
}: {
  schoolName: string;
  initialContactChangeIds?: string[];
}) {
  const [children, setChildren] = useState<MyChildRow[]>([]);
  const [selectedStudentId, setSelectedStudentId] = useState<string>("");
  const [tab, setTab] = useState<ParentTab>("consents");

  const [requests, setRequests] = useState<ConsentRequestRow[]>([]);
  const [consents, setConsents] = useState<MyConsentStateRow[]>([]);
  const [emergency, setEmergency] = useState<EmergencyContactRow[]>([]);
  const [pickup, setPickup] = useState<PickupPersonRow[]>([]);
  const [notices, setNotices] = useState<DispatchRow[]>([]);
  const [history, setHistory] = useState<MyAccessHistoryRow[]>([]);

  const [loadingChildren, setLoadingChildren] = useState(true);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ tone: "success" | "error" | "info"; text: string } | null>(null);

  // Add emergency contact modal
  const [showAddEc, setShowAddEc] = useState(false);
  const [ecName, setEcName] = useState("");
  const [ecPhone, setEcPhone] = useState("");
  const [ecRelation, setEcRelation] = useState("");
  const [ecPriority, setEcPriority] = useState(1);

  // Request pickup modal
  const [showAddPickup, setShowAddPickup] = useState(false);
  const [pkName, setPkName] = useState("");
  const [pkPhone, setPkPhone] = useState("");
  const [pkRelation, setPkRelation] = useState("");
  const [pkIdKind, setPkIdKind] = useState<(typeof FAM_ID_PROOF_KINDS)[number]>("aadhaar_last4");
  const [pkIdHint, setPkIdHint] = useState("");
  const [pkValidTo, setPkValidTo] = useState(() => {
    const d = new Date();
    d.setDate(d.getDate() + 90);
    return istToday(d.getTime());
  });

  // Revoke consent modal
  const [revokingConsent, setRevokingConsent] = useState<MyConsentStateRow | null>(null);
  const [revokeConsentReason, setRevokeConsentReason] = useState("");

  const loadChildren = useCallback(async () => {
    setLoadingChildren(true);
    setError(null);
    try {
      const [kidsRes, noticesRes, histRes] = await Promise.all([
        famFetch<MyChildRow[] | { items: MyChildRow[] }>("/api/v1/family/guardians/me/children"),
        famFetch<DispatchRow[] | { items: DispatchRow[] }>("/api/v1/family/guardians/me/notices"),
        famFetch<MyAccessHistoryRow[] | { items: MyAccessHistoryRow[] }>("/api/v1/family/guardians/me/access_history"),
      ]);
      const kids = unwrapList(kidsRes);
      setChildren(kids);
      setNotices(unwrapList(noticesRes));
      setHistory(unwrapList(histRes));
      setSelectedStudentId((prev) => (prev && kids.some((k) => k.student_id === prev) ? prev : (kids[0]?.student_id ?? "")));
    } catch (e) {
      setError(e instanceof FamilyApiError ? e.message : "Could not load your family profile.");
    } finally {
      setLoadingChildren(false);
    }
  }, []);

  const loadStudentItems = useCallback(async (studentId: string) => {
    if (!studentId) return;
    setLoadingDetails(true);
    try {
      const q = `student_id=${encodeURIComponent(studentId)}`;
      const [reqRes, conRes, ecRes, pkRes] = await Promise.all([
        famFetch<ConsentRequestRow[] | { items: ConsentRequestRow[] }>(`/api/v1/family/guardians/me/requests?${q}`),
        famFetch<MyConsentStateRow[] | { items: MyConsentStateRow[] }>(`/api/v1/family/guardians/me/consents?${q}`),
        famFetch<EmergencyContactRow[] | { items: EmergencyContactRow[] }>(`/api/v1/family/guardians/me/emergency?${q}`),
        famFetch<PickupPersonRow[] | { items: PickupPersonRow[] }>(`/api/v1/family/guardians/me/pickup?${q}`),
      ]);
      setRequests(unwrapList(reqRes));
      setConsents(unwrapList(conRes));
      setEmergency(unwrapList(ecRes));
      setPickup(unwrapList(pkRes));
    } catch (e) {
      setError(e instanceof FamilyApiError ? e.message : "Could not load student family records.");
    } finally {
      setLoadingDetails(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadChildren();
    });
    return () => {
      active = false;
    };
  }, [loadChildren]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active && selectedStudentId) void loadStudentItems(selectedStudentId);
    });
    return () => {
      active = false;
    };
  }, [selectedStudentId, loadStudentItems]);

  const activeChild = children.find((c) => c.student_id === selectedStudentId) ?? null;

  async function handleRespondConsent(requestId: string, decision: "granted" | "denied") {
    setSubmitting(true);
    setFeedback(null);
    try {
      await famFetch(`/api/v1/family/guardians/consent-requests/${requestId}/respond`, {
        method: "POST",
        body: JSON.stringify({ decision }),
      });
      setFeedback({
        tone: "success",
        text: decision === "granted" ? "Consent granted and recorded to ledger." : "Consent request declined.",
      });
      await loadStudentItems(selectedStudentId);
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof FamilyApiError ? err.message : "Could not submit consent response." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRevokeConsent(e: React.FormEvent) {
    e.preventDefault();
    if (!revokingConsent || !selectedStudentId) return;
    setSubmitting(true);
    setFeedback(null);
    try {
      await famFetch(`/api/v1/family/guardians/students/${selectedStudentId}/consents/revoke`, {
        method: "POST",
        body: JSON.stringify({
          purpose: revokingConsent.purpose,
          scope_ref: revokingConsent.scope_ref,
          reason: revokeConsentReason.trim(),
        }),
      });
      setFeedback({ tone: "success", text: `Consent for ${humanize(revokingConsent.purpose)} revoked.` });
      setRevokingConsent(null);
      setRevokeConsentReason("");
      await loadStudentItems(selectedStudentId);
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof FamilyApiError ? err.message : "Could not revoke consent." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAddEmergency(e: React.FormEvent) {
    e.preventDefault();
    const phoneErr = validateE164Phone(ecPhone);
    if (phoneErr) {
      setFeedback({ tone: "error", text: phoneErr });
      return;
    }
    setSubmitting(true);
    setFeedback(null);
    try {
      await famFetch(`/api/v1/family/guardians/students/${selectedStudentId}/emergency-contacts`, {
        method: "POST",
        body: JSON.stringify({
          full_name: ecName.trim(),
          phone: ecPhone.trim(),
          relationship: ecRelation.trim(),
          priority: Number(ecPriority),
        }),
      });
      setFeedback({ tone: "success", text: "Emergency contact saved." });
      setShowAddEc(false);
      setEcName("");
      setEcPhone("");
      setEcRelation("");
      await loadStudentItems(selectedStudentId);
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof FamilyApiError ? err.message : "Could not save emergency contact." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRemoveEmergency(id: string) {
    setSubmitting(true);
    setFeedback(null);
    try {
      await famFetch(`/api/v1/family/guardians/emergency-contacts/${id}`, { method: "DELETE" });
      setFeedback({ tone: "success", text: "Emergency contact removed." });
      await loadStudentItems(selectedStudentId);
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
    setSubmitting(true);
    setFeedback(null);
    try {
      await famFetch(`/api/v1/family/guardians/students/${selectedStudentId}/pickup-persons`, {
        method: "POST",
        body: JSON.stringify({
          person_name: pkName.trim(),
          phone: pkPhone.trim(),
          relationship: pkRelation.trim(),
          id_proof_kind: pkIdKind,
          id_proof_hint: pkIdHint.trim() || null,
          valid_to: pkValidTo,
        }),
      });
      setFeedback({ tone: "success", text: "Pickup person submitted for school office approval." });
      setShowAddPickup(false);
      setPkName("");
      setPkPhone("");
      setPkRelation("");
      setPkIdHint("");
      await loadStudentItems(selectedStudentId);
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof FamilyApiError ? err.message : "Could not request pickup person." });
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAckNotice(dispatchId: string) {
    setSubmitting(true);
    setFeedback(null);
    try {
      await famFetch(`/api/v1/family/guardians/dispatches/${dispatchId}/acknowledge`, { method: "POST" });
      setFeedback({ tone: "success", text: "Notice acknowledged." });
      await loadChildren();
    } catch (err) {
      setFeedback({ tone: "error", text: err instanceof FamilyApiError ? err.message : "Could not acknowledge notice." });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-6">
      <FamilyHero
        eyebrow={`${schoolName} · Parent Portal`}
        title="My family, consents & safety"
        subtitle="Review your linked children, respond to digital consent requests, maintain emergency & pickup contacts, and acknowledge school notices."
        icon={<HeartHandshake className="h-5 w-5" />}
        actions={
          <button
            type="button"
            onClick={() => {
              void loadChildren();
              if (selectedStudentId) void loadStudentItems(selectedStudentId);
            }}
            className={m4BtnGhost}
          >
            <RefreshCw className={`h-4 w-4 ${loadingChildren || loadingDetails ? "animate-spin" : ""}`} />
            Refresh
          </button>
        }
      />

      {feedback ? (
        <FamilyAlert tone={feedback.tone} onDismiss={() => setFeedback(null)}>
          {feedback.text}
        </FamilyAlert>
      ) : null}
      {error ? <FamilyAlert tone="error">{error}</FamilyAlert> : null}

      {/* Guardian Contact Change Verification (always accessible regardless of child selection) */}
      <ContactChangeVerifySection initialRequestIds={initialContactChangeIds} />

      {/* Linked Children Switcher */}
      <FamilyCard
        title="Linked children"
        subtitle="Select a child to manage their consents, emergency contacts, and authorized pickup persons"
        icon={<Users className="h-4 w-4" />}
      >
        {loadingChildren ? (
          <FamilySkeleton rows={2} />
        ) : children.length === 0 ? (
          <FamilyEmpty
            icon={<Users className="h-5 w-5" />}
            title="No verified children linked to this account yet"
            description="Contact the school office to verify your guardian relationship and bind your parent login."
          />
        ) : (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {children.map((child) => {
              const selected = child.student_id === selectedStudentId;
              return (
                <button
                  key={child.link_id}
                  type="button"
                  onClick={() => setSelectedStudentId(child.student_id)}
                  className={`rounded-2xl border p-4 text-left transition-all ${
                    selected
                      ? "border-adm-navy bg-adm-navy/[0.03] shadow-[0_6px_18px_-10px_rgba(10,33,66,0.28)]"
                      : "border-slate-200/80 bg-white hover:border-slate-300"
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-xs font-semibold text-adm-navy">
                      Student {child.student_id.slice(0, 8)}…
                    </span>
                    <StatusPill tone={child.designation === "primary" ? "gold" : "neutral"}>
                      {child.designation === "none" ? humanize(child.relationship) : child.designation}
                    </StatusPill>
                  </div>
                  <div className="mt-2 flex flex-wrap gap-1">
                    {child.categories.slice(0, 5).map((cat) => (
                      <span
                        key={cat}
                        className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] capitalize text-slate-600"
                      >
                        {humanize(cat)}
                      </span>
                    ))}
                    {child.categories.length > 5 ? (
                      <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-[11px] text-slate-500">
                        +{child.categories.length - 5} more
                      </span>
                    ) : null}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </FamilyCard>

      {activeChild ? (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <SegmentedTabs
              ariaLabel="Parent family portal sections"
              value={tab}
              onChange={setTab}
              items={[
                {
                  id: "consents",
                  label: "Consents",
                  icon: <FileCheck2 className="h-4 w-4" />,
                  count: requests.filter((r) => r.status === "pending").length,
                },
                {
                  id: "safety",
                  label: "Emergency & pickup",
                  icon: <PhoneCall className="h-4 w-4" />,
                  count: emergency.length + pickup.length,
                },
                {
                  id: "notices",
                  label: "School notices",
                  icon: <Bell className="h-4 w-4" />,
                  count: notices.filter((n) => n.ack_state === "pending").length,
                },
                { id: "history", label: "Access history", icon: <History className="h-4 w-4" />, count: history.length },
              ]}
            />
          </div>

          {tab === "consents" ? (
            <div className="space-y-6">
              <FamilyCard
                title="Pending consent requests"
                subtitle="Grant or decline digital consent requests for the selected child"
                icon={<FileCheck2 className="h-4 w-4" />}
              >
                {loadingDetails ? (
                  <FamilySkeleton rows={2} />
                ) : requests.length === 0 ? (
                  <FamilyEmpty icon={<FileCheck2 className="h-5 w-5" />} title="No consent requests right now" />
                ) : (
                  <FamilyTable head={["Purpose", "Scope", "Status", "Expires", ""]}>
                    {requests.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50/70">
                        <FamilyTd className="font-medium capitalize text-adm-navy">{humanize(r.purpose)}</FamilyTd>
                        <FamilyTd className="text-xs text-slate-600">{r.scope_ref ?? "Standing"}</FamilyTd>
                        <FamilyTd>
                          <StatusPill tone={statusTone(r.status)}>{r.status}</StatusPill>
                        </FamilyTd>
                        <FamilyTd className="text-xs text-slate-500">{formatDateTime(r.expires_at)}</FamilyTd>
                        <FamilyTd className="text-right">
                          {r.status === "pending" ? (
                            <div className="inline-flex gap-1.5">
                              <button
                                type="button"
                                disabled={submitting}
                                onClick={() => void handleRespondConsent(r.id, "granted")}
                                className={m4BtnPrimary}
                              >
                                <CheckCircle2 className="h-3.5 w-3.5" />
                                Grant
                              </button>
                              <button
                                type="button"
                                disabled={submitting}
                                onClick={() => void handleRespondConsent(r.id, "denied")}
                                className={m4BtnDanger}
                              >
                                <XCircle className="h-3.5 w-3.5" />
                                Decline
                              </button>
                            </div>
                          ) : null}
                        </FamilyTd>
                      </tr>
                    ))}
                  </FamilyTable>
                )}
              </FamilyCard>

              <FamilyCard
                title="Active & past consent records"
                subtitle="You may revoke any previously granted consent at any time"
                icon={<CheckCircle2 className="h-4 w-4" />}
              >
                {loadingDetails ? (
                  <FamilySkeleton rows={2} />
                ) : consents.length === 0 ? (
                  <FamilyEmpty icon={<CheckCircle2 className="h-5 w-5" />} title="No consent records yet" />
                ) : (
                  <FamilyTable head={["Purpose", "Version", "Status", "Valid Until", ""]}>
                    {consents.map((c, i) => (
                      <tr key={`${c.purpose}-${c.scope_ref ?? "s"}-${i}`} className="hover:bg-slate-50/70">
                        <FamilyTd className="font-medium capitalize text-adm-navy">
                          {humanize(c.purpose)}
                          {c.scope_ref ? <span className="ml-1 text-xs text-slate-400">({c.scope_ref})</span> : null}
                        </FamilyTd>
                        <FamilyTd className="text-xs text-slate-500">v{c.notice_version}</FamilyTd>
                        <FamilyTd>
                          <StatusPill tone={statusTone(c.status)}>{c.status}</StatusPill>
                        </FamilyTd>
                        <FamilyTd className="text-xs text-slate-500">{formatDate(c.valid_until)}</FamilyTd>
                        <FamilyTd className="text-right">
                          {c.status === "granted" ? (
                            <button
                              type="button"
                              onClick={() => {
                                setRevokingConsent(c);
                                setRevokeConsentReason("");
                              }}
                              className={m4BtnDanger}
                            >
                              Revoke
                            </button>
                          ) : null}
                        </FamilyTd>
                      </tr>
                    ))}
                  </FamilyTable>
                )}
              </FamilyCard>
            </div>
          ) : null}

          {tab === "safety" ? (
            <div className="space-y-6">
              <FamilyCard
                title="Emergency contacts"
                subtitle="People the school should call in priority order during an emergency"
                icon={<PhoneCall className="h-4 w-4" />}
                action={
                  <button type="button" onClick={() => setShowAddEc(true)} className={m4BtnPrimary}>
                    <Plus className="h-4 w-4" />
                    Add contact
                  </button>
                }
              >
                {loadingDetails ? (
                  <FamilySkeleton rows={2} />
                ) : emergency.length === 0 ? (
                  <FamilyEmpty icon={<PhoneCall className="h-5 w-5" />} title="No emergency contacts added yet" />
                ) : (
                  <FamilyTable head={["Priority", "Name", "Phone", "Relationship", ""]}>
                    {emergency.map((c) => (
                      <tr key={c.id} className="hover:bg-slate-50/70">
                        <FamilyTd>
                          <StatusPill tone={c.priority === 1 ? "gold" : "neutral"} dot={false}>
                            P{c.priority}
                          </StatusPill>
                        </FamilyTd>
                        <FamilyTd className="font-medium text-adm-navy">{c.full_name}</FamilyTd>
                        <FamilyTd className="font-mono text-xs text-slate-700">{c.phone}</FamilyTd>
                        <FamilyTd className="text-slate-600">{c.relationship}</FamilyTd>
                        <FamilyTd className="text-right">
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => void handleRemoveEmergency(c.id)}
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

              <FamilyCard
                title="Authorized pickup persons"
                subtitle="Submit trusted relatives or caretakers for school office approval"
                icon={<UserCheck className="h-4 w-4" />}
                action={
                  <button type="button" onClick={() => setShowAddPickup(true)} className={m4BtnPrimary}>
                    <Plus className="h-4 w-4" />
                    Request pickup person
                  </button>
                }
              >
                {loadingDetails ? (
                  <FamilySkeleton rows={2} />
                ) : pickup.length === 0 ? (
                  <FamilyEmpty icon={<UserCheck className="h-5 w-5" />} title="No pickup authorizations on file" />
                ) : (
                  <FamilyTable head={["Name", "Relationship", "Valid Until", "Status"]}>
                    {pickup.map((p) => (
                      <tr key={p.id} className="hover:bg-slate-50/70">
                        <FamilyTd className="font-medium text-adm-navy">{p.person_name}</FamilyTd>
                        <FamilyTd className="text-slate-600">{p.relationship}</FamilyTd>
                        <FamilyTd className="text-xs text-slate-500">{formatDate(p.valid_to)}</FamilyTd>
                        <FamilyTd>
                          <StatusPill tone={statusTone(p.status)}>{p.status}</StatusPill>
                        </FamilyTd>
                      </tr>
                    ))}
                  </FamilyTable>
                )}
              </FamilyCard>
            </div>
          ) : null}

          {tab === "notices" ? (
            <FamilyCard
              title="School notices"
              subtitle="Acknowledge important notices sent by the school office"
              icon={<Bell className="h-4 w-4" />}
            >
              {notices.length === 0 ? (
                <FamilyEmpty icon={<Bell className="h-5 w-5" />} title="No notices received yet" />
              ) : (
                <FamilyTable head={["Template", "Status", "Acknowledgement", "Sent", ""]}>
                  {notices.map((n) => (
                    <tr key={n.id} className="hover:bg-slate-50/70">
                      <FamilyTd className="font-mono text-xs text-adm-navy">{n.template_key}</FamilyTd>
                      <FamilyTd>
                        <StatusPill tone={statusTone(n.status)}>{n.status}</StatusPill>
                      </FamilyTd>
                      <FamilyTd>
                        <StatusPill tone={statusTone(n.ack_state)}>{humanize(n.ack_state)}</StatusPill>
                      </FamilyTd>
                      <FamilyTd className="text-xs text-slate-500">{formatDateTime(n.created_at)}</FamilyTd>
                      <FamilyTd className="text-right">
                        {n.ack_state === "pending" ? (
                          <button
                            type="button"
                            disabled={submitting}
                            onClick={() => void handleAckNotice(n.id)}
                            className={m4BtnGold}
                          >
                            Acknowledge
                          </button>
                        ) : null}
                      </FamilyTd>
                    </tr>
                  ))}
                </FamilyTable>
              )}
            </FamilyCard>
          ) : null}

          {tab === "history" ? (
            <FamilyCard
              title="My portal access history"
              subtitle="Transparency log of your account's student data access checks"
              icon={<History className="h-4 w-4" />}
            >
              {history.length === 0 ? (
                <FamilyEmpty icon={<History className="h-5 w-5" />} title="No access history entries yet" />
              ) : (
                <FamilyTable head={["Timestamp", "Category", "Purpose", "Decision"]}>
                  {history.map((h, i) => (
                    <tr key={`${h.created_at}-${i}`} className="hover:bg-slate-50/70">
                      <FamilyTd className="text-xs text-slate-500">{formatDateTime(h.created_at)}</FamilyTd>
                      <FamilyTd className="capitalize text-adm-navy">{humanize(h.category)}</FamilyTd>
                      <FamilyTd className="text-xs text-slate-600">{h.purpose}</FamilyTd>
                      <FamilyTd>
                        <StatusPill tone={statusTone(h.decision)}>{h.decision}</StatusPill>
                      </FamilyTd>
                    </tr>
                  ))}
                </FamilyTable>
              )}
            </FamilyCard>
          ) : null}
        </>
      ) : null}

      {/* Add Emergency Contact Modal */}
      {showAddEc ? (
        <FamilyModal title="Add emergency contact" onClose={() => setShowAddEc(false)}>
          <form onSubmit={handleAddEmergency} className="space-y-3.5">
            <FamilyField label="Full name">
              <input value={ecName} onChange={(e) => setEcName(e.target.value)} className={m4Input} required />
            </FamilyField>
            <div className="grid gap-3 sm:grid-cols-2">
              <FamilyField label="Phone (E.164)">
                <input
                  value={ecPhone}
                  onChange={(e) => setEcPhone(e.target.value)}
                  placeholder="+919876543210"
                  className={m4Input}
                  required
                />
              </FamilyField>
              <FamilyField label="Priority (1–9)">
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
            <FamilyField label="Relationship">
              <input value={ecRelation} onChange={(e) => setEcRelation(e.target.value)} className={m4Input} required />
            </FamilyField>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowAddEc(false)} className={m4BtnGhost}>
                Cancel
              </button>
              <button type="submit" disabled={submitting} className={m4BtnPrimary}>
                Save contact
              </button>
            </div>
          </form>
        </FamilyModal>
      ) : null}

      {/* Request Pickup Person Modal */}
      {showAddPickup ? (
        <FamilyModal title="Request authorized pickup person" onClose={() => setShowAddPickup(false)}>
          <form onSubmit={handleRequestPickup} className="space-y-3.5">
            <FamilyField label="Person full name">
              <input value={pkName} onChange={(e) => setPkName(e.target.value)} className={m4Input} required />
            </FamilyField>
            <div className="grid gap-3 sm:grid-cols-2">
              <FamilyField label="Phone (E.164)">
                <input
                  value={pkPhone}
                  onChange={(e) => setPkPhone(e.target.value)}
                  placeholder="+919876543210"
                  className={m4Input}
                  required
                />
              </FamilyField>
              <FamilyField label="Relationship">
                <input value={pkRelation} onChange={(e) => setPkRelation(e.target.value)} className={m4Input} required />
              </FamilyField>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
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
              <FamilyField label="ID proof hint (optional)">
                <input value={pkIdHint} onChange={(e) => setPkIdHint(e.target.value)} placeholder="4821" className={m4Input} />
              </FamilyField>
            </div>
            <FamilyField label="Valid until">
              <input
                type="date"
                value={pkValidTo}
                onChange={(e) => setPkValidTo(e.target.value)}
                className={m4Input}
                required
              />
            </FamilyField>
            <div className="flex justify-end gap-2 pt-2">
              <button type="button" onClick={() => setShowAddPickup(false)} className={m4BtnGhost}>
                Cancel
              </button>
              <button type="submit" disabled={submitting} className={m4BtnPrimary}>
                Submit request
              </button>
            </div>
          </form>
        </FamilyModal>
      ) : null}

      {/* Revoke Consent Modal */}
      {revokingConsent ? (
        <FamilyModal
          title="Revoke consent"
          subtitle={`Withdraws your consent for ${humanize(revokingConsent.purpose)}.`}
          onClose={() => setRevokingConsent(null)}
        >
          <form onSubmit={handleRevokeConsent} className="space-y-4">
            <FamilyField label="Reason">
              <input
                value={revokeConsentReason}
                onChange={(e) => setRevokeConsentReason(e.target.value)}
                placeholder="No longer wish to participate…"
                className={m4Input}
                required
              />
            </FamilyField>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRevokingConsent(null)} className={m4BtnGhost}>
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || revokeConsentReason.trim().length < 3}
                className={m4BtnDanger}
              >
                Revoke consent
              </button>
            </div>
          </form>
        </FamilyModal>
      ) : null}
    </div>
  );
}
