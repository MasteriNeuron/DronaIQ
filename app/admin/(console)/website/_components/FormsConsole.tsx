"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Badge, Card, Empty, Field, Notice, Stat, Table, Td, btnGhost, btnGold, btnPrimary, inputCls } from "@/components/admin/ui";
import {
  formatDate,
  formatDateTime,
  formatDurationSeconds,
  isPrincipal,
  isoDateOffset,
  siteFetch,
  validateDateRange,
  type AttributionReport,
  type AuditedSubmission,
  type CampaignChannel,
  type ConsentKind,
  type ConsentStatementDef,
  type EnquiryHealth,
  type FormFieldDef,
  type FormFieldType,
  type FormPurpose,
  type SiteCampaignItem,
  type SiteFormItem,
} from "../_lib/api";

type TabId = "forms" | "campaigns" | "health";

const DEFAULT_FIELDS: FormFieldDef[] = [
  { key: "parent_name", label: "Parent / Guardian name", type: "text", required: true, max: 120 },
  { key: "phone", label: "Mobile number", type: "phone", required: true },
  { key: "child_name", label: "Student name", type: "text", required: true, max: 120 },
  { key: "class_applying", label: "Class applying for", type: "text", required: true, max: 40 },
];

const DEFAULT_CONSENTS: ConsentStatementDef[] = [
  {
    kind: "data_processing",
    required: true,
    text: "I consent to the school processing the information in this enquiry to respond regarding admissions.",
  },
];

