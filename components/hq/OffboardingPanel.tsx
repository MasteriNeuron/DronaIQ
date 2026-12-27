"use client";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { Card, btnGhost, btnPrimary, inputCls } from "@/components/admin/ui";

interface Hold { id: string; reason: string; reference: string; by: string; mine: boolean }
interface Request { id: string; action: string; reason: string; by: string; mine: boolean; decision: string | null; decidedBy: string; used: boolean }
interface Props { tenantId: string; slug: string; status: string; offboarding: { state: string; reason: string; evidence: string; started_at: string } | null; holds: Hold[]; requests: Request[] }

const REFUSED: Record<string, string> = {
  conflict: "Refused. It may need a second person's approval, or a legal hold, the missing retention schedule or the school's current state blocks it.",
  forbidden: "Your role may not do this.",
};
const ACTION: Record<string, string> = { export: "Export", reinstate: "Reinstate", erase: "Erasure" };

export function OffboardingPanel({ tenantId, slug, status, offboarding, holds, requests }: Props) {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const api = `/api/v1/hq/schools/${tenantId}/offboarding`;

  async function post(url: string, body: unknown): Promise<Response | null> {
    setBusy(true); setMessage("");
    try {
      const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      if (r.ok) return r;
      const code = ((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? "";
      setMessage(REFUSED[code] ?? "That did not work. Check the fields and try again.");
    } catch { setMessage("No connection. Try again."); } finally { setBusy(false); }
    return null;
  }

  /** Sends one action with the form's fields, then reloads what is shown. */
  const submit = (extra: Record<string, unknown>) => async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    if (await post(api, { ...Object.fromEntries(new FormData(form)), ...extra })) { form.reset(); router.refresh(); }
  };
  const act = async (body: unknown) => { if (await post(api, body)) router.refresh(); };

  async function download(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const passphrase = String(new FormData(form).get("passphrase"));
    const r = await post(`${api}/export`, { passphrase });
    if (!r) return;
    try {
      const href = URL.createObjectURL(await r.blob());
      const a = Object.assign(document.createElement("a"), { href, download: `${slug}-archive.dqx` });
      a.click(); URL.revokeObjectURL(href); form.reset(); router.refresh();
    } catch { setMessage("The download was cut off. Ask for a new approval and try again."); }
  }

  const field = (label: string, name: string, type = "text", minLength?: number) => (
    <label className="block text-xs font-semibold text-adm-navy">{label}<input name={name} type={type} required minLength={minLength} maxLength={1000} className={inputCls} autoComplete="off" /></label>
  );

  return (
    <div className="space-y-3">
      {message ? <p role="alert" className="text-sm text-red-700">{message}</p> : null}
      <Card title="State">
        <p className="text-sm">{offboarding ? `${offboarding.state.replace("_", " ")} since ${offboarding.started_at.slice(0, 10)}. Reason: ${offboarding.reason}. Evidence: ${offboarding.evidence}` : `Not offboarded. School status: ${status}.`}</p>
        {offboarding ? (
          offboarding.state === "retention" ? null : <button type="button" disabled={busy} className={`${btnGhost} mt-3`} onClick={() => act({ action: "retain" })}>Start retention (keeps everything)</button>
        ) : (
          <form onSubmit={submit({ action: "offboard" })} className="mt-3 space-y-2">
            {field(`Type the subdomain (${slug}) to confirm`, "confirmSlug")}
            {field("Reason", "reason")}
            {field("Evidence, for example the ticket or letter", "evidence")}
            <button disabled={busy} className={btnPrimary}>Switch off access and archive</button>
          </form>
        )}
      </Card>

      <Card title={`Legal holds (${holds.length})`}>
        {holds.map((h) => (
          <form key={h.id} onSubmit={submit({ action: "releaseHold", holdId: h.id })} className="mb-3 space-y-2 border-b border-adm-line pb-3">
            <p className="text-sm">{h.reference}: {h.reason}. Placed by {h.by}.</p>
            {h.mine ? <p className="text-xs text-adm-mute">Someone else has to release this hold.</p> : <>{field("Why it can be released", "reason")}<button disabled={busy} className={btnGhost}>Release hold</button></>}
          </form>
        ))}
        <form onSubmit={submit({ action: "hold" })} className="space-y-2">
          {field("Reason for a new hold", "reason")}
          {field("Case or notice reference", "reference")}
          <button disabled={busy} className={btnGhost}>Place legal hold</button>
        </form>
      </Card>

      {offboarding ? (
        <Card title="Requests and approvals">
          <ul className="space-y-2">
            {requests.map((r) => (
              <li key={r.id} className="flex flex-wrap items-center gap-2 text-sm">
                <span>{ACTION[r.action] ?? r.action}: {r.reason} (asked by {r.by}). {r.decision ? `${r.decision} by ${r.decidedBy}${r.used ? ", used" : ""}` : "Waiting"}</span>
                {!r.decision && !r.mine ? (
                  <>
                    <button type="button" disabled={busy} className={btnGhost} onClick={() => act({ action: "decide", requestId: r.id, approve: true })}>Approve</button>
                    <button type="button" disabled={busy} className={btnGhost} onClick={() => act({ action: "decide", requestId: r.id, approve: false })}>Reject</button>
                  </>
                ) : null}
              </li>
            ))}
          </ul>
          <form onSubmit={submit({ action: "request" })} className="mt-3 space-y-2">
            <label className="block text-xs font-semibold text-adm-navy">Ask for<select name="request" className={inputCls}>
              <option value="export">Export</option><option value="reinstate">Reinstatement</option><option value="erase">Erasure (cannot be approved yet)</option>
            </select></label>
            {field("Reason", "reason")}
            <button disabled={busy} className={btnGhost}>Send for approval</button>
          </form>
        </Card>
      ) : null}

      {offboarding ? (
        <>
          <Card title="Download the archive">
            <p className="mb-2 text-xs text-adm-mute">Works for the person who asked, for 72 hours after approval, once. Records and stored files, encrypted with your passphrase (16 characters or more). It is not stored anywhere: without it the archive cannot be opened.</p>
            <form onSubmit={download} className="space-y-2">{field("Passphrase", "passphrase", "password", 16)}<button disabled={busy} className={btnGhost}>{busy ? "Working…" : "Download encrypted archive"}</button></form>
          </Card>
          <Card title="Reinstate">
            <p className="mb-2 text-xs text-adm-mute">After an approved reinstatement request, the person who asked restores access here.</p>
            <form onSubmit={submit({ action: "reinstate" })} className="space-y-2">{field("Reason", "reason")}<button disabled={busy} className={btnGhost}>Reinstate school</button></form>
          </Card>
        </>
      ) : null}
    </div>
  );
}
