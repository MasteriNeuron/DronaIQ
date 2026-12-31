"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { CampusSelect } from "@/components/admin/CampusSelect";
import {
  CmpApiError,
  cmpApi,
  deriveCmpCapabilities,
  formatDateTime,
  formatLabel,
  formatShortId,
  type CmpAdoption,
  type CmpDuty,
  type CmpFramework,
} from "../_lib/api";
import {
  Banner,
  EmptyState,
  GlassCard,
  KpiCard,
  PageHero,
  StatusPill,
} from "../_components/ComplianceUI";

export default function FrameworksPage() {
  const [duties, setDuties] = useState<CmpDuty[]>([]);
  const [frameworks, setFrameworks] = useState<CmpFramework[]>([]);
  const [adoptions, setAdoptions] = useState<CmpAdoption[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<CmpFramework | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create framework form
  const [showCreate, setShowCreate] = useState(false);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [bodyName, setBodyName] = useState("");
  const [kind, setKind] = useState<"accreditation" | "regulatory" | "internal">("accreditation");
  const [country, setCountry] = useState("");
  const [description, setDescription] = useState("");
  const [scoringMode, setScoringMode] = useState<"none" | "points" | "weighted" | "maturity">("points");
  const [passMark, setPassMark] = useState("");

  // Create draft version
  const [verLabel, setVerLabel] = useState("");
  const [verFrom, setVerFrom] = useState("");
  const [verTo, setVerTo] = useState("");
  const [verNote, setVerNote] = useState("");

  // Return / retire reason
  const [reasonText, setReasonText] = useState("");

  // Adopt published version
  const [adoptVersionId, setAdoptVersionId] = useState("");
  const [adoptCampusId, setAdoptCampusId] = useState("");
  const [adoptValidUntil, setAdoptValidUntil] = useState("");

  // Renew / External outcome recording
  const [renewAdoptionId, setRenewAdoptionId] = useState<string | null>(null);
  const [renewDate, setRenewDate] = useState("");
  const [extAdoptionId, setExtAdoptionId] = useState<string | null>(null);
  const [extOutcome, setExtOutcome] = useState<"not_applied" | "applied" | "outcome_recorded">("applied");
  const [extRef, setExtRef] = useState("");
  const [extNote, setExtNote] = useState("");

  const caps = deriveCmpCapabilities(duties);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [myDuties, fwList, adList] = await Promise.all([
        cmpApi.myDuties().catch(() => [] as CmpDuty[]),
        cmpApi.frameworks(),
        cmpApi.adoptions().catch(() => [] as CmpAdoption[]),
      ]);
      setDuties(myDuties);
      setFrameworks(fwList);
      setAdoptions(adList);
    } catch (e) {
      setError(e instanceof CmpApiError ? e.message : "Could not load frameworks.");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadDetail = useCallback(async (id: string) => {
    try {
      const fw = await cmpApi.framework(id);
      setDetail(fw);
    } catch (e) {
      setError(e instanceof CmpApiError ? e.message : "Could not load framework details.");
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadAll();
    }, 0);
    return () => window.clearTimeout(t);
  }, [loadAll]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      if (!selectedId) setDetail(null);
      else void loadDetail(selectedId);
    }, 0);
    return () => window.clearTimeout(t);
  }, [selectedId, loadDetail]);

  async function handleCreateFramework(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const created = await cmpApi.createFramework({
        code: code.trim(),
        name: name.trim(),
        body_name: bodyName.trim() || undefined,
        kind,
        country: country.trim() || undefined,
        description: description.trim() || undefined,
        scoring_mode: scoringMode,
        pass_mark: passMark ? Number(passMark) : undefined,
      });
      setNotice(`Framework "${created.name}" created with draft Version 1.`);
      setShowCreate(false);
      setCode("");
      setName("");
      setBodyName("");
      setDescription("");
      await loadAll();
      setSelectedId(created.id);
    } catch (err) {
      setError(err instanceof CmpApiError ? err.message : "Failed to create framework.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateVersion(e: React.FormEvent) {
    e.preventDefault();
    if (!detail) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await cmpApi.createVersion(detail.id, {
        label: verLabel.trim() || undefined,
        effective_from: verFrom || undefined,
        effective_to: verTo || undefined,
        change_note: verNote.trim() || undefined,
      });
      setNotice("New draft version created from the latest published/prior structure.");
      setVerLabel("");
      setVerFrom("");
      setVerTo("");
      setVerNote("");
      await Promise.all([loadAll(), loadDetail(detail.id)]);
    } catch (err) {
      setError(err instanceof CmpApiError ? err.message : "Could not create draft version.");
    } finally {
      setBusy(false);
    }
  }

  async function handleVersionAction(action: "submit" | "publish" | "return" | "retire", versionId: string) {
    if ((action === "return" || action === "retire") && reasonText.trim().length < 5) {
      setError("Please enter a reason of at least 5 characters before returning or retiring a version.");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      if (action === "submit") await cmpApi.submitVersion(versionId);
      if (action === "publish") await cmpApi.publishVersion(versionId);
      if (action === "return") await cmpApi.returnVersion(versionId, reasonText.trim());
      if (action === "retire") await cmpApi.retireVersion(versionId, reasonText.trim());
      setNotice(`Version ${action} succeeded.`);
      setReasonText("");
      if (detail) await Promise.all([loadAll(), loadDetail(detail.id)]);
    } catch (err) {
      setError(err instanceof CmpApiError ? err.message : `Could not ${action} version.`);
    } finally {
      setBusy(false);
    }
  }

  async function handleAdopt(e: React.FormEvent) {
    e.preventDefault();
    if (!adoptVersionId) {
      setError("Select a published version to adopt.");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await cmpApi.adoptVersion(adoptVersionId, {
        campus_id: adoptCampusId.trim() || undefined,
        valid_until: adoptValidUntil || undefined,
      });
      setNotice("Framework version adopted.");
      setAdoptCampusId("");
      setAdoptValidUntil("");
      await loadAll();
      if (detail) await loadDetail(detail.id);
    } catch (err) {
      setError(err instanceof CmpApiError ? err.message : "Could not adopt version.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRenew(e: React.FormEvent) {
    e.preventDefault();
    if (!renewAdoptionId || !renewDate) return;
    setBusy(true);
    setError(null);
    try {
      await cmpApi.renewAdoption(renewAdoptionId, { valid_until: renewDate });
      setNotice("Adoption validity renewed.");
      setRenewAdoptionId(null);
      setRenewDate("");
      await loadAll();
    } catch (err) {
      setError(err instanceof CmpApiError ? err.message : "Could not renew adoption.");
    } finally {
      setBusy(false);
    }
  }

  async function handleRecordExternal(e: React.FormEvent) {
    e.preventDefault();
    if (!extAdoptionId) return;
    setBusy(true);
    setError(null);
    try {
      await cmpApi.recordExternal(extAdoptionId, {
        outcome: extOutcome,
        reference: extRef.trim() || undefined,
        note: extNote.trim() || undefined,
      });
      setNotice("External outcome recorded manually (not system-verified).");
      setExtAdoptionId(null);
      setExtRef("");
      setExtNote("");
      await loadAll();
    } catch (err) {
      setError(err instanceof CmpApiError ? err.message : "Could not record external outcome.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="cmp-stack">
      <PageHero
        title="Framework Management & Adoptions"
        subtitle="Configure school-defined accreditation, regulatory, and internal frameworks, govern draft-to-published versions with maker-checker publication, and track campus adoptions."
        actions={
          <>
            <button type="button" className="cmp-btn cmp-btn-secondary" onClick={() => void loadAll()} disabled={loading}>
              Refresh
            </button>
            {caps.canManageFrameworks ? (
              <button type="button" className="cmp-btn cmp-btn-gold" onClick={() => setShowCreate((v) => !v)}>
                {showCreate ? "Close Form" : "+ New Framework"}
              </button>
            ) : null}
          </>
        }
      />

      {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}
      {notice ? <Banner kind="success" message={notice} onDismiss={() => setNotice(null)} /> : null}

      <div className="cmp-kpi-grid">
        <KpiCard label="Frameworks" value={frameworks.length} note="Defined by the school in backend" />
        <KpiCard label="Active" value={frameworks.filter((f) => f.status === "active").length} accent="success" />
        <KpiCard label="Archived" value={frameworks.filter((f) => f.status === "archived").length} />
        <KpiCard
          label="Active Adoptions"
          value={adoptions.filter((a) => a.status === "adopted" || a.status === "renewal_due").length}
          accent="gold"
          note="Campus & school adoptions"
        />
      </div>

      {showCreate && caps.canManageFrameworks ? (
        <GlassCard title="Create Framework Definition">
          <form className="cmp-stack" onSubmit={(e) => void handleCreateFramework(e)}>
            <div className="cmp-form-grid">
              <label className="cmp-field">
                <span>Code *</span>
                <input className="cmp-input" value={code} onChange={(e) => setCode(e.target.value)} placeholder="e.g. FW-SAFE-01" required />
              </label>
              <label className="cmp-field">
                <span>Framework Name *</span>
                <input className="cmp-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Institutional Quality Framework" required />
              </label>
              <label className="cmp-field">
                <span>Accrediting / Regulatory Body</span>
                <input className="cmp-input" value={bodyName} onChange={(e) => setBodyName(e.target.value)} placeholder="Authority or Board name" />
              </label>
              <label className="cmp-field">
                <span>Kind</span>
                <select className="cmp-select" value={kind} onChange={(e) => setKind(e.target.value as "accreditation" | "regulatory" | "internal")}>
                  <option value="accreditation">Accreditation</option>
                  <option value="regulatory">Regulatory</option>
                  <option value="internal">Internal</option>
                </select>
              </label>
              <label className="cmp-field">
                <span>Country</span>
                <input className="cmp-input" value={country} onChange={(e) => setCountry(e.target.value)} placeholder="e.g. India" />
              </label>
              <label className="cmp-field">
                <span>Scoring Mode</span>
                <select className="cmp-select" value={scoringMode} onChange={(e) => setScoringMode(e.target.value as "none" | "points" | "weighted" | "maturity")}>
                  <option value="none">None</option>
                  <option value="points">Points</option>
                  <option value="weighted">Weighted</option>
                  <option value="maturity">Maturity</option>
                </select>
              </label>
              <label className="cmp-field">
                <span>Internal Pass Mark (optional)</span>
                <input className="cmp-input" type="number" min="0" value={passMark} onChange={(e) => setPassMark(e.target.value)} />
              </label>
              <label className="cmp-field cmp-field-full">
                <span>Description</span>
                <textarea className="cmp-textarea" rows={2} value={description} onChange={(e) => setDescription(e.target.value)} />
              </label>
            </div>
            <div className="cmp-actions">
              <button type="submit" className="cmp-btn cmp-btn-primary" disabled={busy}>
                Create Framework
              </button>
            </div>
          </form>
        </GlassCard>
      ) : null}

      <GlassCard title="Framework Directory">
        {loading ? (
          <EmptyState message="Loading frameworks…" />
        ) : frameworks.length === 0 ? (
          <EmptyState message="No frameworks found in your duty scope. Frameworks are school-configured; no hardcoded regulatory templates are invented." />
        ) : (
          <div className="cmp-table-wrap">
            <table className="cmp-table">
              <thead>
                <tr>
                  <th>Code</th>
                  <th>Name</th>
                  <th>Body</th>
                  <th>Kind</th>
                  <th>Published / Latest</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {frameworks.map((f) => (
                  <tr key={f.id} className={selectedId === f.id ? "cmp-row-selected" : undefined}>
                    <td className="cmp-mono">{f.code}</td>
                    <td>
                      <strong>{f.name}</strong>
                    </td>
                    <td>{f.body_name ?? "—"}</td>
                    <td>{formatLabel(f.kind)}</td>
                    <td className="cmp-tabular">
                      v{f.published_version ?? "—"} / v{f.latest_version ?? 1}
                    </td>
                    <td>
                      <StatusPill status={f.status} />
                    </td>
                    <td>
                      <button type="button" className="cmp-btn cmp-btn-secondary cmp-btn-sm" onClick={() => setSelectedId(f.id)}>
                        {selectedId === f.id ? "Viewing" : "Inspect"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </GlassCard>

      {detail ? (
        <GlassCard
          title={`Framework Detail: ${detail.name} (${detail.code})`}
          actions={
            <Link href={`/admin/compliance/standards?frameworkId=${detail.id}`} className="cmp-btn cmp-btn-primary cmp-btn-sm">
              Open Standards Tree
            </Link>
          }
        >
          <div className="cmp-stack">
            <div className="cmp-meta-row">
              <span>Status: <StatusPill status={detail.status} /></span>
              <span>Body: {detail.body_name ?? "—"}</span>
              <span>Country: {detail.country ?? "—"}</span>
              <span>Kind: {formatLabel(detail.kind)}</span>
            </div>
            {detail.description ? <p className="cmp-muted">{detail.description}</p> : null}

            <Banner
              kind="info"
              message="Maker-checker publication: only a Compliance Admin who neither authored nor submitted a draft version can publish it. Published versions are frozen by database trigger."
            />

            {caps.canManageFrameworks ? (
              <div className="cmp-form-grid">
                <label className="cmp-field cmp-field-full">
                  <span>Reason for Returning / Retiring a Version (min 5 chars)</span>
                  <input
                    className="cmp-input"
                    value={reasonText}
                    onChange={(e) => setReasonText(e.target.value)}
                    placeholder="Required when clicking Return or Retire on a version"
                  />
                </label>
              </div>
            ) : null}

            <div className="cmp-table-wrap">
              <table className="cmp-table">
                <thead>
                  <tr>
                    <th>Version</th>
                    <th>Label</th>
                    <th>Scoring</th>
                    <th>Effective</th>
                    <th>Status</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {(detail.versions ?? []).map((v) => (
                    <tr key={v.id}>
                      <td className="cmp-tabular"><strong>v{v.version}</strong></td>
                      <td>{v.label ?? "—"}</td>
                      <td>{formatLabel(v.scoring_mode)}</td>
                      <td className="cmp-tabular">{v.effective_from ?? "—"} → {v.effective_to ?? "Open"}</td>
                      <td><StatusPill status={v.status} /></td>
                      <td>
                        <div className="cmp-actions">
                          <Link href={`/admin/compliance/standards?versionId=${v.id}`} className="cmp-btn cmp-btn-secondary cmp-btn-sm">
                            Standards
                          </Link>
                          {v.status === "draft" && caps.canManageFrameworks ? (
                            <button type="button" className="cmp-btn cmp-btn-gold cmp-btn-sm" disabled={busy} onClick={() => void handleVersionAction("submit", v.id)}>
                              Submit
                            </button>
                          ) : null}
                          {v.status === "submitted" && caps.canPublishVersion ? (
                            <>
                              <button type="button" className="cmp-btn cmp-btn-primary cmp-btn-sm" disabled={busy} onClick={() => void handleVersionAction("publish", v.id)}>
                                Publish
                              </button>
                              <button type="button" className="cmp-btn cmp-btn-secondary cmp-btn-sm" disabled={busy} onClick={() => void handleVersionAction("return", v.id)}>
                                Return
                              </button>
                            </>
                          ) : null}
                          {v.status === "published" && caps.canPublishVersion ? (
                            <button type="button" className="cmp-btn cmp-btn-danger cmp-btn-sm" disabled={busy} onClick={() => void handleVersionAction("retire", v.id)}>
                              Retire
                            </button>
                          ) : null}
                          {v.status === "published" && caps.canAdoptFramework ? (
                            <button type="button" className="cmp-btn cmp-btn-gold cmp-btn-sm" onClick={() => setAdoptVersionId(v.id)}>
                              Adopt v{v.version}
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>

            {caps.canManageFrameworks && detail.status === "active" ? (
              <form className="cmp-subpanel" onSubmit={(e) => void handleCreateVersion(e)}>
                <h3 className="cmp-subtitle">Start New Draft Version</h3>
                <div className="cmp-form-grid">
                  <label className="cmp-field">
                    <span>Version Label</span>
                    <input className="cmp-input" value={verLabel} onChange={(e) => setVerLabel(e.target.value)} placeholder="e.g. 2027 Revision" />
                  </label>
                  <label className="cmp-field">
                    <span>Effective From</span>
                    <input className="cmp-input" type="date" value={verFrom} onChange={(e) => setVerFrom(e.target.value)} />
                  </label>
                  <label className="cmp-field">
                    <span>Effective To</span>
                    <input className="cmp-input" type="date" value={verTo} onChange={(e) => setVerTo(e.target.value)} />
                  </label>
                  <label className="cmp-field">
                    <span>Change Note</span>
                    <input className="cmp-input" value={verNote} onChange={(e) => setVerNote(e.target.value)} />
                  </label>
                </div>
                <button type="submit" className="cmp-btn cmp-btn-secondary cmp-btn-sm" disabled={busy}>
                  Create Draft Version
                </button>
              </form>
            ) : null}

            {adoptVersionId && caps.canAdoptFramework ? (
              <form className="cmp-subpanel" onSubmit={(e) => void handleAdopt(e)}>
                <h3 className="cmp-subtitle">Adopt Published Version</h3>
                <div className="cmp-form-grid">
                  <label className="cmp-field">
                    <span>Campus (optional)</span>
                    <CampusSelect className="cmp-input" emptyLabel="School-wide" value={adoptCampusId} onChange={setAdoptCampusId} />
                  </label>
                  <label className="cmp-field">
                    <span>Valid Until (optional)</span>
                    <input className="cmp-input" type="date" value={adoptValidUntil} onChange={(e) => setAdoptValidUntil(e.target.value)} />
                  </label>
                </div>
                <div className="cmp-actions">
                  <button type="submit" className="cmp-btn cmp-btn-primary cmp-btn-sm" disabled={busy}>
                    Confirm Adoption
                  </button>
                  <button type="button" className="cmp-btn cmp-btn-secondary cmp-btn-sm" onClick={() => setAdoptVersionId("")}>
                    Cancel
                  </button>
                </div>
              </form>
            ) : null}
          </div>
        </GlassCard>
      ) : null}

      <GlassCard title="Framework Adoptions & Manually Recorded External Outcomes">
        {adoptions.length === 0 ? (
          <EmptyState message="No framework adoptions recorded yet." />
        ) : (
          <div className="cmp-stack">
            {renewAdoptionId ? (
              <form className="cmp-subpanel" onSubmit={(e) => void handleRenew(e)}>
                <h3 className="cmp-subtitle">Renew Adoption</h3>
                <label className="cmp-field">
                  <span>New Valid Until Date *</span>
                  <input className="cmp-input" type="date" value={renewDate} onChange={(e) => setRenewDate(e.target.value)} required />
                </label>
                <div className="cmp-actions">
                  <button type="submit" className="cmp-btn cmp-btn-primary cmp-btn-sm" disabled={busy}>Save Renewal</button>
                  <button type="button" className="cmp-btn cmp-btn-secondary cmp-btn-sm" onClick={() => setRenewAdoptionId(null)}>Cancel</button>
                </div>
              </form>
            ) : null}

            {extAdoptionId ? (
              <form className="cmp-subpanel" onSubmit={(e) => void handleRecordExternal(e)}>
                <h3 className="cmp-subtitle">Record External Outcome Manually (Unverified by System)</h3>
                <p className="cmp-muted">
                  This records a manual statement entered by an authorised person. DronaIQ does not integrate with any
                  regulator and never independently verifies external accreditation outcomes.
                </p>
                <div className="cmp-form-grid">
                  <label className="cmp-field">
                    <span>Recorded State</span>
                    <select className="cmp-select" value={extOutcome} onChange={(e) => setExtOutcome(e.target.value as "not_applied" | "applied" | "outcome_recorded")}>
                      <option value="not_applied">Not Applied</option>
                      <option value="applied">Applied (Awaiting External Verification)</option>
                      <option value="outcome_recorded">External Outcome Recorded Manually</option>
                    </select>
                  </label>
                  <label className="cmp-field">
                    <span>External Reference (optional)</span>
                    <input className="cmp-input" value={extRef} onChange={(e) => setExtRef(e.target.value)} placeholder="Application or letter ref" />
                  </label>
                  <label className="cmp-field cmp-field-full">
                    <span>Note</span>
                    <input className="cmp-input" value={extNote} onChange={(e) => setExtNote(e.target.value)} />
                  </label>
                </div>
                <div className="cmp-actions">
                  <button type="submit" className="cmp-btn cmp-btn-primary cmp-btn-sm" disabled={busy}>Save Manual Statement</button>
                  <button type="button" className="cmp-btn cmp-btn-secondary cmp-btn-sm" onClick={() => setExtAdoptionId(null)}>Cancel</button>
                </div>
              </form>
            ) : null}

            <div className="cmp-table-wrap">
              <table className="cmp-table">
                <thead>
                  <tr>
                    <th>Framework</th>
                    <th>Campus</th>
                    <th>Adopted / Valid Until</th>
                    <th>Status</th>
                    <th>External Statement (Manual)</th>
                    <th>Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {adoptions.map((a) => (
                    <tr key={a.id}>
                      <td className="cmp-mono">{a.framework_name ?? formatShortId(a.framework_id)}</td>
                      <td className="cmp-mono">{a.campus_id ? formatShortId(a.campus_id) : "School-wide"}</td>
                      <td className="cmp-tabular">{a.adopted_on} → {a.valid_until ?? "Open"}</td>
                      <td><StatusPill status={a.status} /></td>
                      <td>
                        {a.external_outcome ? (
                          <span>
                            {formatLabel(a.external_outcome)}
                            {a.external_ref ? ` (${a.external_ref})` : ""}
                            {a.external_recorded_at ? ` · ${formatDateTime(a.external_recorded_at)}` : ""}
                            {" · "}
                            <em>Unverified</em>
                          </span>
                        ) : (
                          "Awaiting external verification"
                        )}
                      </td>
                      <td>
                        <div className="cmp-actions">
                          {caps.canAdoptFramework ? (
                            <button type="button" className="cmp-btn cmp-btn-secondary cmp-btn-sm" onClick={() => setRenewAdoptionId(a.id)}>
                              Renew
                            </button>
                          ) : null}
                          {caps.canRecordExternalOutcome ? (
                            <button type="button" className="cmp-btn cmp-btn-gold cmp-btn-sm" onClick={() => setExtAdoptionId(a.id)}>
                              Record External
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        )}
      </GlassCard>
    </div>
  );
}
