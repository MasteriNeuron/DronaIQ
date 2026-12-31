"use client";

import { useState } from "react";
import { api } from "../api";
import { Banner, Btn, DataTable, EmptyNote, Modal, Panel, ScreenHeader, SelectField, Status, TextField, useAction, useNotice, useResource, type Column } from "../kit";
import { CHANNELS, labelFor } from "@/lib/modules/comms/platform/ui-logic";
import type { Caps, MyContacts, QuotaRow } from "../types";

const CATS = ["all", "transactional", "service", "promotional"] as const;

export function SettingsScreen({ caps }: { caps: Caps }) {
  const mine = useResource((signal) => api.mine({ signal }), []);
  const quotas = useResource((signal) => api.quotas({ signal }), []);
  const act = useAction(); const note = useNotice();
  const [adding, setAdding] = useState(false), [verifying, setVerifying] = useState<string | null>(null), [code, setCode] = useState(""), [editQ, setEditQ] = useState<QuotaRow | null>(null), [limit, setLimit] = useState("");
  const [audit, setAudit] = useState<string>("");
  const m: MyContacts | null = mine.data;
  const optedIn = (ch: string, cat: string) => m?.preferences.find((p) => p.channel === ch && p.category === cat)?.opted_in;
  const toggle = async (ch: string, cat: string, next: boolean) => { if (m && await act.run(() => api.setPreference({ owner_kind: "user", owner_id: m.owner_id, channel: ch, category: cat, opted_in: next }))) { note.say(next ? "Opted in." : "Opted out. Messages already waiting were stopped."); mine.reload(); } };
  const sendCode = async (id: string) => { if (await act.run(() => api.contactCode(id))) { setVerifying(id); setCode(""); note.say("A six-digit code was sent to that contact."); } };
  const verify = async () => { if (!verifying) return; const r = await act.run(() => api.verifyContact(verifying, { code })); if (r) { if (r.verified) { note.say("Verified."); setVerifying(null); mine.reload(); } else act.setError("That code was not right or has expired. Ask for a new code."); } };
  const revoke = async (id: string) => { if (await act.run(() => api.revokeContact(id))) { note.say("Contact removed. Messages waiting for it were stopped."); mine.reload(); } };
  const cols: Column<MyContacts["contacts"][number]>[] = [
    { key: "c", header: "Channel", render: (c) => labelFor(c.channel) }, { key: "v", header: "Contact", render: (c) => c.value_masked }, { key: "s", header: "Status", render: (c) => <Status value={c.status} /> },
    { key: "do", header: "", render: (c) => c.status === "revoked" ? null : <span className="flex gap-1.5">{c.status !== "verified" ? <Btn small variant="secondary" busy={act.busy} onClick={() => sendCode(c.id)}>Send code</Btn> : null}<Btn small variant="ghost" onClick={() => revoke(c.id)}>Remove</Btn></span> },
  ];
  const qcols: Column<QuotaRow>[] = [
    { key: "c", header: "Channel", render: (q) => labelFor(q.channel) }, { key: "u", header: "Used today", align: "right", render: (q) => q.used },
    { key: "l", header: "Daily limit", align: "right", render: (q) => `${q.daily_limit}${q.is_default ? " (default)" : ""}` },
    { key: "do", header: "", render: (q) => caps.emergencyApprove ? <Btn small variant="secondary" onClick={() => { setEditQ(q); setLimit(String(q.daily_limit)); }}>Change</Btn> : null },
  ];
  return (
    <>
      <ScreenHeader title="Limits and my settings" description="The school's daily limit per channel, your own contacts and consent, and a check that the audit trail has not been altered." />
      {note.node}{mine.error ? <Banner tone="error">{mine.error}</Banner> : null}{act.error && !verifying ? <Banner tone="error" onClose={act.clear}>{act.error}</Banner> : null}
      {caps.manage ? <Panel title="Daily limits" description="A channel stops accepting new messages at its limit, except critical alerts. Limits reset at midnight India time.">
        <DataTable columns={qcols} rows={quotas.data?.items ?? []} rowKey={(q) => q.channel} loading={quotas.loading} caption="Daily limits" empty={<EmptyNote>No limits.</EmptyNote>} />
      </Panel> : null}
      <Panel title="My contacts" description="An email or phone number is used for messages only after you verify it with a code." action={<Btn small onClick={() => setAdding(true)}>Add contact</Btn>}>
        <DataTable columns={cols} rows={m?.contacts ?? []} rowKey={(c) => c.id} loading={mine.loading} caption="My contacts" empty={<EmptyNote>You have no email or phone on file for messages.</EmptyNote>} />
      </Panel>
      <Panel title="My consent" description="Choose what you want to receive. “Everything” stops all messages on that channel, including urgent ones on email, SMS and WhatsApp.">
        <div className="overflow-x-auto"><table className="min-w-full text-left text-sm"><caption className="sr-only">Consent by channel</caption>
          <thead className="border-b border-[#E2E8F0] text-xs uppercase tracking-wide text-[#64748B]"><tr><th scope="col" className="px-3 py-2">Channel</th>{CATS.map((c) => <th key={c} scope="col" className="px-3 py-2">{c === "all" ? "Everything" : labelFor(c)}</th>)}</tr></thead>
          <tbody className="divide-y divide-[#EEF2F6]">{CHANNELS.map((ch) => (
            <tr key={ch}><th scope="row" className="px-3 py-2 font-medium">{labelFor(ch)}</th>{CATS.map((cat) => {
              const v = optedIn(ch, cat); const on = cat === "all" ? v !== false : cat === "promotional" ? v === true : v !== false;
              return <td key={cat} className="px-3 py-2"><label className="flex items-center gap-1.5"><input type="checkbox" checked={on} disabled={act.busy} onChange={(e) => toggle(ch, cat, e.target.checked)} aria-label={`${labelFor(ch)} ${cat}`} /><span className="text-xs text-[#64748B]">{on ? "On" : "Off"}</span></label></td>;
            })}</tr>))}</tbody></table></div>
      </Panel>
      <Panel title="Quiet hours" description="SMS, WhatsApp and push wait until quiet hours end. Urgent alerts ignore them. The default is 9 pm to 9 am.">
        <QuietHours current={m?.quiet_hours ?? null} ownerId={m?.owner_id ?? ""} onSaved={() => { note.say("Quiet hours saved."); mine.reload(); }} />
      </Panel>
      {caps.manage ? <Panel title="Audit trail" description="Every change here is recorded in a chain; the check recomputes it.">
        <div className="flex flex-wrap items-center gap-3"><Btn variant="secondary" busy={act.busy} onClick={async () => { const r = await act.run(() => api.verifyAudit()); if (r) setAudit(r.intact ? `Intact: ${r.checked} entries checked.` : `The chain is broken at entry ${r.first_broken_seq}.`); }}>Check the audit trail</Btn>
          {audit ? <span role="status" className={`text-sm ${audit.startsWith("Intact") ? "text-[#15803D]" : "text-[#DC2626]"}`}>{audit}</span> : null}</div>
      </Panel> : null}
      {adding ? <AddContact ownerId={m?.owner_id ?? ""} onClose={() => setAdding(false)} onDone={(id) => { setAdding(false); mine.reload(); void sendCode(id); }} /> : null}
      {verifying ? (
        <Modal size="sm" title="Enter the code" description="The six-digit code was sent to that contact and expires in ten minutes." onClose={() => setVerifying(null)} footer={<><Btn variant="secondary" onClick={() => setVerifying(null)}>Close</Btn><Btn busy={act.busy} disabled={!/^\d{6}$/.test(code)} onClick={verify}>Verify</Btn></>}>
          {act.error ? <div className="mb-3"><Banner tone="error" onClose={act.clear}>{act.error}</Banner></div> : null}
          <TextField label="Code" value={code} onChange={(v) => setCode(v.replace(/\D/g, "").slice(0, 6))} inputMode="numeric" maxLength={6} />
        </Modal>
      ) : null}
      {editQ ? (
        <Modal size="sm" title={`${labelFor(editQ.channel)} daily limit`} onClose={() => setEditQ(null)} footer={<><Btn variant="secondary" onClick={() => setEditQ(null)}>Close</Btn><Btn busy={act.busy} disabled={!/^\d{1,7}$/.test(limit)} onClick={async () => { if (await act.run(() => api.setQuota({ channel: editQ.channel, daily_limit: Number(limit) }))) { setEditQ(null); note.say("Limit saved."); quotas.reload(); } }}>Save</Btn></>}>
          <TextField label="Messages per day" value={limit} onChange={setLimit} inputMode="numeric" hint="Only a principal can change this." />
        </Modal>
      ) : null}
    </>
  );
}

