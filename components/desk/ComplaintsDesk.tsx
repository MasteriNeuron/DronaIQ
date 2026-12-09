"use client";

import { useCallback, useEffect, useState } from "react";
import raw from "./desk.module.css";

const s = raw as Record<string, string>;

type Status = "open" | "acknowledged" | "in_progress" | "resolved" | "closed" | "rejected";
interface Ticket { id: string; ticket_no: string; kind: string; category: string; priority: string; status: Status; confidential: boolean; subject: string; body: string; created_at: string; due_at: string; resolution_note?: string | null; escalation: string }
interface Event { id: string; event: string; from_status: string | null; to_status: string | null; note: string | null; internal: boolean; created_at: string }

const FILTERS: [string, string][] = [["", "All"], ["open", "New"], ["in_progress", "In progress"], ["resolved", "Resolved"]];
const NEXT: Record<Status, [Status, string][]> = {
  open: [["acknowledged", "Acknowledge"], ["in_progress", "Start work"], ["rejected", "Reject"]],
  acknowledged: [["in_progress", "Start work"], ["resolved", "Mark resolved"], ["rejected", "Reject"]],
  in_progress: [["resolved", "Mark resolved"], ["rejected", "Reject"]],
  resolved: [["closed", "Close"], ["in_progress", "Reopen"]],
  closed: [], rejected: [],
};
const LABEL: Record<string, string> = { open: "New", acknowledged: "Seen", in_progress: "In progress", resolved: "Resolved", closed: "Closed", rejected: "Rejected" };
const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
const cat = (c: string) => c.replace(/_/g, " ");

