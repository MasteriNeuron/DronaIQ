"use client";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { Badge, Field, btnGhost, btnPrimary, inputCls } from "./ui";

export interface BridgeItem { id: string; title: string; subtitle: string; status: string; canRotate: boolean; canToggle?: boolean; canRevoke?: boolean }
export interface BridgeConfig {
  createKind: "tally_create" | "adms_register" | "gps_create";
  rotateKind: "tally_rotate" | "adms_rotate" | "gps_rotate";
  revokeKind?: "tally_revoke" | "gps_revoke";
  fields: { name: string; label: string; placeholder?: string; pattern?: string }[];
  createLabel: string;
  /** Receiver address shown next to the one-time credential. `{token}` and `{origin}` are substituted in the browser. */
  endpoint: string; endpointNote: string;
}
interface Issued { id: string; name: string; credential: string }

/**
 * Credentials are fetched with an explicit same-origin POST (no-store JSON) and kept only in this component's memory:
 * they are never part of a page render, an RSC payload or a server-action result, and vanish on dismiss or navigation.
 */
export function BridgeManager({ items, config, canManage, emptyText }: { items: BridgeItem[]; config: BridgeConfig; canManage: boolean; emptyText: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [issued, setIssued] = useState<Issued | null>(null);
  const [error, setError] = useState(""); const [copied, setCopied] = useState(false); const [busy, setBusy] = useState(false);

  async function send(body: Record<string, string>) {
    setError(""); setBusy(true);
    try {
      const r = await fetch("/api/admin/credentials", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), cache: "no-store" });
      const j = await r.json().catch(() => ({}));
      if (!r.ok) { setError(j.error ?? "That did not work."); return; }
      setIssued(j.credential ?? null); setCopied(false);
      start(() => router.refresh());
    } finally { setBusy(false); }
  }
  const url = issued ? config.endpoint.replace("{origin}", typeof location === "undefined" ? "" : location.origin).replace("{token}", issued.credential) : "";
  return (
    <div className="space-y-4">
      {issued ? (
        <div role="alert" className="rounded-xl border-2 border-adm-gold bg-amber-50 p-4 text-sm">
          <p className="font-semibold text-adm-navy">Copy this now. It is shown only once.</p>
          <p className="mt-1 text-xs text-adm-mute">{config.endpointNote} If it is lost, rotate it to get a new one.</p>
          <code className="mt-2 block break-all rounded-lg bg-white p-2 text-xs" data-testid="issued-credential">{issued.credential}</code>
          <code className="mt-2 block break-all rounded-lg bg-white p-2 text-xs text-adm-mute">{url}</code>
          <div className="mt-3 flex gap-2">
            <button type="button" className={btnPrimary} onClick={async () => { await navigator.clipboard.writeText(url || issued.credential); setCopied(true); }}>{copied ? "Copied" : "Copy"}</button>
            <button type="button" className={btnGhost} onClick={() => setIssued(null)}>I have saved it</button>
          </div>
        </div>
      ) : null}
      {error ? <p role="alert" className="text-sm text-red-700">{error}</p> : null}
      {items.length === 0 ? <p className="text-sm text-adm-mute">{emptyText}</p> : (
        <ul className="divide-y divide-adm-line">
          {items.map((it) => (
            <li key={it.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
              <div className="min-w-0"><div className="font-medium">{it.title}</div><div className="text-xs text-adm-mute">{it.subtitle}</div></div>
              <div className="flex items-center gap-1.5">
                <Badge tone={it.status === "active" ? "ok" : "bad"}>{it.status}</Badge>
                {canManage && it.status === "active" && it.canRotate ? <button type="button" disabled={busy || pending} className={btnGhost} onClick={() => confirm("Rotate this key? The old key stops working immediately.") && send({ kind: config.rotateKind, id: it.id })}>Rotate</button> : null}
                {canManage && it.canToggle ? <button type="button" disabled={busy || pending} className={btnGhost} onClick={() => send({ kind: (it.status === "active" ? "adms_disable" : "adms_enable"), id: it.id })}>{it.status === "active" ? "Disable" : "Enable"}</button> : null}
                {canManage && it.canRevoke && config.revokeKind && it.status === "active" ? <button type="button" disabled={busy || pending} className={btnGhost + " !text-red-700"} onClick={() => confirm("Revoke permanently?") && send({ kind: config.revokeKind!, id: it.id })}>Revoke</button> : null}
              </div>
            </li>
          ))}
        </ul>
      )}
      {canManage ? (
        <form className="grid gap-3 border-t border-adm-line pt-4 sm:grid-cols-[repeat(auto-fit,minmax(10rem,1fr))] sm:items-end" onSubmit={(e) => {
          e.preventDefault();
          const form = e.currentTarget; const fd = new FormData(form); const body: Record<string, string> = { kind: config.createKind };
          for (const f of config.fields) body[f.name] = String(fd.get(f.name) ?? "");
          void send(body).then(() => form.reset());
        }}>
          {config.fields.map((f) => <Field key={f.name} label={f.label}><input name={f.name} required placeholder={f.placeholder} pattern={f.pattern} className={inputCls} autoComplete="off" /></Field>)}
          <button type="submit" disabled={busy || pending} className={btnPrimary}>{config.createLabel}</button>
        </form>
      ) : <p className="text-xs text-adm-mute">Only the principal can create or rotate keys.</p>}
    </div>
  );
}
