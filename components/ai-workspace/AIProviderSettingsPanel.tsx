"use client";

import { useCallback, useEffect, useState, type FormEvent } from "react";
import { AlertTriangle, CheckCircle2, KeyRound, Trash2 } from "lucide-react";
import { portalFetchJson, PortalApiError } from "@/lib/portal/api";

const BASE = "/api/v1/ai/providers";

interface ProviderRow { provider_key: string; label: string; model: string; base_url: string | null; key_last4: string; enabled: boolean; external_consent: boolean; last_test_ok: boolean | null; last_test_at: string | null }
interface Defaults { [k: string]: { label: string; model: string; baseUrl: string | null } }
interface Loaded { providers: ProviderRow[]; defaults: Defaults }

const ORDER = ["deepseek", "openai", "anthropic", "google_gemini", "openai_compatible"] as const;
const field = "rounded-xl border border-[#E4E8F1] bg-white px-3 py-2 text-xs text-[#202B45]";

export interface AIProviderSettingsPanelProps { onUnauthorized?: () => void }

/**
 * The school's own AI provider keys. A key is write-only: once saved, only its last four characters are ever shown. Turning a provider
 * on needs the principal's tick to say school text, with personal details removed, may be sent to it.
 */
export function AIProviderSettingsPanel({ onUnauthorized }: AIProviderSettingsPanelProps) {
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [providerKey, setProviderKey] = useState<string>("deepseek");
  const [model, setModel] = useState("");
  const [baseUrl, setBaseUrl] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [consent, setConsent] = useState(false);
  const [enable, setEnable] = useState(false);

  const fail = useCallback((e: unknown) => {
    if (e instanceof PortalApiError && (e.status === 401 || e.status === 403)) { onUnauthorized?.(); return; }
    setError(e instanceof Error ? e.message : "Something went wrong. Please try again.");
  }, [onUnauthorized]);

  const load = useCallback(async () => {
    try { setData(await portalFetchJson<Loaded>(BASE)); } catch (e) { fail(e); }
  }, [fail]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads once on mount
  useEffect(() => { void load(); }, [load]);

  const defaults = data?.defaults[providerKey];
  const existing = data?.providers.find((p) => p.provider_key === providerKey);

  async function run(label: string, fn: () => Promise<unknown>) {
    setBusy(true); setError(null); setNotice(null);
    try { await fn(); await load(); setNotice(label); } catch (e) { fail(e); } finally { setBusy(false); }
  }

  function onSave(e: FormEvent) {
    e.preventDefault();
    void run("Provider saved.", async () => {
      await portalFetchJson(BASE, {
        method: "PUT",
        body: {
          provider_key: providerKey,
          ...(model.trim() ? { model: model.trim() } : {}),
          ...(providerKey === "openai_compatible" || baseUrl.trim() ? { base_url: baseUrl.trim() || null } : {}),
          ...(apiKey.trim() ? { api_key: apiKey.trim() } : {}),
          external_consent: consent || existing?.external_consent || false,
          enabled: enable,
        },
      });
      setApiKey("");
    });
  }

  return (
    <section aria-labelledby="ai-provider-heading" className="rounded-3xl border border-[#E4E8F1] bg-white p-6 shadow-xs">
      <div className="border-b border-[#E4E8F1] pb-4">
        <p className="text-xs font-semibold uppercase tracking-widest text-[#4958C8]">Your own AI provider</p>
        <h2 id="ai-provider-heading" className="mt-1 flex items-center gap-2 text-lg font-bold text-[#202B45]"><KeyRound className="h-4 w-4 text-[#4958C8]" aria-hidden="true" /><span>AI Provider Settings</span></h2>
        <p className="mt-2 text-xs text-[#5D6985]">Add your school&apos;s own key to get written answers from a model you choose. Names, phone numbers and other personal details are removed before anything is sent, and student or fee-specific questions never use it. Without a key, answers come only from your school&apos;s own records.</p>
      </div>

      {notice ? <div role="status" className="mt-4 flex items-center gap-2 rounded-2xl border border-[#16A085]/45 bg-[#DDF3E9] px-4 py-3 text-xs font-semibold text-[#0F766E]"><CheckCircle2 className="h-4 w-4 shrink-0" aria-hidden="true" /><span>{notice}</span></div> : null}
      {error ? <div role="alert" className="mt-4 flex items-center gap-2 rounded-2xl border border-[#E56E70]/55 bg-[#FCE9E5] px-4 py-3 text-xs font-semibold text-[#B91C1C]"><AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" /><span>{error}</span></div> : null}

      <ul className="mt-4 space-y-2 text-xs">
        {data?.providers.length === 0 ? <li className="text-[#5D6985]">No provider added yet.</li> : null}
        {data?.providers.map((p) => (
          <li key={p.provider_key} className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#E4E8F1] bg-[#F3F5FB] px-4 py-3">
            <div>
              <p className="font-semibold text-[#202B45]">{p.label} <span className="font-normal text-[#5D6985]">· {p.model} · key ending {p.key_last4 || "----"}</span></p>
              <p className="mt-0.5 text-[#5D6985]">{p.enabled ? "On" : "Off"}{p.last_test_ok === null ? "" : p.last_test_ok ? " · last test passed" : " · last test failed"}</p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" disabled={busy || (!p.enabled && !p.external_consent)} onClick={() => void run(p.enabled ? "Provider turned off." : "Provider turned on.", () => portalFetchJson(`${BASE}/${p.provider_key}/enable`, { method: "PATCH", body: { enabled: !p.enabled } }))} className="rounded-full border border-[#E4E8F1] bg-white px-3 py-1.5 font-semibold text-[#202B45] disabled:opacity-50">{p.enabled ? "Turn off" : "Turn on"}</button>
              <button type="button" disabled={busy || !p.enabled} onClick={() => void run("Connection test finished.", async () => { const r = await portalFetchJson<{ ok: boolean }>(`${BASE}/${p.provider_key}/test`, { method: "POST" }); if (!r.ok) throw new Error("The provider did not accept the test request. Check the key and model."); })} className="rounded-full border border-[#E4E8F1] bg-white px-3 py-1.5 font-semibold text-[#202B45] disabled:opacity-50">Test connection</button>
              <button type="button" disabled={busy} aria-label={`Remove ${p.label}`} onClick={() => void run("Provider removed.", () => portalFetchJson(`${BASE}/${p.provider_key}`, { method: "DELETE" }))} className="grid h-8 w-8 place-items-center rounded-full border border-[#E4E8F1] bg-white text-[#B91C1C] disabled:opacity-50"><Trash2 className="h-3.5 w-3.5" aria-hidden="true" /></button>
            </div>
          </li>
        ))}
      </ul>

      <form onSubmit={onSave} className="mt-5 space-y-4 text-xs">
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 font-semibold text-[#202B45]"><span>Provider</span>
            <select value={providerKey} onChange={(e) => { setProviderKey(e.target.value); setModel(""); setBaseUrl(""); }} className={field}>
              {ORDER.map((k) => <option key={k} value={k}>{data?.defaults[k]?.label ?? k}{k === "deepseek" ? " (suggested)" : ""}</option>)}
            </select>
          </label>
          <label className="flex flex-col gap-1 font-semibold text-[#202B45]"><span>Model</span>
            <input value={model} onChange={(e) => setModel(e.target.value)} placeholder={existing?.model ?? defaults?.model ?? ""} className={field} maxLength={120} />
          </label>
          {providerKey === "openai_compatible" ? (
            <label className="flex flex-col gap-1 font-semibold text-[#202B45] sm:col-span-2"><span>Endpoint URL (https, public address)</span>
              <input value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder={existing?.base_url ?? "https://"} className={field} maxLength={300} inputMode="url" />
            </label>
          ) : null}
          <label className="flex flex-col gap-1 font-semibold text-[#202B45] sm:col-span-2"><span>{existing ? "Replace API key (leave blank to keep the current one)" : "API key"}</span>
            <input type="password" autoComplete="off" spellCheck={false} value={apiKey} onChange={(e) => setApiKey(e.target.value)} placeholder={existing ? `Current key ends ${existing.key_last4}` : "Paste your key"} className={field} maxLength={500} />
          </label>
        </div>
        <label className="flex items-start gap-2 text-[#202B45]"><input type="checkbox" checked={consent || existing?.external_consent === true} disabled={existing?.external_consent === true} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5" /><span>I agree that school text, with personal details removed, may be sent to this provider under our own account with them.</span></label>
        <label className="flex items-center gap-2 text-[#202B45]"><input type="checkbox" checked={enable} onChange={(e) => setEnable(e.target.checked)} /><span>Turn this provider on after saving</span></label>
        <button type="submit" disabled={busy || (!existing && !apiKey.trim()) || (enable && !(consent || existing?.external_consent))} className="rounded-full bg-[#4958C8] px-5 py-2 text-xs font-semibold text-white disabled:opacity-50">{busy ? "Saving…" : "Save provider"}</button>
      </form>
    </section>
  );
}