const FIELD_TYPES: FormFieldType[] = ["text", "phone", "email", "select", "textarea", "checkbox", "date"];
const CHANNELS: CampaignChannel[] = ["search", "social", "email", "offline", "referral", "other"];
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function FormsConsole({ tenantSlug, role }: { tenantSlug: string; role: string }) {
  const principal = isPrincipal(role);
  const [tab, setTab] = useState<TabId>("forms");
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);

  // Forms state
  const [forms, setForms] = useState<SiteFormItem[]>([]);
  const [formsLoading, setFormsLoading] = useState(true);
  const [formSearch, setFormSearch] = useState("");
  const [formStatusFilter, setFormStatusFilter] = useState<"all" | "active" | "retired">("all");
  const [editingOpen, setEditingOpen] = useState(false);
  const [formKey, setFormKey] = useState("admission_enquiry");
  const [formName, setFormName] = useState("Admission Enquiry");
  const [formPurpose, setFormPurpose] = useState<FormPurpose>("admission_enquiry");
  const [fields, setFields] = useState<FormFieldDef[]>(DEFAULT_FIELDS);
  const [consents, setConsents] = useState<ConsentStatementDef[]>(DEFAULT_CONSENTS);
  const [savingForm, setSavingForm] = useState(false);
  const [busyFormId, setBusyFormId] = useState<string | null>(null);

  // Campaigns & Attribution state
  const [campaigns, setCampaigns] = useState<SiteCampaignItem[]>([]);
  const [campaignsLoading, setCampaignsLoading] = useState(false);
  const [campSearch, setCampSearch] = useState("");
  const [campChannelFilter, setCampChannelFilter] = useState<string>("all");
  const [campKey, setCampKey] = useState("");
  const [campName, setCampName] = useState("");
  const [campChannel, setCampChannel] = useState<CampaignChannel>("search");
  const [campActive, setCampActive] = useState(true);
  const [campStart, setCampStart] = useState("");
  const [campEnd, setCampEnd] = useState("");
  const [savingCamp, setSavingCamp] = useState(false);

  const [reportFrom, setReportFrom] = useState(() => isoDateOffset(29));
  const [reportTo, setReportTo] = useState(() => isoDateOffset(0));
  const [report, setReport] = useState<AttributionReport | null>(null);
  const [reportLoading, setReportLoading] = useState(false);

  // Health & Audited lookup state
  const [health, setHealth] = useState<EnquiryHealth | null>(null);
  const [healthLoading, setHealthLoading] = useState(false);
  const [requeueing, setRequeueing] = useState(false);
  const [lookupId, setLookupId] = useState("");
  const [lookupLoading, setLookupLoading] = useState(false);
  const [submission, setSubmission] = useState<AuditedSubmission | null>(null);

  const loadForms = useCallback(async () => {
    setFormsLoading(true);
    setError(null);
    try {
      const res = await siteFetch<{ items: SiteFormItem[] }>("/api/v1/site/forms");
      setForms(Array.isArray(res.items) ? res.items : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load forms.");
    } finally {
      setFormsLoading(false);
    }
  }, []);

  const loadCampaignsAndReport = useCallback(async (f: string, t: string) => {
    const err = validateDateRange(f, t);
    if (err) {
      setError(err);
      return;
    }
    setCampaignsLoading(true);
    setReportLoading(true);
    setError(null);
    try {
      const [cRes, rRes] = await Promise.all([
        siteFetch<{ items: SiteCampaignItem[] }>("/api/v1/site/campaigns"),
        siteFetch<AttributionReport>(`/api/v1/site/enquiries/report?from=${encodeURIComponent(f)}&to=${encodeURIComponent(t)}`),
      ]);
      setCampaigns(Array.isArray(cRes.items) ? cRes.items : []);
      setReport(rRes);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load campaigns and attribution.");
    } finally {
      setCampaignsLoading(false);
      setReportLoading(false);
    }
  }, []);

  const loadHealth = useCallback(async () => {
    setHealthLoading(true);
    setError(null);
    try {
      const res = await siteFetch<EnquiryHealth>("/api/v1/site/enquiries/health");
      setHealth(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load enquiry health.");
    } finally {
      setHealthLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadForms();
  }, [loadForms]);

  useEffect(() => {
    if (tab === "campaigns") void loadCampaignsAndReport(reportFrom, reportTo);
    if (tab === "health") void loadHealth();
  }, [tab, reportFrom, reportTo, loadCampaignsAndReport, loadHealth]);

  function openNewForm() {
    setFormKey("admission_enquiry");
    setFormName("Admission Enquiry");
    setFormPurpose("admission_enquiry");
    setFields(DEFAULT_FIELDS);
    setConsents(DEFAULT_CONSENTS);
    setEditingOpen(true);
  }

  function editExistingForm(item: SiteFormItem) {
    const src = item.draft ?? item.published;
    setFormKey(item.form_key);
    setFormName(item.name);
    setFormPurpose(item.purpose);
    setFields(src?.schema?.fields?.length ? src.schema.fields : DEFAULT_FIELDS);
    setConsents(src?.consents?.length ? src.consents : DEFAULT_CONSENTS);
    setEditingOpen(true);
  }

  function addField() {
    setFields((prev) => [...prev, { key: `field_${prev.length + 1}`, label: "New field", type: "text", required: false }]);
  }

  function updateField(idx: number, patch: Partial<FormFieldDef>) {
    setFields((prev) => prev.map((f, i) => (i === idx ? { ...f, ...patch } : f)));
  }

  function removeField(idx: number) {
    setFields((prev) => prev.filter((_, i) => i !== idx));
  }

  function addConsent() {
    const used = new Set(consents.map((c) => c.kind));
    const nextKind: ConsentKind | undefined = (["data_processing", "communication", "marketing"] as const).find((k) => !used.has(k));
    if (!nextKind) return;
    setConsents((prev) => [
      ...prev,
      {
        kind: nextKind,
        required: nextKind === "data_processing",
        text: "I agree to receive school admission updates and communications via phone or email.",
      },
    ]);
  }

  async function onSaveFormDraft(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFlash(null);
    if (!/^[a-z][a-z0-9_]{2,40}$/.test(formKey.trim())) {
      setError("Form key must be 3-41 lowercase letters, digits or underscores starting with a letter.");
      return;
    }
    if (fields.length === 0) {
      setError("Add at least one field.");
      return;
    }
    const cleanFields = fields.map((f) => {
      const out: FormFieldDef = {
        key: f.key.trim(),
        label: f.label.trim(),
        type: f.type,
        ...(f.required ? { required: true } : {}),
        ...(f.max ? { max: Number(f.max) } : {}),
      };
      if (f.type === "select") {
        out.options = (f.options ?? []).map((o) => o.trim()).filter(Boolean);
      }
      return out;
    });
    const cleanConsents = consents.map((c) => ({
      kind: c.kind,
      required: c.required,
      text: c.text.trim(),
    }));
    if (!cleanConsents.some((c) => c.kind === "data_processing" && c.required)) {
      setError("Every form requires a mandatory data_processing consent statement (20-1000 characters).");
      return;
    }
    setSavingForm(true);
    try {
      const res = await siteFetch<{ version_id: string }>("/api/v1/site/forms", {
        method: "POST",
        body: JSON.stringify({
          form_key: formKey.trim(),
          name: formName.trim(),
          purpose: formPurpose,
          fields: cleanFields,
          consents: cleanConsents,
        }),
      });
      setFlash(`Saved draft version (${res.version_id.slice(0, 8)}…) for ${formKey}. A Principal can publish it when ready.`);
      setEditingOpen(false);
      await loadForms();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save form draft.");
    } finally {
      setSavingForm(false);
    }
  }

  async function onPublishDraft(form: SiteFormItem) {
    if (!form.draft) return;
    setBusyFormId(form.id);
    setError(null);
    setFlash(null);
    try {
      const res = await siteFetch<{ version: number }>(`/api/v1/site/forms/versions/${form.draft.id}/publish`, { method: "POST" });
      setFlash(`Published ${form.name} v${res.version}. Published versions are immutable.`);
      await loadForms();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not publish form version.");
    } finally {
      setBusyFormId(null);
    }
  }

  async function onRetireForm(form: SiteFormItem) {
    setBusyFormId(form.id);
    setError(null);
    setFlash(null);
    try {
      await siteFetch<{ ok: true }>(`/api/v1/site/forms/${form.id}/retire`, { method: "POST" });
      setFlash(`Retired form "${form.name}". Past submissions and consent records remain preserved.`);
      await loadForms();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not retire form.");
    } finally {
      setBusyFormId(null);
    }
  }

  async function onSaveCampaign(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFlash(null);
    if (!/^[A-Za-z0-9][A-Za-z0-9_-]{1,59}$/.test(campKey.trim())) {
      setError("Campaign key must be 2-60 letters, numbers, dashes or underscores.");
      return;
    }
    setSavingCamp(true);
    try {
      await siteFetch<{ id: string }>("/api/v1/site/campaigns", {
        method: "POST",
        body: JSON.stringify({
          key: campKey.trim(),
          name: campName.trim(),
          channel: campChannel,
          active: campActive,
          starts_on: campStart || null,
          ends_on: campEnd || null,
        }),
      });
      setFlash(`Saved campaign "${campName.trim()}".`);
      setCampKey("");
      setCampName("");
      setCampStart("");
      setCampEnd("");
      await loadCampaignsAndReport(reportFrom, reportTo);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not save campaign.");
    } finally {
      setSavingCamp(false);
    }
  }

  async function onRequeueFailed() {
    setRequeueing(true);
    setError(null);
    setFlash(null);
    try {
      const res = await siteFetch<{ requeued: number }>("/api/v1/site/enquiries/requeue", { method: "POST" });
      setFlash(`Requeued ${res.requeued} failed CRM hand-off(s) with preserved idempotency keys.`);
      await loadHealth();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not requeue failed enquiries.");
    } finally {
      setRequeueing(false);
    }
  }

  async function onLookupSubmission(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmission(null);
    const id = lookupId.trim();
    if (!UUID_RE.test(id)) {
      setError("Enter a valid submission UUID.");
      return;
    }
    setLookupLoading(true);
    try {
      const res = await siteFetch<AuditedSubmission>(`/api/v1/site/enquiries/${id}`);
      setSubmission(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not retrieve submission.");
    } finally {
      setLookupLoading(false);
    }
  }

  const filteredForms = useMemo(() => {
    const q = formSearch.trim().toLowerCase();
    return forms.filter((f) => {
      if (formStatusFilter !== "all" && f.status !== formStatusFilter) return false;
      if (q && !f.name.toLowerCase().includes(q) && !f.form_key.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [forms, formSearch, formStatusFilter]);

  const filteredCampaigns = useMemo(() => {
    const q = campSearch.trim().toLowerCase();
    return campaigns.filter((c) => {
      if (campChannelFilter !== "all" && c.channel !== campChannelFilter) return false;
      if (q && !c.name.toLowerCase().includes(q) && !c.key.toLowerCase().includes(q)) return false;
      return true;
    });
  }, [campaigns, campSearch, campChannelFilter]);

  return (
    <div className="space-y-5">
      {/* Section Tabs */}
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Forms and enquiries sections">
        {([
          ["forms", "Versioned forms"],
          ["campaigns", "Campaigns & attribution"],
          ["health", "CRM hand-off & lookup"],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => {
              setTab(id);
              setError(null);
              setFlash(null);
            }}
            className={`rounded-lg px-4 py-2 text-sm font-medium transition-colors ${
              tab === id ? "bg-adm-navy text-white shadow-sm" : "border border-adm-line bg-white text-adm-ink hover:bg-adm-canvas"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {flash ? <Notice tone="info">{flash}</Notice> : null}
      {error ? (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      ) : null}

      {/* TAB 1: VERSIONED FORMS */}
      {tab === "forms" ? (
        <div className="space-y-5">
          <Card
            title="Website forms"
            action={
              <div className="flex gap-2">
                <button type="button" onClick={() => void loadForms()} className={btnGhost} disabled={formsLoading}>Refresh</button>
                <button type="button" onClick={openNewForm} className={btnPrimary}>New form draft</button>
              </div>
            }
          >
            <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <input
                type="search"
                value={formSearch}
                onChange={(e) => setFormSearch(e.target.value)}
                placeholder="Search by form name or key…"
                className={`${inputCls} sm:max-w-xs`}
                aria-label="Search forms"
              />
              <select
                value={formStatusFilter}
                onChange={(e) => setFormStatusFilter(e.target.value as "all" | "active" | "retired")}
                className={`${inputCls} sm:w-44`}
                aria-label="Filter by form status"
              >
                <option value="all">All statuses</option>
                <option value="active">Active</option>
                <option value="retired">Retired</option>
              </select>
            </div>

            {formsLoading ? (
              <div className="h-28 animate-pulse rounded-lg bg-slate-100" />
            ) : filteredForms.length === 0 ? (
              <Empty>No custom forms saved yet. Schools without a custom form automatically use the built-in Admission Enquiry form.</Empty>
            ) : (
              <Table head={["Form", "Purpose", "Published", "Draft", "Actions"]}>
                {filteredForms.map((f) => {
                  const busy = busyFormId === f.id;
                  return (
                    <tr key={f.id}>
                      <Td>
                        <div className="font-medium text-adm-navy">{f.name}</div>
                        <div className="mt-0.5 flex items-center gap-2 text-xs text-adm-mute">
                          <code>{f.form_key}</code>
                          <Badge tone={f.status === "active" ? "ok" : "neutral"}>{f.status}</Badge>
                        </div>
                      </Td>
                      <Td className="text-xs text-adm-ink">{f.purpose.replace("_", " ")}</Td>
                      <Td>
                        {f.published ? (
                          <Badge tone="ok">v{f.published.version} ({f.published.schema.fields.length} fields)</Badge>
                        ) : (
                          <Badge tone="neutral">Not published</Badge>
                        )}
                      </Td>
                      <Td>
                        {f.draft ? (
                          <Badge tone="warn">Draft v{f.draft.version}</Badge>
                        ) : (
                          <span className="text-xs text-adm-mute">None</span>
                        )}
                      </Td>
                      <Td>
                        <div className="flex flex-wrap gap-1.5">
                          {f.status === "active" ? (
                            <button type="button" onClick={() => editExistingForm(f)} className={btnGhost}>
                              Edit draft
                            </button>
                          ) : null}
                          {principal && f.status === "active" && f.draft ? (
                            <button type="button" onClick={() => void onPublishDraft(f)} disabled={busy} className={btnGold}>
                              {busy ? "Publishing…" : `Publish v${f.draft.version}`}
                            </button>
                          ) : null}
                          {principal && f.status === "active" ? (
                            <button
                              type="button"
                              onClick={() => void onRetireForm(f)}
                              disabled={busy}
                              className="inline-flex items-center justify-center rounded-lg border border-red-200 bg-white px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-60"
                            >
                              Retire
                            </button>
                          ) : null}
                        </div>
                      </Td>
                    </tr>
                  );
                })}
              </Table>
            )}
          </Card>

          {editingOpen ? (
            <Card title="Form draft builder">
              <form onSubmit={onSaveFormDraft} className="space-y-5">
                <div className="grid gap-4 sm:grid-cols-3">
                  <Field label="Form key" hint="Lowercase, e.g. admission_enquiry">
                    <input type="text" value={formKey} onChange={(e) => setFormKey(e.target.value)} className={inputCls} required />
                  </Field>
                  <Field label="Display name">
                    <input type="text" value={formName} onChange={(e) => setFormName(e.target.value)} className={inputCls} maxLength={80} required />
                  </Field>
                  <Field label="Purpose" hint="Purpose cannot change after creation.">
                    <select value={formPurpose} onChange={(e) => setFormPurpose(e.target.value as FormPurpose)} className={inputCls}>
                      <option value="admission_enquiry">Admission enquiry</option>
                      <option value="application">Application</option>
                    </select>
                  </Field>
                </div>

                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-adm-navy">Form fields ({fields.length}/30)</h3>
                    <button type="button" onClick={addField} disabled={fields.length >= 30} className={btnGhost}>
                      + Add field
                    </button>
                  </div>
                  <div className="space-y-2.5">
                    {fields.map((f, idx) => (
                      <div key={idx} className="rounded-lg border border-adm-line bg-adm-canvas/50 p-3">
                        <div className="grid gap-2.5 sm:grid-cols-12 sm:items-end">
                          <div className="sm:col-span-3">
                            <Field label="Field key">
                              <input type="text" value={f.key} onChange={(e) => updateField(idx, { key: e.target.value })} className={inputCls} required />
                            </Field>
                          </div>
                          <div className="sm:col-span-4">
                            <Field label="Label">
                              <input type="text" value={f.label} onChange={(e) => updateField(idx, { label: e.target.value })} className={inputCls} required />
                            </Field>
                          </div>
                          <div className="sm:col-span-2">
                            <Field label="Type">
                              <select
                                value={f.type}
                                onChange={(e) => updateField(idx, { type: e.target.value as FormFieldType, options: e.target.value === "select" ? (f.options ?? ["Option 1", "Option 2"]) : undefined })}
                                className={inputCls}
                              >
                                {FIELD_TYPES.map((t) => <option key={t} value={t}>{t}</option>)}
                              </select>
                            </Field>
                          </div>
                          <div className="flex items-center gap-3 sm:col-span-3">
                            <label className="inline-flex items-center gap-1.5 text-xs font-medium text-adm-ink">
                              <input
                                type="checkbox"
                                checked={Boolean(f.required)}
                                onChange={(e) => updateField(idx, { required: e.target.checked })}
                              />
                              Required
                            </label>
                            <button type="button" onClick={() => removeField(idx)} className="ml-auto text-xs font-medium text-red-700 hover:underline">
                              Remove
                            </button>
                          </div>
                        </div>
                        {f.type === "select" ? (
                          <div className="mt-2">
                            <Field label="Choices (comma separated, at least 2)">
                              <input
                                type="text"
                                value={(f.options ?? []).join(", ")}
                                onChange={(e) => updateField(idx, { options: e.target.value.split(",").map((s) => s.trim()) })}
                                className={inputCls}
                              />
                            </Field>
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <h3 className="text-sm font-semibold text-adm-navy">Consent statements ({consents.length}/3)</h3>
                    <button type="button" onClick={addConsent} disabled={consents.length >= 3} className={btnGhost}>
                      + Add consent
                    </button>
                  </div>
                  <div className="space-y-2.5">
                    {consents.map((c, idx) => (
                      <div key={c.kind} className="rounded-lg border border-adm-line bg-adm-canvas/50 p-3">
                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                          <Badge tone={c.kind === "data_processing" ? "navy" : "neutral"}>{c.kind}</Badge>
                          <div className="flex items-center gap-3">
                            <label className="inline-flex items-center gap-1.5 text-xs font-medium text-adm-ink">
                              <input
                                type="checkbox"
                                checked={c.required}
                                disabled={c.kind === "data_processing"}
                                onChange={(e) => setConsents((prev) => prev.map((x, i) => (i === idx ? { ...x, required: e.target.checked } : x)))}
                              />
                              Mandatory
                            </label>
                            {c.kind !== "data_processing" ? (
                              <button
                                type="button"
                                onClick={() => setConsents((prev) => prev.filter((_, i) => i !== idx))}
                                className="text-xs font-medium text-red-700 hover:underline"
                              >
                                Remove
                              </button>
                            ) : null}
                          </div>
                        </div>
                        <textarea
                          rows={2}
                          value={c.text}
                          onChange={(e) => setConsents((prev) => prev.map((x, i) => (i === idx ? { ...x, text: e.target.value } : x)))}
                          minLength={20}
                          maxLength={1000}
                          className={inputCls}
                          required
                        />
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex justify-end gap-2">
                  <button type="button" onClick={() => setEditingOpen(false)} className={btnGhost}>Cancel</button>
                  <button type="submit" disabled={savingForm} className={btnPrimary}>
                    {savingForm ? "Saving draft…" : "Save draft"}
                  </button>
                </div>
              </form>
            </Card>
          ) : null}
        </div>
      ) : null}

      {/* TAB 2: CAMPAIGNS & ATTRIBUTION */}
      {tab === "campaigns" ? (
        <div className="space-y-5">
          <Card title="Create or update UTM campaign">
            <form onSubmit={onSaveCampaign} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6 lg:items-end">
              <Field label="Campaign key">
                <input type="text" value={campKey} onChange={(e) => setCampKey(e.target.value)} placeholder="admissions-2027" className={inputCls} required />
              </Field>
              <Field label="Name">
                <input type="text" value={campName} onChange={(e) => setCampName(e.target.value)} placeholder="2027 Admissions Drive" className={inputCls} required />
              </Field>
              <Field label="Channel">
                <select value={campChannel} onChange={(e) => setCampChannel(e.target.value as CampaignChannel)} className={inputCls}>
                  {CHANNELS.map((ch) => <option key={ch} value={ch}>{ch}</option>)}
                </select>
              </Field>
              <Field label="Starts on">
                <input type="date" value={campStart} onChange={(e) => setCampStart(e.target.value)} className={inputCls} />
              </Field>
              <Field label="Ends on">
                <input type="date" value={campEnd} onChange={(e) => setCampEnd(e.target.value)} className={inputCls} />
              </Field>
              <div className="flex items-center gap-3">
                <label className="inline-flex items-center gap-1.5 text-xs font-medium text-adm-ink">
                  <input type="checkbox" checked={campActive} onChange={(e) => setCampActive(e.target.checked)} />
                  Active
                </label>
                <button type="submit" disabled={savingCamp} className={`${btnPrimary} ml-auto`}>
                  {savingCamp ? "Saving…" : "Save"}
                </button>
              </div>
            </form>
          </Card>

          <Card title="Registered campaigns">
            <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <input
                type="search"
                value={campSearch}
                onChange={(e) => setCampSearch(e.target.value)}
                placeholder="Search campaigns…"
                className={`${inputCls} sm:max-w-xs`}
              />
              <select value={campChannelFilter} onChange={(e) => setCampChannelFilter(e.target.value)} className={`${inputCls} sm:w-44`}>
                <option value="all">All channels</option>
                {CHANNELS.map((ch) => <option key={ch} value={ch}>{ch}</option>)}
              </select>
            </div>
            {campaignsLoading ? (
              <div className="h-24 animate-pulse rounded-lg bg-slate-100" />
            ) : filteredCampaigns.length === 0 ? (
              <Empty>No campaigns registered yet.</Empty>
            ) : (
              <Table head={["Campaign", "Channel", "Window", "Status", "Tracking link"]}>
                {filteredCampaigns.map((c) => {
                  const link = `/s/${encodeURIComponent(tenantSlug)}?utm_source=${encodeURIComponent(c.channel)}&utm_campaign=${encodeURIComponent(c.key)}`;
                  return (
                    <tr key={c.id}>
                      <Td>
                        <div className="font-medium text-adm-navy">{c.name}</div>
                        <code className="text-xs text-adm-mute">{c.key}</code>
                      </Td>
                      <Td className="capitalize text-xs">{c.channel}</Td>
                      <Td className="text-xs text-adm-mute">
                        {c.starts_on || c.ends_on ? `${formatDate(c.starts_on)} – ${formatDate(c.ends_on)}` : "Always on"}
                      </Td>
                      <Td><Badge tone={c.active ? "ok" : "neutral"}>{c.active ? "Active" : "Paused"}</Badge></Td>
                      <Td><code className="text-[11px] text-adm-ink">{link}</code></Td>
                    </tr>
                  );
                })}
              </Table>
            )}
          </Card>

          <Card title="Enquiry attribution report (no PII)">
            <div className="mb-4 flex flex-wrap items-end gap-3">
              <label className="text-xs font-medium text-adm-mute">
                From
                <input type="date" value={reportFrom} onChange={(e) => setReportFrom(e.target.value)} className={`${inputCls} mt-1 w-40`} />
              </label>
              <label className="text-xs font-medium text-adm-mute">
                To
                <input type="date" value={reportTo} onChange={(e) => setReportTo(e.target.value)} className={`${inputCls} mt-1 w-40`} />
              </label>
              <button type="button" onClick={() => void loadCampaignsAndReport(reportFrom, reportTo)} className={btnPrimary} disabled={reportLoading}>
                {reportLoading ? "Loading…" : "Run report"}
              </button>
            </div>
            {reportLoading ? (
              <div className="h-32 animate-pulse rounded-lg bg-slate-100" />
            ) : !report ? (
              <Empty>No attribution data available.</Empty>
            ) : (
              <div className="space-y-4">
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="rounded-lg border border-adm-line p-3">
                    <Stat label="Accepted enquiries" value={report.total} />
                  </div>
                  <div className="rounded-lg border border-adm-line p-3">
                    <Stat label="Unregistered campaigns" value={report.unregistered_campaigns} tone={report.unregistered_campaigns > 0 ? "warn" : undefined} />
                  </div>
                  <div className="rounded-lg border border-adm-line p-3">
                    <Stat
                      label="Abuse rejections"
                      value={Object.values(report.rejected).reduce((s, n) => s + n, 0)}
                      hint={Object.entries(report.rejected).map(([k, v]) => `${k}: ${v}`).join(" · ") || "None"}
                    />
                  </div>
                </div>
                {report.by_source.length > 0 ? (
                  <Table head={["Source", "Medium", "Total", "Delivered", "Queued", "Failed"]}>
                    {report.by_source.map((s) => (
                      <tr key={`${s.source}-${s.medium}`}>
                        <Td className="font-medium text-adm-navy">{s.source}</Td>
                        <Td className="text-xs text-adm-mute">{s.medium}</Td>
                        <Td className="tabular-nums">{s.total}</Td>
                        <Td className="tabular-nums text-emerald-700">{s.delivered}</Td>
                        <Td className="tabular-nums text-amber-700">{s.queued}</Td>
                        <Td className="tabular-nums text-red-700">{s.failed}</Td>
                      </tr>
                    ))}
                  </Table>
                ) : (
                  <Empty>No accepted enquiries in this date range.</Empty>
                )}
              </div>
            )}
          </Card>
        </div>
      ) : null}

      {/* TAB 3: CRM HAND-OFF HEALTH & AUDITED LOOKUP */}
      {tab === "health" ? (
        <div className="space-y-5">
          <Card
            title="Admissions CRM hand-off health"
            action={
              <div className="flex gap-2">
                <button type="button" onClick={() => void loadHealth()} className={btnGhost} disabled={healthLoading}>Refresh</button>
                <button type="button" onClick={() => void onRequeueFailed()} className={btnGold} disabled={requeueing}>
                  {requeueing ? "Requeueing…" : "Requeue failed hand-offs"}
                </button>
              </div>
            }
          >
            {healthLoading ? (
              <div className="h-24 animate-pulse rounded-lg bg-slate-100" />
            ) : !health ? (
              <Empty>Health metrics unavailable.</Empty>
            ) : (
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-lg border border-adm-line p-3">
                  <Stat label="Delivered (30d)" value={health.last_30_days.delivered ?? 0} tone="ok" />
                </div>
                <div className="rounded-lg border border-adm-line p-3">
                  <Stat
                    label="Queued / waiting"
                    value={health.last_30_days.queued ?? 0}
                    hint={`Oldest: ${formatDurationSeconds(health.oldest_queued_seconds)}`}
                  />
                </div>
                <div className="rounded-lg border border-adm-line p-3">
                  <Stat
                    label="Dead-lettered events"
                    value={health.dead_lettered_events}
                    tone={health.dead_lettered_events > 0 ? "bad" : "ok"}
                    hint={`Failed (30d): ${health.last_30_days.failed ?? 0}`}
                  />
                </div>
                <div className="rounded-lg border border-adm-line p-3">
                  <Stat
                    label="Blocked spam (7d)"
                    value={Object.values(health.rejected_7_days).reduce((s, n) => s + n, 0)}
                    hint={Object.entries(health.rejected_7_days).map(([k, v]) => `${k}: ${v}`).join(" · ") || "Clean"}
                  />
                </div>
              </div>
            )}
          </Card>

          <Card title="Audited submission lookup (Principal only)">
            {!principal ? (
              <p className="text-sm text-adm-mute">
                Viewing individual enquiry answers and consent receipts is restricted to the Principal role and every lookup is written to the school audit log.
              </p>
            ) : (
              <div className="space-y-4">
                <p className="text-xs text-adm-mute">
                  Every read of a submission ID is recorded in the audit log. Retention-purged answers appear as purged while immutable consent receipts remain intact.
                </p>
                <form onSubmit={onLookupSubmission} className="flex flex-col gap-3 sm:flex-row sm:items-end">
                  <div className="flex-1">
                    <Field label="Submission UUID">
                      <input
                        type="text"
                        value={lookupId}
                        onChange={(e) => setLookupId(e.target.value)}
                        placeholder="00000000-0000-0000-0000-000000000000"
                        className={inputCls}
                        required
                      />
                    </Field>
                  </div>
                  <button type="submit" disabled={lookupLoading} className={btnPrimary}>
                    {lookupLoading ? "Loading…" : "Inspect submission"}
                  </button>
                </form>

                {submission ? (
                  <div className="rounded-xl border border-adm-line bg-adm-canvas/40 p-4 text-sm space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="font-semibold text-adm-navy">
                        {submission.form_key} (v{submission.form_version})
                      </div>
                      <div className="flex items-center gap-2">
                        <Badge tone={submission.status === "delivered" ? "ok" : submission.status === "failed" ? "bad" : "warn"}>
                          {submission.status}
                        </Badge>
                        {submission.purged ? <Badge tone="neutral">Answers purged</Badge> : null}
                      </div>
                    </div>
                    <div className="text-xs text-adm-mute">
                      Received {formatDateTime(submission.created_at)} · Attempts: {submission.attempts}
                      {submission.last_error ? ` · Last error: ${submission.last_error}` : ""}
                    </div>
                    {!submission.purged && submission.fields ? (
                      <div>
                        <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-adm-mute">Submitted fields</div>
                        <dl className="grid gap-2 sm:grid-cols-2">
                          {Object.entries(submission.fields).map(([k, v]) => (
                            <div key={k} className="rounded-lg border border-adm-line bg-white px-3 py-2">
                              <dt className="text-xs text-adm-mute">{k}</dt>
                              <dd className="mt-0.5 text-sm font-medium text-adm-ink">{String(v ?? "—")}</dd>
                            </div>
                          ))}
                        </dl>
                      </div>
                    ) : null}
                    <div>
                      <div className="mb-1 text-xs font-semibold uppercase tracking-wide text-adm-mute">Immutable consent records</div>
                      <div className="space-y-1.5">
                        {submission.consents.map((c) => (
                          <div key={c.kind} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-adm-line bg-white px-3 py-2 text-xs">
                            <span className="font-medium text-adm-navy">{c.kind} ({c.text_version ?? "—"})</span>
                            <Badge tone={c.granted ? "ok" : "neutral"}>{c.granted ? "Granted" : "Not granted"}</Badge>
                            <span className="text-adm-mute">{formatDateTime(c.recorded_at)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                ) : null}
              </div>
            )}
          </Card>
        </div>
      ) : null}
    </div>
  );
}