/** Office view of feedback and complaints: the list on the left, the open case on the right. Staff-only notes are marked and never go to the parent. */
export function ComplaintsDesk() {
  const [filter, setFilter] = useState("");
  const [items, setItems] = useState<Ticket[] | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const [detail, setDetail] = useState<{ ticket: Ticket; events: Event[] } | "restricted" | null>(null);
  const [note, setNote] = useState("");
  const [internal, setInternal] = useState(true);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const loadList = useCallback(async (f: string) => {
    try {
      const r = await fetch(`/api/v1/desk/tickets?limit=100${f ? `&status=${f}` : ""}`);
      if (!r.ok) throw new Error("list");
      setItems(((await r.json()) as { items: Ticket[] }).items);
    } catch { setItems([]); setMsg("Could not load the list. Check the network and try again."); }
  }, []);
  const loadOne = useCallback(async (id: string) => {
    try {
      const r = await fetch(`/api/v1/desk/tickets/${id}`);
      if (r.status === 404 || r.status === 403) { setDetail("restricted"); return; }
      if (!r.ok) throw new Error("get");
      setDetail((await r.json()) as { ticket: Ticket; events: Event[] });
    } catch { setDetail(null); setMsg("Could not open that case. Try again."); }
  }, []);

  useEffect(() => { const t = setTimeout(() => { void loadList(filter); }, 0); return () => clearTimeout(t); }, [filter, loadList]);
  useEffect(() => { if (!sel) return; const t = setTimeout(() => { void loadOne(sel); }, 0); return () => clearTimeout(t); }, [sel, loadOne]);

  async function post(path: string, body: unknown, ok: string) {
    setBusy(true); setMsg(null);
    try {
      const r = await fetch(path, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      if (!r.ok) {
        const j = (await r.json().catch(() => ({}))) as { error?: string };
        setMsg(j.error === "resolution_note_required" ? "Write what was done before marking it resolved." : j.error === "conflict" ? "Someone else changed this case. It has been refreshed." : "That did not save. Please try again.");
      } else { setMsg(ok); setNote(""); }
      if (sel) { await loadOne(sel); await loadList(filter); }
    } catch { setMsg("No connection. Please try again."); }
    setBusy(false);
  }

  const t = detail && detail !== "restricted" ? detail.ticket : null;
  return (
    <main className={s.wrap}>
      <h1 className={s.h1}>Feedback and complaints</h1>
      <section aria-label="Cases" className={sel ? s.hideOnSmall : undefined}>
        <div className={s.tabs} role="tablist" aria-label="Filter">
          {FILTERS.map(([k, l]) => <button key={k || "all"} role="tab" aria-selected={filter === k} className={filter === k ? s.tabOn : s.tab} onClick={() => { setItems(null); setFilter(k); }}>{l}</button>)}
        </div>
        {items === null ? <p className={s.empty}>Loading…</p> : items.length === 0 ? <p className={s.empty}>No cases here.</p> : (
          <ul className={s.list}>
            {items.map((i) => (
              <li key={i.id}>
                <button className={`${s.row} ${sel === i.id ? s.rowOn : ""}`} aria-current={sel === i.id} onClick={() => { setMsg(null); setDetail(null); setSel(i.id); }}>
                  <span className={s.rowTop}><span>{i.ticket_no}</span><span>
                    {i.confidential ? <span className={`${s.badge} ${s.conf}`}>Confidential</span> : null}{" "}
                    {i.escalation === "overdue" || i.escalation === "escalated_to_principal" ? <span className={`${s.badge} ${s.bad}`}>Late</span> : i.escalation === "due_soon" ? <span className={`${s.badge} ${s.warn}`}>Due soon</span> : null}{" "}
                    <span className={s.badge}>{LABEL[i.status]}</span></span></span>
                  <p className={s.subj}>{i.subject}</p>
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      <section aria-label="Case" className={s.pane}>
        {sel ? <button className={`${s.btn} ${s.backBtn}`} onClick={() => { setSel(null); setDetail(null); }}>← Back to list</button> : null}
        {msg ? <p role="status" className={s.msg}>{msg}</p> : null}
        {!sel ? <p className={s.empty}>Pick a case from the list.</p> : detail === null ? <p className={s.empty}>Loading…</p> : detail === "restricted" ? (
          <p className={s.restricted}>This case is restricted. Only the principal can read it. / यह मामला सीमित है। केवल प्रधानाचार्य इसे देख सकते हैं।</p>
        ) : t ? (
          <>
            <h2 className={s.paneH}>{t.subject}</h2>
            <p className={s.meta}><span>{t.ticket_no}</span><span>· {t.kind}</span><span>· {cat(t.category)}</span><span>· {t.priority} priority</span><span>· {LABEL[t.status]}</span><span>· due {when(t.due_at)}</span></p>
            <p className={s.body}>{t.body}</p>
            {t.resolution_note ? <p className={s.msg}>Resolution: {t.resolution_note}</p> : null}
            <div className={s.actions}>
              {NEXT[t.status].map(([to, l]) => (
                <button key={to} className={`${s.btn} ${to === "resolved" ? s.btnMain : ""}`} disabled={busy} onClick={() => void post(`/api/v1/desk/tickets/${t.id}/status`, { status: to, ...(note.trim() ? { note: note.trim() } : {}) }, `${l}: done.`)}>{l}</button>
              ))}
            </div>
            <ul className={s.events}>
              {detail.events.map((e) => (
                <li key={e.id} className={`${s.ev} ${e.internal ? s.evInternal : ""}`}>
                  {e.internal ? <span className={s.evTag}>Staff only · </span> : null}
                  <strong>{e.event === "status" ? `${LABEL[e.from_status ?? ""] ?? "New"} → ${LABEL[e.to_status ?? ""] ?? ""}` : e.event === "comment" ? "Note" : e.event === "assigned" ? "Assigned" : "Created"}</strong>
                  {e.note ? <> — {e.note}</> : null} <span>({when(e.created_at)})</span>
                </li>
              ))}
            </ul>
            {t.status !== "closed" && t.status !== "rejected" ? (
              <div>
                <label className={s.check}><input type="checkbox" checked={internal} onChange={(e) => setInternal(e.target.checked)} /> Staff only (the parent will not see it)</label>
                <textarea className={s.input} aria-label="Note" placeholder="Write a note, or what was done" value={note} onChange={(e) => setNote(e.target.value)} maxLength={2000} />
                <button className={`${s.btn} ${s.btnMain}`} disabled={busy || !note.trim()} onClick={() => void post(`/api/v1/desk/tickets/${t.id}/comments`, { note: note.trim(), internal }, "Note saved.")}>Add note</button>
              </div>
            ) : null}
          </>
        ) : null}
      </section>
    </main>
  );
}
