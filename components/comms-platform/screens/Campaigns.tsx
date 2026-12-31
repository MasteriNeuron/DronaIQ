"use client";

import { useMemo, useState } from "react";
import { api } from "../api";
import { Banner, Btn, DataTable, EmptyNote, Modal, Panel, ScreenHeader, SelectField, Status, TextField, useAction, useNotice, useResource, when, type Column } from "../kit";
import { CAMPAIGN_CATEGORIES, CHANNELS, STAFF_ROLES, audienceFilter, checkCampaign, istToIso, labelFor, missingVariables, variablesToPayload, isMoneyVar, type AudienceType, type CampaignDraft } from "@/lib/modules/comms/platform/ui-logic";
import type { Caps, Campaign } from "../types";

const EMPTY: CampaignDraft = { name: "", template_key: "", category: "service", channels: ["in_app"], audience_type: "all_guardians", class_label: "", section: "", role: "", send_mode: "now", send_at: "", variables: {} };
const AUDIENCES: AudienceType[] = ["all_guardians", "class_guardians", "all_staff", "staff_role"];

export function CampaignsScreen({ caps }: { caps: Caps }) {
  const list = useResource((signal) => api.campaigns({ signal }), []);
  const tpl = useResource((signal) => api.templates({ signal }), []);
  const [open, setOpen] = useState(false), [cancelling, setCancelling] = useState<Campaign | null>(null);
  const act = useAction(); const note = useNotice();
  const cols: Column<Campaign>[] = [
    { key: "name", header: "Campaign", render: (c) => <span className="font-medium text-[#14283F]">{c.name}</span> },
    { key: "aud", header: "Audience", render: (c) => `${labelFor(c.audience_type)}${c.audience_filter.class_label ? ` · ${c.audience_filter.class_label}${c.audience_filter.section ? " " + c.audience_filter.section : ""}` : c.audience_filter.role ? ` · ${labelFor(c.audience_filter.role)}` : ""} (${c.recipients})` },
    { key: "ch", header: "Channels", render: (c) => c.channels.map(labelFor).join(", "), hideOnMobile: true },
    { key: "at", header: "Sends", render: (c) => when(c.send_at) },
    { key: "st", header: "Status", render: (c) => <Status value={c.status} /> },
    { key: "pr", header: "Progress", render: (c) => Object.entries(c.progress).map(([k, v]) => `${v} ${labelFor(k).toLowerCase()}`).join(", ") || "—", hideOnMobile: true },
    { key: "do", header: "", render: (c) => caps.manage && c.status === "scheduled" && (c.progress.queued ?? 0) > 0 ? <Btn small variant="secondary" onClick={() => setCancelling(c)}>Cancel unsent</Btn> : null },
  ];
  const cancel = async () => { if (!cancelling) return; const r = await act.run(() => api.cancelCampaign(cancelling.id)); if (r) { note.say(`Cancelled. ${r.unsent_cancelled} message(s) that had not gone out were stopped.`); setCancelling(null); list.reload(); } };
  return (
    <>
      <ScreenHeader title="Scheduled and bulk messages" description="Pick a message, an audience and a time. The school's own records decide who receives it; each person's consent, quiet hours and limits still apply."
        actions={caps.manage ? <Btn onClick={() => setOpen(true)}>New campaign</Btn> : null} />
      {note.node}{list.error ? <Banner tone="error">{list.error}</Banner> : null}{act.error ? <Banner tone="error" onClose={act.clear}>{act.error}</Banner> : null}
      <Panel title="Campaigns">
        <DataTable columns={cols} rows={list.data?.items ?? []} rowKey={(c) => c.id} loading={list.loading} caption="Campaigns" empty={<EmptyNote>No campaigns yet. Create one to send a notice to a class, all guardians or staff.</EmptyNote>} />
      </Panel>
      {open ? <NewCampaign templates={tpl.data} onClose={() => setOpen(false)} onDone={(m) => { setOpen(false); note.say(m); list.reload(); }} /> : null}
      {cancelling ? (
        <Modal size="sm" title="Cancel unsent messages?" onClose={() => setCancelling(null)} footer={<><Btn variant="secondary" onClick={() => setCancelling(null)}>Keep sending</Btn><Btn variant="danger" busy={act.busy} onClick={cancel}>Cancel unsent</Btn></>}>
          <p className="text-sm text-[#334155]">“{cancelling.name}” will stop. Messages already sent cannot be taken back.</p>
        </Modal>
      ) : null}
    </>
  );
}

