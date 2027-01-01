"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  alumniApi,
  extractList,
  formatPaise,
  mapAlumniApiError,
  rupeesToPaise,
  type FundraisingCampaign,
} from "../_lib/api";
import {
  BoundaryDisclosure,
  EmptyState,
  ErrorBanner,
  LoadingBlock,
  MetricCard,
  ModalShell,
  PageHeader,
  Panel,
  StatusBadge,
  SuccessBanner,
} from "../_components/AlumniUI";

export default function CampaignsConsole() {
  const [campaigns, setCampaigns] = useState<FundraisingCampaign[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Create campaign form
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState<"scholarship" | "infrastructure" | "library_lab" | "student_support" | "institutional" | "community">("scholarship");
  const [restriction, setRestriction] = useState<"restricted" | "unrestricted">("restricted");
  const [goalRupees, setGoalRupees] = useState("500000");
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [description, setDescription] = useState("");

  // Campaign detail modal
  const [detail, setDetail] = useState<FundraisingCampaign | null>(null);

  const loadCampaigns = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await alumniApi.listCampaigns();
      setCampaigns(extractList<FundraisingCampaign>(res, ["campaigns", "items", "rows"]));
    } catch (err) {
      setError(mapAlumniApiError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadCampaigns();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadCampaigns]);

  async function handleCreateCampaign(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    if (!startsAt || !endsAt) {
      setError("Choose when the campaign starts and ends.");
      return;
    }
    if (endsAt < startsAt) {
      setError("The campaign cannot end before it starts.");
      return;
    }
    const goalPaise = rupeesToPaise(goalRupees);
    if (goalPaise < 100 || goalPaise > 10_000_000_000) {
      setError("Campaign goal must be between ₹1.00 and ₹10,00,00,000.");
      return;
    }
    setError(null);
    setSuccess(null);
    try {
      await alumniApi.createCampaign({
        title: title.trim(),
        category,
        restriction,
        goal_paise: goalPaise,
        starts_on: startsAt,
        ends_on: endsAt,
        description: description.trim() || undefined,
      });
      setSuccess("Campaign created in draft status. Submit it for dual-control approval.");
      setTitle("");
      setDescription("");
      await loadCampaigns();
    } catch (err) {
      setError(mapAlumniApiError(err));
    }
  }

  async function openCampaignDetail(id: string) {
    setError(null);
    try {
      const res = await alumniApi.getCampaign(id);
      setDetail(res);
    } catch (err) {
      setError(mapAlumniApiError(err));
    }
  }

  async function handleLifecycle(
    id: string,
    action: "submit" | "approve" | "reject" | "publish" | "close" | "cancel",
  ) {
    setError(null);
    setSuccess(null);
    try {
      if (action === "submit") {
        await alumniApi.submitCampaign(id);
        setSuccess("Campaign submitted for approval by a second authorized staff member.");
      } else if (action === "approve" || action === "reject") {
        await alumniApi.decideCampaign(id, {
          decision: action,
          reason: action === "reject" ? "Returned for revisions" : "Approved by advancement reviewer",
        });
        setSuccess(`Campaign ${action === "approve" ? "approved" : "rejected"}.`);
      } else if (action === "publish") {
        await alumniApi.publishCampaign(id);
        setSuccess("Campaign published.");
      } else {
        await alumniApi.closeCampaign(id, {
          status: action === "cancel" ? "cancelled" : "closed",
          reason: `Marked ${action} by advancement staff`,
        });
        setSuccess(`Campaign ${action === "cancel" ? "cancelled" : "closed"}.`);
      }
      await loadCampaigns();
      if (detail?.id === id) {
        await openCampaignDetail(id);
      }
    } catch (err) {
      setError(mapAlumniApiError(err));
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Module 33 · Advancement & Dual-Control Governance"
        title="Fundraising Campaigns"
        subtitle="Create, submit, approve with separation of duties, publish, and track confirmed received vs pledged vs reported unverified funds."
      />

      <BoundaryDisclosure
        title="Dual-Control Approval & Progress Calculation"
        text="Campaign creators cannot approve their own campaigns (self_approval 403). Progress toward goal is calculated strictly from Confirmed Received (verified contributions only). Pledges and reported unverified entries are displayed separately and never added to received totals."
      />

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        <Panel title="Create Fundraising Campaign" subtitle="Starts in draft status with optimistic version control.">
          <form className="space-y-3" onSubmit={(e) => void handleCreateCampaign(e)}>
            <div>
              <label className="alu-label" htmlFor="cmp-title">Campaign Title *</label>
              <input id="cmp-title" className="alu-input" required value={title} onChange={(e) => setTitle(e.target.value)} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="alu-label" htmlFor="cmp-cat">Purpose</label>
                <select id="cmp-cat" className="alu-select" value={category} onChange={(e) => setCategory(e.target.value as typeof category)}>
                  <option value="scholarship">Scholarship</option>
                  <option value="infrastructure">Infrastructure</option>
                  <option value="library_lab">Library or lab</option>
                  <option value="student_support">Student support</option>
                  <option value="institutional">Institutional</option>
                  <option value="community">Community</option>
                </select>
              </div>
              <div>
                <label className="alu-label" htmlFor="cmp-res">Use of funds</label>
                <select id="cmp-res" className="alu-select" value={restriction} onChange={(e) => setRestriction(e.target.value as typeof restriction)}>
                  <option value="restricted">Restricted to this purpose</option>
                  <option value="unrestricted">Unrestricted</option>
                </select>
              </div>
            </div>
            <div>
              <label className="alu-label" htmlFor="cmp-goal">Goal Amount (INR ₹) *</label>
              <input id="cmp-goal" className="alu-input" type="number" min={1} step="1" required value={goalRupees} onChange={(e) => setGoalRupees(e.target.value)} />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="alu-label" htmlFor="cmp-start">Starts *</label>
                <input id="cmp-start" className="alu-input" type="date" required value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
              </div>
              <div>
                <label className="alu-label" htmlFor="cmp-end">Ends *</label>
                <input id="cmp-end" className="alu-input" type="date" required value={endsAt} onChange={(e) => setEndsAt(e.target.value)} />
              </div>
            </div>
            <div>
              <label className="alu-label" htmlFor="cmp-desc">Description</label>
              <textarea id="cmp-desc" className="alu-textarea" value={description} onChange={(e) => setDescription(e.target.value)} />
            </div>
            <button type="submit" className="alu-btn alu-btn-primary w-full">
              Create Draft Campaign
            </button>
          </form>
        </Panel>

        <Panel title="Campaign Portfolio" subtitle="Confirmed received, reported unverified, and pledged totals shown separately." className="lg:col-span-2">
          {loading ? (
            <LoadingBlock label="Loading campaigns..." />
          ) : campaigns.length === 0 ? (
            <EmptyState title="No fundraising campaigns" description="Create a draft campaign to begin advancement planning." />
          ) : (
            <div className="alu-table-wrap">
              <table className="alu-table">
                <thead>
                  <tr>
                    <th>Campaign</th>
                    <th>Status</th>
                    <th>Goal</th>
                    <th>Confirmed</th>
                    <th>Pledged</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {campaigns.map((c) => (
                    <tr key={c.id}>
                      <td>
                        <div className="font-semibold text-[#10243D]">{c.title}</div>
                        {c.purpose ? <div className="text-xs text-[#52647C]">{c.purpose}</div> : null}
                      </td>
                      <td>
                        <StatusBadge status={c.status} />
                      </td>
                      <td className="alu-num">{formatPaise(c.goal_paise)}</td>
                      <td className="alu-num font-semibold text-[#0f766e]">
                        {formatPaise(c.received_paise ?? 0)}
                      </td>
                      <td className="alu-num text-[#8a6416]">{formatPaise(c.pledged_paise ?? 0)}</td>
                      <td>
                        <div className="flex flex-wrap gap-1.5">
                          <button
                            type="button"
                            className="alu-btn alu-btn-sm alu-btn-secondary"
                            onClick={() => void openCampaignDetail(c.id)}
                          >
                            Detail
                          </button>
                          {c.status === "draft" ? (
                            <button
                              type="button"
                              className="alu-btn alu-btn-sm alu-btn-primary"
                              onClick={() => void handleLifecycle(c.id, "submit")}
                            >
                              Submit
                            </button>
                          ) : null}
                          {c.status === "pending_approval" || c.status === "submitted" ? (
                            <>
                              <button
                                type="button"
                                className="alu-btn alu-btn-sm alu-btn-primary"
                                onClick={() => void handleLifecycle(c.id, "approve")}
                              >
                                Approve
                              </button>
                              <button
                                type="button"
                                className="alu-btn alu-btn-sm alu-btn-danger"
                                onClick={() => void handleLifecycle(c.id, "reject")}
                              >
                                Reject
                              </button>
                            </>
                          ) : null}
                          {c.status === "approved" ? (
                            <button
                              type="button"
                              className="alu-btn alu-btn-sm alu-btn-gold"
                              onClick={() => void handleLifecycle(c.id, "publish")}
                            >
                              Publish
                            </button>
                          ) : null}
                          {c.status === "published" ? (
                            <button
                              type="button"
                              className="alu-btn alu-btn-sm alu-btn-danger"
                              onClick={() => void handleLifecycle(c.id, "close")}
                            >
                              Close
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

      <ModalShell open={Boolean(detail)} title={detail ? `Campaign Detail · ${detail.title}` : "Campaign Detail"} onClose={() => setDetail(null)}>
        {detail ? (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <div className="font-bold text-[#10243D]">{detail.title}</div>
                <div className="text-xs text-[#52647C]">{detail.purpose ?? "General Advancement"} · v{detail.version ?? 1}</div>
              </div>
              <StatusBadge status={detail.status} />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <MetricCard label="Campaign Goal" value={formatPaise(detail.goal_paise)} />
              <MetricCard
                label="Confirmed Received (Verified)"
                value={formatPaise(detail.received_paise ?? 0)}
                tone="success"
                hint="Only finance-verified contributions"
              />
              <MetricCard
                label="Pledged (Not Received)"
                value={formatPaise(detail.pledged_paise ?? 0)}
                tone="gold"
                hint="Commitments only"
              />
              <MetricCard
                label="Reported Unverified"
                value={formatPaise(detail.reported_unverified_paise ?? 0)}
                tone="warning"
                hint="Awaiting finance confirmation"
              />
            </div>

            {detail.description ? <p className="text-xs text-[#52647C]">{detail.description}</p> : null}
          </div>
        ) : null}
      </ModalShell>
    </div>
  );
}
