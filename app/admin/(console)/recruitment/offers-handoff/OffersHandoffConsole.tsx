"use client";

import { useEffect, useMemo, useState } from "react";
import {
  computeOfferCtcPaise,
  formatInrFromPaise,
  parseRupeesToPaise,
  recApi,
  type ApplicationRecord,
  type HandoffRecord,
  type JoiningItemRecord,
  type OfferRecord,
  type VerificationCheckRecord,
} from "../_lib/api";
import type { RecruitmentDirectory } from "../_lib/directory";
import { EmptyState, InlineBanner, KpiTile, ModalDialog, RecCard, StatusBadge } from "../_components/RecUI";

type TabId = "offers" | "verification" | "joining" | "handoff";

function unwrapList<T>(res: unknown): T[] {
  if (Array.isArray(res)) return res as T[];
  if (res && typeof res === "object") {
    const obj = res as Record<string, unknown>;
    if (Array.isArray(obj.items)) return obj.items as T[];
  }
  return [];
}

function toneFor(status: string): "emerald" | "amber" | "rose" | "sky" | "gold" | "slate" {
  if (status === "accepted" || status === "approved" || status === "clear" || status === "verified" || status === "delivered" || status === "acknowledged") {
    return "emerald";
  }
  if (status === "pending_approval" || status === "pending" || status === "in_progress" || status === "received") {
    return "amber";
  }
  if (status === "released" || status === "claimed") return "sky";
  if (status === "rejected" || status === "declined" || status === "adverse" || status === "failed" || status === "dead" || status === "expired") {
    return "rose";
  }
  if (status === "waived") return "gold";
  return "slate";
}

