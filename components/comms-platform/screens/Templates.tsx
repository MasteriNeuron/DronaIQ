"use client";

import { useMemo, useState } from "react";
import { api } from "../api";
import { Banner, Btn, DataTable, EmptyNote, Modal, Panel, ScreenHeader, SelectField, Status, TextAreaField, TextField, useAction, useNotice, useResource, when, type Column } from "../kit";
import { CHANNELS, labelFor } from "@/lib/modules/comms/platform/ui-logic";
import type { Caps, SystemTemplate, TemplateVersion } from "../types";

interface Row { id: string; key: string; channel: string; locale: string; version: number; status: string; category: string; subject: string | null; body: string; vars: string[]; own: boolean; createdBy?: string; at?: string | null }
const placeholders = (text: string): string[] => [...new Set([...text.matchAll(/\{\{\s*([a-z][a-z0-9_]*)\s*\}\}/g)].map((m) => m[1]!))];

export function TemplatesScreen({ caps }: { caps: Caps }) {
  const r = useResource((signal) => api.templates({ signal }), []);
  const [open, setOpen] = useState<Row | null>(null), [adding, setAdding] = useState<Partial<Row> | null>(null);
  const act = useAction(); const note = useNotice();
  const rows: Row[] = useMemo(() => [
    ...(r.data?.items ?? []).map((t: TemplateVersion) => ({ id: t.id, key: t.template_key, channel: t.channel, locale: t.locale, version: t.version, status: t.status, category: t.category, subject: t.subject, body: t.body, vars: t.variable_keys, own: true, createdBy: t.created_by, at: t.created_at })),
    ...(r.data?.defaults ?? []).map((t: SystemTemplate) => ({ id: `sys:${t.template_key}:${t.channel}:${t.locale}`, key: t.template_key, channel: t.channel, locale: t.locale, version: t.version, status: "approved", category: t.category, subject: t.subject, body: t.body, vars: t.variable_keys, own: false })),
  ].sort((a, b) => a.key.localeCompare(b.key) || a.channel.localeCompare(b.channel) || b.version - a.version), [r.data]);
  const cols: Column<Row>[] = [
    { key: "k", header: "Message", render: (x) => <span className="break-all font-medium text-[#14283F]">{x.key}</span> },
    { key: "c", header: "Channel", render: (x) => labelFor(x.channel) },
    { key: "v", header: "Version", render: (x) => (x.own ? `v${x.version}` : "Platform default") },
    { key: "s", header: "Status", render: (x) => <Status value={x.status} /> },
    { key: "w", header: "Kind", render: (x) => labelFor(x.category), hideOnMobile: true },
  ];
  const approve = async (x: Row) => { if (await act.run(() => api.approveTemplate(x.id))) { note.say("Approved. It replaces the earlier approved version from now on."); setOpen(null); r.reload(); } };
  return (
    <>
      <ScreenHeader title="Templates" description="Each message's wording per channel. A new version is approved by a different person, then replaces the old one. Where a school has no version, the platform default is used."
        actions={caps.manage ? <Btn onClick={() => setAdding({})}>New version</Btn> : null} />
      {note.node}{r.error ? <Banner tone="error">{r.error}</Banner> : null}{act.error ? <Banner tone="error" onClose={act.clear}>{act.error}</Banner> : null}
      <Panel title="All messages"><DataTable columns={cols} rows={rows} rowKey={(x) => x.id} loading={r.loading} caption="Templates" onRowClick={setOpen} empty={<EmptyNote>No templates.</EmptyNote>} /></Panel>
      {open ? (
        <Modal size="lg" title={open.key} description={`${labelFor(open.channel)} · ${open.own ? `version ${open.version}` : "platform default"} · ${labelFor(open.category)}`} onClose={() => setOpen(null)}
          footer={<>
            {caps.manage && open.own && open.status === "draft" ? (open.createdBy === caps.userId ? <span className="mr-auto text-xs text-[#64748B]">A different person must approve your draft.</span> : <Btn busy={act.busy} onClick={() => approve(open)}>Approve</Btn>) : null}
            {caps.manage ? <Btn variant="secondary" onClick={() => { setAdding({ key: open.key, channel: open.channel, category: open.category, subject: open.subject, body: open.body, vars: open.vars }); setOpen(null); }}>Start a new version from this</Btn> : null}
            <Btn variant="secondary" onClick={() => setOpen(null)}>Close</Btn></>}>
          {open.subject ? <p className="text-sm font-semibold text-[#14283F]">{open.subject}</p> : null}
          <p className="mt-2 whitespace-pre-wrap rounded-lg bg-slate-50 p-3 text-sm text-[#334155]">{open.body}</p>
          <p className="mt-3 text-xs text-[#64748B]">Fills in: {open.vars.length ? open.vars.map((v) => `{{${v}}}`).join(", ") : "nothing"}{open.at ? ` · written ${when(open.at)}` : ""}</p>
        </Modal>
      ) : null}
      {adding ? <NewVersion seed={adding} onClose={() => setAdding(null)} onDone={() => { setAdding(null); note.say("Saved as a draft. A different person approves it before it is used."); r.reload(); }} /> : null}
    </>
  );
}

