"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { AlertCircle, CheckCircle2, RefreshCw, Save } from "lucide-react";
import { CommsWorkspace } from "@/components/comms-ui/CommsWorkspace";
import type {
  CommsAudienceSummary,
  CommsChannel,
  CommsComplianceSummary,
  CommsDispatchRecord,
  CommsDispatchResult,
  CommsTemplateItem,
} from "@/components/comms-ui/types";

interface ChannelConfig {
  id: string;
  channel: "sms_dlt" | "whatsapp";
  provider_key: string;
  dlt_entity_id: string | null;
  default_sender_id: string | null;
  whatsapp_phone_number_id: string | null;
  key_last4: string;
  webhook_secret_last4: string;
  is_enabled: boolean;
  quiet_hours_start: string;
  quiet_hours_end: string;
  updated_at: string;
}

interface TemplateDraft {
  channel: "sms_dlt" | "whatsapp";
  template_key: string;
  name: string;
  category: string;
  dlt_template_id: string;
  sender_id: string;
  whatsapp_template_name: string;
  language_code: "en" | "hi";
  body_template: string;
  variable_keys: string;
}
type ChannelSecretDrafts = Record<"sms_dlt" | "whatsapp", { api_key: string; webhook_secret: string }>;

const EMPTY_DRAFT: TemplateDraft = {
  channel: "sms_dlt", template_key: "", name: "", category: "utility",
  dlt_template_id: "", sender_id: "", whatsapp_template_name: "",
  language_code: "en", body_template: "", variable_keys: "",
};

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, {
    ...init,
    headers: { "Content-Type": "application/json", ...init?.headers },
    cache: "no-store",
  });
  const body = await response.json() as { error?: string; message?: string } & T;
  if (!response.ok) throw new Error(body.message ?? body.error ?? "Request failed.");
  return body;
}

