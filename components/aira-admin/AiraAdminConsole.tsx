"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type ChangeEvent } from "react";
import { BarChart3, Bell, Bot, Check, ExternalLink, Globe, Headphones, Info, Palette, Phone, Plus, RefreshCw, Save, ShieldCheck, Sparkles, Trash2, Upload, X } from "lucide-react";
import { portalFetchJson, PortalApiError } from "@/lib/portal/api";
import type { AiraPublicConfig } from "@/lib/aira/server";
import { avatarDataUri, resolveAvatar } from "@/lib/aira/avatars";
import { DEFAULT_ASSISTANT_NAME, NAME_FACE_COUNT, NAME_FACE_GROUPS, nameFaceKey, nameFaces, type NameFaceGroup } from "@/lib/aira/name-faces";
import { FACT_TOPICS, LANGUAGES, NOTICE_CATEGORIES, PERSONAS, QUICK_ACTIONS, noticeCategoryLabel } from "@/lib/aira/catalog";
import { AiraWidget } from "@/components/aira/AiraWidget";
import { Badge, Button, Card, Empty, Field, Segmented, Toggle, inputCls } from "./ui";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Settings = Record<string, any> & { has_custom_avatar?: boolean; custom_avatar?: string | null };
type Tab = "look" | "info" | "notices" | "safety" | "requests" | "insights";
const TABS: [Tab, string, typeof Bot][] = [["look", "Branding & look", Palette], ["info", "School information", Info], ["notices", "Notices", Bell], ["safety", "Safety", ShieldCheck], ["requests", "Requests", Headphones], ["insights", "Insights", BarChart3]];
const errText = (e: unknown) => (e instanceof PortalApiError ? e.message : (e as Error)?.message) || "Something went wrong. Please try again.";

