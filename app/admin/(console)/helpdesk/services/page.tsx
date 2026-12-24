"use client";

import { useCallback, useEffect, useState } from "react";
import { Banner, EmptyState, GlassCard, PageHero, PriorityBadge, StatusPill } from "../_components/HelpdeskUI";
import {
  HDK_FAMILIES,
  HDK_PRIORITIES,
  HDK_REQUESTERS,
  HdkApiError,
  deriveHdkCapabilities,
  formatLabel,
  formatShortId,
  hdkApi,
  type HdkCategory,
  type HdkFamily,
  type HdkFormField,
  type HdkMyDuties,
  type HdkPriority,
  type HdkQueue,
  type HdkRequesterKind,
  type HdkService,
  type HdkSlaPolicy,
} from "../_lib/api";

export default function ServiceCataloguePage() {
  const [me, setMe] = useState<HdkMyDuties | null>(null);
  const [categories, setCategories] = useState<HdkCategory[]>([]);
  const [services, setServices] = useState<HdkService[]>([]);
  const [queues, setQueues] = useState<HdkQueue[]>([]);
  const [slaPolicies, setSlaPolicies] = useState<HdkSlaPolicy[]>([]);

  // Category form
  const [catCode, setCatCode] = useState("");
  const [catName, setCatName] = useState("");
  const [catFamily, setCatFamily] = useState<HdkFamily>("it");
  const [catParentId, setCatParentId] = useState("");

  // Service form
  const [svcCode, setSvcCode] = useState("");
  const [svcName, setSvcName] = useState("");
  const [svcDesc, setSvcDesc] = useState("");
  const [svcCatId, setSvcCatId] = useState("");
  const [svcDept, setSvcDept] = useState("");
  const [svcQueueId, setSvcQueueId] = useState("");
  const [svcPriority, setSvcPriority] = useState<HdkPriority>("normal");
  const [svcSlaId, setSvcSlaId] = useState("");
  const [svcApproval, setSvcApproval] = useState(false);
  const [svcVisible, setSvcVisible] = useState(true);
  const [svcEligible, setSvcEligible] = useState<HdkRequesterKind[]>(["staff", "guardian", "student"]);
  const [svcCampusesRaw, setSvcCampusesRaw] = useState("");
  const [formFields, setFormFields] = useState<HdkFormField[]>([]);

  // New declarative form field draft
  const [fKey, setFKey] = useState("");
  const [fLabel, setFLabel] = useState("");
  const [fType, setFType] = useState<HdkFormField["type"]>("text");
  const [fRequired, setFRequired] = useState(false);
  const [fOptionsRaw, setFOptionsRaw] = useState("");

  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [myRes, cRes, sRes, qRes, pRes] = await Promise.all([
        hdkApi.myDuties(),
        hdkApi.categories(),
        hdkApi.services(),
        hdkApi.queues().catch(() => []),
        hdkApi.slaPolicies().catch(() => []),
      ]);
      setMe(myRes);
      setCategories(cRes);
      setServices(sRes);
      setQueues(qRes);
      setSlaPolicies(pRes);
    } catch (e) {
      setError(e instanceof HdkApiError ? e.message : "Failed to load service catalogue.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void load();
    }, 0);
    return () => window.clearTimeout(t);
  }, [load]);

  const caps = deriveHdkCapabilities(me);
  const catMap = new Map(categories.map((c) => [c.id, c]));
  const queueMap = new Map(queues.map((q) => [q.id, q.name]));
  const slaMap = new Map(slaPolicies.map((p) => [p.id, p.name]));

  function toggleEligible(kind: HdkRequesterKind) {
    setSvcEligible((prev) => (prev.includes(kind) ? prev.filter((k) => k !== kind) : [...prev, kind]));
  }

  function addDeclarativeField() {
    const cleanKey = fKey.trim().toLowerCase();
    if (!/^[a-z][a-z0-9_]{0,39}$/.test(cleanKey)) {
      setError("Field key must start with a lowercase letter and contain only a-z, 0-9, or _.");
      return;
    }
    if (!fLabel.trim()) {
      setError("Field label is required.");
      return;
    }
    const field: HdkFormField = {
      key: cleanKey,
      label: fLabel.trim(),
      type: fType,
      required: fRequired,
    };
    if (fType === "select") {
      const opts = fOptionsRaw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      if (opts.length < 2) {
        setError("Select fields require at least 2 comma-separated options.");
        return;
      }
      field.options = opts;
    }
    setFormFields((prev) => [...prev.filter((x) => x.key !== cleanKey), field]);
    setFKey("");
    setFLabel("");
    setFOptionsRaw("");
    setFRequired(false);
    setError(null);
  }

  async function handleCreateCategory(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      await hdkApi.createCategory({
        code: catCode.trim(),
        name: catName.trim(),
        family: catFamily,
        parent_id: catParentId || undefined,
      });
      setCatCode("");
      setCatName("");
      setCatParentId("");
      setNotice("Category created.");
      await load();
    } catch (err) {
      setError(err instanceof HdkApiError ? err.message : "Unable to create category.");
    } finally {
      setBusy(false);
    }
  }

  async function handleCreateService(e: React.FormEvent) {
    e.preventDefault();
    if (svcEligible.length === 0) {
      setError("Select at least one eligible requester kind.");
      return;
    }
    setBusy(true);
    setError(null);
    setNotice(null);
    try {
      const campus_ids = svcCampusesRaw
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);
      await hdkApi.createService({
        code: svcCode.trim(),
        name: svcName.trim(),
        description: svcDesc.trim() || undefined,
        category_id: svcCatId,
        department: svcDept.trim() || undefined,
        queue_id: svcQueueId,
        default_priority: svcPriority,
        sla_policy_id: svcSlaId || undefined,
        approval_required: svcApproval,
        eligible: svcEligible,
        visible: svcVisible,
        campus_ids: campus_ids.length > 0 ? campus_ids : undefined,
        form_schema: formFields.length > 0 ? formFields : undefined,
      });
      setSvcCode("");
      setSvcName("");
      setSvcDesc("");
      setFormFields([]);
      setNotice("Service published to catalogue.");
      await load();
    } catch (err) {
      setError(err instanceof HdkApiError ? err.message : "Unable to create service.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="hdk-stack">
      <PageHero
        title="Service Catalogue & Categories"
        subtitle="Manage two-level support categories, service definitions, owning queues, SLA policies, requester eligibility, and safe declarative request forms (typed data fields only — never scripts, HTML, or SQL)."
      />

      {error ? <Banner kind="error" message={error} onDismiss={() => setError(null)} /> : null}
      {notice ? <Banner kind="success" message={notice} onDismiss={() => setNotice(null)} /> : null}

      <div className="hdk-split">
        <GlassCard title={`Categories (${categories.length})`}>
          {categories.length > 0 ? (
            <div className="hdk-table-wrap">
              <table className="hdk-table">
                <thead>
                  <tr>
                    <th>Code</th>
                    <th>Name</th>
                    <th>Family</th>
                    <th>Status</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {categories.map((c) => (
                    <tr key={c.id}>
                      <td className="hdk-mono">{c.code}</td>
                      <td>
                        {c.parent_id ? "↳ " : ""}
                        {c.name}
                      </td>
                      <td>{formatLabel(c.family)}</td>
                      <td>
                        <StatusPill status={c.status} />
                      </td>
                      <td>
                        {caps.canManageCatalogueAndSla && c.status === "active" ? (
                          <button
                            type="button"
                            className="hdk-btn hdk-btn-danger hdk-btn-sm"
                            disabled={busy}
                            onClick={() =>
                              void hdkApi
                                .updateCategory(c.id, { status: "retired" })
                                .then(() => {
                                  setNotice(`Retired category ${c.name}.`);
                                  return load();
                                })
                                .catch((e) => setError(e instanceof HdkApiError ? e.message : "Failed to retire category."))
                            }
                          >
                            Retire
                          </button>
                        ) : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : (
            <EmptyState message={loading ? "Loading categories…" : "No categories configured yet."} />
          )}

          {caps.canManageCatalogueAndSla ? (
            <form className="hdk-subpanel" style={{ marginTop: 14 }} onSubmit={handleCreateCategory}>
              <h4 className="hdk-subtitle">Add Category / Subcategory</h4>
              <div className="hdk-form-grid">
                <input className="hdk-input hdk-mono" required placeholder="Code (e.g. IT-WIFI)" value={catCode} onChange={(e) => setCatCode(e.target.value)} />
                <input className="hdk-input" required placeholder="Category Name" value={catName} onChange={(e) => setCatName(e.target.value)} />
                <select className="hdk-select" value={catFamily} onChange={(e) => setCatFamily(e.target.value as HdkFamily)}>
                  {HDK_FAMILIES.map((f) => (
                    <option key={f} value={f}>
                      {formatLabel(f)}
                    </option>
                  ))}
                </select>
                <select className="hdk-select" value={catParentId} onChange={(e) => setCatParentId(e.target.value)}>
                  <option value="">Top-Level Category</option>
                  {categories
                    .filter((c) => !c.parent_id && c.status === "active")
                    .map((c) => (
                      <option key={c.id} value={c.id}>
                        Parent: {c.name} ({formatLabel(c.family)})
                      </option>
                    ))}
                </select>
              </div>
              <button type="submit" className="hdk-btn hdk-btn-primary hdk-btn-sm" disabled={busy}>
                Create Category
              </button>
            </form>
          ) : null}
        </GlassCard>

        <GlassCard title="Create Service (with Declarative Form Schema)">
          {caps.canManageCatalogueAndSla ? (
            <form className="hdk-stack" onSubmit={handleCreateService}>
              <div className="hdk-form-grid">
                <input className="hdk-input hdk-mono" required placeholder="Service Code" value={svcCode} onChange={(e) => setSvcCode(e.target.value)} />
                <input className="hdk-input" required placeholder="Service Name" value={svcName} onChange={(e) => setSvcName(e.target.value)} />
                <select className="hdk-select" required value={svcCatId} onChange={(e) => setSvcCatId(e.target.value)}>
                  <option value="">Select Category *</option>
                  {categories.filter((c) => c.status === "active").map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({formatLabel(c.family)})
                    </option>
                  ))}
                </select>
                <select className="hdk-select" required value={svcQueueId} onChange={(e) => setSvcQueueId(e.target.value)}>
                  <option value="">Responsible Queue *</option>
                  {queues.filter((q) => q.status === "active").map((q) => (
                    <option key={q.id} value={q.id}>
                      {q.name}
                    </option>
                  ))}
                </select>
                <input className="hdk-input" placeholder="Owning Department" value={svcDept} onChange={(e) => setSvcDept(e.target.value)} />
                <select className="hdk-select" value={svcPriority} onChange={(e) => setSvcPriority(e.target.value as HdkPriority)}>
                  {HDK_PRIORITIES.map((p) => (
                    <option key={p} value={p}>
                      Default Priority: {formatLabel(p)}
                    </option>
                  ))}
                </select>
                <select className="hdk-select" value={svcSlaId} onChange={(e) => setSvcSlaId(e.target.value)}>
                  <option value="">SLA Policy (optional)</option>
                  {slaPolicies.filter((p) => p.status === "active").map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <input
                  className="hdk-input hdk-mono"
                  placeholder="Campus UUIDs (comma-separated, blank=all)"
                  value={svcCampusesRaw}
                  onChange={(e) => setSvcCampusesRaw(e.target.value)}
                />
                <textarea
                  className="hdk-textarea hdk-field-full"
                  rows={2}
                  placeholder="Service description"
                  value={svcDesc}
                  onChange={(e) => setSvcDesc(e.target.value)}
                />
              </div>

              <div className="hdk-actions">
                <strong style={{ fontSize: 12.5 }}>Eligible:</strong>
                {HDK_REQUESTERS.map((rk) => (
                  <label key={rk} style={{ fontSize: 13 }}>
                    <input type="checkbox" checked={svcEligible.includes(rk)} onChange={() => toggleEligible(rk)} /> {formatLabel(rk)}
                  </label>
                ))}
                <label style={{ fontSize: 13 }}>
                  <input type="checkbox" checked={svcApproval} onChange={(e) => setSvcApproval(e.target.checked)} /> Approval Required
                </label>
                <label style={{ fontSize: 13 }}>
                  <input type="checkbox" checked={svcVisible} onChange={(e) => setSvcVisible(e.target.checked)} /> Visible in Portal
                </label>
              </div>

              <div className="hdk-subpanel">
                <h4 className="hdk-subtitle">Declarative Request Form Fields ({formFields.length})</h4>
                <div className="hdk-form-grid">
                  <input className="hdk-input hdk-mono" placeholder="key (e.g. room_no)" value={fKey} onChange={(e) => setFKey(e.target.value)} />
                  <input className="hdk-input" placeholder="Label (e.g. Room Number)" value={fLabel} onChange={(e) => setFLabel(e.target.value)} />
                  <select className="hdk-select" value={fType} onChange={(e) => setFType(e.target.value as HdkFormField["type"])}>
                    <option value="text">Text</option>
                    <option value="longtext">Long Text</option>
                    <option value="number">Number</option>
                    <option value="date">Date</option>
                    <option value="select">Select</option>
                    <option value="boolean">Checkbox (Boolean)</option>
                  </select>
                  {fType === "select" ? (
                    <input className="hdk-input" placeholder="Options (comma-separated)" value={fOptionsRaw} onChange={(e) => setFOptionsRaw(e.target.value)} />
                  ) : null}
                  <label style={{ fontSize: 13, alignSelf: "center" }}>
                    <input type="checkbox" checked={fRequired} onChange={(e) => setFRequired(e.target.checked)} /> Required
                  </label>
                  <button type="button" className="hdk-btn hdk-btn-secondary hdk-btn-sm" onClick={addDeclarativeField}>
                    + Add Field
                  </button>
                </div>
                {formFields.length > 0 ? (
                  <ul style={{ margin: 0, paddingLeft: 18, fontSize: 12.5 }}>
                    {formFields.map((f) => (
                      <li key={f.key}>
                        <span className="hdk-mono">{f.key}</span> — {f.label} ({f.type}
                        {f.required ? ", required" : ""})
                      </li>
                    ))}
                  </ul>
                ) : null}
              </div>

              <button type="submit" className="hdk-btn hdk-btn-primary" disabled={busy}>
                Publish Service
              </button>
            </form>
          ) : (
            <EmptyState message="Creating or editing services requires helpdesk_admin or service_manager duty." />
          )}
        </GlassCard>
      </div>

      <GlassCard title={`Service Directory (${services.length})`}>
        {services.length > 0 ? (
          <div className="hdk-table-wrap">
            <table className="hdk-table">
              <thead>
                <tr>
                  <th>Code / Name</th>
                  <th>Category</th>
                  <th>Queue & Dept</th>
                  <th>Priority & SLA</th>
                  <th>Eligibility</th>
                  <th>Form Fields</th>
                  <th>Status</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                {services.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <div className="hdk-mono">{s.code}</div>
                      <strong>{s.name}</strong>
                    </td>
                    <td>{catMap.get(s.category_id)?.name ?? formatShortId(s.category_id)}</td>
                    <td>
                      <div>{queueMap.get(s.queue_id) ?? formatShortId(s.queue_id)}</div>
                      {s.department ? <div className="hdk-muted">{s.department}</div> : null}
                    </td>
                    <td>
                      <PriorityBadge priority={s.default_priority} />
                      <div className="hdk-muted">{s.sla_policy_id ? slaMap.get(s.sla_policy_id) ?? formatShortId(s.sla_policy_id) : "No SLA"}</div>
                    </td>
                    <td>
                      {(s.eligible ?? []).map((r) => formatLabel(r)).join(", ")}
                      {s.approval_required ? <div className="hdk-muted">Approval required</div> : null}
                    </td>
                    <td className="hdk-tabular">{s.form_schema?.length ?? 0}</td>
                    <td>
                      <StatusPill status={s.status} />
                      {!s.visible ? <div className="hdk-muted">Hidden</div> : null}
                    </td>
                    <td>
                      {caps.canManageCatalogueAndSla && s.status === "active" ? (
                        <button
                          type="button"
                          className="hdk-btn hdk-btn-danger hdk-btn-sm"
                          disabled={busy}
                          onClick={() =>
                            void hdkApi
                              .retireService(s.id)
                              .then(() => {
                                setNotice(`Retired service ${s.name}.`);
                                return load();
                              })
                              .catch((e) => setError(e instanceof HdkApiError ? e.message : "Failed to retire service."))
                          }
                        >
                          Retire
                        </button>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <EmptyState message={loading ? "Loading services…" : "No services in directory."} />
        )}
      </GlassCard>
    </div>
  );
}