export function CommsPortalClient({ schoolName, canManage, canConfigure }: { schoolName: string; canManage: boolean; canConfigure: boolean }) {
  const [configs, setConfigs] = useState<ChannelConfig[]>([]);
  const [templates, setTemplates] = useState<CommsTemplateItem[]>([]);
  const [audiences, setAudiences] = useState<CommsAudienceSummary[]>([]);
  const [history, setHistory] = useState<CommsDispatchRecord[]>([]);
  const [draft, setDraft] = useState<TemplateDraft>(EMPTY_DRAFT);
  const [secretDrafts, setSecretDrafts] = useState<ChannelSecretDrafts>({
    sms_dlt: { api_key: "", webhook_secret: "" }, whatsapp: { api_key: "", webhook_secret: "" },
  });
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(async (manual = false) => {
    if (manual) setRefreshing(true);
    else setLoading(true);
    setError(null);
    try {
      const [configResult, templateResult, broadcastResult] = await Promise.all([
        canConfigure ? request<{ configs: ChannelConfig[] }>("/api/v1/comms/config") : Promise.resolve({ configs: [] }),
        request<{ templates: CommsTemplateItem[] }>("/api/v1/comms/templates"),
        request<{ audiences: CommsAudienceSummary[]; broadcasts: CommsDispatchRecord[] }>("/api/v1/comms/broadcasts"),
      ]);
      setConfigs(configResult.configs);
      setTemplates(templateResult.templates);
      setAudiences(broadcastResult.audiences);
      setHistory(broadcastResult.broadcasts);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Communications data could not be loaded.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [canConfigure]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const compliance: CommsComplianceSummary = {
    dltEntityRegistration: {
      state: configs.some((c) => c.channel === "sms_dlt" && c.is_enabled && c.dlt_entity_id) ? "ready" : "not_configured",
      entityIdMasked: configs.find((c) => c.channel === "sms_dlt")?.dlt_entity_id,
    },
    senderHeaderRegistration: {
      state: configs.some((c) => c.channel === "sms_dlt" && c.is_enabled && c.default_sender_id) ? "ready" : "not_configured",
      configuredHeader: configs.find((c) => c.channel === "sms_dlt")?.default_sender_id,
    },
    dltTemplateApproval: {
      state: templates.some((t) => t.channel === "sms" && t.approvalStatus === "approved") ? "ready" : "not_configured",
      approvedCount: templates.filter((t) => t.channel === "sms" && t.approvalStatus === "approved").length,
    },
    whatsappAccountConnection: {
      state: configs.some((c) => c.channel === "whatsapp" && c.is_enabled) ? "ready" : "not_configured",
      detail: configs.find((c) => c.channel === "whatsapp")?.whatsapp_phone_number_id ?? undefined,
    },
    whatsappTemplateApproval: {
      state: templates.some((t) => t.channel === "whatsapp" && t.approvalStatus === "approved") ? "ready" : "not_configured",
      approvedCount: templates.filter((t) => t.channel === "whatsapp" && t.approvalStatus === "approved").length,
    },
    consentPolicy: { state: "ready", summaryText: "Normal broadcasts include only guardians with channel consent." },
    quietHoursPolicy: { state: "ready", quietWindowLabel: "21:00–09:00 Asia/Kolkata" },
    providerConnectivity: { state: "needs_review", detail: "No credentials or provider status are displayed in this workspace." },
  };

  async function saveConfig(channel: "sms_dlt" | "whatsapp", form: FormData) {
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const secrets = secretDrafts[channel];
      const dltEntityId = String(form.get("dlt_entity_id") ?? "").trim();
      const senderId = String(form.get("default_sender_id") ?? "").trim();
      const phoneNumberId = String(form.get("whatsapp_phone_number_id") ?? "").trim();
      const value: Record<string, unknown> = {
        channel,
        provider_key: String(form.get("provider_key")),
        is_enabled: form.get("is_enabled") === "on",
        quiet_hours_start: String(form.get("quiet_hours_start")),
        quiet_hours_end: String(form.get("quiet_hours_end")),
        ...(channel === "sms_dlt" ? {
          ...(dltEntityId ? { dlt_entity_id: dltEntityId } : {}),
          ...(senderId ? { default_sender_id: senderId } : {}),
        } : phoneNumberId ? { whatsapp_phone_number_id: phoneNumberId } : {}),
        ...(secrets.api_key ? { api_key: secrets.api_key } : {}),
        ...(secrets.webhook_secret ? { webhook_secret: secrets.webhook_secret } : {}),
      };
      const result = await request<{ configs: ChannelConfig[] }>("/api/v1/comms/config", { method: "PUT", body: JSON.stringify(value) });
      setConfigs(result.configs);
      setSecretDrafts((old) => ({ ...old, [channel]: { api_key: "", webhook_secret: "" } }));
      setNotice(`${channel === "sms_dlt" ? "TRAI DLT SMS" : "WhatsApp"} configuration saved. Secrets are write-only.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Configuration could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  async function saveTemplate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const body = {
        ...draft,
        category: draft.category,
        dlt_template_id: draft.channel === "sms_dlt" ? draft.dlt_template_id : undefined,
        sender_id: draft.channel === "sms_dlt" ? draft.sender_id : undefined,
        whatsapp_template_name: draft.channel === "whatsapp" ? draft.whatsapp_template_name : undefined,
        variable_keys: draft.variable_keys.split(",").map((k) => k.trim()).filter(Boolean),
        approval_status: "draft",
      };
      const result = await request<{ templates: CommsTemplateItem[] }>("/api/v1/comms/templates", { method: "POST", body: JSON.stringify(body) });
      setTemplates(result.templates);
      setDraft(EMPTY_DRAFT);
      setNotice("Template saved as draft. Confirm provider approval before marking it approved.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Template could not be saved.");
    } finally {
      setSaving(false);
    }
  }

  async function setApproval(template: CommsTemplateItem, approval_status: string) {
    try {
      const body = {
        channel: template.channel === "sms" ? "sms_dlt" : "whatsapp",
        template_key: template.templateKey ?? "",
        name: template.name,
        category: template.category,
        dlt_template_id: template.dltTemplateId,
        sender_id: template.dltSenderId,
        whatsapp_template_name: template.whatsappTemplateName,
        language_code: template.language,
        body_template: template.body,
        variable_keys: template.variables?.map((v) => v.key) ?? [],
        approval_status,
      };
      const result = await request<{ templates: CommsTemplateItem[] }>(`/api/v1/comms/templates/${template.id}`, { method: "PATCH", body: JSON.stringify(body) });
      setTemplates(result.templates);
      setNotice(`Approval status updated for ${template.name}.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Template status could not be updated.");
    }
  }

  async function dispatch(payload: { channel: CommsChannel; templateId: string; audienceId: string; variables: Record<string, string> }): Promise<CommsDispatchResult> {
    const channel = payload.channel === "sms" ? "sms_dlt" : "whatsapp";
    const template = templates.find((item) => item.id === payload.templateId);
    const created = await request<{ id: string }>("/api/v1/comms/broadcasts", {
      method: "POST",
      body: JSON.stringify({
        channel,
        template_id: payload.templateId,
        title: template?.name ?? "School communication",
        audience_id: payload.audienceId,
        template_params_json: payload.variables,
        priority: "normal",
      }),
    });
    const preview = await request<{ quiet_hours_active: boolean; excluded_opt_out_count: number }>(`/api/v1/comms/broadcasts/${created.id}/preview`, { method: "POST" });
    if (preview.quiet_hours_active) {
      return { outcome: "blocked", dispatchId: created.id, message: "Normal broadcasts are blocked during 21:00–09:00 IST quiet hours." };
    }
    const result = await request<{ status: string; dry_run?: boolean; message?: string }>(`/api/v1/comms/broadcasts/${created.id}/send`, { method: "POST" });
    await load(true);
    if (result.status === "blocked_quiet_hours") return { outcome: "blocked", dispatchId: created.id, message: "Blocked during IST quiet hours." };
    if (result.status === "scheduled") return { outcome: "scheduled", dispatchId: created.id, message: "Broadcast scheduled." };
    return {
      outcome: "queued",
      dispatchId: created.id,
      message: result.dry_run
        ? "Dry run only; no provider was contacted."
        : `Queued for provider dispatch. ${preview.excluded_opt_out_count} opted-out guardians excluded.`,
    };
  }

  const configsByChannel = {
    sms_dlt: configs.find((c) => c.channel === "sms_dlt"),
    whatsapp: configs.find((c) => c.channel === "whatsapp"),
  };

  return (
    <div className="space-y-8">
      {error ? <div role="alert" className="flex items-center gap-2 rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-800"><AlertCircle className="h-4 w-4" />{error}</div> : null}
      {notice ? <div role="status" className="flex items-center gap-2 rounded-xl border border-emerald-300 bg-emerald-50 p-3 text-sm text-emerald-800"><CheckCircle2 className="h-4 w-4" />{notice}</div> : null}

      {canConfigure ? <section className="grid gap-5 xl:grid-cols-2" aria-label="Channel configuration">
        {(["sms_dlt", "whatsapp"] as const).map((channel) => {
          const current = configsByChannel[channel];
          return (
            <form key={channel} action={(data) => { void saveConfig(channel, data); }} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">{channel === "sms_dlt" ? "TRAI DLT SMS Setup" : "WhatsApp Cloud Setup"}</h2>
                <p className="text-sm text-slate-600">Provider secrets are write-only and encrypted before storage.</p>
              </div>
              <label className="block text-sm">Provider
                <select name="provider_key" defaultValue={current?.provider_key ?? (channel === "sms_dlt" ? "msg91" : "meta_cloud")} className="mt-1 block w-full rounded-lg border border-slate-300 p-2">
                  {channel === "sms_dlt" ? <><option value="msg91">MSG91</option><option value="textlocal">Textlocal</option><option value="gupshup">Gupshup</option><option value="mock">Mock / dry run</option></> : <><option value="meta_cloud">Meta Cloud API</option><option value="mock">Mock / dry run</option></>}
                </select>
              </label>
              {channel === "sms_dlt" ? <>
                <label className="block text-sm">TRAI DLT Entity ID<input name="dlt_entity_id" defaultValue={current?.dlt_entity_id ?? ""} inputMode="numeric" pattern="[0-9]{10,25}" className="mt-1 block w-full rounded-lg border border-slate-300 p-2" /></label>
                <label className="block text-sm">Approved 6-character Sender ID<input name="default_sender_id" defaultValue={current?.default_sender_id ?? ""} maxLength={6} className="mt-1 block w-full rounded-lg border border-slate-300 p-2 uppercase" /></label>
              </> : <label className="block text-sm">WhatsApp Phone Number ID<input name="whatsapp_phone_number_id" defaultValue={current?.whatsapp_phone_number_id ?? ""} inputMode="numeric" className="mt-1 block w-full rounded-lg border border-slate-300 p-2" /></label>}
              <label className="block text-sm">API key / access token<input type="password" autoComplete="new-password" value={secretDrafts[channel].api_key} onChange={(e) => setSecretDrafts((v) => ({ ...v, [channel]: { ...v[channel], api_key: e.target.value } }))} placeholder={current?.key_last4 ? `Stored key ends in ${current.key_last4}; leave blank to keep` : "Enter provider key"} className="mt-1 block w-full rounded-lg border border-slate-300 p-2" /></label>
              <label className="block text-sm">Webhook signing secret<input type="password" autoComplete="new-password" value={secretDrafts[channel].webhook_secret} onChange={(e) => setSecretDrafts((v) => ({ ...v, [channel]: { ...v[channel], webhook_secret: e.target.value } }))} placeholder={current?.webhook_secret_last4 ? `Stored secret ends in ${current.webhook_secret_last4}; leave blank to keep` : "Enter webhook secret"} className="mt-1 block w-full rounded-lg border border-slate-300 p-2" /></label>
              <div className="grid grid-cols-2 gap-3">
                <label className="block text-sm">Quiet hours start (IST)<input name="quiet_hours_start" type="time" defaultValue={current?.quiet_hours_start ?? "21:00"} className="mt-1 block w-full rounded-lg border border-slate-300 p-2" /></label>
                <label className="block text-sm">Quiet hours end (IST)<input name="quiet_hours_end" type="time" defaultValue={current?.quiet_hours_end ?? "09:00"} className="mt-1 block w-full rounded-lg border border-slate-300 p-2" /></label>
              </div>
              <label className="flex items-center gap-2 text-sm"><input name="is_enabled" type="checkbox" defaultChecked={current?.is_enabled ?? false} />Enable channel (requires DLT registration or WhatsApp ID)</label>
              <button type="submit" disabled={!canManage || saving} className="inline-flex items-center gap-2 rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"><Save className="h-4 w-4" />Save channel settings</button>
            </form>
          );
        })}
      </section> : null}

      <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5">
        <div><h2 className="text-lg font-semibold text-slate-900">Communication templates</h2><p className="text-sm text-slate-600">Save drafts first; only provider-approved templates can be dispatched.</p></div>
        <form onSubmit={saveTemplate} className="grid gap-3 md:grid-cols-2">
          <label className="text-sm">Channel<select value={draft.channel} onChange={(e) => setDraft((d) => ({ ...d, channel: e.target.value as TemplateDraft["channel"] }))} className="mt-1 block w-full rounded-lg border border-slate-300 p-2"><option value="sms_dlt">TRAI DLT SMS</option><option value="whatsapp">WhatsApp</option></select></label>
          <label className="text-sm">Template key<input required value={draft.template_key} onChange={(e) => setDraft((d) => ({ ...d, template_key: e.target.value }))} className="mt-1 block w-full rounded-lg border border-slate-300 p-2" /></label>
          <label className="text-sm">Name<input required value={draft.name} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} className="mt-1 block w-full rounded-lg border border-slate-300 p-2" /></label>
          <label className="text-sm">Category<select value={draft.category} onChange={(e) => setDraft((d) => ({ ...d, category: e.target.value }))} className="mt-1 block w-full rounded-lg border border-slate-300 p-2"><option value="utility">Utility</option><option value="transactional">Transactional</option><option value="service_implicit">Service implicit</option><option value="service_explicit">Service explicit</option><option value="promotional">Promotional</option></select></label>
          {draft.channel === "sms_dlt" ? <>
            <label className="text-sm">DLT Template ID<input required value={draft.dlt_template_id} onChange={(e) => setDraft((d) => ({ ...d, dlt_template_id: e.target.value }))} className="mt-1 block w-full rounded-lg border border-slate-300 p-2" /></label>
            <label className="text-sm">Approved Sender Header<input required maxLength={6} value={draft.sender_id} onChange={(e) => setDraft((d) => ({ ...d, sender_id: e.target.value.toUpperCase() }))} className="mt-1 block w-full rounded-lg border border-slate-300 p-2 uppercase" /></label>
          </> : <label className="text-sm">WhatsApp Template Name<input required value={draft.whatsapp_template_name} onChange={(e) => setDraft((d) => ({ ...d, whatsapp_template_name: e.target.value }))} className="mt-1 block w-full rounded-lg border border-slate-300 p-2" /></label>}
          <label className="text-sm">Language<select value={draft.language_code} onChange={(e) => setDraft((d) => ({ ...d, language_code: e.target.value as "en" | "hi" }))} className="mt-1 block w-full rounded-lg border border-slate-300 p-2"><option value="en">English</option><option value="hi">Hindi</option></select></label>
          <label className="text-sm md:col-span-2">Template body<textarea required rows={3} value={draft.body_template} onChange={(e) => setDraft((d) => ({ ...d, body_template: e.target.value }))} className="mt-1 block w-full rounded-lg border border-slate-300 p-2" /></label>
          <label className="text-sm md:col-span-2">Variable keys (comma-separated)<input value={draft.variable_keys} onChange={(e) => setDraft((d) => ({ ...d, variable_keys: e.target.value }))} placeholder="student_name, event_date" className="mt-1 block w-full rounded-lg border border-slate-300 p-2" /></label>
          <button type="submit" disabled={!canManage || saving} className="w-fit rounded-lg bg-teal-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Save draft template</button>
        </form>
        <ul className="divide-y divide-slate-100">
          {templates.map((template) => <li key={template.id} className="flex flex-wrap items-center justify-between gap-3 py-3 text-sm">
            <span><strong>{template.name}</strong> · {template.channel} · {template.approvalStatus}</span>
            {canManage && template.approvalStatus !== "approved" ? <button type="button" onClick={() => void setApproval(template, "approved")} className="rounded border border-slate-300 px-3 py-1">Mark externally approved</button> : null}
          </li>)}
        </ul>
      </section>

      <div className="flex items-center justify-between"><h2 className="text-xl font-semibold text-slate-900">{schoolName} · Broadcast studio</h2><button type="button" onClick={() => void load(true)} disabled={refreshing} className="inline-flex items-center gap-2 rounded-lg border border-slate-300 px-3 py-2 text-sm"><RefreshCw className="h-4 w-4" />Refresh</button></div>
      <CommsWorkspace schoolName={schoolName} compliance={compliance} templates={templates} audiences={audiences} dispatchHistory={history} loading={loading} refreshing={refreshing} errorMessage={error} canDispatch={canManage} onRefresh={() => void load(true)} onRetry={() => void load(true)} onDispatchMessage={dispatch} />
    </div>
  );
}