function NewVersion({ seed, onClose, onDone }: { seed: Partial<Row>; onClose: () => void; onDone: () => void }) {
  const [key, setKey] = useState(seed.key ?? ""), [channel, setChannel] = useState(seed.channel ?? "in_app"), [category, setCategory] = useState(seed.category ?? "service");
  const [subject, setSubject] = useState(seed.subject ?? ""), [body, setBody] = useState(seed.body ?? "");
  const [shown, setShown] = useState(false); const act = useAction();
  const vars = useMemo(() => placeholders(`${subject} ${body}`), [subject, body]);
  const errors: Record<string, string> = {};
  if (!/^[a-z][a-z0-9_.]{1,63}$/.test(key)) errors.key = "Use lower-case letters, digits, dots and underscores, for example fees.reminder.";
  if (!body.trim()) errors.body = "Write the message.";
  if (channel === "email" && !subject.trim()) errors.subject = "An email needs a subject.";
  const submit = async () => {
    setShown(true); if (Object.keys(errors).length) return;
    if (await act.run(() => api.createTemplate({ template_key: key, channel, locale: "en", category, subject: subject.trim() || null, body: body.trim(), variable_keys: vars }))) onDone();
  };
  return (
    <Modal size="lg" title="New template version" description="Put {{name}} where a value is filled in. Every placeholder is required when the message is sent." onClose={onClose} footer={<><Btn variant="secondary" onClick={onClose}>Close</Btn><Btn busy={act.busy} onClick={submit}>Save draft</Btn></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        {act.error ? <div className="sm:col-span-2"><Banner tone="error" onClose={act.clear}>{act.error}</Banner></div> : null}
        <TextField label="Message key" required value={key} onChange={setKey} maxLength={64} error={shown ? errors.key : undefined} disabled={!!seed.key} />
        <SelectField label="Channel" value={channel} onChange={setChannel} options={CHANNELS.map((c) => ({ value: c, label: labelFor(c) }))} disabled={!!seed.key} />
        <SelectField label="Kind" value={category} onChange={setCategory} options={["transactional", "service", "promotional", "critical", "authentication"].map((c) => ({ value: c, label: labelFor(c) }))} />
        <TextField label="Subject" value={subject} onChange={setSubject} maxLength={200} error={shown ? errors.subject : undefined} hint="Used as the email subject and the notification title." />
        <div className="sm:col-span-2"><TextAreaField label="Message" required rows={6} value={body} onChange={setBody} maxLength={5000} error={shown ? errors.body : undefined} /></div>
        <p className="text-xs text-[#64748B] sm:col-span-2">Fills in: {vars.length ? vars.map((v) => `{{${v}}}`).join(", ") : "nothing"}</p>
      </div>
    </Modal>
  );
}
