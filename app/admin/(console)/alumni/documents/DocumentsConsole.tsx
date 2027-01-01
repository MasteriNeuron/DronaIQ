"use client";

import React, { useCallback, useState } from "react";
import {
  alumniApi,
  extractList,
  mapAlumniApiError,
  type DocumentLinkKind,
  type DocumentLinkRecord,
  type DocumentRefType,
} from "../_lib/api";
import {
  BoundaryDisclosure,
  EmptyState,
  ErrorBanner,
  LoadingBlock,
  PageHeader,
  Panel,
  SuccessBanner,
} from "../_components/AlumniUI";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Which kinds of document each record type accepts (the server refuses any other pairing). */
const KINDS: Record<DocumentRefType, { value: DocumentLinkKind; label: string }[]> = {
  contribution: [
    { value: "acknowledgement", label: "Acknowledgement letter (thank-you, not a receipt)" },
    { value: "correspondence", label: "Correspondence" },
  ],
  campaign: [
    { value: "campaign_doc", label: "Campaign document" },
    { value: "approval_record", label: "Approval record" },
    { value: "correspondence", label: "Correspondence" },
  ],
  profile: [
    { value: "profile_doc", label: "Profile document" },
    { value: "correspondence", label: "Correspondence" },
  ],
};

const KIND_LABELS: Record<string, string> = {
  acknowledgement: "Acknowledgement letter",
  correspondence: "Correspondence",
  campaign_doc: "Campaign document",
  approval_record: "Approval record",
  profile_doc: "Profile document",
};

