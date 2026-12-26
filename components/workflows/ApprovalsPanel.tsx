"use client";
import { useCallback, useEffect, useState } from "react";
import { Badge, Card, Empty, btnGhost, btnPrimary, inputCls } from "@/components/admin/ui";

/**
 * Inbox (requests this person may decide) and their own requests. Everything comes from /api/v1/approvals, which
 * resolves the person's roles, grants and scopes on the server: this component only shows what it is given.
 */
interface Item { id: string; kind: string; title: string; status: string; createdAt: string; expiresAt: string; decisionNote: string | null }
const KIND_LABEL: Record<string, string> = { guardian_verification: "Guardian check", student_transfer: "Transfer", promotion: "Promotion", substitution: "Substitute", access_grant: "Temporary access" };
const TONE: Record<string, "neutral" | "ok" | "warn" | "bad"> = { pending: "warn", approved: "ok", rejected: "bad", cancelled: "neutral", expired: "neutral" };
const day = (iso: string) => new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

export function ApprovalsPanel({ tenantId, kinds, canDecide }: { tenantId: string; kinds?: readonly string[]; canDecide: boolean }) {
  const [inbox, setInbox] = useState<Item[] | null>(null);
  const [mine, setMine] = useState<Item[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: "ok" | "bad"; text: string } | null>(null);
  const keep = useCallback((xs: Item[]) => (kinds ? xs.filter((x) => kinds.includes(x.kind)) : xs), [kinds]);

  const load = useCallback(async () => {
    const get = async (view: string) => {
      const r = await fetch(`/api/v1/approvals?view=${view}`, { cache: "no-store", headers: { "x-tenant-id": tenantId } });
      return r.ok ? keep(((await r.json()) as { items: Item[] }).items) : [];
    };
    const [a, b] = await Promise.all([canDecide ? get("inbox") : Promise.resolve([]), get("mine")]);
    setInbox(a); setMine(b);
  }, [canDecide, keep, tenantId]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads from the API on mount
  useEffect(() => { void load(); }, [load]);

  async function decide(id: string, decision: "approved" | "rejected", note: string) {
    setBusy(id); setMsg(null);
    const r = await fetch(`/api/v1/approvals/${id}/decision`, { method: "POST", headers: { "content-type": "application/json", "x-tenant-id": tenantId }, body: JSON.stringify({ decision, note }) });
    const body = (await r.json().catch(() => ({}))) as { message?: string };
    setBusy(null);
    setMsg(r.ok ? { tone: "ok", text: decision === "approved" ? "Approved." : "Rejected." } : { tone: "bad", text: body.message ?? "That could not be saved." });
    await load();
  }

  return (
    <div className="grid gap-4" id="approvals">
      {msg ? <p role="status" className={`rounded-lg px-3 py-2 text-sm ${msg.tone === "ok" ? "bg-emerald-50 text-emerald-800" : "bg-rose-50 text-rose-800"}`}>{msg.text}</p> : null}
      {canDecide ? (
        <Card title={`Waiting for your decision${inbox ? ` (${inbox.length})` : ""}`}>
          {inbox === null ? <p className="text-sm text-adm-mute">Loading…</p> : inbox.length === 0 ? <Empty>Nothing waiting for you.</Empty> : (
            <ul className="divide-y divide-adm-line">
              {inbox.map((x) => <DecisionRow key={x.id} item={x} busy={busy === x.id} onDecide={decide} />)}
            </ul>
          )}
          <p className="mt-3 text-xs text-adm-mute">Requests you raised, or that are about you, never appear here: someone else decides them.</p>
        </Card>
      ) : null}
      <Card title="Your requests">
        {mine === null ? <p className="text-sm text-adm-mute">Loading…</p> : mine.length === 0 ? <Empty>You have not raised any requests.</Empty> : (
          <ul className="divide-y divide-adm-line">
            {mine.map((x) => (
              <li key={x.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2.5 text-sm">
                <Badge>{KIND_LABEL[x.kind] ?? x.kind}</Badge>
                <span className="min-w-0 flex-1 break-words text-adm-ink">{x.title}</span>
                <span className="text-adm-mute">{day(x.createdAt)}</span>
                <Badge tone={TONE[x.status] ?? "neutral"}>{x.status}</Badge>
                {x.decisionNote ? <span className="basis-full text-adm-mute">Note: {x.decisionNote}</span> : null}
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}

function DecisionRow({ item, busy, onDecide }: { item: Item; busy: boolean; onDecide: (id: string, d: "approved" | "rejected", note: string) => void }) {
  const [note, setNote] = useState("");
  return (
    <li className="grid gap-2 py-3">
      <div className="flex flex-wrap items-center gap-2 text-sm">
        <Badge>{KIND_LABEL[item.kind] ?? item.kind}</Badge>
        <span className="min-w-0 flex-1 break-words font-medium text-adm-ink">{item.title}</span>
        <span className="text-adm-mute">raised {day(item.createdAt)} · open until {day(item.expiresAt)}</span>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <label className="sr-only" htmlFor={`note-${item.id}`}>Note for {item.title}</label>
        <input id={`note-${item.id}`} className={`${inputCls} min-w-0 flex-1 sm:max-w-md`} placeholder="Note (optional)" maxLength={1000} value={note} onChange={(e) => setNote(e.target.value)} />
        <button type="button" className={btnPrimary} disabled={busy} onClick={() => onDecide(item.id, "approved", note)}>Approve</button>
        <button type="button" className={btnGhost} disabled={busy} onClick={() => onDecide(item.id, "rejected", note)}>Reject</button>
      </div>
    </li>
  );
}
