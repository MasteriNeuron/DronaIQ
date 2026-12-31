"use client";

import { useState } from "react";
import { api } from "../api";
import { Banner, Btn, DataTable, EmptyNote, Modal, Panel, ScreenHeader, SelectField, Status, TextAreaField, TextField, useAction, useNotice, useResource, when, type Column } from "../kit";
import { CHANNELS, labelFor } from "@/lib/modules/comms/platform/ui-logic";
import type { Caps, Emergency } from "../types";

type Step = { kind: "approve" | "reject" | "release" | "cancel"; e: Emergency } | null;

export function EmergencyScreen({ caps }: { caps: Caps }) {
  const r = useResource((signal) => api.emergencies({ signal }), []);
  const [open, setOpen] = useState(false), [step, setStep] = useState<Step>(null), [note2, setNote2] = useState("");
  const act = useAction(); const note = useNotice();
  const mine = (e: Emergency) => !!e.created_by && e.created_by === caps.userId;
  const cols: Column<Emergency>[] = [
    { key: "t", header: "Alert", render: (e) => <span className="font-medium text-[#14283F]">{e.title}</span> },
    { key: "sev", header: "Severity", render: (e) => <Status value={e.severity === "critical" ? "critical" : "pending"} label={labelFor(e.severity)} /> },
    { key: "aud", header: "Audience", render: (e) => labelFor(e.audience_type), hideOnMobile: true },
    { key: "ch", header: "Channels", render: (e) => e.channels.map(labelFor).join(", "), hideOnMobile: true },
    { key: "st", header: "Status", render: (e) => <Status value={e.status} /> },
    { key: "at", header: "Raised", render: (e) => when(e.created_at) },
    { key: "do", header: "", render: (e) => (
      <span className="flex flex-wrap gap-1.5">
        {caps.emergencyApprove && e.status === "pending_approval" ? (mine(e) ? <span className="text-xs text-[#64748B]">A different principal must decide.</span> : <><Btn small onClick={() => setStep({ kind: "approve", e })}>Approve</Btn><Btn small variant="secondary" onClick={() => setStep({ kind: "reject", e })}>Reject</Btn></>) : null}
        {caps.emergency && e.status === "approved" ? <Btn small variant="danger" onClick={() => setStep({ kind: "release", e })}>Send now</Btn> : null}
        {caps.emergency && ["pending_approval", "approved", "released"].includes(e.status) ? <Btn small variant="secondary" onClick={() => setStep({ kind: "cancel", e })}>Cancel unsent</Btn> : null}
      </span>) },
  ];
  const run = async () => {
    if (!step) return; const { kind, e } = step;
    const ok = await act.run(() => kind === "approve" ? api.decideEmergency(e.id, { approve: true, note: note2 || undefined }) : kind === "reject" ? api.decideEmergency(e.id, { approve: false, note: note2 || undefined })
      : kind === "release" ? api.releaseEmergency(e.id) : api.cancelEmergency(e.id));
    if (ok) { note.say(kind === "release" ? "Sent. Delivery is on the Delivery history tab." : kind === "cancel" ? "Cancelled. Messages that had not gone out were stopped." : kind === "approve" ? "Approved. It can now be sent." : "Rejected."); setStep(null); setNote2(""); r.reload(); }
  };
  return (
    <>
      <ScreenHeader title="Emergency alerts" description="An urgent notice to guardians. One principal raises it; a different principal approves it; then it can be sent. Nothing goes out before both steps."
        actions={caps.emergency ? <Btn variant="danger" onClick={() => setOpen(true)}>Raise an alert</Btn> : null} />
      {note.node}{r.error ? <Banner tone="error">{r.error}</Banner> : null}{act.error ? <Banner tone="error" onClose={act.clear}>{act.error}</Banner> : null}
      <Panel title="Alerts"><DataTable columns={cols} rows={r.data?.items ?? []} rowKey={(e) => e.id} loading={r.loading} caption="Emergency alerts" empty={<EmptyNote>No alerts have been raised.</EmptyNote>} /></Panel>
      {open ? <Raise onClose={() => setOpen(false)} onDone={() => { setOpen(false); note.say("Raised. A different principal must approve it before it can be sent."); r.reload(); }} /> : null}
      {step ? (
        <Modal size="sm" title={{ approve: "Approve this alert?", reject: "Reject this alert?", release: "Send to guardians now?", cancel: "Cancel unsent messages?" }[step.kind]} onClose={() => setStep(null)}
          footer={<><Btn variant="secondary" onClick={() => setStep(null)}>Back</Btn><Btn variant={step.kind === "release" || step.kind === "reject" ? "danger" : "primary"} busy={act.busy} onClick={run}>Confirm</Btn></>}>
          <p className="text-sm font-semibold text-[#14283F]">{step.e.title}</p>
          {step.kind === "release" ? <p className="mt-2 text-sm text-[#334155]">This goes to every guardian in the audience at once, ignoring quiet hours. It cannot be recalled.</p> : null}
          {step.kind === "approve" || step.kind === "reject" ? <div className="mt-3"><TextField label="Note (optional)" value={note2} onChange={setNote2} maxLength={500} /></div> : null}
        </Modal>
      ) : null}
    </>
  );
}

