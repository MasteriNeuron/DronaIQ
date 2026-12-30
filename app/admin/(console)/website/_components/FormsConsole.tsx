"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Check,
  CheckCircle2,
  ClipboardList,
  Clock,
  Copy,
  FileText,
  Lock,
  Megaphone,
  Plus,
  RefreshCw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
} from "lucide-react";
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
import {
  SegmentedTabs,
  StatusPill,
  StudioAlert,
  StudioCard,
  StudioEmpty,
  StudioField,
  StudioSkeleton,
  StudioStat,
  StudioTable,
  StudioTd,
  m1BtnDanger,
  m1BtnGhost,
  m1BtnGold,
  m1BtnPrimary,
  m1Input,
} from "./StudioUI";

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
  const [copiedId, setCopiedId] = useState<string | null>(null);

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
        siteFetch<AttributionReport>(
          `/api/v1/site/enquiries/report?from=${encodeURIComponent(f)}&to=${encodeURIComponent(t)}`,
        ),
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
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadForms();
    });
    return () => {
      active = false;
    };
  }, [loadForms]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (!active) return;
      if (tab === "campaigns") void loadCampaignsAndReport(reportFrom, reportTo);
      if (tab === "health") void loadHealth();
    });
    return () => {
      active = false;
    };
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
    const nextKind: ConsentKind | undefined = (["data_processing", "communication", "marketing"] as const).find(
      (k) => !used.has(k),
    );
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

  async function copyLink(id: string, value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedId(id);
      setTimeout(() => setCopiedId((curr) => (curr === id ? null : curr)), 1800);
    } catch {
      // Clipboard unavailable in restricted browser context
    }
  }

  async function onSaveFormDraft(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFlash(null);
    if (!/^[a-z][a-z0-9_]{2,40}$/.test(formKey.trim())) {
      setError("Form key must be 3–41 lowercase letters, digits or underscores starting with a letter.");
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
      setError("Every form requires a mandatory data_processing consent statement (20–1000 characters).");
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
      const res = await siteFetch<{ version: number }>(`/api/v1/site/forms/versions/${form.draft.id}/publish`, {
        method: "POST",
      });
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
      setError("Campaign key must be 2–60 letters, numbers, dashes or underscores.");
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
    <div className="space-y-6">
      <SegmentedTabs<TabId>
        ariaLabel="Forms and enquiries sections"
        value={tab}
        onChange={(next) => {
          setTab(next);
          setError(null);
          setFlash(null);
        }}
        items={[
          { id: "forms", label: "Versioned forms", icon: <ClipboardList className="h-4 w-4" />, count: forms.length },
          { id: "campaigns", label: "Campaigns & attribution", icon: <Megaphone className="h-4 w-4" /> },
          { id: "health", label: "CRM hand-off & lookup", icon: <Activity className="h-4 w-4" /> },
        ]}
      />

      {flash ? (
        <StudioAlert tone="success" onDismiss={() => setFlash(null)}>
          {flash}
        </StudioAlert>
      ) : null}
      {error ? (
        <StudioAlert tone="error" onDismiss={() => setError(null)}>
          {error}
        </StudioAlert>
      ) : null}

      {/* TAB 1: VERSIONED FORMS */}
      {tab === "forms" ? (
        <div className="space-y-6">
          <StudioCard
            title="Website forms"
            subtitle="Published form schemas are immutable so every submitted enquiry retains its exact consent version."
            icon={<ClipboardList className="h-4 w-4" />}
            action={
              <>
                <button type="button" onClick={() => void loadForms()} className={m1BtnGhost} disabled={formsLoading}>
                  <RefreshCw className={`h-4 w-4 ${formsLoading ? "animate-spin" : ""}`} />
                  Refresh
                </button>
                <button type="button" onClick={openNewForm} className={m1BtnPrimary}>
                  <Plus className="h-4 w-4" />
                  New form draft
                </button>
              </>
            }
          >
            <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative sm:max-w-xs sm:flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={formSearch}
                  onChange={(e) => setFormSearch(e.target.value)}
                  placeholder="Search by form name or key…"
                  className={`${m1Input} pl-10`}
                  aria-label="Search forms"
                />
              </div>
              <select
                value={formStatusFilter}
                onChange={(e) => setFormStatusFilter(e.target.value as "all" | "active" | "retired")}
                className={`${m1Input} sm:w-44`}
                aria-label="Filter by form status"
              >
                <option value="all">All statuses</option>
                <option value="active">Active</option>
                <option value="retired">Retired</option>
              </select>
            </div>

            {formsLoading ? (
              <StudioSkeleton rows={3} />
            ) : filteredForms.length === 0 ? (
              <StudioEmpty
                icon={<FileText className="h-5 w-5" />}
                title="No custom forms match this filter"
                description="Schools without a custom form automatically use the built-in Admission Enquiry form."
                action={
                  <button type="button" onClick={openNewForm} className={m1BtnPrimary}>
                    <Plus className="h-4 w-4" />
                    Create form draft
                  </button>
                }
              />
            ) : (
              <StudioTable head={["Form", "Purpose", "Published", "Draft", "Actions"]}>
                {filteredForms.map((f) => {
                  const busy = busyFormId === f.id;
                  return (
                    <tr key={f.id} className="transition-colors hover:bg-slate-50/75">
                      <StudioTd>
                        <div className="font-semibold text-adm-navy">{f.name}</div>
                        <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                          <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-700">
                            {f.form_key}
                          </code>
                          <StatusPill tone={f.status === "active" ? "ok" : "neutral"}>{f.status}</StatusPill>
                        </div>
                      </StudioTd>
                      <StudioTd className="text-xs capitalize text-slate-600">
                        {f.purpose.replace("_", " ")}
                      </StudioTd>
                      <StudioTd>
                        {f.published ? (
                          <StatusPill tone="ok">
                            v{f.published.version} · {f.published.schema.fields.length} fields
                          </StatusPill>
                        ) : (
                          <StatusPill tone="neutral" dot={false}>
                            Not published
                          </StatusPill>
                        )}
                      </StudioTd>
                      <StudioTd>
                        {f.draft ? (
                          <StatusPill tone="warn">Draft v{f.draft.version}</StatusPill>
                        ) : (
                          <span className="text-xs text-slate-400">None</span>
                        )}
                      </StudioTd>
                      <StudioTd>
                        <div className="flex flex-wrap gap-1.5">
                          {f.status === "active" ? (
                            <button type="button" onClick={() => editExistingForm(f)} className={m1BtnGhost}>
                              Edit draft
                            </button>
                          ) : null}
                          {principal && f.status === "active" && f.draft ? (
                            <button
                              type="button"
                              onClick={() => void onPublishDraft(f)}
                              disabled={busy}
                              className={m1BtnGold}
                            >
                              <Send className="h-3.5 w-3.5" />
                              {busy ? "Publishing…" : `Publish v${f.draft.version}`}
                            </button>
                          ) : null}
                          {principal && f.status === "active" ? (
                            <button
                              type="button"
                              onClick={() => void onRetireForm(f)}
                              disabled={busy}
                              className={m1BtnDanger}
                            >
                              Retire
                            </button>
                          ) : null}
                        </div>
                      </StudioTd>
                    </tr>
                  );
                })}
              </StudioTable>
            )}
          </StudioCard>

          {editingOpen ? (
            <StudioCard
              title="Form draft builder"
              subtitle="Configure enquiry fields and legally binding DPDP consent statements."
              icon={<FileText className="h-4 w-4" />}
            >
              <form onSubmit={onSaveFormDraft} className="space-y-6">
                <div className="grid gap-4 sm:grid-cols-3">
                  <StudioField label="Form key" hint="Lowercase, e.g. admission_enquiry">
                    <input
                      type="text"
                      value={formKey}
                      onChange={(e) => setFormKey(e.target.value)}
                      className={m1Input}
                      required
                    />
                  </StudioField>
                  <StudioField label="Display name">
                    <input
                      type="text"
                      value={formName}
                      onChange={(e) => setFormName(e.target.value)}
                      className={m1Input}
                      maxLength={80}
                      required
                    />
                  </StudioField>
                  <StudioField label="Purpose" hint="Purpose cannot change after creation.">
                    <select
                      value={formPurpose}
                      onChange={(e) => setFormPurpose(e.target.value as FormPurpose)}
                      className={m1Input}
                    >
                      <option value="admission_enquiry">Admission enquiry</option>
                      <option value="application">Application</option>
                    </select>
                  </StudioField>
                </div>

                <div>
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-adm-navy">Form fields ({fields.length}/30)</h3>
                      <p className="text-xs text-slate-500">Define the input schema presented to prospective parents.</p>
                    </div>
                    <button type="button" onClick={addField} disabled={fields.length >= 30} className={m1BtnGhost}>
                      <Plus className="h-4 w-4" />
                      Add field
                    </button>
                  </div>
                  <div className="space-y-3">
                    {fields.map((f, idx) => (
                      <div
                        key={idx}
                        className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-3.5 transition-colors hover:border-slate-300/80"
                      >
                        <div className="grid gap-3 sm:grid-cols-12 sm:items-end">
                          <div className="sm:col-span-3">
                            <StudioField label={`Field #${idx + 1} key`}>
                              <input
                                type="text"
                                value={f.key}
                                onChange={(e) => updateField(idx, { key: e.target.value })}
                                className={m1Input}
                                required
                              />
                            </StudioField>
                          </div>
                          <div className="sm:col-span-4">
                            <StudioField label="Label">
                              <input
                                type="text"
                                value={f.label}
                                onChange={(e) => updateField(idx, { label: e.target.value })}
                                className={m1Input}
                                required
                              />
                            </StudioField>
                          </div>
                          <div className="sm:col-span-2">
                            <StudioField label="Type">
                              <select
                                value={f.type}
                                onChange={(e) =>
                                  updateField(idx, {
                                    type: e.target.value as FormFieldType,
                                    options: e.target.value === "select" ? (f.options ?? ["Option 1", "Option 2"]) : undefined,
                                  })
                                }
                                className={m1Input}
                              >
                                {FIELD_TYPES.map((t) => (
                                  <option key={t} value={t}>
                                    {t}
                                  </option>
                                ))}
                              </select>
                            </StudioField>
                          </div>
                          <div className="flex items-center justify-between gap-2 pb-1 sm:col-span-3">
                            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
                              <input
                                type="checkbox"
                                checked={Boolean(f.required)}
                                onChange={(e) => updateField(idx, { required: e.target.checked })}
                                className="h-4 w-4 rounded border-slate-300 accent-adm-navy"
                              />
                              Required
                            </label>
                            <button
                              type="button"
                              onClick={() => removeField(idx)}
                              className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-rose-700 transition-colors hover:bg-rose-50"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                              Remove
                            </button>
                          </div>
                        </div>
                        {f.type === "select" ? (
                          <div className="mt-3">
                            <StudioField label="Choices (comma separated, at least 2)">
                              <input
                                type="text"
                                value={(f.options ?? []).join(", ")}
                                onChange={(e) =>
                                  updateField(idx, { options: e.target.value.split(",").map((s) => s.trim()) })
                                }
                                className={m1Input}
                              />
                            </StudioField>
                          </div>
                        ) : null}
                      </div>
                    ))}
                  </div>
                </div>

                <div>
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <div>
                      <h3 className="text-sm font-semibold text-adm-navy">Consent statements ({consents.length}/3)</h3>
                      <p className="text-xs text-slate-500">
                        A mandatory <code className="rounded bg-slate-100 px-1 py-0.5 text-[11px]">data_processing</code> notice is required for DPDP compliance.
                      </p>
                    </div>
                    <button type="button" onClick={addConsent} disabled={consents.length >= 3} className={m1BtnGhost}>
                      <Plus className="h-4 w-4" />
                      Add consent
                    </button>
                  </div>
                  <div className="space-y-3">
                    {consents.map((c, idx) => (
                      <div key={c.kind} className="rounded-xl border border-slate-200/80 bg-slate-50/60 p-3.5">
                        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                          <StatusPill tone={c.kind === "data_processing" ? "navy" : "neutral"}>{c.kind}</StatusPill>
                          <div className="flex items-center gap-3">
                            <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
                              <input
                                type="checkbox"
                                checked={c.required}
                                disabled={c.kind === "data_processing"}
                                onChange={(e) =>
                                  setConsents((prev) =>
                                    prev.map((x, i) => (i === idx ? { ...x, required: e.target.checked } : x)),
                                  )
                                }
                                className="h-4 w-4 rounded border-slate-300 accent-adm-navy"
                              />
                              Mandatory
                            </label>
                            {c.kind !== "data_processing" ? (
                              <button
                                type="button"
                                onClick={() => setConsents((prev) => prev.filter((_, i) => i !== idx))}
                                className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-rose-700 hover:bg-rose-50"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                                Remove
                              </button>
                            ) : null}
                          </div>
                        </div>
                        <textarea
                          rows={2}
                          value={c.text}
                          onChange={(e) =>
                            setConsents((prev) =>
                              prev.map((x, i) => (i === idx ? { ...x, text: e.target.value } : x)),
                            )
                          }
                          minLength={20}
                          maxLength={1000}
                          className={m1Input}
                          required
                        />
                      </div>
                    ))}
                  </div>
                </div>

                <div className="flex justify-end gap-2.5 border-t border-slate-100 pt-4">
                  <button type="button" onClick={() => setEditingOpen(false)} className={m1BtnGhost}>
                    Cancel
                  </button>
                  <button type="submit" disabled={savingForm} className={m1BtnPrimary}>
                    {savingForm ? "Saving draft…" : "Save draft"}
                  </button>
                </div>
              </form>
            </StudioCard>
          ) : null}
        </div>
      ) : null}

      {/* TAB 2: CAMPAIGNS & ATTRIBUTION */}
      {tab === "campaigns" ? (
        <div className="space-y-6">
          <StudioCard
            title="Create or update UTM campaign"
            subtitle="Register campaign keys so incoming admissions enquiries are attributed cleanly without PII."
            icon={<Megaphone className="h-4 w-4" />}
          >
            <form onSubmit={onSaveCampaign} className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-6 lg:items-end">
              <StudioField label="Campaign key">
                <input
                  type="text"
                  value={campKey}
                  onChange={(e) => setCampKey(e.target.value)}
                  placeholder="admissions-2027"
                  className={m1Input}
                  required
                />
              </StudioField>
              <StudioField label="Name">
                <input
                  type="text"
                  value={campName}
                  onChange={(e) => setCampName(e.target.value)}
                  placeholder="2027 Admissions Drive"
                  className={m1Input}
                  required
                />
              </StudioField>
              <StudioField label="Channel">
                <select
                  value={campChannel}
                  onChange={(e) => setCampChannel(e.target.value as CampaignChannel)}
                  className={m1Input}
                >
                  {CHANNELS.map((ch) => (
                    <option key={ch} value={ch}>
                      {ch}
                    </option>
                  ))}
                </select>
              </StudioField>
              <StudioField label="Starts on">
                <input type="date" value={campStart} onChange={(e) => setCampStart(e.target.value)} className={m1Input} />
              </StudioField>
              <StudioField label="Ends on">
                <input type="date" value={campEnd} onChange={(e) => setCampEnd(e.target.value)} className={m1Input} />
              </StudioField>
              <div className="flex items-center justify-between gap-3 pb-0.5">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={campActive}
                    onChange={(e) => setCampActive(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 accent-adm-navy"
                  />
                  Active
                </label>
                <button type="submit" disabled={savingCamp} className={m1BtnPrimary}>
                  {savingCamp ? "Saving…" : "Save"}
                </button>
              </div>
            </form>
          </StudioCard>

          <StudioCard
            title="Registered campaigns"
            subtitle="Copy ready-to-share UTM tracking links for print, search, and social admissions drives."
            icon={<Megaphone className="h-4 w-4" />}
          >
            <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div className="relative sm:max-w-xs sm:flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={campSearch}
                  onChange={(e) => setCampSearch(e.target.value)}
                  placeholder="Search campaigns…"
                  className={`${m1Input} pl-10`}
                />
              </div>
              <select
                value={campChannelFilter}
                onChange={(e) => setCampChannelFilter(e.target.value)}
                className={`${m1Input} sm:w-44`}
              >
                <option value="all">All channels</option>
                {CHANNELS.map((ch) => (
                  <option key={ch} value={ch}>
                    {ch}
                  </option>
                ))}
              </select>
            </div>
            {campaignsLoading ? (
              <StudioSkeleton rows={3} />
            ) : filteredCampaigns.length === 0 ? (
              <StudioEmpty
                icon={<Megaphone className="h-5 w-5" />}
                title="No campaigns registered yet"
                description="Create a UTM campaign above to generate trackable admission links."
              />
            ) : (
              <StudioTable head={["Campaign", "Channel", "Window", "Status", "Tracking link"]}>
                {filteredCampaigns.map((c) => {
                  const link = `/s/${encodeURIComponent(tenantSlug)}?utm_source=${encodeURIComponent(c.channel)}&utm_campaign=${encodeURIComponent(c.key)}`;
                  const copied = copiedId === c.id;
                  return (
                    <tr key={c.id} className="transition-colors hover:bg-slate-50/75">
                      <StudioTd>
                        <div className="font-semibold text-adm-navy">{c.name}</div>
                        <code className="mt-0.5 inline-block rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-600">
                          {c.key}
                        </code>
                      </StudioTd>
                      <StudioTd className="text-xs capitalize text-slate-600">{c.channel}</StudioTd>
                      <StudioTd className="text-xs text-slate-500">
                        {c.starts_on || c.ends_on ? `${formatDate(c.starts_on)} – ${formatDate(c.ends_on)}` : "Always on"}
                      </StudioTd>
                      <StudioTd>
                        <StatusPill tone={c.active ? "ok" : "neutral"}>{c.active ? "Active" : "Paused"}</StatusPill>
                      </StudioTd>
                      <StudioTd>
                        <div className="flex items-center gap-2">
                          <code className="max-w-xs truncate rounded bg-slate-100 px-2 py-1 font-mono text-[11px] text-slate-700">
                            {link}
                          </code>
                          <button
                            type="button"
                            onClick={() => void copyLink(c.id, link)}
                            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 transition-colors hover:bg-slate-50 hover:text-adm-navy"
                            title="Copy tracking link"
                            aria-label={`Copy tracking link for ${c.name}`}
                          >
                            {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                          </button>
                        </div>
                      </StudioTd>
                    </tr>
                  );
                })}
              </StudioTable>
            )}
          </StudioCard>

          <StudioCard
            title="Enquiry attribution report"
            subtitle="Aggregated source and medium totals without exposing parent or student PII."
            icon={<BarChart3 className="h-4 w-4" />}
          >
            <div className="mb-5 flex flex-wrap items-end gap-3">
              <StudioField label="From">
                <input
                  type="date"
                  value={reportFrom}
                  onChange={(e) => setReportFrom(e.target.value)}
                  className={`${m1Input} w-44`}
                />
              </StudioField>
              <StudioField label="To">
                <input
                  type="date"
                  value={reportTo}
                  onChange={(e) => setReportTo(e.target.value)}
                  className={`${m1Input} w-44`}
                />
              </StudioField>
              <button
                type="button"
                onClick={() => void loadCampaignsAndReport(reportFrom, reportTo)}
                className={m1BtnPrimary}
                disabled={reportLoading}
              >
                {reportLoading ? "Loading…" : "Run report"}
              </button>
            </div>
            {reportLoading ? (
              <StudioSkeleton rows={3} />
            ) : !report ? (
              <StudioEmpty icon={<BarChart3 className="h-5 w-5" />} title="No attribution data available" />
            ) : (
              <div className="space-y-5">
                <div className="grid gap-3.5 sm:grid-cols-3">
                  <StudioStat
                    label="Accepted enquiries"
                    value={report.total.toLocaleString()}
                    icon={<CheckCircle2 className="h-4 w-4" />}
                    tone="ok"
                  />
                  <StudioStat
                    label="Unregistered campaigns"
                    value={report.unregistered_campaigns}
                    icon={<AlertTriangle className="h-4 w-4" />}
                    tone={report.unregistered_campaigns > 0 ? "warn" : "default"}
                  />
                  <StudioStat
                    label="Abuse rejections"
                    value={Object.values(report.rejected).reduce((s, n) => s + n, 0)}
                    hint={
                      Object.entries(report.rejected)
                        .map(([k, v]) => `${k}: ${v}`)
                        .join(" · ") || "No rejections"
                    }
                    icon={<ShieldAlert className="h-4 w-4" />}
                  />
                </div>
                {report.by_source.length > 0 ? (
                  <StudioTable head={["Source", "Medium", "Total", "Delivered", "Queued", "Failed"]}>
                    {report.by_source.map((s) => (
                      <tr key={`${s.source}-${s.medium}`} className="transition-colors hover:bg-slate-50/75">
                        <StudioTd className="font-semibold text-adm-navy">{s.source}</StudioTd>
                        <StudioTd className="text-xs text-slate-500">{s.medium}</StudioTd>
                        <StudioTd className="font-semibold tabular-nums text-adm-navy">{s.total}</StudioTd>
                        <StudioTd className="tabular-nums text-emerald-700">{s.delivered}</StudioTd>
                        <StudioTd className="tabular-nums text-amber-700">{s.queued}</StudioTd>
                        <StudioTd className="tabular-nums text-rose-700">{s.failed}</StudioTd>
                      </tr>
                    ))}
                  </StudioTable>
                ) : (
                  <StudioEmpty
                    icon={<BarChart3 className="h-5 w-5" />}
                    title="No accepted enquiries in this date range"
                    description="Try expanding the date window or check CRM hand-off health."
                  />
                )}
              </div>
            )}
          </StudioCard>
        </div>
      ) : null}

      {/* TAB 3: CRM HAND-OFF HEALTH & AUDITED LOOKUP */}
      {tab === "health" ? (
        <div className="space-y-6">
          <StudioCard
            title="Admissions CRM hand-off health"
            subtitle="Monitor enquiry delivery into Module 2 Admissions CRM and safely requeue failed events."
            icon={<Activity className="h-4 w-4" />}
            action={
              <>
                <button type="button" onClick={() => void loadHealth()} className={m1BtnGhost} disabled={healthLoading}>
                  <RefreshCw className={`h-4 w-4 ${healthLoading ? "animate-spin" : ""}`} />
                  Refresh
                </button>
                <button type="button" onClick={() => void onRequeueFailed()} className={m1BtnGold} disabled={requeueing}>
                  <RefreshCw className={`h-4 w-4 ${requeueing ? "animate-spin" : ""}`} />
                  {requeueing ? "Requeueing…" : "Requeue failed hand-offs"}
                </button>
              </>
            }
          >
            {healthLoading ? (
              <StudioSkeleton rows={2} />
            ) : !health ? (
              <StudioEmpty icon={<Activity className="h-5 w-5" />} title="Health metrics unavailable" />
            ) : (
              <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4">
                <StudioStat
                  label="Delivered (30d)"
                  value={health.last_30_days.delivered ?? 0}
                  icon={<CheckCircle2 className="h-4 w-4" />}
                  tone="ok"
                />
                <StudioStat
                  label="Queued / waiting"
                  value={health.last_30_days.queued ?? 0}
                  hint={`Oldest: ${formatDurationSeconds(health.oldest_queued_seconds)}`}
                  icon={<Clock className="h-4 w-4" />}
                  tone={(health.last_30_days.queued ?? 0) > 0 ? "warn" : "default"}
                />
                <StudioStat
                  label="Dead-lettered events"
                  value={health.dead_lettered_events}
                  tone={health.dead_lettered_events > 0 ? "bad" : "ok"}
                  hint={`Failed (30d): ${health.last_30_days.failed ?? 0}`}
                  icon={<AlertTriangle className="h-4 w-4" />}
                />
                <StudioStat
                  label="Blocked spam (7d)"
                  value={Object.values(health.rejected_7_days).reduce((s, n) => s + n, 0)}
                  hint={
                    Object.entries(health.rejected_7_days)
                      .map(([k, v]) => `${k}: ${v}`)
                      .join(" · ") || "Clean"
                  }
                  icon={<ShieldCheck className="h-4 w-4" />}
                />
              </div>
            )}
          </StudioCard>

          <StudioCard
            title="Audited submission lookup"
            subtitle="Principal-only inspection of individual enquiry answers and immutable DPDP consent receipts."
            icon={<Lock className="h-4 w-4" />}
            action={<StatusPill tone="navy">Audit logged</StatusPill>}
          >
            {!principal ? (
              <StudioAlert tone="warn">
                Viewing individual enquiry answers and consent receipts is restricted to the Principal role and every lookup is written to the school audit log.
              </StudioAlert>
            ) : (
              <div className="space-y-4">
                <p className="text-xs leading-relaxed text-slate-500">
                  Every read of a submission ID is recorded in the school audit log. Retention-purged answers appear as purged while immutable consent receipts remain intact.
                </p>
                <form onSubmit={onLookupSubmission} className="flex flex-col gap-3 sm:flex-row sm:items-end">
                  <div className="flex-1">
                    <StudioField label="Submission UUID">
                      <input
                        type="text"
                        value={lookupId}
                        onChange={(e) => setLookupId(e.target.value)}
                        placeholder="00000000-0000-0000-0000-000000000000"
                        className={`${m1Input} font-mono`}
                        required
                      />
                    </StudioField>
                  </div>
                  <button type="submit" disabled={lookupLoading} className={m1BtnPrimary}>
                    <Search className="h-4 w-4" />
                    {lookupLoading ? "Loading…" : "Inspect submission"}
                  </button>
                </form>

                {submission ? (
                  <div className="space-y-4 rounded-2xl border border-slate-200/80 bg-slate-50/60 p-4 sm:p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-200/70 pb-3">
                      <div>
                        <div className="font-semibold text-adm-navy">
                          {submission.form_key}{" "}
                          <span className="font-mono text-xs font-normal text-slate-500">v{submission.form_version}</span>
                        </div>
                        <div className="mt-0.5 text-xs text-slate-500">
                          Received {formatDateTime(submission.created_at)} · Attempts: {submission.attempts}
                          {submission.last_error ? ` · Last error: ${submission.last_error}` : ""}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <StatusPill
                          tone={
                            submission.status === "delivered"
                              ? "ok"
                              : submission.status === "failed"
                                ? "bad"
                                : "warn"
                          }
                        >
                          {submission.status}
                        </StatusPill>
                        {submission.purged ? <StatusPill tone="neutral">Answers purged</StatusPill> : null}
                      </div>
                    </div>

                    {!submission.purged && submission.fields ? (
                      <div>
                        <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
                          Submitted fields
                        </div>
                        <dl className="grid gap-2.5 sm:grid-cols-2">
                          {Object.entries(submission.fields).map(([k, v]) => (
                            <div key={k} className="rounded-xl border border-slate-200/80 bg-white px-3.5 py-2.5">
                              <dt className="text-[11px] font-medium text-slate-500">{k}</dt>
                              <dd className="mt-0.5 text-sm font-medium text-slate-900">{String(v ?? "—")}</dd>
                            </div>
                          ))}
                        </dl>
                      </div>
                    ) : null}

                    <div>
                      <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
                        Immutable consent records
                      </div>
                      <div className="space-y-2">
                        {submission.consents.map((c) => (
                          <div
                            key={c.kind}
                            className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white px-3.5 py-2.5 text-xs"
                          >
                            <span className="font-semibold text-adm-navy">
                              {c.kind} <span className="font-normal text-slate-500">({c.text_version ?? "—"})</span>
                            </span>
                            <StatusPill tone={c.granted ? "ok" : "neutral"}>
                              {c.granted ? "Granted" : "Not granted"}
                            </StatusPill>
                            <span className="text-slate-500">{formatDateTime(c.recorded_at)}</span>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                ) : null}
              </div>
            )}
          </StudioCard>
        </div>
      ) : null}
    </div>
  );
}
