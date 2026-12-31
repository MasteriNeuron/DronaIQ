"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  alumniApi,
  extractList,
  mapAlumniApiError,
  type DocumentLinkRecord,
} from "../_lib/api";
import {
  BoundaryDisclosure,
  EmptyState,
  ErrorBanner,
  LoadingBlock,
  PageHeader,
  Panel,
  StatusBadge,
  SuccessBanner,
} from "../_components/AlumniUI";

export default function DocumentsConsole() {
  const [docs, setDocs] = useState<DocumentLinkRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Link M25 Document form
  const [entityType, setEntityType] = useState("contribution");
  const [entityId, setEntityId] = useState("");
  const [m25DocId, setM25DocId] = useState("");
  const [category, setCategory] = useState("acknowledgement_letter");
  const [label, setLabel] = useState("");

  // M18 Announcement form
  const [annTitle, setAnnTitle] = useState("");
  const [annBody, setAnnBody] = useState("");
  const [annAudience, setAnnAudience] = useState("all_verified");
  const [annGroupId, setAnnGroupId] = useState("");
  const [annYear, setAnnYear] = useState("");
  const [lastQueuedResult, setLastQueuedResult] = useState<{
    status: string;
    queuedCount?: number;
    note?: string;
  } | null>(null);

  const loadDocs = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await alumniApi.listDocuments();
      setDocs(extractList<DocumentLinkRecord>(res, ["documents", "links", "items", "rows"]));
    } catch (err) {
      setError(mapAlumniApiError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadDocs();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadDocs]);

  async function handleLinkDocument(e: React.FormEvent) {
    e.preventDefault();
    if (!entityId.trim() || !m25DocId.trim()) return;
    setError(null);
    setSuccess(null);
    try {
      await alumniApi.linkDocument({
        entity_type: entityType,
        entity_id: entityId.trim(),
        m25_document_id: m25DocId.trim(),
        category,
        label: label.trim() || undefined,
      });
      setSuccess("M25 document linked to alumni record.");
      setEntityId("");
      setM25DocId("");
      setLabel("");
      await loadDocs();
    } catch (err) {
      setError(mapAlumniApiError(err));
    }
  }

  async function handleUnlink(id: string) {
    setError(null);
    setSuccess(null);
    try {
      await alumniApi.unlinkDocument(id);
      setSuccess("Document link removed.");
      await loadDocs();
    } catch (err) {
      setError(mapAlumniApiError(err));
    }
  }

  async function handleQueueAnnouncement(e: React.FormEvent) {
    e.preventDefault();
    if (!annTitle.trim() || !annBody.trim()) return;
    setError(null);
    setSuccess(null);
    try {
      const res = await alumniApi.queueAnnouncement({
        title: annTitle.trim(),
        body: annBody.trim(),
        audience: annAudience,
        group_id: annGroupId.trim() || null,
        passing_year: annYear ? Number(annYear) : null,
      });
      setLastQueuedResult({
        status: "Queued",
        queuedCount: res?.queued_count ?? res?.recipient_count,
        note: res?.note,
      });
      setSuccess("Announcement Queued via M18 in-app delivery pipeline (not marked Delivered).");
      setAnnTitle("");
      setAnnBody("");
    } catch (err) {
      setError(mapAlumniApiError(err));
    }
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Module 33 · M25 Document Links & M18 Announcements"
        title="Documents & Announcements"
        subtitle="Link verified M25 documents (including non-tax acknowledgement letters) and queue M18 in-app alumni announcements."
      />

      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        <BoundaryDisclosure
          title="Non-Receipt / Non-Tax Disclaimer"
          text="Linking an acknowledgement letter requires a finance-verified contribution. Acknowledgement letters linked in M33 are courtesy thank-you documents only — they are NOT financial receipts and NOT 80G/tax deduction certificates."
        />
        <BoundaryDisclosure
          title="M18 Delivery Boundary"
          text="Announcements are always labelled 'Queued' (never 'Delivered'). In-app announcements only reach verified alumni who have a linked M27 school login; alumni without school logins cannot receive in-app notices."
        />
      </div>

      <ErrorBanner message={error} onDismiss={() => setError(null)} />
      <SuccessBanner message={success} onDismiss={() => setSuccess(null)} />

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Panel title="Link M25 Document" subtitle="Attach an existing M25 document ID to a verified contribution, campaign, event, or profile.">
          <form className="space-y-3" onSubmit={(e) => void handleLinkDocument(e)}>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="alu-label" htmlFor="doc-et">Entity Type</label>
                <select id="doc-et" className="alu-select" value={entityType} onChange={(e) => setEntityType(e.target.value)}>
                  <option value="contribution">Verified Contribution</option>
                  <option value="campaign">Fundraising Campaign</option>
                  <option value="event">Reunion / Event</option>
                  <option value="profile">Alumni Profile</option>
                </select>
              </div>
              <div>
                <label className="alu-label" htmlFor="doc-cat">Category</label>
                <select id="doc-cat" className="alu-select" value={category} onChange={(e) => setCategory(e.target.value)}>
                  <option value="acknowledgement_letter">Acknowledgement Letter (Non-Tax)</option>
                  <option value="campaign_brochure">Campaign Brochure</option>
                  <option value="event_program">Event Programme</option>
                  <option value="verification_evidence">Verification Evidence</option>
                </select>
              </div>
            </div>
            <div>
              <label className="alu-label" htmlFor="doc-eid">Target Record ID *</label>
              <input id="doc-eid" className="alu-input" required value={entityId} onChange={(e) => setEntityId(e.target.value)} placeholder="UUID of contribution / campaign / event / profile" />
            </div>
            <div>
              <label className="alu-label" htmlFor="doc-m25">M25 Document ID *</label>
              <input id="doc-m25" className="alu-input" required value={m25DocId} onChange={(e) => setM25DocId(e.target.value)} placeholder="UUID from M25 Document Vault" />
            </div>
            <div>
              <label className="alu-label" htmlFor="doc-lbl">Display Label</label>
              <input id="doc-lbl" className="alu-input" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="e.g. Thank-You Letter (Non-Tax)" />
            </div>
            <button type="submit" className="alu-btn alu-btn-primary w-full">
              Link M25 Document
            </button>
          </form>
        </Panel>

        <Panel title="Queue M18 Alumni Announcement" subtitle="Always marked Queued for linked M27 in-app recipients only.">
          <form className="space-y-3" onSubmit={(e) => void handleQueueAnnouncement(e)}>
            <div>
              <label className="alu-label" htmlFor="ann-title">Subject / Title *</label>
              <input id="ann-title" className="alu-input" required value={annTitle} onChange={(e) => setAnnTitle(e.target.value)} />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="alu-label" htmlFor="ann-aud">Audience</label>
                <select id="ann-aud" className="alu-select" value={annAudience} onChange={(e) => setAnnAudience(e.target.value)}>
                  <option value="all_verified">All Verified (With Login)</option>
                  <option value="group">Specific Group</option>
                  <option value="batch">Specific Passing Year</option>
                </select>
              </div>
              <div>
                <label className="alu-label" htmlFor="ann-grp">Group ID (if group)</label>
                <input id="ann-grp" className="alu-input" value={annGroupId} onChange={(e) => setAnnGroupId(e.target.value)} />
              </div>
              <div>
                <label className="alu-label" htmlFor="ann-yr">Passing Year (if batch)</label>
                <input id="ann-yr" className="alu-input" type="number" value={annYear} onChange={(e) => setAnnYear(e.target.value)} />
              </div>
            </div>
            <div>
              <label className="alu-label" htmlFor="ann-body">Message Body *</label>
              <textarea id="ann-body" className="alu-textarea" required value={annBody} onChange={(e) => setAnnBody(e.target.value)} />
            </div>
            <button type="submit" className="alu-btn alu-btn-gold w-full">
              Queue Announcement via M18
            </button>
          </form>

          {lastQueuedResult ? (
            <div className="alu-alert alu-alert-success mt-4">
              <div>
                <strong>Status: {lastQueuedResult.status}</strong>
                {lastQueuedResult.queuedCount !== undefined
                  ? ` · ${lastQueuedResult.queuedCount} linked M27 recipients queued.`
                  : " · Queued in M18 in-app pipeline."}
                {lastQueuedResult.note ? ` ${lastQueuedResult.note}` : ""}
              </div>
            </div>
          ) : null}
        </Panel>
      </div>

      <Panel title="Linked M25 Documents" subtitle="Verified document links across profiles, events, campaigns, and confirmed contributions.">
        {loading ? (
          <LoadingBlock label="Loading document links..." />
        ) : docs.length === 0 ? (
          <EmptyState title="No linked M25 documents" description="Link an M25 document above to associate it with an alumni record." />
        ) : (
          <div className="alu-table-wrap">
            <table className="alu-table">
              <thead>
                <tr>
                  <th>Label / Category</th>
                  <th>Entity</th>
                  <th>M25 Document ID</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {docs.map((d) => (
                  <tr key={d.id}>
                    <td>
                      <div className="font-semibold text-[#10243D]">{d.label ?? d.category ?? "Document"}</div>
                      <StatusBadge status={d.category ?? "active"} />
                    </td>
                    <td className="text-xs text-[#52647C]">
                      {d.entity_type} · <span className="font-mono">{d.entity_id}</span>
                    </td>
                    <td className="font-mono text-xs">{d.m25_document_id}</td>
                    <td>
                      <button
                        type="button"
                        className="alu-btn alu-btn-sm alu-btn-danger"
                        onClick={() => void handleUnlink(d.id)}
                      >
                        Unlink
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
  );
}