export default function DocumentsConsole() {
  const [docs, setDocs] = useState<DocumentLinkRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [looked, setLooked] = useState<{ type: DocumentRefType; id: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Link M25 Document form
  const [entityType, setEntityType] = useState<DocumentRefType>("contribution");
  const [entityId, setEntityId] = useState("");
  const [m25DocId, setM25DocId] = useState("");
  const [kind, setKind] = useState<DocumentLinkKind>("acknowledgement");

  // M18 Announcement form
  const [annTitle, setAnnTitle] = useState("");
  const [annBody, setAnnBody] = useState("");
  const [annKind, setAnnKind] = useState<"newsletter" | "invitation" | "reminder" | "campaign" | "acknowledgement" | "mentoring">("newsletter");
  const [annAudience, setAnnAudience] = useState<"all" | "group" | "batch" | "event">("all");
  const [annGroupId, setAnnGroupId] = useState("");
  const [annYear, setAnnYear] = useState("");
  const [lastQueuedResult, setLastQueuedResult] = useState<{
    status: string;
    queuedCount?: number;
    note?: string;
  } | null>(null);

  // The server lists documents for one record at a time, so the list is a lookup, not a table of everything.
  const loadDocs = useCallback(async (type: DocumentRefType, id: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await alumniApi.listDocuments({ ref_type: type, ref_id: id });
      setDocs(extractList<DocumentLinkRecord>(res, ["documents", "links", "items", "rows"]));
      setLooked({ type, id });
    } catch (err) {
      setError(mapAlumniApiError(err));
    } finally {
      setLoading(false);
    }
  }, []);

  function changeEntityType(next: DocumentRefType) {
    setEntityType(next);
    setKind(KINDS[next][0]?.value ?? "correspondence");
  }

  function handleLookup() {
    const id = entityId.trim();
    if (!UUID.test(id)) {
      setError("Enter the record's ID (a UUID) to see its linked documents.");
      return;
    }
    void loadDocs(entityType, id);
  }

  async function handleLinkDocument(e: React.FormEvent) {
    e.preventDefault();
    const refId = entityId.trim();
    const docId = m25DocId.trim();
    if (!refId || !docId) return;
    if (!UUID.test(refId) || !UUID.test(docId)) {
      setError("The record ID and the document ID must both be valid IDs (UUIDs).");
      return;
    }
    setError(null);
    setSuccess(null);
    try {
      await alumniApi.linkDocument({ ref_type: entityType, ref_id: refId, document_id: docId, kind });
      setSuccess("Document linked to the record.");
      setM25DocId("");
      await loadDocs(entityType, refId);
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
      if (looked) await loadDocs(looked.type, looked.id);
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
      const audienceId = annGroupId.trim();
      if ((annAudience === "group" || annAudience === "event") && !UUID.test(audienceId)) {
        setError(`Enter the ${annAudience}'s ID (a UUID) for this audience.`);
        return;
      }
      if (annAudience === "batch" && !annYear) {
        setError("Enter the passing year for a batch announcement.");
        return;
      }
      const res = await alumniApi.queueAnnouncement({
        kind: annKind,
        title: annTitle.trim(),
        body: annBody.trim(),
        audience: annAudience,
        audience_id: annAudience === "group" || annAudience === "event" ? audienceId : null,
        batch_year: annAudience === "batch" ? Number(annYear) : null,
      });
      const skipped = (res?.skipped_no_consent ?? 0) + (res?.skipped_no_account ?? 0) + (res?.skipped_unverified ?? 0);
      setLastQueuedResult({
        status: "Queued",
        queuedCount: res?.queued_in_app,
        note: skipped > 0 ? `${skipped} alumni were skipped (no consent to be contacted, no school login, or not verified).` : undefined,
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
        <Panel title="Link M25 Document" subtitle="Attach an existing M25 document ID to a verified contribution, campaign, or alumni profile.">
          <form className="space-y-3" onSubmit={(e) => void handleLinkDocument(e)}>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="alu-label" htmlFor="doc-et">Entity Type</label>
                <select id="doc-et" className="alu-select" value={entityType} onChange={(e) => changeEntityType(e.target.value as DocumentRefType)}>
                  <option value="contribution">Verified Contribution</option>
                  <option value="campaign">Fundraising Campaign</option>
                  <option value="profile">Alumni Profile</option>
                </select>
              </div>
              <div>
                <label className="alu-label" htmlFor="doc-cat">Kind</label>
                <select id="doc-cat" className="alu-select" value={kind} onChange={(e) => setKind(e.target.value as DocumentLinkKind)}>
                  {KINDS[entityType].map((k) => (
                    <option key={k.value} value={k.value}>{k.label}</option>
                  ))}
                </select>
              </div>
            </div>
            <div>
              <label className="alu-label" htmlFor="doc-eid">Target Record ID *</label>
              <input id="doc-eid" className="alu-input" required value={entityId} onChange={(e) => setEntityId(e.target.value)} placeholder="ID of the contribution, campaign or profile" />
            </div>
            <div>
              <label className="alu-label" htmlFor="doc-m25">M25 Document ID *</label>
              <input id="doc-m25" className="alu-input" required value={m25DocId} onChange={(e) => setM25DocId(e.target.value)} placeholder="UUID from M25 Document Vault" />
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
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="alu-label" htmlFor="ann-kind">Type</label>
                <select id="ann-kind" className="alu-select" value={annKind} onChange={(e) => setAnnKind(e.target.value as typeof annKind)}>
                  <option value="newsletter">Newsletter</option>
                  <option value="invitation">Invitation</option>
                  <option value="reminder">Reminder</option>
                  <option value="campaign">Fundraising campaign</option>
                  <option value="acknowledgement">Thank-you</option>
                  <option value="mentoring">Mentoring</option>
                </select>
              </div>
              <div>
                <label className="alu-label" htmlFor="ann-aud">Audience</label>
                <select id="ann-aud" className="alu-select" value={annAudience} onChange={(e) => setAnnAudience(e.target.value as typeof annAudience)}>
                  <option value="all">All verified alumni (with a login)</option>
                  <option value="group">One group</option>
                  <option value="batch">One passing year</option>
                  <option value="event">One event&apos;s guests</option>
                </select>
              </div>
            </div>
            {annAudience === "group" || annAudience === "event" ? (
              <div>
                <label className="alu-label" htmlFor="ann-grp">{annAudience === "group" ? "Group ID" : "Event ID"} *</label>
                <input id="ann-grp" className="alu-input" required value={annGroupId} onChange={(e) => setAnnGroupId(e.target.value)} />
              </div>
            ) : null}
            {annAudience === "batch" ? (
              <div>
                <label className="alu-label" htmlFor="ann-yr">Passing year *</label>
                <input id="ann-yr" className="alu-input" type="number" required value={annYear} onChange={(e) => setAnnYear(e.target.value)} />
              </div>
            ) : null}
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

      <Panel title="Documents linked to a record" subtitle="Choose a record type and ID in the form above, then look up what is attached to it.">
        <div className="mb-3">
          <button type="button" className="alu-btn alu-btn-sm alu-btn-primary" onClick={handleLookup}>
            Show linked documents
          </button>
        </div>
        {loading ? (
          <LoadingBlock label="Loading document links..." />
        ) : !looked ? (
          <EmptyState title="No record chosen" description="Enter a record ID above and choose Show linked documents." />
        ) : docs.length === 0 ? (
          <EmptyState title="No linked documents" description="Nothing is attached to this record yet. Link an M25 document with the form above." />
        ) : (
          <div className="alu-table-wrap">
            <table className="alu-table">
              <thead>
                <tr>
                  <th>Kind</th>
                  <th>M25 Document ID</th>
                  <th>Linked</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {docs.map((d) => (
                  <tr key={d.id}>
                    <td>
                      <div className="font-semibold text-[#10243D]">{KIND_LABELS[d.kind] ?? d.kind}</div>
                      {d.disclaimer ? <div className="text-xs text-[#52647C]">{d.disclaimer}</div> : null}
                    </td>
                    <td className="font-mono text-xs">{d.document_id}</td>
                    <td className="text-xs text-[#52647C]">{d.linked_at ? new Date(d.linked_at).toLocaleDateString("en-IN") : ""}</td>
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
