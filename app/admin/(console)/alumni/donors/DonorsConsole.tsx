"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  alumniApi,
  extractList,
  formatDonorDisplay,
  formatPaise,
  isValidContributionReference,
  mapAlumniApiError,
  rupeesToPaise,
  summarizeFundraisingFigures,
  type ContributionRecord,
  type DonorRecord,
  type FundraisingCampaign,
  type PledgeRecord,
  type RecognitionPreference,
} from "../_lib/api";
import {
  BoundaryDisclosure,
  EmptyState,
  ErrorBanner,
  LoadingBlock,
  MetricCard,
  PageHeader,
  Panel,
  StatusBadge,
  SuccessBanner,
} from "../_components/AlumniUI";

type DonorTab = "contributions" | "pledges" | "donors";

export default function DonorsConsole() {
  const [tab, setTab] = useState<DonorTab>("contributions");
  const [campaigns, setCampaigns] = useState<FundraisingCampaign[]>([]);
  const [donors, setDonors] = useState<DonorRecord[]>([]);
  const [pledges, setPledges] = useState<PledgeRecord[]>([]);
  const [contributions, setContributions] = useState<ContributionRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Record contribution form
  const [contribCampaignId, setContribCampaignId] = useState("");
  const [contribDonorId, setContribDonorId] = useState("");
  const [contribPledgeId, setContribPledgeId] = useState("");
  const [contribRupees, setContribRupees] = useState("");
  const [contribChannel, setContribChannel] = useState("bank_transfer");
  const [contribRef, setContribRef] = useState("");
  const [contribDate, setContribDate] = useState("");

  // Create pledge form
  const [pledgeCampaignId, setPledgeCampaignId] = useState("");
  const [pledgeDonorId, setPledgeDonorId] = useState("");
  const [pledgeRupees, setPledgeRupees] = useState("");
  const [pledgeExpectedBy, setPledgeExpectedBy] = useState("");
  const [pledgeNote, setPledgeNote] = useState("");

  // Create donor & recognition preference
  const [donorType, setDonorType] = useState<"individual" | "organisation">("individual");
  const [donorName, setDonorName] = useState("");
  const [donorProfileId, setDonorProfileId] = useState("");
  const [donorPref, setDonorPref] = useState<RecognitionPreference>("named");
  const [myPref, setMyPref] = useState<RecognitionPreference>("named");

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [campRes, donorRes, pledgeRes, contribRes] = await Promise.all([
        alumniApi.listCampaigns(),
        alumniApi.listDonors(),
        alumniApi.listPledges(),
        alumniApi.listContributions(),
      ]);
      setCampaigns(extractList<FundraisingCampaign>(campRes, ["campaigns", "items", "rows"]));
      setDonors(extractList<DonorRecord>(donorRes, ["donors", "items", "rows"]));
      setPledges(extractList<PledgeRecord>(pledgeRes, ["pledges", "items", "rows"]));
      setContributions(extractList<ContributionRecord>(contribRes, ["contributions", "items", "rows"]));
    } catch (err) {
      setError(mapAlumniApiError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadAll();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadAll]);

  const summary = summarizeFundraisingFigures(pledges, contributions);

  async function handleRecordContribution(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);

    const amountPaise = rupeesToPaise(contribRupees);
    if (amountPaise < 100 || amountPaise > 10_000_000_000) {
      setError("Contribution amount must be between ₹1.00 and ₹10,00,00,000.");
      return;
    }
    if (!isValidContributionReference(contribRef)) {
      setError("Reference must be 4–40 alphanumeric/hyphen characters (bank UTR, cheque, or cash receipt reference — never card numbers, CVV, or UPI handles).");
      return;
    }

    try {
      await alumniApi.recordContribution({
        campaign_id: contribCampaignId,
        donor_id: contribDonorId || undefined,
        pledge_id: contribPledgeId || null,
        amount_paise: amountPaise,
        channel: contribChannel,
        reference: contribRef.trim(),
        received_on: contribDate || undefined,
      });
      setSuccess("Contribution recorded as Reported (Unverified). A second finance reviewer must confirm it before it counts as Received.");
      setContribRupees("");
      setContribRef("");
      setContribPledgeId("");
      await loadAll();
    } catch (err) {
      setError(mapAlumniApiError(err));
    }
  }

  async function handleConfirmContribution(id: string, decision: "verify" | "reject") {
    setError(null);
    setSuccess(null);
    try {
      await alumniApi.decideContribution(id, {
        decision,
        reason: decision === "verify" ? "Confirmed against bank/cash register" : "Reference could not be verified",
      });
      setSuccess(
        decision === "verify"
          ? "Contribution verified and counted as Confirmed Received."
          : "Reported contribution rejected.",
      );
      await loadAll();
    } catch (err) {
      setError(mapAlumniApiError(err));
    }
  }

  async function handleReverseContribution(id: string) {
    setError(null);
    setSuccess(null);
    try {
      await alumniApi.reverseContribution(id, { reason: "Recorded reversal entry (bank return / entry correction)" });
      setSuccess("Reversal recorded in M33 ledger. Handle any accounting adjustments separately outside M33.");
      await loadAll();
    } catch (err) {
      setError(mapAlumniApiError(err));
    }
  }

  async function handleCreatePledge(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    const amountPaise = rupeesToPaise(pledgeRupees);
    if (amountPaise < 100 || amountPaise > 10_000_000_000) {
      setError("Pledge amount must be between ₹1.00 and ₹10,00,00,000.");
      return;
    }
    try {
      await alumniApi.createPledge({
        campaign_id: pledgeCampaignId,
        donor_id: pledgeDonorId || undefined,
        amount_paise: amountPaise,
        expected_by: pledgeExpectedBy || undefined,
        note: pledgeNote.trim() || undefined,
      });
      setSuccess("Pledge recorded. Reminder: this is a pledge, not a payment, and is not counted as received money.");
      setPledgeRupees("");
      setPledgeNote("");
      await loadAll();
    } catch (err) {
      setError(mapAlumniApiError(err));
    }
  }

  async function handleCancelPledge(id: string) {
    setError(null);
    setSuccess(null);
    try {
      await alumniApi.cancelPledge(id, { reason: "Cancelled by donor or advancement office" });
      setSuccess("Pledge cancelled.");
      await loadAll();
    } catch (err) {
      setError(mapAlumniApiError(err));
    }
  }

  async function handleCreateDonor(e: React.FormEvent) {
    e.preventDefault();
    if (!donorName.trim()) return;
    setError(null);
    setSuccess(null);
    try {
      await alumniApi.createDonor({
        donor_type: donorType,
        display_name: donorType === "individual" ? donorName.trim() : undefined,
        organisation_name: donorType === "organisation" ? donorName.trim() : undefined,
        profile_id: donorProfileId.trim() || undefined,
        recognition_preference: donorPref,
      });
      setSuccess("Donor profile created.");
      setDonorName("");
      setDonorProfileId("");
      await loadAll();
    } catch (err) {
      setError(mapAlumniApiError(err));
    }
  }

  async function handleSaveMyPreference(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    try {
      await alumniApi.updateMyDonorPreference({ recognition_preference: myPref });
      setSuccess(`Your donor recognition preference is now set to ${myPref.replace(/_/g, " ")}.`);
      await loadAll();
    } catch (err) {
      setError(mapAlumniApiError(err));
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Module 33 · Donor Ledger & Dual-Control Verification"
        title="Donors, Pledges & Contributions"
        subtitle="Manage donor recognition preferences, non-binding pledges, and finance-verified contribution records."
      />

      <BoundaryDisclosure
        title="No Payment Gateway, No Bank Reconciliation, No M11/M12 Posting, No Tax Receipts"
        text="This console records offline bank/cash references only (4–40 alphanumeric/hyphen characters) — never enter card numbers, CVV, or UPI handles. Pledges are not payments. Only finance-verified contributions (confirmed by a second user, enforcing self_verification 403) count as Received. Reversals record status changes only."
      />

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <MetricCard
          label="Confirmed Received (Verified)"
          value={formatPaise(summary.confirmedReceivedPaise)}
          tone="success"
          hint={`${summary.verifiedContributionCount} verified contributions`}
        />
        <MetricCard
          label="Reported — Unverified"
          value={formatPaise(summary.reportedUnverifiedPaise)}
          tone="warning"
          hint={`${summary.reportedContributionCount} awaiting finance confirmation`}
        />
        <MetricCard
          label="Active Pledges (Not Received)"
          value={formatPaise(summary.activePledgedPaise)}
          tone="gold"
          hint={`${summary.activePledgeCount} open pledges — not payments`}
        />
      </div>

      <div className="flex flex-wrap gap-2">
        {(
          [
            ["contributions", "Contributions & Finance Confirmation"],
            ["pledges", "Pledges (Not Payments)"],
            ["donors", "Donors & Recognition Preferences"],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k}
            type="button"
            className={`alu-btn alu-btn-sm ${tab === k ? "alu-btn-primary" : "alu-btn-secondary"}`}
            onClick={() => setTab(k)}
          >
            {label}
          </button>
        ))}
      </div>

      {loading ? (
        <LoadingBlock label="Loading donor ledger..." />
      ) : tab === "contributions" ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <Panel
            title="Record Contribution (Offline Reference)"
            subtitle="Records as Reported (Unverified) until a second finance reviewer confirms."
          >
            <form className="space-y-3" onSubmit={(e) => void handleRecordContribution(e)}>
              <div>
                <label className="alu-label" htmlFor="c-camp">Campaign *</label>
                <select id="c-camp" className="alu-select" required value={contribCampaignId} onChange={(e) => setContribCampaignId(e.target.value)}>
                  <option value="">Select campaign...</option>
                  {campaigns.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title} ({c.status})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="alu-label" htmlFor="c-donor">Donor</label>
                <select id="c-donor" className="alu-select" value={contribDonorId} onChange={(e) => setContribDonorId(e.target.value)}>
                  <option value="">Self / Optional donor...</option>
                  {donors.map((d) => (
                    <option key={d.id} value={d.id}>
                      {formatDonorDisplay(d)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="alu-label" htmlFor="c-pledge">Linked Pledge ID (optional)</label>
                <input id="c-pledge" className="alu-input" value={contribPledgeId} onChange={(e) => setContribPledgeId(e.target.value)} placeholder="Optional pledge UUID" />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="alu-label" htmlFor="c-amt">Amount (INR ₹) *</label>
                  <input id="c-amt" className="alu-input" type="number" min={1} step="0.01" required value={contribRupees} onChange={(e) => setContribRupees(e.target.value)} />
                </div>
                <div>
                  <label className="alu-label" htmlFor="c-ch">Channel</label>
                  <select id="c-ch" className="alu-select" value={contribChannel} onChange={(e) => setContribChannel(e.target.value)}>
                    <option value="bank_transfer">Bank Transfer (NEFT/RTGS/IMPS)</option>
                    <option value="cheque">Cheque / DD</option>
                    <option value="cash">Cash Office Receipt</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="alu-label" htmlFor="c-ref">Bank / Cash Reference * (4–40 A-Z, 0-9, -)</label>
                <input
                  id="c-ref"
                  className="alu-input"
                  required
                  value={contribRef}
                  onChange={(e) => setContribRef(e.target.value)}
                  placeholder="UTR20261223-001 (No card/CVV/UPI)"
                />
              </div>
              <div>
                <label className="alu-label" htmlFor="c-date">Received Date</label>
                <input id="c-date" className="alu-input" type="date" value={contribDate} onChange={(e) => setContribDate(e.target.value)} />
              </div>
              <button type="submit" className="alu-btn alu-btn-primary w-full">
                Record as Reported (Unverified)
              </button>
            </form>
          </Panel>

          <Panel title="Contributions Register" subtitle="Finance confirmation enforces self_verification 403 separation of duties." className="lg:col-span-2">
            {contributions.length === 0 ? (
              <EmptyState title="No contributions recorded" description="Record an offline bank/cash contribution reference to begin verification." />
            ) : (
              <div className="alu-table-wrap">
                <table className="alu-table">
                  <thead>
                    <tr>
                      <th>Reference</th>
                      <th>Campaign / Donor</th>
                      <th>Amount</th>
                      <th>Status</th>
                      <th>Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {contributions.map((c) => (
                      <tr key={c.id}>
                        <td className="font-mono text-xs text-[#10243D]">{c.reference}</td>
                        <td>
                          <div className="font-semibold text-[#10243D]">{c.campaign_title ?? c.campaign_id}</div>
                          <div className="text-xs text-[#52647C]">{c.donor_name ?? c.donor_id}</div>
                        </td>
                        <td className="alu-num font-semibold">{formatPaise(c.amount_paise)}</td>
                        <td>
                          <StatusBadge status={c.status} />
                        </td>
                        <td>
                          <div className="flex flex-wrap gap-1.5">
                            {c.status === "reported" ? (
                              <>
                                <button
                                  type="button"
                                  className="alu-btn alu-btn-sm alu-btn-primary"
                                  onClick={() => void handleConfirmContribution(c.id, "verify")}
                                >
                                  Confirm
                                </button>
                                <button
                                  type="button"
                                  className="alu-btn alu-btn-sm alu-btn-danger"
                                  onClick={() => void handleConfirmContribution(c.id, "reject")}
                                >
                                  Reject
                                </button>
                              </>
                            ) : null}
                            {c.status === "verified" ? (
                              <button
                                type="button"
                                className="alu-btn alu-btn-sm alu-btn-danger"
                                onClick={() => void handleReverseContribution(c.id)}
                              >
                                Record Reversal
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
        </div>
      ) : tab === "pledges" ? (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <Panel title="Record Pledge" subtitle="This is a pledge, not a payment.">
            <div className="alu-alert alu-alert-warning mb-3">
              <strong>This is a pledge, not a payment.</strong> Pledges are tracked separately and never counted as received money.
            </div>
            <form className="space-y-3" onSubmit={(e) => void handleCreatePledge(e)}>
              <div>
                <label className="alu-label" htmlFor="pl-camp">Campaign *</label>
                <select id="pl-camp" className="alu-select" required value={pledgeCampaignId} onChange={(e) => setPledgeCampaignId(e.target.value)}>
                  <option value="">Select campaign...</option>
                  {campaigns.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.title}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="alu-label" htmlFor="pl-donor">Donor</label>
                <select id="pl-donor" className="alu-select" value={pledgeDonorId} onChange={(e) => setPledgeDonorId(e.target.value)}>
                  <option value="">Self / Optional donor...</option>
                  {donors.map((d) => (
                    <option key={d.id} value={d.id}>
                      {formatDonorDisplay(d)}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="alu-label" htmlFor="pl-amt">Pledge Amount (INR ₹) *</label>
                <input id="pl-amt" className="alu-input" type="number" min={1} required value={pledgeRupees} onChange={(e) => setPledgeRupees(e.target.value)} />
              </div>
              <div>
                <label className="alu-label" htmlFor="pl-exp">Expected By</label>
                <input id="pl-exp" className="alu-input" type="date" value={pledgeExpectedBy} onChange={(e) => setPledgeExpectedBy(e.target.value)} />
              </div>
              <div>
                <label className="alu-label" htmlFor="pl-note">Note</label>
                <textarea id="pl-note" className="alu-textarea" value={pledgeNote} onChange={(e) => setPledgeNote(e.target.value)} />
              </div>
              <button type="submit" className="alu-btn alu-btn-gold w-full">
                Save Pledge (Not a Payment)
              </button>
            </form>
          </Panel>

          <Panel title="Pledges Register" subtitle="Open commitments awaiting fulfillment." className="lg:col-span-2">
            {pledges.length === 0 ? (
              <EmptyState title="No pledges recorded" description="Record a donor pledge commitment on the left." />
            ) : (
              <div className="alu-table-wrap">
                <table className="alu-table">
                  <thead>
                    <tr>
                      <th>Campaign</th>
                      <th>Donor</th>
                      <th>Pledged Amount</th>
                      <th>Status</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {pledges.map((p) => (
                      <tr key={p.id}>
                        <td className="font-semibold text-[#10243D]">{p.campaign_title ?? p.campaign_id}</td>
                        <td>{p.donor_name ?? p.donor_id}</td>
                        <td className="alu-num text-[#8a6416] font-semibold">{formatPaise(p.amount_paise)}</td>
                        <td>
                          <StatusBadge status={p.status} />
                        </td>
                        <td>
                          {p.status === "pledged" || p.status === "active" ? (
                            <button
                              type="button"
                              className="alu-btn alu-btn-sm alu-btn-danger"
                              onClick={() => void handleCancelPledge(p.id)}
                            >
                              Cancel Pledge
                            </button>
                          ) : (
                            <span className="text-xs text-[#52647C]">Closed</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="space-y-5">
            <Panel title="Add Donor / Organisation" subtitle="Individual alumnus or corporate/foundation donor.">
              <form className="space-y-3" onSubmit={(e) => void handleCreateDonor(e)}>
                <div>
                  <label className="alu-label" htmlFor="dn-type">Donor Type</label>
                  <select id="dn-type" className="alu-select" value={donorType} onChange={(e) => setDonorType(e.target.value as "individual" | "organisation")}>
                    <option value="individual">Individual</option>
                    <option value="organisation">Organisation / Foundation</option>
                  </select>
                </div>
                <div>
                  <label className="alu-label" htmlFor="dn-name">Display / Organisation Name *</label>
                  <input id="dn-name" className="alu-input" required value={donorName} onChange={(e) => setDonorName(e.target.value)} />
                </div>
                <div>
                  <label className="alu-label" htmlFor="dn-prof">Linked Alumni Profile ID (optional)</label>
                  <input id="dn-prof" className="alu-input" value={donorProfileId} onChange={(e) => setDonorProfileId(e.target.value)} />
                </div>
                <div>
                  <label className="alu-label" htmlFor="dn-pref">Recognition Preference</label>
                  <select id="dn-pref" className="alu-select" value={donorPref} onChange={(e) => setDonorPref(e.target.value as RecognitionPreference)}>
                    <option value="named">Named</option>
                    <option value="class_only">Class Only</option>
                    <option value="anonymous">Anonymous</option>
                  </select>
                </div>
                <button type="submit" className="alu-btn alu-btn-primary w-full">
                  Create Donor
                </button>
              </form>
            </Panel>

            <Panel title="My Donor Recognition Preference" subtitle="PUT /api/v1/alumni/donors/me">
              <form className="space-y-3" onSubmit={(e) => void handleSaveMyPreference(e)}>
                <select aria-label="My recognition preference" className="alu-select" value={myPref} onChange={(e) => setMyPref(e.target.value as RecognitionPreference)}>
                  <option value="named">Named (Show my name)</option>
                  <option value="class_only">Class Only (Show passing year only)</option>
                  <option value="anonymous">Anonymous (Hide my identity)</option>
                </select>
                <button type="submit" className="alu-btn alu-btn-gold w-full">
                  Update My Recognition Preference
                </button>
              </form>
            </Panel>
          </div>

          <Panel title="Donor Directory" subtitle="Recognition preferences strictly respected." className="lg:col-span-2">
            {donors.length === 0 ? (
              <EmptyState title="No donor records" description="Create an individual or organisation donor profile." />
            ) : (
              <div className="alu-table-wrap">
                <table className="alu-table">
                  <thead>
                    <tr>
                      <th>Public Display</th>
                      <th>Type</th>
                      <th>Recognition</th>
                      <th>Confirmed Given</th>
                      <th>Pledged</th>
                    </tr>
                  </thead>
                  <tbody>
                    {donors.map((d) => (
                      <tr key={d.id}>
                        <td className="font-semibold text-[#10243D]">{formatDonorDisplay(d)}</td>
                        <td className="text-xs text-[#52647C]">{d.donor_type ?? "individual"}</td>
                        <td>
                          <StatusBadge status={d.recognition_preference} />
                        </td>
                        <td className="alu-num text-[#0f766e] font-semibold">{formatPaise(d.total_confirmed_paise ?? 0)}</td>
                        <td className="alu-num text-[#8a6416]">{formatPaise(d.total_pledged_paise ?? 0)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Panel>
        </div>
      )}
    </div>
  );
}