function Raise({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [title, setTitle] = useState(""), [body, setBody] = useState(""), [severity, setSeverity] = useState("high"), [aud, setAud] = useState("all_school");
  const [cls, setCls] = useState(""), [sec, setSec] = useState(""), [channels, setChannels] = useState<string[]>(["in_app", "push"]);
  const [shown, setShown] = useState(false); const act = useAction();
  const e: Record<string, string> = {};
  if (!title.trim()) e.title = "Give the alert a title."; if (!body.trim()) e.body = "Say what guardians should know and do.";
  if (aud === "class_section" && !cls.trim()) e.cls = "Enter the class."; if (channels.length === 0) e.channels = "Choose at least one channel.";
  const submit = async () => {
    setShown(true); if (Object.keys(e).length) return;
    if (await act.run(() => api.createEmergency({ title: title.trim(), body: body.trim(), severity, audience_type: aud, audience_filter: aud === "class_section" ? { class_label: cls.trim(), section: sec.trim() } : {}, channels }))) onDone();
  };
  return (
    <Modal size="lg" title="Raise an emergency alert" description="It stays pending until a different principal approves it." onClose={onClose} footer={<><Btn variant="secondary" onClick={onClose}>Close</Btn><Btn variant="danger" busy={act.busy} onClick={submit}>Raise alert</Btn></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        {act.error ? <div className="sm:col-span-2"><Banner tone="error" onClose={act.clear}>{act.error}</Banner></div> : null}
        <TextField label="Title" required value={title} onChange={setTitle} maxLength={160} error={shown ? e.title : undefined} />
        <SelectField label="Severity" value={severity} onChange={setSeverity} options={[{ value: "high", label: "High" }, { value: "critical", label: "Critical" }]} />
        <div className="sm:col-span-2"><TextAreaField label="Message" required rows={4} value={body} onChange={setBody} maxLength={1000} error={shown ? e.body : undefined} hint="Short and plain. This is the whole text guardians receive." /></div>
        <SelectField label="Who" value={aud} onChange={setAud} options={[{ value: "all_school", label: "Every guardian" }, { value: "class_section", label: "One class and section" }]} />
        {aud === "class_section" ? <><TextField label="Class" required value={cls} onChange={setCls} error={shown ? e.cls : undefined} /><TextField label="Section" value={sec} onChange={setSec} hint="Leave empty if the class has no sections." /></> : null}
        <fieldset className="sm:col-span-2"><legend className="mb-1 text-xs font-semibold text-[#334155]">Channels</legend>
          <div className="flex flex-wrap gap-x-4 gap-y-1.5">{CHANNELS.map((c) => <label key={c} className="flex items-center gap-1.5 text-sm"><input type="checkbox" checked={channels.includes(c)} onChange={() => setChannels((s) => (s.includes(c) ? s.filter((x) => x !== c) : [...s, c]))} />{labelFor(c)}</label>)}</div>
          {shown && e.channels ? <p className="mt-1 text-xs text-[#DC2626]">{e.channels}</p> : null}
        </fieldset>
      </div>
    </Modal>
  );
}