function NewCampaign({ templates, onClose, onDone }: { templates: { items: import("../types").TemplateVersion[]; defaults: import("../types").SystemTemplate[] } | null; onClose: () => void; onDone: (m: string) => void }) {
  const [d, setD] = useState<CampaignDraft>(EMPTY);
  const [shown, setShown] = useState(false);
  const act = useAction();
  // A message a school can send: its own approved version, or a platform default. A campaign uses the template's declared variables.
  const choices = useMemo(() => {
    const m = new Map<string, { key: string; vars: string[]; channels: Set<string>; subject: string | null; body: string }>();
    for (const t of templates?.defaults ?? []) { const x = m.get(t.template_key) ?? { key: t.template_key, vars: t.variable_keys, channels: new Set<string>(), subject: t.subject, body: t.body }; x.channels.add(t.channel); m.set(t.template_key, x); }
    for (const t of (templates?.items ?? []).filter((v) => v.status === "approved")) { const x = m.get(t.template_key) ?? { key: t.template_key, vars: t.variable_keys, channels: new Set<string>(), subject: t.subject, body: t.body }; x.channels.add(t.channel); x.vars = t.variable_keys; x.subject = t.subject; x.body = t.body; m.set(t.template_key, x); }
    return [...m.values()].sort((a, b) => a.key.localeCompare(b.key));
  }, [templates]);
  const chosen = choices.find((c) => c.key === d.template_key);
  const chk = checkCampaign(d), missing = chosen ? missingVariables(chosen.vars, d.variables) : [];
  const set = <K extends keyof CampaignDraft>(k: K, v: CampaignDraft[K]) => setD((s) => ({ ...s, [k]: v }));
  const toggle = (c: string) => set("channels", d.channels.includes(c) ? d.channels.filter((x) => x !== c) : [...d.channels, c]);
  const submit = async () => {
    setShown(true);
    if (!chk.ok || missing.length > 0 || !chosen) return;
    const r = await act.run(() => api.createCampaign({ name: d.name.trim(), template_key: d.template_key, category: d.category, channels: d.channels, locale: "en", variables: variablesToPayload(chosen.vars, d.variables),
      audience_type: d.audience_type, audience_filter: audienceFilter(d), send_at: d.send_mode === "later" ? istToIso(d.send_at) : null }));
    if (r) onDone(`Scheduled for ${r.recipients} recipient(s): ${r.messages} message(s) will go out ${d.send_mode === "later" ? "at the chosen time" : "now"}.`);
  };
  return (
    <Modal size="lg" title="New campaign" description="Nothing is sent until you confirm. People who have opted out or have no verified contact are skipped, and the history shows why." onClose={onClose}
      footer={<><Btn variant="secondary" onClick={onClose}>Close</Btn><Btn busy={act.busy} onClick={submit}>{d.send_mode === "later" ? "Schedule" : "Send now"}</Btn></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        {act.error ? <div className="sm:col-span-2"><Banner tone="error" onClose={act.clear}>{act.error}</Banner></div> : null}
        <TextField label="Campaign name" required value={d.name} onChange={(v) => set("name", v)} maxLength={120} error={shown ? chk.errors.name : undefined} />
        <SelectField label="Message" required value={d.template_key} onChange={(v) => setD((s) => ({ ...s, template_key: v, variables: {} }))} placeholder="Choose a message" error={shown ? chk.errors.template_key : undefined}
          options={choices.map((c) => ({ value: c.key, label: c.key }))} hint="Add or approve wording under Templates." />
        {chosen ? <div className="rounded-lg bg-slate-50 p-3 text-xs text-[#334155] sm:col-span-2"><p className="font-semibold">{chosen.subject ?? "(no subject)"}</p><p className="mt-1 whitespace-pre-wrap">{chosen.body}</p></div> : null}
        {chosen?.vars.map((k) => (
          <TextField key={k} label={isMoneyVar(k) ? `${labelFor(k.replace("_paise", ""))} (rupees)` : labelFor(k)} required value={d.variables[k] ?? ""} inputMode={isMoneyVar(k) ? "decimal" : "text"}
            onChange={(v) => set("variables", { ...d.variables, [k]: v })} error={shown && missing.includes(k) ? "Fill this in." : undefined} />
        ))}
        <SelectField label="Kind of message" value={d.category} onChange={(v) => set("category", v)} options={CAMPAIGN_CATEGORIES.map((c) => ({ value: c, label: labelFor(c) }))} hint="Promotional messages go only to people who opted in." />
        <fieldset className="min-w-0"><legend className="mb-1 text-xs font-semibold text-[#334155]">Channels <span className="text-[#DC2626]" aria-hidden="true">*</span></legend>
          <div className="flex flex-wrap gap-x-4 gap-y-1.5">{CHANNELS.map((c) => <label key={c} className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={d.channels.includes(c)} onChange={() => toggle(c)} />{labelFor(c)}</label>)}</div>
          {shown && chk.errors.channels ? <p className="mt-1 text-xs text-[#DC2626]">{chk.errors.channels}</p> : <p className="mt-1 text-xs text-[#64748B]">A channel with no approved template for this message holds those messages back.</p>}
        </fieldset>
        <SelectField label="Who receives it" required value={d.audience_type} onChange={(v) => set("audience_type", v as AudienceType)} options={AUDIENCES.map((a) => ({ value: a, label: labelFor(a) }))} />
        {d.audience_type === "class_guardians" ? <><TextField label="Class" required value={d.class_label} onChange={(v) => set("class_label", v)} placeholder="Class 5" error={shown ? chk.errors.class_label : undefined} /><TextField label="Section (optional)" value={d.section} onChange={(v) => set("section", v)} placeholder="A" /></> : null}
        {d.audience_type === "staff_role" ? <SelectField label="Role" required value={d.role} onChange={(v) => set("role", v)} placeholder="Choose a role" options={STAFF_ROLES.map((r) => ({ value: r, label: labelFor(r) }))} error={shown ? chk.errors.role : undefined} /> : null}
        <SelectField label="When" value={d.send_mode} onChange={(v) => set("send_mode", v as "now" | "later")} options={[{ value: "now", label: "Send now" }, { value: "later", label: "Schedule for later" }]} />
        {d.send_mode === "later" ? <TextField label="Send at (India time)" type="datetime-local" required value={d.send_at} onChange={(v) => set("send_at", v)} error={shown ? chk.errors.send_at : undefined} hint="Up to 90 days ahead." /> : null}
      </div>
    </Modal>
  );
}
