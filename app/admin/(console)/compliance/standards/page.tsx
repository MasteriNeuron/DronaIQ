"use client";

import { useCallback, useEffect, useState } from "react";
import {
  CMP_CLASSIFICATIONS,
  CmpApiError,
  cmpApi,
  deriveCmpCapabilities,
  formatLabel,
  type CmpDuty,
  type CmpFramework,
  type CmpStandard,
  type CmpVersion,
} from "../_lib/api";
import {
  Banner,
  EmptyState,
  GlassCard,
  KpiCard,
  PageHero,
  StatusPill,
} from "../_components/ComplianceUI";

export default function StandardsAndCriteriaPage() {
  const [duties, setDuties] = useState<CmpDuty[]>([]);
  const [frameworks, setFrameworks] = useState<CmpFramework[]>([]);
  const [selectedFwId, setSelectedFwId] = useState("");
  const [versions, setVersions] = useState<CmpVersion[]>([]);
  const [selectedVerId, setSelectedVerId] = useState("");
  const [versionDetail, setVersionDetail] = useState<CmpVersion | null>(null);
  const [search, setSearch] = useState("");
  const [levelFilter, setLevelFilter] = useState("");
  const [mandatoryFilter, setMandatoryFilter] = useState("");
  const [applicabilityResult, setApplicabilityResult] = useState<Record<string, unknown> | null>(null);
  const [appCampusId, setAppCampusId] = useState("");
  const [appProgramme, setAppProgramme] = useState("");

  // Add standard form (draft version only)
  const [stdLevel, setStdLevel] = useState<"domain" | "standard" | "criterion" | "subcriterion">("domain");
  const [stdParentId, setStdParentId] = useState("");
  const [stdCode, setStdCode] = useState("");
  const [stdTitle, setStdTitle] = useState("");
  const [stdDesc, setStdDesc] = useState("");
  const [stdMandatory, setStdMandatory] = useState(true);
  const [stdWeight, setStdWeight] = useState("1");
  const [stdMaxScore, setStdMaxScore] = useState("");

  // Add requirement form
  const [reqTargetStdId, setReqTargetStdId] = useState("");
  const [reqLabel, setReqLabel] = useState("");
  const [reqClass, setReqClass] = useState<(typeof CMP_CLASSIFICATIONS)[number]>("policy");
  const [reqMandatory, setReqMandatory] = useState(true);
  const [reqMaxAge, setReqMaxAge] = useState("");

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const caps = deriveCmpCapabilities(duties);

  const loadFrameworks = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [myDuties, fws] = await Promise.all([
        cmpApi.myDuties().catch(() => [] as CmpDuty[]),
        cmpApi.frameworks(),
      ]);
      setDuties(myDuties);
      setFrameworks(fws);
      const first = fws[0];
      if (first && !selectedFwId) {
        setSelectedFwId(first.id);
      }
    } catch (e) {
      setError(e instanceof CmpApiError ? e.message : "Could not load frameworks.");
    } finally {
      setLoading(false);
    }
  }, [selectedFwId]);

  const loadVersionsForFw = useCallback(async (fwId: string) => {
    if (!fwId) {
      setVersions([]);
      setSelectedVerId("");
      return;
    }
    try {
      const fw = await cmpApi.framework(fwId);
      const vers = fw.versions ?? [];
      setVersions(vers);
      const firstVer = vers[0];
      if (firstVer) setSelectedVerId(firstVer.id);
      else setSelectedVerId("");
    } catch (e) {
      setError(e instanceof CmpApiError ? e.message : "Could not load framework versions.");
    }
  }, []);

  const loadVersionDetail = useCallback(async (verId: string) => {
    if (!verId) {
      setVersionDetail(null);
      return;
    }
    try {
      const v = await cmpApi.version(verId);
      setVersionDetail(v);
    } catch (e) {
      setError(e instanceof CmpApiError ? e.message : "Could not load version standards.");
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadFrameworks();
    }, 0);
    return () => window.clearTimeout(t);
  }, [loadFrameworks]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadVersionsForFw(selectedFwId);
    }, 0);
    return () => window.clearTimeout(t);
  }, [selectedFwId, loadVersionsForFw]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadVersionDetail(selectedVerId);
    }, 0);
    return () => window.clearTimeout(t);
  }, [selectedVerId, loadVersionDetail]);

  async function handleAddStandard(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedVerId) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await cmpApi.addStandard(selectedVerId, {
        level: stdLevel,
        parent_id: stdParentId || undefined,
        code: stdCode.trim(),
        title: stdTitle.trim(),
        description: stdDesc.trim() || undefined,
        mandatory: stdMandatory,
        weight: stdWeight ? Number(stdWeight) : undefined,
        max_score: stdMaxScore ? Number(stdMaxScore) : undefined,
      });
      setNotice(`Added ${formatLabel(stdLevel)} "${stdCode.trim()}".`);
      setStdCode("");
      setStdTitle("");
      setStdDesc("");
      await loadVersionDetail(selectedVerId);
    } catch (err) {
      setError(err instanceof CmpApiError ? err.message : "Could not add standard node.");
    } finally {
      setBusy(false);
    }
  }

  async function handleAddReq(e: React.FormEvent) {
    e.preventDefault();
    if (!reqTargetStdId || !reqLabel.trim()) return;
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await cmpApi.addStdReq(reqTargetStdId, {
        label: reqLabel.trim(),
        classification: reqClass,
        mandatory: reqMandatory,
        max_age_days: reqMaxAge ? Number(reqMaxAge) : undefined,
      });
      setNotice("Evidence requirement added to criterion.");
      setReqLabel("");
      setReqMaxAge("");
      if (selectedVerId) await loadVersionDetail(selectedVerId);
    } catch (err) {
      setError(err instanceof CmpApiError ? err.message : "Could not add evidence requirement.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCheckApplicability(e: React.FormEvent) {
    e.preventDefault();
    if (!selectedVerId) return;
    setBusy(true);
    setError(null);
    try {
      const res = await cmpApi.applicability(selectedVerId, {
        campus_id: appCampusId.trim() || undefined,
        programme: appProgramme.trim() || undefined,
      });
      setApplicabilityResult(res);
    } catch (err) {
      setError(err instanceof CmpApiError ? err.message : "Could not preview applicability.");
    } finally {
      setBusy(false);
    }
  }

  const allStandards: CmpStandard[] = versionDetail?.standards ?? [];
  const filtered = allStandards.filter((s) => {
    if (levelFilter && s.level !== levelFilter) return false;
    if (mandatoryFilter === "mandatory" && !s.mandatory) return false;
    if (mandatoryFilter === "optional" && s.mandatory) return false;
    if (search.trim()) {
      const q = search.trim().toLowerCase();
      if (!s.code.toLowerCase().includes(q) && !s.title.toLowerCase().includes(q)) return false;
    }
    return true;
  });

  const isDraft = versionDetail?.status === "draft";

  return (
    <div className="cmp-stack">
      <PageHero
        title="Standards, Criteria & Evidence Requirements"
        subtitle="Navigate framework version hierarchies across domains, standards, criteria, and subcriteria, inspect mandatory requirements, and preview campus/programme applicability."
      />

      {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}
      {notice ? <Banner kind="success" message={notice} onDismiss={() => setNotice(null)} /> : null}

      <GlassCard title="Framework & Version Navigation">
        <div className="cmp-form-grid">
          <label className="cmp-field">
            <span>Framework</span>
            <select className="cmp-select" value={selectedFwId} onChange={(e) => setSelectedFwId(e.target.value)}>
              <option value="">Select framework…</option>
              {frameworks.map((f) => (
                <option key={f.id} value={f.id}>
                  {f.code} — {f.name}
                </option>
              ))}
            </select>
          </label>
          <label className="cmp-field">
            <span>Version</span>
            <select className="cmp-select" value={selectedVerId} onChange={(e) => setSelectedVerId(e.target.value)}>
              <option value="">Select version…</option>
              {versions.map((v) => (
                <option key={v.id} value={v.id}>
                  v{v.version} ({formatLabel(v.status)}) {v.label ? `· ${v.label}` : ""}
                </option>
              ))}
            </select>
          </label>
          <label className="cmp-field">
            <span>Search Code or Title</span>
            <input className="cmp-input" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Filter standards…" />
          </label>
          <label className="cmp-field">
            <span>Hierarchy Level</span>
            <select className="cmp-select" value={levelFilter} onChange={(e) => setLevelFilter(e.target.value)}>
              <option value="">All Levels</option>
              <option value="domain">Domain</option>
              <option value="standard">Standard</option>
              <option value="criterion">Criterion</option>
              <option value="subcriterion">Subcriterion</option>
            </select>
          </label>
          <label className="cmp-field">
            <span>Requirement Type</span>
            <select className="cmp-select" value={mandatoryFilter} onChange={(e) => setMandatoryFilter(e.target.value)}>
              <option value="">Mandatory & Optional</option>
              <option value="mandatory">Mandatory Only</option>
              <option value="optional">Optional Only</option>
            </select>
          </label>
        </div>
      </GlassCard>

      {versionDetail ? (
        <>
          <div className="cmp-kpi-grid">
            <KpiCard label="Total Nodes" value={allStandards.length} note={`Version v${versionDetail.version} (${formatLabel(versionDetail.status)})`} />
            <KpiCard label="Mandatory" value={allStandards.filter((s) => s.mandatory).length} accent="gold" />
            <KpiCard label="Optional" value={allStandards.filter((s) => !s.mandatory).length} />
            <KpiCard label="Scoring Mode" value={formatLabel(versionDetail.scoring_mode)} note={versionDetail.pass_mark ? `Pass mark: ${versionDetail.pass_mark}` : "Internal scale"} />
          </div>

          <GlassCard title="Standards & Criteria Tree">
            {loading ? (
              <EmptyState message="Loading standards…" />
            ) : filtered.length === 0 ? (
              <EmptyState message="No standards or criteria match your current filters." />
            ) : (
              <div className="cmp-table-wrap">
                <table className="cmp-table">
                  <thead>
                    <tr>
                      <th>Code</th>
                      <th>Level</th>
                      <th>Title & Description</th>
                      <th>Mandatory</th>
                      <th>Weight / Max</th>
                      <th>Required Evidence</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filtered.map((s) => (
                      <tr key={s.id}>
                        <td className="cmp-mono"><strong>{s.code}</strong></td>
                        <td><StatusPill status={s.level} /></td>
                        <td>
                          <strong>{s.title}</strong>
                          {s.description ? <p className="cmp-muted">{s.description}</p> : null}
                        </td>
                        <td><StatusPill status={s.mandatory ? "high" : "low"} /></td>
                        <td className="cmp-tabular">
                          {s.weight ?? 1} / {s.max_score ?? "—"}
                        </td>
                        <td>
                          {(s.requirements ?? []).length === 0 ? (
                            <span className="cmp-muted">None specified</span>
                          ) : (
                            <ul style={{ margin: 0, paddingLeft: 16 }}>
                              {(s.requirements ?? []).map((r) => (
                                <li key={r.id}>
                                  {r.label} ({formatLabel(r.classification ?? "other")}
                                  {r.max_age_days ? `, max ${r.max_age_days}d` : ""})
                                </li>
                              ))}
                            </ul>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </GlassCard>

          <div className="cmp-split">
            <GlassCard title="Applicability Preview">
              <form className="cmp-stack" onSubmit={(e) => void handleCheckApplicability(e)}>
                <div className="cmp-form-grid">
                  <label className="cmp-field">
                    <span>Campus ID (optional UUID)</span>
                    <input className="cmp-input" value={appCampusId} onChange={(e) => setAppCampusId(e.target.value)} />
                  </label>
                  <label className="cmp-field">
                    <span>Programme (optional)</span>
                    <input className="cmp-input" value={appProgramme} onChange={(e) => setAppProgramme(e.target.value)} placeholder="e.g. Senior Secondary" />
                  </label>
                </div>
                <button type="submit" className="cmp-btn cmp-btn-secondary cmp-btn-sm" disabled={busy}>
                  Check Applicability
                </button>
              </form>
              {applicabilityResult ? (
                <pre className="cmp-mono" style={{ marginTop: 12, whiteSpace: "pre-wrap" }}>
                  {JSON.stringify(applicabilityResult, null, 2)}
                </pre>
              ) : null}
            </GlassCard>

            {isDraft && caps.canManageFrameworks ? (
              <GlassCard title="Add Standard / Evidence Requirement (Draft Only)">
                <form className="cmp-subpanel" onSubmit={(e) => void handleAddStandard(e)}>
                  <h3 className="cmp-subtitle">Add Node</h3>
                  <div className="cmp-form-grid">
                    <label className="cmp-field">
                      <span>Level</span>
                      <select className="cmp-select" value={stdLevel} onChange={(e) => setStdLevel(e.target.value as "domain" | "standard" | "criterion" | "subcriterion")}>
                        <option value="domain">Domain</option>
                        <option value="standard">Standard</option>
                        <option value="criterion">Criterion</option>
                        <option value="subcriterion">Subcriterion</option>
                      </select>
                    </label>
                    <label className="cmp-field">
                      <span>Parent Node (optional)</span>
                      <select className="cmp-select" value={stdParentId} onChange={(e) => setStdParentId(e.target.value)}>
                        <option value="">Top-level (Domain)</option>
                        {allStandards.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.code} — {s.title}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="cmp-field">
                      <span>Code *</span>
                      <input className="cmp-input" value={stdCode} onChange={(e) => setStdCode(e.target.value)} placeholder="e.g. D1.1" required />
                    </label>
                    <label className="cmp-field">
                      <span>Title *</span>
                      <input className="cmp-input" value={stdTitle} onChange={(e) => setStdTitle(e.target.value)} required />
                    </label>
                    <label className="cmp-field">
                      <span>Weight</span>
                      <input className="cmp-input" type="number" step="0.1" value={stdWeight} onChange={(e) => setStdWeight(e.target.value)} />
                    </label>
                    <label className="cmp-field">
                      <span>Max Score (optional)</span>
                      <input className="cmp-input" type="number" step="0.1" value={stdMaxScore} onChange={(e) => setStdMaxScore(e.target.value)} />
                    </label>
                    <label className="cmp-field cmp-field-full">
                      <span>Description</span>
                      <input className="cmp-input" value={stdDesc} onChange={(e) => setStdDesc(e.target.value)} />
                    </label>
                  </div>
                  <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
                    <input type="checkbox" checked={stdMandatory} onChange={(e) => setStdMandatory(e.target.checked)} />
                    Mandatory criterion (cannot be marked Not Applicable during assessments)
                  </label>
                  <button type="submit" className="cmp-btn cmp-btn-primary cmp-btn-sm" disabled={busy}>
                    Add Standard Node
                  </button>
                </form>

                <form className="cmp-subpanel" style={{ marginTop: 12 }} onSubmit={(e) => void handleAddReq(e)}>
                  <h3 className="cmp-subtitle">Add Required Evidence Item</h3>
                  <div className="cmp-form-grid">
                    <label className="cmp-field">
                      <span>Criterion *</span>
                      <select className="cmp-select" value={reqTargetStdId} onChange={(e) => setReqTargetStdId(e.target.value)} required>
                        <option value="">Select node…</option>
                        {allStandards.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.code} — {s.title}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="cmp-field">
                      <span>Requirement Label *</span>
                      <input className="cmp-input" value={reqLabel} onChange={(e) => setReqLabel(e.target.value)} required />
                    </label>
                    <label className="cmp-field">
                      <span>Classification</span>
                      <select className="cmp-select" value={reqClass} onChange={(e) => setReqClass(e.target.value as (typeof CMP_CLASSIFICATIONS)[number])}>
                        {CMP_CLASSIFICATIONS.map((c) => (
                          <option key={c} value={c}>{formatLabel(c)}</option>
                        ))}
                      </select>
                    </label>
                    <label className="cmp-field">
                      <span>Max Age (days, optional)</span>
                      <input className="cmp-input" type="number" min="1" value={reqMaxAge} onChange={(e) => setReqMaxAge(e.target.value)} />
                    </label>
                  </div>
                  <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13 }}>
                    <input type="checkbox" checked={reqMandatory} onChange={(e) => setReqMandatory(e.target.checked)} />
                    Mandatory evidence
                  </label>
                  <button type="submit" className="cmp-btn cmp-btn-gold cmp-btn-sm" disabled={busy}>
                    Add Requirement
                  </button>
                </form>
              </GlassCard>
            ) : (
              <GlassCard title="Version Editing State">
                <EmptyState message="Published, submitted, and retired versions are immutable. Create a new draft version in Framework Management to edit standards." />
              </GlassCard>
            )}
          </div>
        </>
      ) : null}
    </div>
  );
}