export function OffersHandoffConsole({ directory }: { directory: RecruitmentDirectory }) {
  const [tab, setTab] = useState<TabId>("offers");
  const [applications, setApplications] = useState<ApplicationRecord[]>([]);
  const [offers, setOffers] = useState<OfferRecord[]>([]);
  const [checks, setChecks] = useState<VerificationCheckRecord[]>([]);
  const [joiningItems, setJoiningItems] = useState<JoiningItemRecord[]>([]);
  const [handoffs, setHandoffs] = useState<HandoffRecord[]>([]);

  const [loading, setLoading] = useState(true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [releasedToken, setReleasedToken] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  // Create Offer Modal
  const [showOffer, setShowOffer] = useState(false);
  const [offAppId, setOffAppId] = useState("");
  const [offDesignation, setOffDesignation] = useState("");
  const [offJoinDate, setOffJoinDate] = useState(directory.todayYmd);
  const [offBasicRs, setOffBasicRs] = useState("360000");
  const [offHraRs, setOffHraRs] = useState("144000");
  const [offSpecialRs, setOffSpecialRs] = useState("96000");

  // Add Verification Modal
  const [showBgv, setShowBgv] = useState(false);
  const [bgvAppId, setBgvAppId] = useState("");
  const [bgvKind, setBgvKind] = useState<
    "identity" | "education" | "employment" | "reference" | "criminal" | "address"
  >("identity");

  // Request Handoff Modal
  const [showHandoffReq, setShowHandoffReq] = useState(false);
  const [handoffAppId, setHandoffAppId] = useState("");

  useEffect(() => {
    let active = true;
    Promise.all([
      recApi.listApplications({ limit: 200 }).catch(() => []),
      recApi.list<OfferRecord>("offers").catch(() => ({ items: [] })),
      recApi.list<VerificationCheckRecord>("verification_checks").catch(() => ({ items: [] })),
      recApi.list<JoiningItemRecord>("joining_items").catch(() => ({ items: [] })),
      recApi.listHandoffs().catch(() => []),
    ])
      .then(([appRes, offRes, bgvRes, joinRes, hoRes]) => {
        if (!active) return;
        setApplications(unwrapList<ApplicationRecord>(appRes));
        setOffers(offRes.items ?? []);
        setChecks(bgvRes.items ?? []);
        setJoiningItems(joinRes.items ?? []);
        setHandoffs(unwrapList<HandoffRecord>(hoRes));
        setError(null);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setError(err instanceof Error ? err.message : "Failed to load offers & handoff records");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [refreshTick]);

  const appMap = useMemo(() => {
    const map = new Map<string, ApplicationRecord>();
    for (const a of applications) map.set(a.application_id ?? a.id, a);
    return map;
  }, [applications]);

  const handoffByApp = useMemo(() => {
    const map = new Map<string, HandoffRecord>();
    for (const h of handoffs) map.set(h.application_id, h);
    return map;
  }, [handoffs]);

  const previewCtc = useMemo(() => {
    return computeOfferCtcPaise([
      { code: "basic", annual_paise: parseRupeesToPaise(offBasicRs) ?? 0 },
      { code: "hra", annual_paise: parseRupeesToPaise(offHraRs) ?? 0 },
      { code: "special_allowance", annual_paise: parseRupeesToPaise(offSpecialRs) ?? 0 },
    ]);
  }, [offBasicRs, offHraRs, offSpecialRs]);

  async function handleCreateOffer(e: React.FormEvent) {
    e.preventDefault();
    const basic = parseRupeesToPaise(offBasicRs);
    const hra = parseRupeesToPaise(offHraRs);
    const special = parseRupeesToPaise(offSpecialRs);
    if (!offAppId || !offDesignation.trim() || !basic) {
      setError("Select an application, designation, and positive annual Basic pay.");
      return;
    }
    const components: Array<{ code: string; annual_paise: number }> = [
      { code: "basic", annual_paise: basic },
    ];
    if (hra && hra > 0) components.push({ code: "hra", annual_paise: hra });
    if (special && special > 0) components.push({ code: "special_allowance", annual_paise: special });

    setSubmitting(true);
    setError(null);
    try {
      await recApi.createOffer(offAppId, {
        designation: offDesignation.trim(),
        joining_date: offJoinDate,
        components,
      });
      setShowOffer(false);
      setOffDesignation("");
      setSuccess("Offer proposal created and queued for maker-checker approval.");
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to create offer");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleOfferAction(
    offerId: string,
    action: "approve" | "reject" | "release" | "accept" | "decline" | "withdraw",
  ) {
    setSubmitting(true);
    setError(null);
    setReleasedToken(null);
    try {
      if (action === "approve" || action === "reject") {
        await recApi.decideOffer(offerId, {
          decision: action,
          note: `${action === "approve" ? "Approved" : "Rejected"} by Principal`,
        });
        setSuccess(`Offer ${action}d.`);
      } else if (action === "release") {
        const res = await recApi.releaseOffer(offerId, {});
        if (typeof res.response_token === "string") {
          setReleasedToken(res.response_token);
        }
        setSuccess("Offer released to candidate.");
      } else if (action === "accept" || action === "decline") {
        await recApi.recordOfferResponse(offerId, {
          decision: action,
          evidence: `Candidate ${action}ed via signed email/portal confirmation`,
        });
        setSuccess(`Offer marked ${action}ed.`);
      } else {
        await recApi.withdrawOffer(offerId, "Offer withdrawn by recruitment office");
        setSuccess("Offer withdrawn.");
      }
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : `Failed to ${action} offer`);
    } finally {
      setSubmitting(false);
    }
  }

  async function handleExpireOffers() {
    setSubmitting(true);
    setError(null);
    try {
      await recApi.expireOffers();
      setSuccess("Expired overdue unaccepted offers.");
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to sweep expired offers");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleAddBgv(e: React.FormEvent) {
    e.preventDefault();
    if (!bgvAppId) return;
    setSubmitting(true);
    setError(null);
    try {
      await recApi.addVerification(bgvAppId, { kind: bgvKind, required: true });
      setShowBgv(false);
      setSuccess(`Added ${bgvKind} verification check.`);
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to add verification check");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleBgvResult(checkId: string, result: "clear" | "adverse") {
    setSubmitting(true);
    setError(null);
    try {
      await recApi.recordVerification(checkId, {
        result,
        summary: result === "clear" ? "Verified clear" : "Discrepancy flagged for review",
      });
      setSuccess(`Verification check marked ${result}.`);
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to record verification result");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleJoiningItemUpdate(
    appId: string,
    itemCode: string,
    status: "received" | "verified" | "waived" | "rejected",
  ) {
    setSubmitting(true);
    setError(null);
    try {
      await recApi.updateJoiningItem(appId, itemCode, { status });
      setSuccess(`Joining checklist "${itemCode}" updated to ${status}.`);
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to update joining checklist item");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleMarkJoiningReady(appId: string) {
    setSubmitting(true);
    setError(null);
    try {
      await recApi.markJoiningReady(appId);
      setSuccess("Candidate marked Joining Ready. Eligible for M13 onboarding handoff.");
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to mark joining ready");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRequestHandoff(e: React.FormEvent) {
    e.preventDefault();
    if (!handoffAppId) return;
    setSubmitting(true);
    setError(null);
    try {
      await recApi.requestHandoff(handoffAppId);
      setShowHandoffReq(false);
      setSuccess("Idempotent M13 onboarding handoff requested (awaiting Principal approval).");
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to request M13 handoff");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleDecideHandoff(handoffId: string, decision: "approve" | "reject") {
    setSubmitting(true);
    setError(null);
    try {
      await recApi.decideHandoff(handoffId, {
        decision,
        note:
          decision === "approve"
            ? "Verified offer, BGV, and joining readiness for M13 employee creation"
            : "Handoff rejected by Principal",
      });
      setSuccess(`M13 handoff ${decision}d.`);
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to decide handoff");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRequeueHandoff(handoffId: string) {
    setSubmitting(true);
    setError(null);
    try {
      await recApi.requeueHandoff(handoffId, "Requeued after verifying M13 adapter availability");
      setSuccess("Dead handoff requeued for M13 delivery.");
      setRefreshTick((t) => t + 1);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Failed to requeue handoff");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="space-y-5">
      {error ? <InlineBanner tone="error" message={error} onDismiss={() => setError(null)} /> : null}
      {success ? <InlineBanner tone="success" message={success} onDismiss={() => setSuccess(null)} /> : null}
      {releasedToken ? (
        <InlineBanner
          tone="warning"
          message={`One-time Candidate Offer Response Token (copy now, shown once): ${releasedToken}`}
          onDismiss={() => setReleasedToken(null)}
        />
      ) : null}

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <KpiTile
          label="Active Offers"
          value={offers.filter((o) => o.status === "released" || o.status === "accepted").length}
          hint={`${offers.filter((o) => o.status === "pending_approval").length} pending approval`}
          tone="navy"
        />
        <KpiTile
          label="BGV Checks"
          value={checks.length}
          hint={`${checks.filter((c) => c.status === "clear").length} cleared`}
          tone="gold"
        />
        <KpiTile
          label="Joining Checklist"
          value={joiningItems.length}
          hint={`${joiningItems.filter((j) => j.status === "verified").length} verified`}
          tone="amber"
        />
        <KpiTile
          label="M13 Handoffs"
          value={handoffs.length}
          hint={`${handoffs.filter((h) => h.status === "failed" || h.status === "dead").length} failed / dead`}
          tone="emerald"
        />
      </div>

      <RecCard className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap gap-2">
            {(
              [
                ["offers", `Offers (${offers.length})`],
                ["verification", `BGV & Checks (${checks.length})`],
                ["joining", `Joining Checklist (${joiningItems.length})`],
                ["handoff", `M13 Employee Handoff (${handoffs.length})`],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={tab === id ? "rec-btn-primary" : "rec-btn-ghost"}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            {tab === "offers" && directory.canManage ? (
              <>
                <button type="button" onClick={handleExpireOffers} className="rec-btn-ghost">
                  Sweep Expired
                </button>
                <button type="button" onClick={() => setShowOffer(true)} className="rec-btn-gold">
                  + Generate Offer
                </button>
              </>
            ) : null}
            {tab === "verification" && directory.canManage ? (
              <button type="button" onClick={() => setShowBgv(true)} className="rec-btn-gold">
                + Add BGV Check
              </button>
            ) : null}
            {tab === "handoff" && directory.canManage ? (
              <button type="button" onClick={() => setShowHandoffReq(true)} className="rec-btn-gold">
                + Request M13 Handoff
              </button>
            ) : null}
          </div>
        </div>
      </RecCard>

      {tab === "offers" ? (
        <RecCard className="p-5">
          {loading ? (
            <p className="py-8 text-center text-sm text-slate-500">Loading offers...</p>
          ) : offers.length === 0 ? (
            <EmptyState
              title="No offers generated"
              description="Generate a structured compensation offer for selected candidates after interview completion."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="rec-table">
                <thead>
                  <tr>
                    <th>Offer / Candidate</th>
                    <th>Designation &amp; Joining</th>
                    <th>Annual CTC</th>
                    <th>Status</th>
                    <th className="text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {offers.map((o) => {
                    const app = appMap.get(o.application_id);
                    return (
                      <tr key={o.id}>
                        <td>
                          <div className="font-mono text-xs font-bold text-[#0f1e3c]">
                            {o.code ?? o.id.slice(0, 8)}
                          </div>
                          <div className="text-xs text-slate-500">
                            {app?.candidate_code ?? o.application_id.slice(0, 8)}
                          </div>
                        </td>
                        <td>
                          <div className="font-semibold text-slate-900">{o.designation}</div>
                          <div className="text-xs text-slate-500">Joining: {o.joining_date}</div>
                        </td>
                        <td className="font-bold text-[#0f1e3c]">{formatInrFromPaise(o.ctc_paise)}</td>
                        <td>
                          <StatusBadge tone={toneFor(o.status)}>{o.status.replace("_", " ")}</StatusBadge>
                        </td>
                        <td className="text-right">
                          <div className="inline-flex flex-wrap justify-end gap-1.5">
                            {o.status === "pending_approval" && directory.canApprove ? (
                              <>
                                <button
                                  type="button"
                                  disabled={submitting}
                                  onClick={() => handleOfferAction(o.id, "approve")}
                                  className="rounded-md bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white"
                                >
                                  Approve
                                </button>
                                <button
                                  type="button"
                                  disabled={submitting}
                                  onClick={() => handleOfferAction(o.id, "reject")}
                                  className="rounded-md bg-rose-700 px-2.5 py-1 text-xs font-semibold text-white"
                                >
                                  Reject
                                </button>
                              </>
                            ) : null}
                            {o.status === "approved" && directory.canManage ? (
                              <button
                                type="button"
                                disabled={submitting}
                                onClick={() => handleOfferAction(o.id, "release")}
                                className="rec-btn-gold px-2.5 py-1 text-xs"
                              >
                                Release Offer
                              </button>
                            ) : null}
                            {o.status === "released" && directory.canManage ? (
                              <>
                                <button
                                  type="button"
                                  disabled={submitting}
                                  onClick={() => handleOfferAction(o.id, "accept")}
                                  className="rounded-md bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white"
                                >
                                  Mark Accepted
                                </button>
                                <button
                                  type="button"
                                  disabled={submitting}
                                  onClick={() => handleOfferAction(o.id, "decline")}
                                  className="rec-btn-ghost px-2.5 py-1 text-xs"
                                >
                                  Declined
                                </button>
                                <button
                                  type="button"
                                  disabled={submitting}
                                  onClick={() => handleOfferAction(o.id, "withdraw")}
                                  className="rounded-md border border-rose-200 bg-rose-50 px-2.5 py-1 text-xs font-semibold text-rose-700"
                                >
                                  Withdraw
                                </button>
                              </>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </RecCard>
      ) : null}

      {tab === "verification" ? (
        <RecCard className="p-5">
          {checks.length === 0 ? (
            <EmptyState
              title="No background verification checks"
              description="Add identity, education, employment, criminal, or reference verification checks."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="rec-table">
                <thead>
                  <tr>
                    <th>Candidate</th>
                    <th>Check Type</th>
                    <th>Status</th>
                    <th>Summary</th>
                    <th className="text-right">Record Result</th>
                  </tr>
                </thead>
                <tbody>
                  {checks.map((c) => {
                    const app = appMap.get(c.application_id);
                    return (
                      <tr key={c.id}>
                        <td className="font-mono text-xs font-bold text-[#0f1e3c]">
                          {app?.candidate_code ?? c.application_id.slice(0, 8)}
                        </td>
                        <td className="capitalize font-medium">{c.kind}</td>
                        <td>
                          <StatusBadge tone={toneFor(c.status)}>{c.status}</StatusBadge>
                        </td>
                        <td className="text-xs text-slate-600">{c.summary ?? "—"}</td>
                        <td className="text-right">
                          {c.status !== "clear" && directory.canManage ? (
                            <div className="inline-flex gap-1.5">
                              <button
                                type="button"
                                disabled={submitting}
                                onClick={() => handleBgvResult(c.id, "clear")}
                                className="rounded-md bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white"
                              >
                                Mark Clear
                              </button>
                              <button
                                type="button"
                                disabled={submitting}
                                onClick={() => handleBgvResult(c.id, "adverse")}
                                className="rounded-md bg-rose-700 px-2.5 py-1 text-xs font-semibold text-white"
                              >
                                Flag Adverse
                              </button>
                            </div>
                          ) : (
                            <span className="text-xs text-slate-400">Cleared</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </RecCard>
      ) : null}

      {tab === "joining" ? (
        <RecCard className="p-5">
          {joiningItems.length === 0 ? (
            <EmptyState
              title="No pre-joining checklist items"
              description="Checklist items appear once a candidate's offer is accepted and verification is completed."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="rec-table">
                <thead>
                  <tr>
                    <th>Candidate</th>
                    <th>Checklist Item</th>
                    <th>Status</th>
                    <th className="text-right">Update / Ready</th>
                  </tr>
                </thead>
                <tbody>
                  {joiningItems.map((ji, idx) => {
                    const app = appMap.get(ji.application_id);
                    return (
                      <tr key={ji.id ?? `${ji.application_id}-${ji.item_code}-${idx}`}>
                        <td className="font-mono text-xs font-bold text-[#0f1e3c]">
                          {app?.candidate_code ?? ji.application_id.slice(0, 8)}
                        </td>
                        <td className="font-mono text-xs">{ji.item_code}</td>
                        <td>
                          <StatusBadge tone={toneFor(ji.status)}>{ji.status}</StatusBadge>
                        </td>
                        <td className="text-right">
                          <div className="inline-flex flex-wrap justify-end gap-1.5">
                            {directory.canManage ? (
                              <>
                                <button
                                  type="button"
                                  disabled={submitting}
                                  onClick={() => handleJoiningItemUpdate(ji.application_id, ji.item_code, "verified")}
                                  className="rounded-md bg-emerald-700 px-2 py-1 text-xs font-semibold text-white"
                                >
                                  Verify
                                </button>
                                <button
                                  type="button"
                                  disabled={submitting}
                                  onClick={() => handleJoiningItemUpdate(ji.application_id, ji.item_code, "waived")}
                                  className="rec-btn-ghost px-2 py-1 text-xs"
                                >
                                  Waive
                                </button>
                                <button
                                  type="button"
                                  disabled={submitting}
                                  onClick={() => handleMarkJoiningReady(ji.application_id)}
                                  className="rec-btn-primary px-2 py-1 text-xs"
                                >
                                  Mark Joining Ready
                                </button>
                              </>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </RecCard>
      ) : null}

      {tab === "handoff" ? (
        <RecCard className="p-5">
          <div className="mb-4 rounded-xl border border-[#c8a24a]/35 bg-amber-50/50 p-3.5 text-xs text-slate-700">
            <strong className="text-[#0f1e3c]">Contract: recruitment-onboarding-handoff.v1</strong> — Module
            14 never creates an employee directly. Approved handoffs are delivered idempotently to Module 13
            using <code className="font-mono">idempotency_key</code> to prevent duplicate employee records.
          </div>
          {handoffs.length === 0 ? (
            <EmptyState
              title="No M13 handoffs initiated"
              description="Once a candidate is Joining Ready with an accepted offer, request an M13 handoff above."
            />
          ) : (
            <div className="overflow-x-auto">
              <table className="rec-table">
                <thead>
                  <tr>
                    <th>Candidate</th>
                    <th>Idempotency Key</th>
                    <th>Status &amp; Attempts</th>
                    <th>M13 Employee Ref</th>
                    <th className="text-right">Governance</th>
                  </tr>
                </thead>
                <tbody>
                  {handoffs.map((h) => {
                    const hid = h.handoff_id ?? h.id;
                    const app = appMap.get(h.application_id);
                    return (
                      <tr key={hid}>
                        <td className="font-mono text-xs font-bold text-[#0f1e3c]">
                          {app?.candidate_code ?? h.application_id.slice(0, 8)}
                        </td>
                        <td className="font-mono text-[11px] text-slate-600">
                          {h.idempotency_key ?? hid.slice(0, 12)}
                        </td>
                        <td>
                          <StatusBadge tone={toneFor(h.status)}>{h.status.replace("_", " ")}</StatusBadge>
                          {h.attempts ? (
                            <span className="ml-2 text-xs text-slate-500">({h.attempts} tries)</span>
                          ) : null}
                          {h.last_error ? (
                            <p className="mt-1 text-[11px] text-rose-700">{h.last_error}</p>
                          ) : null}
                        </td>
                        <td className="font-mono text-xs font-semibold text-emerald-700">
                          {h.m13_employee_ref ?? "Pending M13 ack"}
                        </td>
                        <td className="text-right">
                          <div className="inline-flex gap-1.5">
                            {h.status === "pending_approval" && directory.canApprove ? (
                              <>
                                <button
                                  type="button"
                                  disabled={submitting}
                                  onClick={() => handleDecideHandoff(hid, "approve")}
                                  className="rounded-md bg-emerald-700 px-2.5 py-1 text-xs font-semibold text-white"
                                >
                                  Approve Handoff
                                </button>
                                <button
                                  type="button"
                                  disabled={submitting}
                                  onClick={() => handleDecideHandoff(hid, "reject")}
                                  className="rounded-md bg-rose-700 px-2.5 py-1 text-xs font-semibold text-white"
                                >
                                  Reject
                                </button>
                              </>
                            ) : null}
                            {(h.status === "dead" || h.status === "failed") && directory.canApprove ? (
                              <button
                                type="button"
                                disabled={submitting}
                                onClick={() => handleRequeueHandoff(hid)}
                                className="rec-btn-gold px-2.5 py-1 text-xs"
                              >
                                Requeue Delivery
                              </button>
                            ) : null}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </RecCard>
      ) : null}

      {/* Generate Offer Modal */}
      <ModalDialog open={showOffer} title="Generate Offer Proposal" onClose={() => setShowOffer(false)}>
        <form onSubmit={handleCreateOffer} className="space-y-3">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-600">Candidate Application *</label>
              <select className="rec-select" value={offAppId} onChange={(e) => setOffAppId(e.target.value)} required>
                <option value="">Select application...</option>
                {applications.map((a) => (
                  <option key={a.application_id ?? a.id} value={a.application_id ?? a.id}>
                    {a.candidate_code ?? a.candidate_id.slice(0, 8)} · {a.stage}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Offered Designation *</label>
              <input className="rec-input" value={offDesignation} onChange={(e) => setOffDesignation(e.target.value)} required />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Proposed Joining Date *</label>
              <input type="date" className="rec-input" value={offJoinDate} onChange={(e) => setOffJoinDate(e.target.value)} required />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Annual Basic (INR) *</label>
              <input className="rec-input" value={offBasicRs} onChange={(e) => setOffBasicRs(e.target.value)} required />
            </div>
            <div>
              <label className="mb-1 block text-xs font-semibold text-slate-600">Annual HRA (INR)</label>
              <input className="rec-input" value={offHraRs} onChange={(e) => setOffHraRs(e.target.value)} />
            </div>
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-semibold text-slate-600">Annual Special Allowance (INR)</label>
              <input className="rec-input" value={offSpecialRs} onChange={(e) => setOffSpecialRs(e.target.value)} />
            </div>
          </div>
          <div className="rounded-xl bg-slate-50 px-3 py-2 text-xs font-bold text-[#0f1e3c]">
            Total Annual CTC: {formatInrFromPaise(previewCtc)}
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowOffer(false)} className="rec-btn-ghost">Cancel</button>
            <button type="submit" disabled={submitting} className="rec-btn-primary">Create Offer</button>
          </div>
        </form>
      </ModalDialog>

      {/* Add BGV Modal */}
      <ModalDialog open={showBgv} title="Add Background Verification Check" onClose={() => setShowBgv(false)}>
        <form onSubmit={handleAddBgv} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">Application *</label>
            <select className="rec-select" value={bgvAppId} onChange={(e) => setBgvAppId(e.target.value)} required>
              <option value="">Select application...</option>
              {applications.map((a) => (
                <option key={a.application_id ?? a.id} value={a.application_id ?? a.id}>
                  {a.candidate_code ?? a.candidate_id.slice(0, 8)} · {a.stage}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">Verification Kind</label>
            <select className="rec-select" value={bgvKind} onChange={(e) => setBgvKind(e.target.value as typeof bgvKind)}>
              <option value="identity">Identity</option>
              <option value="education">Education</option>
              <option value="employment">Employment</option>
              <option value="reference">Reference</option>
              <option value="criminal">Criminal / Police Clearance</option>
              <option value="address">Address</option>
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowBgv(false)} className="rec-btn-ghost">Cancel</button>
            <button type="submit" disabled={submitting} className="rec-btn-primary">Add Check</button>
          </div>
        </form>
      </ModalDialog>

      {/* Request M13 Handoff Modal */}
      <ModalDialog
        open={showHandoffReq}
        title="Request M13 Employee Onboarding Handoff"
        subtitle="Requires stage = joining, Joining Ready checklist, and accepted offer. Duplicate handoffs are automatically prevented."
        onClose={() => setShowHandoffReq(false)}
      >
        <form onSubmit={handleRequestHandoff} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-semibold text-slate-600">Joining-Ready Application *</label>
            <select className="rec-select" value={handoffAppId} onChange={(e) => setHandoffAppId(e.target.value)} required>
              <option value="">Select candidate...</option>
              {applications.map((a) => {
                const aid = a.application_id ?? a.id;
                const existing = handoffByApp.get(aid);
                return (
                  <option key={aid} value={aid} disabled={Boolean(existing && existing.status !== "rejected" && existing.status !== "dead")}>
                    {a.candidate_code ?? a.candidate_id.slice(0, 8)} · {a.stage}
                    {existing ? ` (Handoff: ${existing.status})` : ""}
                  </option>
                );
              })}
            </select>
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setShowHandoffReq(false)} className="rec-btn-ghost">Cancel</button>
            <button type="submit" disabled={submitting} className="rec-btn-primary">Request Handoff</button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