export function AiraAdminConsole({ schoolName, initialTab = "look" }: { schoolName: string; initialTab?: Tab }) {
  const [tab, setTab] = useState<Tab>(initialTab);
  const [saved, setSaved] = useState<Settings | null>(null);
  const [draft, setDraft] = useState<Settings | null>(null);
  const [preview, setPreview] = useState<{ config: AiraPublicConfig; siteTheme: string; alternatives: string[] } | null>(null);
  const [status, setStatus] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [previewKey, setPreviewKey] = useState(0);

  const load = useCallback(async () => {
    try {
      const [s, p] = await Promise.all([portalFetchJson<Settings>("/api/v1/aira/admin/settings"), portalFetchJson<{ config: AiraPublicConfig; siteTheme: string; alternatives: string[] }>("/api/v1/aira/admin/preview")]);
      setSaved(s); setDraft(s); setPreview(p); setPreviewKey((k) => k + 1);
    } catch (e) { setStatus({ kind: "err", text: errText(e) }); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads from the API on mount
  useEffect(() => { void load(); }, [load]);

  const set = (patch: Settings) => setDraft((d) => ({ ...d!, ...patch }));
  const dirty = useMemo(() => !!draft && !!saved && JSON.stringify(pick(draft)) !== JSON.stringify(pick(saved)), [draft, saved]);

  const save = async () => {
    if (!draft) return;
    setSaving(true); setStatus(null);
    try {
      const s = await portalFetchJson<Settings>("/api/v1/aira/admin/settings", { method: "PUT", body: pick(draft) });
      setSaved({ ...s, custom_avatar: draft.custom_avatar }); setDraft({ ...s, custom_avatar: draft.custom_avatar });
      setStatus({ kind: "ok", text: `Saved. ${s.assistant_name || "Your assistant"} now uses these settings on your website.` });
      const p = await portalFetchJson<typeof preview>("/api/v1/aira/admin/preview"); setPreview(p); setPreviewKey((k) => k + 1);
    } catch (e) { setStatus({ kind: "err", text: errText(e) }); } finally { setSaving(false); }
  };

  // the preview reflects unsaved changes straight away
  const liveConfig = useMemo<AiraPublicConfig | null>(() => {
    if (!preview || !draft) return null;
    const name = draft.assistant_name || DEFAULT_ASSISTANT_NAME;
    return {
      ...preview.config, name, tagline: draft.tagline ?? "", greeting: draft.greeting || "Namaste!",
      intro: draft.intro || `I'm ${name}, here to help with admissions, classes, facilities, events and everything about our school.`,
      style: draft.visual_style, themeId: draft.theme_id || preview.siteTheme, dark: (draft.theme_id || preview.siteTheme).endsWith("--deep"),
      avatar: draft.avatar_key === "custom" && draft.custom_avatar ? draft.custom_avatar : resolveAvatar(draft.avatar_key),
      roundness: draft.roundness, motion: draft.motion, size: draft.widget_size, position: draft.position,
      quickActions: preview.config.quickActions, languages: draft.languages,
    };
  }, [preview, draft]);

  if (!draft || !saved) {
    return <div className="space-y-4" aria-busy="true">{status ? <Card><p className="text-sm text-[#B42318]">{status.text}</p><div className="mt-3"><Button onClick={() => void load()}><RefreshCw className="h-4 w-4" />Try again</Button></div></Card> : <div className="h-40 animate-pulse rounded-2xl bg-white/70" />}</div>;
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-col gap-4 rounded-2xl border border-white/70 bg-white/80 p-5 shadow-sm backdrop-blur-xl sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-3.5">
          <img src={liveConfig?.avatar} alt="" className="h-12 w-12 rounded-full bg-[#F1F0FF] shadow-sm" />
          <div>
            <div className="flex flex-wrap items-center gap-2"><h1 className="text-xl font-bold tracking-tight text-[#202B45] sm:text-2xl">{draft.assistant_name || "Aira"} — {schoolName}&apos;s assistant</h1>
              {draft.enabled ? <Badge tone="green">On the website</Badge> : <Badge tone="amber">Switched off</Badge>}</div>
            <p className="mt-1 text-sm text-[#68738A]">Answers only from the information and notices you publish here. Never guesses fees, dates or holidays.</p>
          </div>
        </div>
        <Toggle checked={!!draft.enabled} onChange={(v) => set({ enabled: v })} label="Show Aira" hint="On your website and in the portals" />
      </header>

      <nav aria-label="Aira settings" className="flex gap-1 overflow-x-auto rounded-2xl border border-[#E6E8F2] bg-white/80 p-1.5">
        {TABS.map(([id, label, Icon]) => (
          <button key={id} type="button" onClick={() => setTab(id)} aria-current={tab === id ? "page" : undefined}
            className={`inline-flex shrink-0 items-center gap-2 rounded-xl px-3.5 py-2 text-sm font-semibold transition-colors ${tab === id ? "bg-[#4958C8] text-white shadow-sm" : "text-[#475467] hover:bg-[#F5F6FA]"}`}>
            <Icon className="h-4 w-4" aria-hidden />{label}
          </button>
        ))}
      </nav>

      {status ? <div role="status" className={`flex items-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold ${status.kind === "ok" ? "bg-[#ECFDF3] text-[#067647]" : "bg-[#FEF3F2] text-[#B42318]"}`}>{status.kind === "ok" ? <Check className="h-4 w-4" /> : <X className="h-4 w-4" />}{status.text}</div> : null}

      <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_420px]">
        <div className="min-w-0 space-y-5">
          {tab === "look" ? <LookTab draft={draft} set={set} siteTheme={preview?.siteTheme ?? ""} alternatives={preview?.alternatives ?? []} onAvatarChanged={(uri) => { set({ avatar_key: uri ? "custom" : "dronaiq", custom_avatar: uri, has_custom_avatar: !!uri }); setSaved((s) => ({ ...s!, avatar_key: uri ? "custom" : "dronaiq", custom_avatar: uri, has_custom_avatar: !!uri })); }} /> : null}
          {tab === "info" ? <InfoTab draft={draft} set={set} onFactsChanged={() => void load()} /> : null}
          {tab === "notices" ? <NoticesTab onChanged={() => void load()} /> : null}
          {tab === "safety" ? <SafetyTab draft={draft} set={set} /> : null}
          {tab === "requests" ? <RequestsTab /> : null}
          {tab === "insights" ? <InsightsTab onAnswer={() => setTab("info")} /> : null}
        </div>
        <aside className="space-y-3 xl:sticky xl:top-4 xl:self-start">
          <div className="flex items-center justify-between"><h2 className="text-sm font-bold text-[#202B45]">Live preview</h2><span className="text-xs text-[#68738A]">As a website visitor sees it · nothing is saved</span></div>
          {liveConfig ? <div className="flex justify-center"><AiraWidget key={previewKey} config={liveConfig} launcher="none" initialOpen inline /></div> : null}
        </aside>
      </div>

      {dirty ? (
        <div className="sticky bottom-3 z-30 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#D9DDEA] bg-white/95 px-4 py-3 shadow-lg backdrop-blur">
          <span className="text-sm font-semibold text-[#202B45]">You have unsaved changes</span>
          <div className="flex gap-2"><Button variant="ghost" onClick={() => setDraft(saved)}>Discard</Button><Button onClick={() => void save()} disabled={saving}><Save className="h-4 w-4" />{saving ? "Saving…" : "Save changes"}</Button></div>
        </div>
      ) : null}
    </div>
  );
}

const FIELDS = ["enabled", "assistant_name", "tagline", "greeting", "intro", "visual_style", "persona", "avatar_style", "avatar_key", "theme_id", "theme_mode", "theme_source_url", "quick_actions", "languages", "position", "widget_size", "roundness", "motion", "operating_hours", "handover_enabled", "lead_capture_enabled", "contact_phone", "contact_phone_alt", "contact_email", "contact_whatsapp", "contact_address", "map_url", "report_threshold", "restriction_hours", "notify_admins", "retention_days"];
function pick(s: Settings) { const o: Settings = {}; for (const k of FIELDS) if (k in s) o[k] = s[k] ?? null; return o; }

// ---------------------------------------------------------------------------
// Branding & look
// ---------------------------------------------------------------------------
interface ThemeItem { id: string; name: string; variant: string; dark: boolean; swatch: string[] }
function useThemes() {
  const [items, setItems] = useState<ThemeItem[] | null>(null);
  useEffect(() => {
    let off = false;
    portalFetchJson<{ items: ThemeItem[]; css: string }>("/api/v1/aira/admin/themes").then((r) => {
      if (off) return;
      // theme variables arrive as a stylesheet object (CSSOM), which the page's Content-Security-Policy allows
      try { const sheet = new CSSStyleSheet(); sheet.replaceSync(r.css); document.adoptedStyleSheets = [...document.adoptedStyleSheets, sheet]; } catch { /* old browser: preview keeps the saved theme */ }
      setItems(r.items);
    }).catch(() => setItems([]));
    return () => { off = true; };
  }, []);
  return items;
}

function ThemeSwatch({ t, selected, onPick, badge }: { t: ThemeItem; selected: boolean; onPick: () => void; badge?: string }) {
  return (
    <button type="button" onClick={onPick} aria-pressed={selected} title={`${t.name} · ${t.variant}`}
      className={`group relative flex flex-col gap-1.5 rounded-xl border p-2 text-left transition-all ${selected ? "border-[#4958C8] ring-2 ring-[#4958C8]/25" : "border-[#E6E8F2] hover:border-[#4958C8]/60"}`}>
      <svg viewBox="0 0 80 44" className="h-12 w-full overflow-hidden rounded-lg" aria-hidden>
        <rect width="80" height="44" fill={t.swatch[0]} /><circle cx="10" cy="6" r="18" fill={t.swatch[1]} opacity=".9" /><circle cx="74" cy="10" r="16" fill={t.swatch[2]} opacity=".9" />
        <rect x="8" y="26" width="40" height="10" rx="5" fill={t.dark ? "#ffffff22" : "#ffffffcc"} /><circle cx="66" cy="31" r="7" fill={t.swatch[3]} /><rect x="8" y="10" width="22" height="6" rx="3" fill={t.swatch[4]} />
      </svg>
      <span className="truncate text-[11px] font-semibold text-[#202B45]">{t.name}</span>
      <span className="text-[10px] capitalize text-[#68738A]">{t.variant === "deep" ? "dark" : t.variant}</span>
      {badge ? <span className="absolute right-1.5 top-1.5 rounded-full bg-[#4958C8] px-1.5 py-0.5 text-[9px] font-bold text-white">{badge}</span> : null}
    </button>
  );
}

function LookTab({ draft, set, siteTheme, alternatives, onAvatarChanged }: { draft: Settings; set: (p: Settings) => void; siteTheme: string; alternatives: string[]; onAvatarChanged: (uri: string | null) => void }) {
  const themes = useThemes();
  const [group, setGroup] = useState<NameFaceGroup | "all">("all");
  const [q, setQ] = useState("");
  const [filter, setFilter] = useState<"light" | "dark" | "all">("all");
  const [showAll, setShowAll] = useState(false);
  const [url, setUrl] = useState(draft.theme_source_url ?? "");
  const [reading, setReading] = useState(false);
  const [found, setFound] = useState<{ ids: string[]; colors: Record<string, any> } | null>(null);
  const [upErr, setUpErr] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const byId = useMemo(() => new Map((themes ?? []).map((t) => [t.id, t])), [themes]);
  const current = draft.theme_id || siteTheme;

  const readSite = async () => {
    setReading(true); setFound(null);
    try {
      const r = await portalFetchJson<{ colors: Record<string, any>; suggestions: { id: string }[] }>("/api/v1/aira/admin/theme", { method: "POST", body: { url, style: draft.visual_style } });
      setFound({ ids: r.suggestions.map((s) => s.id), colors: r.colors });
      set({ theme_source_url: url });
    } catch (e) { setFound({ ids: [], colors: { error: errText(e) } }); } finally { setReading(false); }
  };
  const upload = async (e: ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0]; e.target.value = "";
    if (!f) return;
    setUpErr(null);
    if (f.size > 10 * 1024) { setUpErr(`This file is ${(f.size / 1024).toFixed(1)} KB. The limit is 10 KB — export a smaller SVG, WebP or PNG.`); return; }
    try {
      const res = await fetch("/api/v1/aira/admin/avatar", { method: "POST", credentials: "same-origin", headers: { "content-type": "application/octet-stream" }, body: await f.arrayBuffer() });
      const j = await res.json();
      if (!res.ok) throw new Error(j.message ?? "Upload failed");
      onAvatarChanged(j.dataUri);
    } catch (e2) { setUpErr(errText(e2)); }
  };
  const resetAvatar = async () => { await fetch("/api/v1/aira/admin/avatar", { method: "DELETE", credentials: "same-origin" }); onAvatarChanged(null); };

  const list = (themes ?? []).filter((t) => filter === "all" || (filter === "dark") === t.dark);
  return (
    <>
      <Card title="Identity" sub="What visitors see at the top of the chat. Every school gets the same premium interface, in its own name and colours.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Assistant name" hint="Picking a face below sets the name too. You can still type your own."><input className={inputCls} maxLength={40} value={draft.assistant_name ?? ""} onChange={(e) => set({ assistant_name: e.target.value })} /></Field>
          <Field label="Tagline"><input className={inputCls} maxLength={80} value={draft.tagline ?? ""} onChange={(e) => set({ tagline: e.target.value })} /></Field>
          <Field label="Greeting"><input className={inputCls} maxLength={60} value={draft.greeting ?? ""} onChange={(e) => set({ greeting: e.target.value })} /></Field>
          <Field label="Personality">
            <select className={inputCls} value={draft.persona} onChange={(e) => set({ persona: e.target.value })}>{PERSONAS.map(([id, l, d]) => <option key={id} value={id}>{l} — {d}</option>)}</select>
          </Field>
          <div className="sm:col-span-2"><Field label="Introduction" hint="Shown under the greeting. Leave empty for the default."><textarea className={inputCls} rows={2} maxLength={400} value={draft.intro ?? ""} onChange={(e) => set({ intro: e.target.value })} /></Field></div>
          <div className="sm:col-span-2 flex flex-wrap items-center gap-3"><span className="text-sm font-semibold text-[#202B45]">Visual style</span>
            <Segmented label="Visual style" value={draft.visual_style} onChange={(v) => set({ visual_style: v })} options={[["premium", "Premium"], ["playful", "Playful (pre-school)"]] as const} /></div>
        </div>
      </Card>

      <Card title="Name and face" sub={`${NAME_FACE_COUNT} names, each with its own face. Pick one and it becomes your assistant's name and avatar. Or upload your own picture (SVG, WebP or PNG, up to 10 KB).`}
        action={<div className="flex gap-2"><input ref={fileRef} type="file" accept=".svg,.webp,.png,image/svg+xml,image/webp,image/png" className="sr-only" onChange={upload} aria-label="Upload avatar" />
          <Button variant="ghost" small onClick={() => fileRef.current?.click()}><Upload className="h-3.5 w-3.5" />Upload</Button>
          {draft.has_custom_avatar ? <Button variant="danger" small onClick={() => void resetAvatar()}><Trash2 className="h-3.5 w-3.5" />Remove upload</Button> : null}</div>}>
        {upErr ? <p role="alert" className="mb-3 rounded-lg bg-[#FEF3F2] px-3 py-2 text-sm font-semibold text-[#B42318]">{upErr}</p> : null}
        <NameFacePicker draft={draft} set={set} group={group} setGroup={setGroup} q={q} setQ={setQ} />
      </Card>

      <Card title="Colours" sub={`Aira matches your website automatically. Pick another theme only if you want to. ${themes ? `${themes.length} checked themes available.` : ""}`}>
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-3"><span className="text-sm font-semibold text-[#202B45]">Mode</span>
            <Segmented label="Mode" value={draft.theme_mode} onChange={(v) => set({ theme_mode: v })} options={[["auto", "Match website"], ["light", "Light"], ["dark", "Dark"]] as const} /></div>
          {themes === null ? <div className="h-24 animate-pulse rounded-xl bg-[#F5F6FA]" /> : (
            <>
              <div>
                <h3 className="mb-2 text-xs font-bold uppercase tracking-wide text-[#68738A]">Recommended for your website</h3>
                <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 lg:grid-cols-6">
                  {[siteTheme, ...alternatives].filter((id, i, a) => byId.has(id) && a.indexOf(id) === i).map((id) => (
                    <ThemeSwatch key={id} t={byId.get(id)!} selected={current === id} badge={id === siteTheme ? "Auto" : undefined} onPick={() => set({ theme_id: id === siteTheme ? null : id })} />
                  ))}
                </div>
              </div>
              <div className="rounded-xl border border-[#E6E8F2] bg-[#FAFBFD] p-3.5">
                <Field label="Your school has another website?" hint="Aira reads its colours (safely, from the public page) and suggests matching themes.">
                  <div className="flex flex-col gap-2 sm:flex-row"><input className={inputCls} type="url" placeholder="https://www.yourschool.edu.in" value={url} onChange={(e) => setUrl(e.target.value)} />
                    <Button variant="soft" onClick={() => void readSite()} disabled={!url.startsWith("https://") || reading}><Globe className="h-4 w-4" />{reading ? "Reading…" : "Match my website"}</Button></div>
                </Field>
                {found ? (found.ids.length ? (
                  <div className="mt-3 space-y-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[#68738A]">Found: {["primary", "accent", "secondary", "background", "button"].filter((k) => found.colors[k]).map((k) => (
                      <span key={k} className="inline-flex items-center gap-1 rounded-full border border-[#E6E8F2] bg-white px-2 py-0.5"><svg width="10" height="10" aria-hidden><rect width="10" height="10" rx="5" fill={found.colors[k]} /></svg>{k}</span>))}</div>
                    <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-6">{found.ids.filter((id) => byId.has(id)).map((id, i) => <ThemeSwatch key={id} t={byId.get(id)!} selected={current === id} badge={i === 0 ? "Best" : undefined} onPick={() => set({ theme_id: id })} />)}</div>
                  </div>) : <p className="mt-2 text-sm font-semibold text-[#B42318]">{found.colors.error}</p>) : null}
              </div>
              <div>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2"><h3 className="text-xs font-bold uppercase tracking-wide text-[#68738A]">All themes</h3>
                  <Segmented label="Filter themes" value={filter} onChange={setFilter} options={[["all", "All"], ["light", "Light"], ["dark", "Dark"]] as const} /></div>
                <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 lg:grid-cols-6">{list.slice(0, showAll ? list.length : 24).map((t) => <ThemeSwatch key={t.id} t={t} selected={current === t.id} onPick={() => set({ theme_id: t.id })} />)}</div>
                {!showAll && list.length > 24 ? <div className="mt-3 text-center"><Button variant="ghost" small onClick={() => setShowAll(true)}>Show all {list.length}</Button></div> : null}
              </div>
            </>
          )}
        </div>
      </Card>

      <Card title="Layout & behaviour">
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-2"><span className="text-sm font-semibold text-[#202B45]">Position on desktop</span><div><Segmented label="Position" value={draft.position} onChange={(v) => set({ position: v })} options={[["right", "Bottom right"], ["left", "Bottom left"]] as const} /></div></div>
          <div className="space-y-2"><span className="text-sm font-semibold text-[#202B45]">Size</span><div><Segmented label="Size" value={draft.widget_size} onChange={(v) => set({ widget_size: v })} options={[["compact", "Compact"], ["standard", "Standard"], ["large", "Large"]] as const} /></div></div>
          <div className="space-y-2"><span className="text-sm font-semibold text-[#202B45]">Corners</span><div><Segmented label="Corners" value={draft.roundness} onChange={(v) => set({ roundness: v })} options={[["soft", "Soft"], ["round", "Round"], ["extra", "Extra round"]] as const} /></div></div>
          <div className="space-y-2"><span className="text-sm font-semibold text-[#202B45]">Animation</span><div><Segmented label="Animation" value={draft.motion} onChange={(v) => set({ motion: v })} options={[["full", "Full"], ["reduced", "Reduced"], ["none", "None"]] as const} /></div></div>
        </div>
        <div className="mt-5">
          <span className="text-sm font-semibold text-[#202B45]">Quick actions on the welcome screen</span>
          <p className="text-xs text-[#68738A]">Only topics you have filled in under School information are shown to visitors.</p>
          <div className="mt-2 flex flex-wrap gap-2">{QUICK_ACTIONS.map((q) => {
            const on = (draft.quick_actions ?? []).includes(q.id);
            return <button key={q.id} type="button" aria-pressed={on} onClick={() => set({ quick_actions: on ? draft.quick_actions.filter((x: string) => x !== q.id) : [...(draft.quick_actions ?? []), q.id].slice(0, 12) })}
              className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${on ? "border-[#4958C8] bg-[#EDEBFF] text-[#3D4BB5]" : "border-[#E6E8F2] bg-white text-[#475467]"}`}>{on ? "✓ " : ""}{q.label}</button>;
          })}</div>
        </div>
        <div className="mt-5">
          <span className="text-sm font-semibold text-[#202B45]">Languages visitors can choose</span>
          <div className="mt-2 flex flex-wrap gap-2">{LANGUAGES.map(([c, en, native]) => {
            const on = (draft.languages ?? []).includes(c);
            return <button key={c} type="button" aria-pressed={on} disabled={on && draft.languages.length === 1} onClick={() => set({ languages: on ? draft.languages.filter((x: string) => x !== c) : [...draft.languages, c] })}
              className={`rounded-full border px-3 py-1.5 text-xs font-semibold ${on ? "border-[#4958C8] bg-[#EDEBFF] text-[#3D4BB5]" : "border-[#E6E8F2] bg-white text-[#475467]"}`}>{native} <span className="font-normal opacity-70">{en}</span></button>;
          })}</div>
          <p className="mt-1.5 text-xs text-[#68738A]">Aira uses your Hindi answers where you have written them. Other languages need the optional AI wording.</p>
        </div>
        <div className="mt-5 grid gap-3 sm:grid-cols-2">
          <Toggle checked={!!draft.handover_enabled} onChange={(v) => set({ handover_enabled: v })} label="Talk to the school" hint="Visitors can request a callback or campus visit" />
          <Toggle checked={!!draft.lead_capture_enabled} onChange={(v) => set({ lead_capture_enabled: v })} label="Send admission enquiries to Admissions" hint="With the parent's consent, into your admissions pipeline" />
        </div>
      </Card>
    </>
  );
}

export function NameFacePicker({ draft, set, group, setGroup, q, setQ }: { draft: Settings; set: (p: Settings) => void; group: NameFaceGroup | "all"; setGroup: (g: NameFaceGroup | "all") => void; q: string; setQ: (v: string) => void }) {
  const all = useMemo(() => nameFaces().map((f) => ({ ...f, src: avatarDataUri(f.svg) })), []);
  const needle = q.trim().toLowerCase();
  const shown = all.filter((f) => (group === "all" || f.group === group) && (!needle || f.name.toLowerCase().includes(needle) || f.meaning.includes(needle)));
  const current = all.find((f) => f.key === draft.avatar_key);
  return (
    <div>
      <div className="mb-3 flex flex-col gap-2.5 sm:flex-row sm:items-center">
        <input type="search" className={`${inputCls} sm:max-w-xs`} placeholder="Search a name or meaning" aria-label="Search names" value={q} onChange={(e) => setQ(e.target.value)} />
        <select className={`${inputCls} sm:max-w-[220px]`} aria-label="Name group" value={group} onChange={(e) => setGroup(e.target.value as NameFaceGroup | "all")}>
          <option value="all">All groups</option>
          {NAME_FACE_GROUPS.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
        </select>
        <span className="text-xs text-[#68738A]" aria-live="polite">{shown.length} of {all.length}{current ? ` · chosen: ${current.name}` : ""}</span>
      </div>
      <div className="grid max-h-[30rem] grid-cols-4 gap-2.5 overflow-y-auto pr-1 sm:grid-cols-6 lg:grid-cols-8">
        {draft.custom_avatar ? <AvatarPick src={draft.custom_avatar} label="Your upload" selected={draft.avatar_key === "custom"} onPick={() => set({ avatar_key: "custom" })} /> : null}
        {shown.map((f) => (
          <AvatarPick key={f.key} src={f.src} label={f.name} hint={f.meaning} selected={draft.avatar_key === f.key}
            onPick={() => set({ avatar_key: nameFaceKey(f.name), assistant_name: f.name, avatar_style: "neutral" })} />
        ))}
      </div>
      {shown.length === 0 ? <p className="mt-2 text-sm text-[#68738A]">No name matches “{q}”. Try a meaning such as sun, lotus or book.</p> : null}
    </div>
  );
}

function AvatarPick({ src, label, hint, selected, onPick }: { src: string; label: string; hint?: string; selected: boolean; onPick: () => void }) {
  return (
    <button type="button" onClick={onPick} aria-pressed={selected} title={hint ? `${label} (${hint})` : label}
      className={`flex flex-col items-center gap-1 rounded-xl border p-2 transition-all ${selected ? "border-[#4958C8] bg-[#F4F3FF] ring-2 ring-[#4958C8]/25" : "border-[#E6E8F2] bg-white hover:border-[#4958C8]/50"}`}>
      <img src={src} alt="" className="h-12 w-12 rounded-full bg-gradient-to-br from-[#F4F3FF] to-[#FFF4EC]" />
      <span className="w-full truncate text-center text-[10.5px] font-semibold text-[#475467]">{label}</span>
      {hint ? <span className="-mt-1 w-full truncate text-center text-[9.5px] text-[#8A93A8]">{hint}</span> : null}
    </button>
  );
}

// ---------------------------------------------------------------------------
// School information
// ---------------------------------------------------------------------------
interface Fact { id?: string; topic: string; question: string; answer: string; question_hi?: string | null; answer_hi?: string | null; keywords: string[]; audience: string; link_url?: string | null; status?: string; sort_order?: number }
const STARTERS: [string, string][] = [["admissions", "What are the admission steps?"], ["eligibility", "What is the age criteria for each class?"], ["documents", "Which documents are required for admission?"], ["fees", "What is the fee structure?"], ["timings", "What are the school timings?"], ["programmes", "Which classes and programmes do you offer?"], ["transport", "Is school transport available?"], ["facilities", "What facilities does the school have?"], ["uniform", "What is the uniform?"]];

function InfoTab({ draft, set, onFactsChanged }: { draft: Settings; set: (p: Settings) => void; onFactsChanged: () => void }) {
  const [facts, setFacts] = useState<Fact[] | null>(null);
  const [edit, setEdit] = useState<Fact | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [tryQ, setTryQ] = useState("");
  const [tryA, setTryA] = useState<{ text: string; grounded: boolean } | null>(null);
  const load = useCallback(async () => { try { setFacts((await portalFetchJson<{ items: Fact[] }>("/api/v1/aira/admin/facts")).items); } catch (e) { setErr(errText(e)); } }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads from the API on mount
  useEffect(() => { void load(); }, [load]);
  const missing = STARTERS.filter(([t]) => !(facts ?? []).some((f) => f.topic === t && f.status !== "archived"));
  const saveFact = async (f: Fact) => {
    setErr(null);
    try {
      const body = { topic: f.topic, question: f.question, answer: f.answer, question_hi: f.question_hi || null, answer_hi: f.answer_hi || null, keywords: f.keywords, audience: f.audience, link_url: f.link_url || null, status: f.status ?? "active" };
      if (f.id) await portalFetchJson(`/api/v1/aira/admin/facts/${f.id}`, { method: "PATCH", body }); else await portalFetchJson("/api/v1/aira/admin/facts", { method: "POST", body });
      setEdit(null); await load(); onFactsChanged();
    } catch (e) { setErr(errText(e)); }
  };
  const remove = async (id: string) => { if (!confirm("Delete this answer? Aira will stop using it straight away.")) return; await portalFetchJson(`/api/v1/aira/admin/facts/${id}`, { method: "DELETE" }); await load(); onFactsChanged(); };
  const tryIt = async () => { try { const a = await portalFetchJson<{ text: string; grounded: boolean }>("/api/v1/aira/admin/try", { method: "POST", body: { question: tryQ } }); setTryA(a); } catch (e) { setTryA({ text: errText(e), grounded: false }); } };

  return (
    <>
      <Card title="Contact details" sub="Aira shares these when parents ask how to reach you, and turns them into Call, WhatsApp, Email and Directions buttons.">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Office phone" hint="10-digit mobile or with country code"><input className={inputCls} inputMode="tel" placeholder="+91 98765 43210" value={draft.contact_phone ?? ""} onChange={(e) => set({ contact_phone: e.target.value })} /></Field>
          <Field label="Second phone (optional)"><input className={inputCls} inputMode="tel" value={draft.contact_phone_alt ?? ""} onChange={(e) => set({ contact_phone_alt: e.target.value })} /></Field>
          <Field label="Office email"><input className={inputCls} type="email" placeholder="office@yourschool.edu.in" value={draft.contact_email ?? ""} onChange={(e) => set({ contact_email: e.target.value })} /></Field>
          <Field label="WhatsApp number"><input className={inputCls} inputMode="tel" value={draft.contact_whatsapp ?? ""} onChange={(e) => set({ contact_whatsapp: e.target.value })} /></Field>
          <div className="sm:col-span-2"><Field label="Address"><textarea className={inputCls} rows={2} maxLength={400} value={draft.contact_address ?? ""} onChange={(e) => set({ contact_address: e.target.value })} /></Field></div>
          <Field label="Google Maps link" hint="Open your school in Google Maps → Share → Copy link"><input className={inputCls} type="url" placeholder="https://maps.app.goo.gl/…" value={draft.map_url ?? ""} onChange={(e) => set({ map_url: e.target.value })} /></Field>
          <Field label="Office hours"><input className={inputCls} maxLength={120} placeholder="Mon–Sat, 8:00 am – 2:00 pm" value={draft.operating_hours ?? ""} onChange={(e) => set({ operating_hours: e.target.value })} /></Field>
        </div>
      </Card>

      <Card title="School answers" sub="Aira answers parents only from these answers, your notices and the AI Knowledge Base. Write numbered lines (1. 2. 3.) to show steps."
        action={<Button onClick={() => setEdit({ topic: "faq", question: "", answer: "", keywords: [], audience: "public" })}><Plus className="h-4 w-4" />Add answer</Button>}>
        {err ? <p role="alert" className="mb-3 rounded-lg bg-[#FEF3F2] px-3 py-2 text-sm font-semibold text-[#B42318]">{err}</p> : null}
        {missing.length ? (
          <div className="mb-4 rounded-xl border border-[#FDE7C7] bg-[#FFFAF2] p-3.5">
            <p className="text-sm font-semibold text-[#93370D]">Parents often ask about these. Add answers so Aira can help:</p>
            <div className="mt-2 flex flex-wrap gap-2">{missing.map(([t, q]) => <button key={t} type="button" onClick={() => setEdit({ topic: t, question: q, answer: "", keywords: [], audience: "public" })} className="rounded-full border border-[#F7C98B] bg-white px-3 py-1 text-xs font-semibold text-[#93370D] hover:bg-[#FFF4E5]">+ {q}</button>)}</div>
          </div>
        ) : null}
        {facts === null ? <div className="h-24 animate-pulse rounded-xl bg-[#F5F6FA]" /> : facts.length === 0 ? <Empty>No answers yet. Start with the suggestions above.</Empty> : (
          <ul className="divide-y divide-[#EEF0F5]">{facts.map((f) => (
            <li key={f.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><Badge tone="indigo">{FACT_TOPICS.find(([t]) => t === f.topic)?.[1] ?? f.topic}</Badge>{f.audience !== "public" ? <Badge tone="amber">{f.audience === "staff_only" ? "Staff only" : "Signed-in families"}</Badge> : null}{f.status === "archived" ? <Badge>Hidden</Badge> : null}{f.answer_hi ? <Badge tone="green">हिन्दी</Badge> : null}</div>
                <p className="mt-1 text-sm font-semibold text-[#202B45]">{f.question}</p><p className="line-clamp-2 text-sm text-[#68738A]">{f.answer}</p></div>
              <div className="flex shrink-0 gap-2"><Button variant="ghost" small onClick={() => setEdit(f)}>Edit</Button><Button variant="danger" small onClick={() => void remove(f.id!)}><Trash2 className="h-3.5 w-3.5" /></Button></div>
            </li>))}</ul>
        )}
      </Card>

      <Card title="Try a question" sub="See exactly what Aira would answer a website visitor. Nothing is saved.">
        <div className="flex flex-col gap-2 sm:flex-row"><input className={inputCls} value={tryQ} onChange={(e) => setTryQ(e.target.value)} placeholder="Is school open tomorrow?" onKeyDown={(e) => { if (e.key === "Enter") void tryIt(); }} /><Button variant="soft" onClick={() => void tryIt()} disabled={!tryQ.trim()}><Sparkles className="h-4 w-4" />Ask</Button></div>
        {tryA ? <div className={`mt-3 rounded-xl border px-4 py-3 text-sm ${tryA.grounded ? "border-[#D1FADF] bg-[#F6FEF9] text-[#054F31]" : "border-[#FEDF89] bg-[#FFFCF5] text-[#7A2E0E]"}`}>{tryA.grounded ? null : <strong className="block">Aira has no answer for this yet — add one above.</strong>}<span className="whitespace-pre-line">{tryA.text}</span></div> : null}
      </Card>

      {edit ? <FactEditor fact={edit} onCancel={() => setEdit(null)} onSave={(f) => void saveFact(f)} /> : null}
    </>
  );
}

function FactEditor({ fact, onCancel, onSave }: { fact: Fact; onCancel: () => void; onSave: (f: Fact) => void }) {
  const [f, setF] = useState<Fact>(fact);
  const [kw, setKw] = useState(fact.keywords.join(", "));
  return (
    <div role="dialog" aria-modal="true" aria-label={fact.id ? "Edit answer" : "Add answer"} className="fixed inset-0 z-50 flex items-end justify-center bg-[#101828]/45 p-3 backdrop-blur-sm sm:items-center">
      <div className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl">
        <div className="mb-4 flex items-center justify-between"><h2 className="text-lg font-bold text-[#202B45]">{fact.id ? "Edit answer" : "Add answer"}</h2><button type="button" onClick={onCancel} aria-label="Close" className="rounded-lg p-1.5 hover:bg-[#F5F6FA]"><X className="h-5 w-5" /></button></div>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Topic"><select className={inputCls} value={f.topic} onChange={(e) => setF({ ...f, topic: e.target.value })}>{FACT_TOPICS.map(([t, l]) => <option key={t} value={t}>{l}</option>)}</select></Field>
          <Field label="Who can see it"><select className={inputCls} value={f.audience} onChange={(e) => setF({ ...f, audience: e.target.value })}><option value="public">Everyone (website)</option><option value="students_parents">Signed-in parents & students</option><option value="staff_only">Staff only</option></select></Field>
          <div className="sm:col-span-2"><Field label="Question parents ask"><input className={inputCls} maxLength={240} value={f.question} onChange={(e) => setF({ ...f, question: e.target.value })} /></Field></div>
          <div className="sm:col-span-2"><Field label="Answer" hint="Exact amounts, dates and steps. Numbered lines become a step list."><textarea className={inputCls} rows={6} maxLength={4000} value={f.answer} onChange={(e) => setF({ ...f, answer: e.target.value })} /></Field></div>
          <Field label="Question in Hindi (optional)"><input className={inputCls} maxLength={240} value={f.question_hi ?? ""} onChange={(e) => setF({ ...f, question_hi: e.target.value })} /></Field>
          <Field label="Answer in Hindi (optional)"><textarea className={inputCls} rows={3} maxLength={4000} value={f.answer_hi ?? ""} onChange={(e) => setF({ ...f, answer_hi: e.target.value })} /></Field>
          <Field label="Other words parents use" hint="Comma separated, e.g. tuition, monthly fee, kitni fees"><input className={inputCls} value={kw} onChange={(e) => setKw(e.target.value)} /></Field>
          <Field label="Link (optional)" hint="https:// only, e.g. the fee PDF"><input className={inputCls} type="url" value={f.link_url ?? ""} onChange={(e) => setF({ ...f, link_url: e.target.value })} /></Field>
          <div className="sm:col-span-2"><Toggle checked={(f.status ?? "active") === "active"} onChange={(v) => setF({ ...f, status: v ? "active" : "archived" })} label="Aira may use this answer" /></div>
        </div>
        <div className="mt-5 flex justify-end gap-2"><Button variant="ghost" onClick={onCancel}>Cancel</Button><Button onClick={() => onSave({ ...f, keywords: kw.split(",").map((k) => k.trim()).filter(Boolean).slice(0, 20) })} disabled={f.question.trim().length < 2 || !f.answer.trim()}><Save className="h-4 w-4" />Save answer</Button></div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Notices
// ---------------------------------------------------------------------------
interface Notice { id?: string; title: string; body: string; category: string; priority: string; publish_at?: string; expires_at?: string | null; audience_roles?: string[]; visibility?: string; link_url?: string | null; circular_no?: string | null; status: string; show_in_assistant: boolean }
const toLocal = (iso?: string | null) => (iso ? new Date(new Date(iso).getTime() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 16) : "");
const fromLocal = (v: string) => (v ? new Date(v).toISOString() : null);
function noticeState(n: Notice): [string, "green" | "amber" | "red" | "neutral" | "indigo"] {
  const now = Date.now();
  if (n.status === "archived") return ["Deactivated", "neutral"];
  if (n.status === "draft") return ["Draft", "neutral"];
  if (n.expires_at && new Date(n.expires_at).getTime() <= now) return ["Expired", "neutral"];
  if (n.status === "scheduled" || (n.publish_at && new Date(n.publish_at).getTime() > now)) return ["Scheduled", "indigo"];
  return ["Live", "green"];
}

function NoticesTab({ onChanged }: { onChanged: () => void }) {
  const [items, setItems] = useState<Notice[] | null>(null);
  const [edit, setEdit] = useState<Notice | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(async () => { try { setItems((await portalFetchJson<{ items: Notice[] }>("/api/v1/aira/admin/notices")).items); } catch (e) { setErr(errText(e)); } }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads from the API on mount
  useEffect(() => { void load(); }, [load]);
  const save = async (n: Notice) => {
    setErr(null);
    try {
      const body = { title: n.title, body: n.body, category: n.category, priority: n.priority, publish_at: n.publish_at || undefined, expires_at: n.expires_at || null, visibility: n.visibility ?? "public", link_url: n.link_url || null, circular_no: n.circular_no || null, status: n.status, show_in_assistant: n.show_in_assistant };
      if (n.id) await portalFetchJson(`/api/v1/aira/admin/notices/${n.id}`, { method: "PUT", body }); else await portalFetchJson("/api/v1/aira/admin/notices", { method: "POST", body });
      setEdit(null); await load(); onChanged();
    } catch (e) { setErr(errText(e)); }
  };
  const blank: Notice = { title: "", body: "", category: "general", priority: "normal", status: "published", show_in_assistant: true, visibility: "public" };
  return (
    <>
      <Card title="Notice centre" sub="Publish official notices. When a parent asks “Is school closed tomorrow?” Aira checks the live notices first, marks them as official, and never repeats an expired one."
        action={<Button onClick={() => setEdit(blank)}><Plus className="h-4 w-4" />New notice</Button>}>
        {err ? <p role="alert" className="mb-3 rounded-lg bg-[#FEF3F2] px-3 py-2 text-sm font-semibold text-[#B42318]">{err}</p> : null}
        {items === null ? <div className="h-24 animate-pulse rounded-xl bg-[#F5F6FA]" /> : items.length === 0 ? <Empty>No notices yet.</Empty> : (
          <ul className="divide-y divide-[#EEF0F5]">{items.map((n) => {
            const [label, tone] = noticeState(n);
            return (
              <li key={n.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between">
                <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><Badge tone={tone}>{label}</Badge>{n.priority !== "normal" ? <Badge tone={n.priority === "urgent" ? "red" : "amber"}>{n.priority === "urgent" ? "Urgent" : "Important"}</Badge> : null}<Badge>{noticeCategoryLabel(n.category)}</Badge>{!(n.audience_roles ?? []).includes("all") ? <Badge tone="indigo">Signed-in only</Badge> : null}</div>
                  <p className="mt-1 text-sm font-semibold text-[#202B45]">{n.title}</p>
                  <p className="text-xs text-[#68738A]">{n.publish_at ? new Date(n.publish_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }) : ""}{n.expires_at ? ` → until ${new Date(n.expires_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}` : ""}</p></div>
                <div className="flex shrink-0 gap-2">
                  <Button variant="ghost" small onClick={() => setEdit({ ...n, visibility: (n.audience_roles ?? ["all"]).includes("all") ? "public" : "signed_in" })}>Edit</Button>
                  {n.status !== "archived" ? <Button variant="danger" small onClick={() => void save({ ...n, visibility: (n.audience_roles ?? ["all"]).includes("all") ? "public" : "signed_in", status: "archived" })}>Deactivate</Button> : null}
                </div>
              </li>);
          })}</ul>
        )}
      </Card>
      {edit ? <NoticeEditor n={edit} onCancel={() => setEdit(null)} onSave={(n) => void save(n)} /> : null}
    </>
  );
}

function NoticeEditor({ n: initial, onCancel, onSave }: { n: Notice; onCancel: () => void; onSave: (n: Notice) => void }) {
  const [n, setN] = useState<Notice>(initial);
  const bad = n.expires_at && n.publish_at && new Date(n.expires_at) <= new Date(n.publish_at);
  return (
    <div role="dialog" aria-modal="true" aria-label="Notice" className="fixed inset-0 z-50 flex items-end justify-center bg-[#101828]/45 p-3 backdrop-blur-sm sm:items-center">
      <div className="max-h-[92dvh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl">
        <div className="mb-4 flex items-center justify-between"><h2 className="text-lg font-bold text-[#202B45]">{initial.id ? "Edit notice" : "New notice"}</h2><button type="button" onClick={onCancel} aria-label="Close" className="rounded-lg p-1.5 hover:bg-[#F5F6FA]"><X className="h-5 w-5" /></button></div>
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="sm:col-span-2"><Field label="Title"><input className={inputCls} maxLength={250} value={n.title} onChange={(e) => setN({ ...n, title: e.target.value })} placeholder="School closed tomorrow due to heavy rain" /></Field></div>
          <Field label="Category"><select className={inputCls} value={n.category} onChange={(e) => setN({ ...n, category: e.target.value })}>{NOTICE_CATEGORIES.map(([c, l]) => <option key={c} value={c}>{l}</option>)}</select></Field>
          <div className="flex flex-col gap-1.5"><span className="text-sm font-semibold text-[#202B45]">Priority</span><Segmented label="Priority" value={n.priority} onChange={(v) => setN({ ...n, priority: v })} options={[["normal", "Normal"], ["important", "Important"], ["urgent", "Urgent"]] as const} /></div>
          <div className="sm:col-span-2"><Field label="Notice"><textarea className={inputCls} rows={5} maxLength={20000} value={n.body} onChange={(e) => setN({ ...n, body: e.target.value })} /></Field></div>
          <Field label="Publish from" hint="Leave empty to publish now"><input className={inputCls} type="datetime-local" value={toLocal(n.publish_at)} onChange={(e) => setN({ ...n, publish_at: fromLocal(e.target.value) ?? undefined })} /></Field>
          <Field label="Expires" hint="After this, Aira stops treating it as current" error={bad ? "Expiry must be after the publish time" : null}><input className={inputCls} type="datetime-local" value={toLocal(n.expires_at)} onChange={(e) => setN({ ...n, expires_at: fromLocal(e.target.value) })} /></Field>
          <Field label="Who can see it"><select className={inputCls} value={n.visibility ?? "public"} onChange={(e) => setN({ ...n, visibility: e.target.value })}><option value="public">Everyone (website)</option><option value="signed_in">Only signed-in parents, students & staff</option></select></Field>
          <Field label="Circular number (optional)"><input className={inputCls} maxLength={60} value={n.circular_no ?? ""} onChange={(e) => setN({ ...n, circular_no: e.target.value })} /></Field>
          <div className="sm:col-span-2"><Field label="Attachment or link (optional)" hint="https:// link to a PDF or page"><input className={inputCls} type="url" value={n.link_url ?? ""} onChange={(e) => setN({ ...n, link_url: e.target.value })} /></Field></div>
          <div className="sm:col-span-2"><Toggle checked={n.show_in_assistant} onChange={(v) => setN({ ...n, show_in_assistant: v })} label="Aira may quote this notice" hint={n.priority === "urgent" ? "Urgent notices are also highlighted on Aira's welcome screen" : undefined} /></div>
        </div>
        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <Button variant="ghost" onClick={onCancel}>Cancel</Button>
          <Button variant="ghost" onClick={() => onSave({ ...n, status: "draft" })} disabled={!n.title.trim() || !n.body.trim()}>Save as draft</Button>
          <Button onClick={() => onSave({ ...n, status: "published" })} disabled={!n.title.trim() || !n.body.trim() || !!bad}>{n.publish_at && new Date(n.publish_at) > new Date() ? "Schedule" : "Publish"}</Button>
        </div>
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Safety
// ---------------------------------------------------------------------------
const CAT_LABEL: Record<string, string> = { abuse: "Abusive language", harassment: "Harassment", threat: "Threat", hate: "Hate speech", sexual: "Sexual content", bullying: "Bullying", spam: "Spam", exploit: "Tried to change the rules", privacy_probe: "Asked for a student's details", wrong_answer: "Wrong answer reported", other: "Other" };
function SafetyTab({ draft, set }: { draft: Settings; set: (p: Settings) => void }) {
  const [data, setData] = useState<{ events: any[]; restrictions: any[] } | null>(null);
  const [note, setNote] = useState<Record<string, string>>({});
  const load = useCallback(async () => { setData(await portalFetchJson("/api/v1/aira/admin/safety")); }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads from the API on mount
  useEffect(() => { void load().catch(() => setData({ events: [], restrictions: [] })); }, [load]);
  const review = async (id: string, status: "valid" | "dismissed") => { await portalFetchJson(`/api/v1/aira/admin/safety/events/${id}`, { method: "POST", body: { status } }); await load(); };
  const lift = async (id: string) => { await portalFetchJson(`/api/v1/aira/admin/safety/restrictions/${id}`, { method: "POST", body: { note: note[id] || "Lifted after review", dismiss_flags: true } }); await load(); };
  const open = (data?.events ?? []).filter((e) => e.status === "open");
  return (
    <>
      <Card title="How Aira keeps chats safe" sub="Messages are screened automatically. Serious flags count straight away; milder ones wait for your review. A person is paused temporarily — never banned permanently — only after the number of confirmed flags below, and you can lift it at any time.">
        <div className="grid gap-4 sm:grid-cols-3">
          <Field label="Confirmed flags before a pause"><input className={inputCls} type="number" min={2} max={10} value={draft.report_threshold} onChange={(e) => set({ report_threshold: Number(e.target.value) })} /></Field>
          <Field label="Pause length (hours)"><input className={inputCls} type="number" min={1} max={720} value={draft.restriction_hours} onChange={(e) => set({ restriction_hours: Number(e.target.value) })} /></Field>
          <Field label="Keep chats for (days)" hint="Then deleted automatically"><input className={inputCls} type="number" min={30} max={730} value={draft.retention_days} onChange={(e) => set({ retention_days: Number(e.target.value) })} /></Field>
        </div>
        <div className="mt-3"><Toggle checked={!!draft.notify_admins} onChange={(v) => set({ notify_admins: v })} label="Notify the principal and office" hint="Phone notification when someone is paused, appeals, or requests a callback" /></div>
      </Card>
      <Card title={`Needs review${open.length ? ` (${open.length})` : ""}`} sub="People are shown as short codes, not names or numbers.">
        {data === null ? <div className="h-20 animate-pulse rounded-xl bg-[#F5F6FA]" /> : data.events.length === 0 ? <Empty>Nothing flagged. </Empty> : (
          <ul className="divide-y divide-[#EEF0F5]">{data.events.slice(0, 60).map((e) => (
            <li key={e.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between">
              <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><Badge tone={e.severity === "high" ? "red" : e.severity === "medium" ? "amber" : "neutral"}>{CAT_LABEL[e.category] ?? e.category}</Badge><Badge tone={e.status === "valid" ? "red" : e.status === "dismissed" ? "neutral" : "amber"}>{e.status === "valid" ? "Confirmed" : e.status === "dismissed" ? "Dismissed" : "Open"}</Badge><span className="text-xs text-[#68738A]">{e.subject} · {e.source === "auto" ? "automatic" : "reported"} · {new Date(e.created_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</span></div>
                {e.excerpt ? <p className="mt-1 rounded-lg bg-[#F9FAFB] px-3 py-2 text-sm text-[#344054]">“{e.excerpt}”</p> : null}</div>
              {e.status === "open" ? <div className="flex shrink-0 gap-2">{e.category !== "wrong_answer" ? <Button variant="danger" small onClick={() => void review(e.id, "valid")}>Confirm</Button> : null}<Button variant="ghost" small onClick={() => void review(e.id, "dismissed")}>{e.category === "wrong_answer" ? "Done" : "Dismiss"}</Button></div> : null}
            </li>))}</ul>
        )}
      </Card>
      <Card title="Paused chats" sub="Lifting a pause also dismisses the flags behind it, so they cannot trigger it again.">
        {data === null ? null : data.restrictions.length === 0 ? <Empty>No one is paused.</Empty> : (
          <ul className="divide-y divide-[#EEF0F5]">{data.restrictions.map((r) => (
            <li key={r.id} className="py-3">
              <div className="flex flex-wrap items-center gap-2"><Badge tone={r.status === "active" ? "red" : "neutral"}>{r.status === "active" ? "Paused" : r.status === "lifted" ? "Lifted" : "Ended"}</Badge><span className="text-sm font-semibold text-[#202B45]">{r.subject}</span><span className="text-xs text-[#68738A]">until {new Date(r.ends_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })} · {r.reason}</span></div>
              {r.appeal_text ? <p className="mt-2 rounded-lg bg-[#EFF8FF] px-3 py-2 text-sm text-[#175CD3]"><strong>Appeal:</strong> {r.appeal_text}</p> : null}
              {r.lift_note ? <p className="mt-1 text-xs text-[#68738A]">Note: {r.lift_note}</p> : null}
              {r.status === "active" ? <div className="mt-2 flex flex-col gap-2 sm:flex-row"><input className={inputCls} placeholder="Why are you lifting it? (kept in the audit log)" value={note[r.id] ?? ""} onChange={(e) => setNote({ ...note, [r.id]: e.target.value })} /><Button variant="ghost" onClick={() => void lift(r.id)}>Lift pause</Button></div> : null}
            </li>))}</ul>
        )}
      </Card>
    </>
  );
}

// ---------------------------------------------------------------------------
// Requests (talk to the school)
// ---------------------------------------------------------------------------
const KIND: Record<string, string> = { callback: "Callback", visit: "Campus visit", admission: "Admission enquiry", fees: "Fees", complaint: "Complaint", general: "General" };
function RequestsTab() {
  const [items, setItems] = useState<any[] | null>(null);
  const load = useCallback(async () => { setItems((await portalFetchJson<{ items: any[] }>("/api/v1/aira/admin/handovers")).items); }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads from the API on mount
  useEffect(() => { void load().catch(() => setItems([])); }, [load]);
  const setStatus = async (id: string, status: string) => { await portalFetchJson(`/api/v1/aira/admin/handovers/${id}`, { method: "PATCH", body: { status } }); await load(); };
  return (
    <Card title="Requests from Aira" sub="Parents who asked the school to call them back, book a visit, or follow up on fees or a complaint — always with their consent.">
      {items === null ? <div className="h-20 animate-pulse rounded-xl bg-[#F5F6FA]" /> : items.length === 0 ? <Empty>No requests yet.</Empty> : (
        <ul className="divide-y divide-[#EEF0F5]">{items.map((h) => (
          <li key={h.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-start sm:justify-between">
            <div className="min-w-0"><div className="flex flex-wrap items-center gap-2"><Badge tone={h.kind === "complaint" ? "red" : h.kind === "admission" || h.kind === "visit" ? "indigo" : "neutral"}>{KIND[h.kind] ?? h.kind}</Badge>{h.admission_lead_id ? <Badge tone="green">In admissions</Badge> : null}<span className="text-xs text-[#68738A]">{new Date(h.created_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</span></div>
              <p className="mt-1 text-sm font-semibold text-[#202B45]">{h.contact_name} · <a className="text-[#3D4BB5] underline" href={`tel:${h.phone}`}>{h.phone}</a>{h.child_class ? ` · ${h.child_class}` : ""}</p>
              {h.preferred_time ? <p className="text-xs text-[#68738A]">Best time: {h.preferred_time}</p> : null}{h.message ? <p className="mt-1 text-sm text-[#475467]">{h.message}</p> : null}</div>
            <div className="flex shrink-0 items-center gap-2">
              <a href={`https://wa.me/${String(h.phone).replace(/\D/g, "")}`} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 rounded-xl border border-[#BFE9CF] bg-[#E7F8EE] px-3 py-1.5 text-xs font-semibold text-[#0B6B37]"><Phone className="h-3.5 w-3.5" />WhatsApp<ExternalLink className="h-3 w-3" /></a>
              <select aria-label="Status" className="rounded-xl border border-[#D9DDEA] bg-white px-2 py-1.5 text-xs font-semibold" value={h.status} onChange={(e) => void setStatus(h.id, e.target.value)}><option value="new">New</option><option value="in_progress">In progress</option><option value="closed">Closed</option></select>
            </div>
          </li>))}</ul>
      )}
    </Card>
  );
}

// ---------------------------------------------------------------------------
// Insights
// ---------------------------------------------------------------------------
const TOPIC_NAME: Record<string, string> = { greeting: "Greetings", unknown: "Not answered", moderated: "Blocked by safety", contact: "Contact", calendar: "Calendar & closures", exams: "Exams", records: "Child's records", handover: "Talk to school" };
function InsightsTab({ onAnswer }: { onAnswer: () => void }) {
  const [d, setD] = useState<any | null>(null);
  useEffect(() => { void portalFetchJson("/api/v1/aira/admin/analytics?days=30").then(setD).catch(() => setD({ error: true })); }, []);
  if (!d) return <div className="h-40 animate-pulse rounded-2xl bg-white/70" />;
  if (d.error) return <Card><p className="text-sm text-[#B42318]">Insights could not be loaded.</p></Card>;
  const max = Math.max(1, ...d.daily.map((x: any) => x.questions));
  const totals: [string, number][] = [["Conversations", d.totals.conversations], ["Visitors", d.totals.visitors], ["Questions", d.totals.questions], ["Not answered", d.totals.unanswered], ["Callback requests", d.totals.handovers], ["Admission leads", d.totals.leads], ["Safety flags", d.totals.flagged]];
  return (
    <>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">{totals.map(([l, v]) => <div key={l} className="rounded-2xl border border-[#E6E8F2] bg-white/85 p-4"><p className="text-xs font-semibold text-[#68738A]">{l}</p><p className="mt-1 text-2xl font-bold text-[#202B45]">{v.toLocaleString("en-IN")}</p></div>)}</div>
      <Card title="Questions per day" sub="Last 30 days">
        {d.daily.length === 0 ? <Empty>No questions yet.</Empty> : (
          <svg viewBox={`0 0 ${d.daily.length * 14} 120`} className="h-36 w-full" preserveAspectRatio="none" role="img" aria-label="Questions per day">
            {d.daily.map((x: any, i: number) => { const h = (x.questions / max) * 100, u = (x.unanswered / max) * 100; return <g key={x.day}><title>{`${x.day}: ${x.questions} questions, ${x.unanswered} not answered`}</title><rect x={i * 14 + 2} y={110 - h} width="10" height={h} rx="3" fill="#8B93E8" /><rect x={i * 14 + 2} y={110 - u} width="10" height={u} rx="3" fill="#F79009" /></g>; })}
          </svg>
        )}
        <p className="mt-2 flex gap-4 text-xs text-[#68738A]"><span><svg width="10" height="10" className="mr-1 inline"><rect width="10" height="10" rx="2" fill="#8B93E8" /></svg>Questions</span><span><svg width="10" height="10" className="mr-1 inline"><rect width="10" height="10" rx="2" fill="#F79009" /></svg>Not answered</span></p>
      </Card>
      <div className="grid gap-5 lg:grid-cols-2">
        <Card title="Most asked about">{d.topics.length === 0 ? <Empty>No data yet.</Empty> : <ul className="space-y-2">{d.topics.map(([t, n]: [string, number]) => <li key={t} className="flex items-center justify-between text-sm"><span className="font-semibold text-[#202B45]">{TOPIC_NAME[t] ?? FACT_TOPICS.find(([x]) => x === t)?.[1] ?? noticeCategoryLabel(t)}</span><Badge tone="indigo">{n}</Badge></li>)}</ul>}</Card>
        <Card title="Questions Aira could not answer" sub="Add an answer and Aira will use it straight away." action={<Button variant="soft" small onClick={onAnswer}><Plus className="h-3.5 w-3.5" />Add answers</Button>}>
          {d.unanswered.length === 0 ? <Empty>Nothing unanswered. </Empty> : <ul className="space-y-2">{d.unanswered.map((u: any) => <li key={u.q} className="flex items-center justify-between gap-3 text-sm"><span className="text-[#344054]">{u.q}</span><Badge tone="amber">{u.n}×</Badge></li>)}</ul>}
        </Card>
      </div>
      <p className="text-xs text-[#68738A]">Stored now: {d.stored.sessions.toLocaleString("en-IN")} conversations, {d.stored.messages.toLocaleString("en-IN")} messages (kept for your retention period, then deleted).</p>
    </>
  );
}
