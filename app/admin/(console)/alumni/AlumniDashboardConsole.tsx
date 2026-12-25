"use client";

import Link from "next/link";
import React, { useCallback, useEffect, useState } from "react";
import {
  alumniApi,
  extractList,
  formatPaise,
  mapAlumniApiError,
  type AlumniDashboardData,
  type AlumniEvent,
  type FundraisingCampaign,
} from "./_lib/api";
import {
  BoundaryDisclosure,
  EmptyState,
  ErrorBanner,
  LoadingBlock,
  MetricCard,
  PageHeader,
  Panel,
  StatusBadge,
} from "./_components/AlumniUI";

export default function AlumniDashboardConsole() {
  const [campusId, setCampusId] = useState("");
  const [passingYear, setPassingYear] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  const [dashboard, setDashboard] = useState<AlumniDashboardData | null>(null);
  const [campaigns, setCampaigns] = useState<FundraisingCampaign[]>([]);
  const [events, setEvents] = useState<AlumniEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [dashRes, campRes, evRes] = await Promise.all([
        alumniApi.getDashboard({
          campus_id: campusId || undefined,
          passing_year: passingYear || undefined,
          from: fromDate || undefined,
          to: toDate || undefined,
        }),
        alumniApi.listCampaigns({ campus_id: campusId || undefined }),
        alumniApi.listEvents({ campus_id: campusId || undefined }),
      ]);
      setDashboard(dashRes);
      setCampaigns(extractList<FundraisingCampaign>(campRes, ["campaigns", "items", "rows"]));
      setEvents(extractList<AlumniEvent>(evRes, ["events", "items", "rows"]));
    } catch (err) {
      setError(mapAlumniApiError(err));
    } finally {
      setLoading(false);
    }
  }, [campusId, passingYear, fromDate, toDate]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadData();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadData]);

  const totalProfiles = dashboard?.profiles?.total ?? 0;
  const verifiedProfiles = dashboard?.profiles?.verified ?? 0;
  const pendingProfiles = dashboard?.profiles?.pending ?? 0;
  const openRequests = dashboard?.requests?.open ?? dashboard?.requests?.pending ?? 0;
  const activeGroups = dashboard?.groups?.active ?? dashboard?.groups?.total ?? 0;
  const activeMentorships = dashboard?.mentoring?.active_mentorships ?? 0;
  const openOpportunities = dashboard?.volunteering?.open_opportunities ?? 0;
  const upcomingEvents = dashboard?.events?.upcoming ?? events.filter((e) => e.status === "published").length;

  const receivedPaise = dashboard?.fundraising?.received_paise ?? 0;
  const pledgedPaise = dashboard?.fundraising?.pledged_paise ?? 0;
  const reportedUnverifiedPaise = dashboard?.fundraising?.reported_unverified_paise ?? 0;

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Module 33 · Alumni & Advancement"
        title="Alumni & Advancement Overview"
        subtitle="Verified alumni network, engagement operations, reunions, and transparent fundraising governance."
        actions={
          <>
            <Link href="/admin/alumni/profiles" className="alu-btn alu-btn-gold">
              Verify Profiles
            </Link>
            <Link href="/admin/alumni/donors" className="alu-btn alu-btn-secondary">
              Record Contribution
            </Link>
            <button type="button" className="alu-btn alu-btn-secondary" onClick={() => void loadData()}>
              Refresh
            </button>
          </>
        }
      />

      <BoundaryDisclosure
        title="Fundraising & Accounting Boundary"
        text="Only finance-verified contributions are counted as Confirmed Received. Pledges are non-binding commitments and reported contributions are unverified until confirmed by a second staff member. DronaIQ M33 does not process payments, match bank feeds, post to M11/M12 accounting, or issue tax receipts."
      />

      <ErrorBanner message={error} onDismiss={() => setError(null)} />

      <Panel
        title="Scope Filters"
        subtitle="Filter operational metrics by campus, passing batch, and reporting date window."
        actions={
          <button type="button" className="alu-btn alu-btn-primary alu-btn-sm" onClick={() => void loadData()}>
            Apply Filters
          </button>
        }
      >
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <div>
            <label className="alu-label" htmlFor="dash-campus">Campus ID</label>
            <input
              id="dash-campus"
              className="alu-input"
              value={campusId}
              onChange={(e) => setCampusId(e.target.value)}
              placeholder="All campuses"
            />
          </div>
          <div>
            <label className="alu-label" htmlFor="dash-year">Passing Year</label>
            <input
              id="dash-year"
              className="alu-input"
              type="number"
              value={passingYear}
              onChange={(e) => setPassingYear(e.target.value)}
              placeholder="e.g. 2018"
            />
          </div>
          <div>
            <label className="alu-label" htmlFor="dash-from">From Date</label>
            <input
              id="dash-from"
              className="alu-input"
              type="date"
              value={fromDate}
              onChange={(e) => setFromDate(e.target.value)}
            />
          </div>
          <div>
            <label className="alu-label" htmlFor="dash-to">To Date</label>
            <input
              id="dash-to"
              className="alu-input"
              type="date"
              value={toDate}
              onChange={(e) => setToDate(e.target.value)}
            />
          </div>
        </div>
      </Panel>

      {loading ? (
        <LoadingBlock label="Loading alumni advancement dashboard..." />
      ) : (
        <>
          <div className="alu-kpi-grid">
            <MetricCard label="Total Alumni Profiles" value={totalProfiles} hint={`${verifiedProfiles} verified`} />
            <MetricCard
              label="Pending Verification"
              value={pendingProfiles}
              tone={pendingProfiles > 0 ? "warning" : "success"}
              hint="Requires dual-control review"
            />
            <MetricCard
              label="Open Alumni Requests"
              value={openRequests}
              tone={openRequests > 0 ? "warning" : "default"}
              hint="Profile, career & stories"
            />
            <MetricCard label="Active Groups" value={activeGroups} hint="Batch, campus & regional" />
            <MetricCard
              label="Active Mentorships"
              value={activeMentorships}
              hint={`${openOpportunities} volunteer openings`}
            />
            <MetricCard label="Upcoming Reunions" value={upcomingEvents} hint="M33 alumni RSVP roster" />
          </div>

          <Panel
            title="Fundraising Ledger Honesty Split"
            subtitle="Strict separation between confirmed received money, reported unverified entries, and unpaid pledges."
            actions={
              <Link href="/admin/alumni/campaigns" className="alu-btn alu-btn-secondary alu-btn-sm">
                Manage Campaigns
              </Link>
            }
          >
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <MetricCard
                label="Confirmed Received (Verified Only)"
                value={formatPaise(receivedPaise)}
                tone="success"
                hint="Finance-confirmed contributions only"
              />
              <MetricCard
                label="Reported — Unverified"
                value={formatPaise(reportedUnverifiedPaise)}
                tone="warning"
                hint="Awaiting finance confirmation — NOT received"
              />
              <MetricCard
                label="Active Pledges (Not Received)"
                value={formatPaise(pledgedPaise)}
                tone="gold"
                hint="Commitments only — NOT counted as money received"
              />
            </div>
          </Panel>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <Panel
              title="Campaign Performance"
              subtitle="Live status with confirmed vs pledged separation."
              actions={
                <Link href="/admin/alumni/campaigns" className="alu-btn alu-btn-sm alu-btn-secondary">
                  View All
                </Link>
              }
            >
              {campaigns.length === 0 ? (
                <EmptyState
                  title="No campaigns found"
                  description="Create and submit a fundraising campaign for dual-control approval."
                  action={
                    <Link href="/admin/alumni/campaigns" className="alu-btn alu-btn-primary alu-btn-sm">
                      Go to Campaigns
                    </Link>
                  }
                />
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
                      </tr>
                    </thead>
                    <tbody>
                      {campaigns.slice(0, 6).map((c) => (
                        <tr key={c.id}>
                          <td className="font-semibold text-[#10243D]">{c.title}</td>
                          <td>
                            <StatusBadge status={c.status} />
                          </td>
                          <td className="alu-num">{formatPaise(c.goal_paise)}</td>
                          <td className="alu-num font-semibold text-[#0f766e]">
                            {formatPaise(c.received_paise ?? 0)}
                          </td>
                          <td className="alu-num text-[#8a6416]">{formatPaise(c.pledged_paise ?? 0)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>

            <Panel
              title="Upcoming Reunions & Events"
              subtitle="Alumni events with authoritative M33 RSVP and waitlist counts."
              actions={
                <Link href="/admin/alumni/events" className="alu-btn alu-btn-sm alu-btn-secondary">
                  View All
                </Link>
              }
            >
              {events.length === 0 ? (
                <EmptyState
                  title="No alumni events scheduled"
                  description="Schedule a reunion or review alumni event proposals."
                  action={
                    <Link href="/admin/alumni/events" className="alu-btn alu-btn-primary alu-btn-sm">
                      Manage Events
                    </Link>
                  }
                />
              ) : (
                <div className="alu-table-wrap">
                  <table className="alu-table">
                    <thead>
                      <tr>
                        <th>Event</th>
                        <th>Status</th>
                        <th>Starts</th>
                        <th>Going / Waitlist</th>
                      </tr>
                    </thead>
                    <tbody>
                      {events.slice(0, 6).map((ev) => (
                        <tr key={ev.id}>
                          <td className="font-semibold text-[#10243D]">{ev.title}</td>
                          <td>
                            <StatusBadge status={ev.status} />
                          </td>
                          <td className="text-xs text-[#52647C]">
                            {ev.starts_at ? new Date(ev.starts_at).toLocaleDateString("en-IN") : "TBD"}
                          </td>
                          <td className="alu-num">
                            {ev.rsvp_going_count ?? 0} / {ev.rsvp_waitlist_count ?? 0}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Panel>
          </div>
        </>
      )}
    </div>
  );
}