function QuietHours({ current, ownerId, onSaved }: { current: { starts_at: string; ends_at: string } | null; ownerId: string; onSaved: () => void }) {
  const [s, setS] = useState((current?.starts_at ?? "21:00").slice(0, 5)), [e, setE] = useState((current?.ends_at ?? "09:00").slice(0, 5)); const act = useAction();
  return (
    <div className="flex flex-wrap items-end gap-3">
      <TextField label="From" type="time" value={s} onChange={setS} /><TextField label="Until" type="time" value={e} onChange={setE} />
      <Btn busy={act.busy} disabled={!ownerId} onClick={async () => { if (await act.run(() => api.setQuietHours({ owner_kind: "user", owner_id: ownerId, starts_at: s, ends_at: e }))) onSaved(); }}>Save</Btn>
      {act.error ? <p className="w-full text-sm text-[#DC2626]" role="alert">{act.error}</p> : null}
      <p className="w-full text-xs text-[#64748B]">{current ? `Last set: ${current.starts_at.slice(0, 5)} to ${current.ends_at.slice(0, 5)} (India time).` : "Using the default: 9 pm to 9 am, India time."}</p>
    </div>
  );
}

function AddContact({ ownerId, onClose, onDone }: { ownerId: string; onClose: () => void; onDone: (id: string) => void }) {
  const [channel, setChannel] = useState("email"), [value, setValue] = useState(""); const [shown, setShown] = useState(false); const act = useAction();
  const bad = channel === "email" ? !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(value.trim()) : !/^\+?[0-9 ]{10,15}$/.test(value.trim());
  const submit = async () => { setShown(true); if (bad || !ownerId) return; const r = await act.run(() => api.addContact({ owner_kind: "user", owner_id: ownerId, channel, value: value.trim() })); if (r) onDone(r.id); };
  return (
    <Modal size="sm" title="Add a contact" onClose={onClose} footer={<><Btn variant="secondary" onClick={onClose}>Close</Btn><Btn busy={act.busy} onClick={submit}>Add and send code</Btn></>}>
      <div className="space-y-4">
        {act.error ? <Banner tone="error" onClose={act.clear}>{act.error}</Banner> : null}
        <SelectField label="Channel" value={channel} onChange={setChannel} options={[{ value: "email", label: "Email" }, { value: "sms", label: "SMS" }, { value: "whatsapp", label: "WhatsApp" }]} />
        <TextField label={channel === "email" ? "Email address" : "Mobile number"} required value={value} onChange={setValue} type={channel === "email" ? "email" : "tel"} error={shown && bad ? "Check the format." : undefined} />
      </div>
    </Modal>
  );
}
