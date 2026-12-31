"use client";

import { useState } from "react";
import { api } from "../api";
import { Banner, Btn, DataTable, EmptyNote, Modal, Pager, Panel, ScreenHeader, SelectField, SearchBox, Status, useAction, useNotice, useResource, useTable, when, type Column } from "../kit";
import { CHANNELS, labelFor, reasonText } from "@/lib/modules/comms/platform/ui-logic";
import type { Caps, OutboxRow } from "../types";

const STATUSES = ["queued", "claimed", "sent", "delivered", "read", "acknowledged", "failed", "dead_letter", "suppressed", "cancelled"] as const;
const FIELDS = ["template_key", "channel", "status", "category", "error_code", "suppress_reason"] as const;

export function HistoryScreen({ caps }: { caps: Caps }) {
  const [status, setStatus] = useState(""), [channel, setChannel] = useState(""), [category, setCategory] = useState("");
  const r = useResource((signal) => api.outbox({ status, channel, category }, { signal }), [status, channel, category]);
  const rows = r.data?.items ?? [];
  const t = useTable(rows as unknown as Record<string, unknown>[], FIELDS, 15);
  const [open, setOpen] = useState<OutboxRow | null>(null);
  const act = useAction(); const note = useNotice();
  const requeue = async (row: OutboxRow) => { if (await act.run(() => api.requeue(row.id))) { note.say("Queued again. It will be sent on the next run."); setOpen(null); r.reload(); } };
  const cols: Column<OutboxRow>[] = [
    { key: "when", header: "Created", render: (x) => when(x.created_at) },
    { key: "msg", header: "Message", render: (x) => <span className="break-all">{x.template_key ?? "Emergency alert"}</span> },
    { key: "ch", header: "Channel", render: (x) => labelFor(x.channel) },
    { key: "cat", header: "Kind", render: (x) => labelFor(x.category), hideOnMobile: true },
    { key: "st", header: "Status", render: (x) => <Status value={x.status} /> },
    { key: "try", header: "Tries", align: "right", render: (x) => `${x.attempts}/${x.max_attempts}`, hideOnMobile: true },
  ];
  return (
    <>
      <ScreenHeader title="Delivery history" description="The latest 200 messages. The text of a message and the person's contact are never shown here." actions={<Btn variant="secondary" small onClick={r.reload}>Refresh</Btn>} />
      {note.node}{r.error ? <Banner tone="error">{r.error}</Banner> : null}{act.error ? <Banner tone="error" onClose={act.clear}>{act.error}</Banner> : null}
      <Panel title="Messages">
        <div className="mb-4 grid gap-3 sm:grid-cols-4">
          <SelectField label="Status" value={status} onChange={setStatus} placeholder="Any" options={STATUSES.map((s) => ({ value: s, label: labelFor(s) }))} />
          <SelectField label="Channel" value={channel} onChange={setChannel} placeholder="Any" options={CHANNELS.map((s) => ({ value: s, label: labelFor(s) }))} />
          <SelectField label="Kind" value={category} onChange={setCategory} placeholder="Any" options={["critical", "transactional", "service", "promotional", "authentication"].map((s) => ({ value: s, label: labelFor(s) }))} />
          <div className="flex items-end"><SearchBox value={t.query} onChange={t.setQuery} placeholder="Search these messages" /></div>
        </div>
        <DataTable columns={cols} rows={t.view.rows as unknown as OutboxRow[]} rowKey={(x) => x.id} loading={r.loading} caption="Messages" onRowClick={setOpen}
          empty={<EmptyNote>{rows.length === 0 ? "No messages match these filters yet." : "No messages match that search."}</EmptyNote>} />
        <Pager p={t.view} onPage={t.setPage} />
      </Panel>
      {open ? (
        <Modal title={open.template_key ?? "Emergency alert"} description={`${labelFor(open.channel)} · ${labelFor(open.category)}`} onClose={() => setOpen(null)}
          footer={<>{caps.manage && ["failed", "dead_letter"].includes(open.status) ? <Btn busy={act.busy} onClick={() => requeue(open)}>Send again</Btn> : null}<Btn variant="secondary" onClick={() => setOpen(null)}>Close</Btn></>}>
          <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2 text-sm">
            <dt className="text-[#64748B]">Status</dt><dd><Status value={open.status} /></dd>
            {open.suppress_reason ? <><dt className="text-[#64748B]">Why held back</dt><dd>{reasonText(open.suppress_reason)}</dd></> : null}
            {open.error_code ? <><dt className="text-[#64748B]">Provider reason</dt><dd>{labelFor(open.error_code)}</dd></> : null}
            <dt className="text-[#64748B]">Tries</dt><dd>{open.attempts} of {open.max_attempts}</dd>
            {open.next_attempt_at && ["queued", "claimed"].includes(open.status) ? <><dt className="text-[#64748B]">Next try</dt><dd>{when(open.next_attempt_at)}</dd></> : null}
            <dt className="text-[#64748B]">Template</dt><dd>{open.template_key ?? "—"}{open.template_version ? ` (version ${open.template_version >= 1000 ? "default" : open.template_version})` : ""}</dd>
            <dt className="text-[#64748B]">Sent</dt><dd>{when(open.sent_at)}</dd>
            <dt className="text-[#64748B]">Delivered</dt><dd>{when(open.delivered_at)}</dd>
            <dt className="text-[#64748B]">Read</dt><dd>{when(open.read_at)}</dd>
            {open.provider ? <><dt className="text-[#64748B]">Provider</dt><dd>{open.provider}</dd></> : null}
            {open.source_type ? <><dt className="text-[#64748B]">Raised by</dt><dd>{labelFor(open.source_type)}</dd></> : null}
          </dl>
          {["failed", "dead_letter"].includes(open.status) && !caps.manage ? <p className="mt-3 text-xs text-[#64748B]">Only a school office account can send a failed message again.</p> : null}
        </Modal>
      ) : null}
    </>
  );
}
