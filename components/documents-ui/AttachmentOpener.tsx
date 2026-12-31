"use client";

import { useMemo, useState } from "react";
import { createDocumentsApi } from "./api";
import { Button, Card, ErrorBanner } from "./kit";
import { ATTACHMENT_REASONS } from "./ui-logic";

/**
 * Opens a document that came attached to a message. The link carries only an opaque token; access is checked again for the signed-in person.
 * Nothing is requested until the person presses the button, so a page preview or reload never uses up the link.
 */
export function AttachmentOpener({ token }: { token: string }) {
  const api = useMemo(() => createDocumentsApi(), []);
  const [busy, setBusy] = useState(false);
  const [state, setState] = useState<{ kind: "idle" } | { kind: "opened"; title: string; usesLeft: number; url: string } | { kind: "closed"; reason: string } | { kind: "error"; message: string }>({ kind: "idle" });
  const open = async () => {
    setBusy(true);
    try {
      const r = await api.openAttachment(token);
      if (r.ok) { setState({ kind: "opened", title: r.title, usesLeft: r.uses_left, url: r.url }); window.open(r.url, "_blank", "noopener,noreferrer"); }
      else setState({ kind: "closed", reason: r.reason });
    } catch { setState({ kind: "error", message: "Could not open the document. Check your connection and try again." }); } finally { setBusy(false); }
  };
  return (
    <Card title="Document from the school" description="Sent to you in a message. Only you can open it.">
      {state.kind === "error" ? <div className="mb-3"><ErrorBanner message={state.message} /></div> : null}
      {state.kind === "closed" ? <p role="alert" className="mb-3 text-sm text-[#475569]">{ATTACHMENT_REASONS[state.reason] ?? ATTACHMENT_REASONS.not_found}</p> : null}
      {state.kind === "opened" ? (
        <div className="mb-3 space-y-1"><p className="text-sm font-semibold text-[#202B45]">{state.title}</p>
          <p className="text-xs text-[#64748B]">If it did not open, <a className="font-semibold text-[#0F746C] underline" href={state.url} target="_blank" rel="noopener noreferrer">use this link</a>. It expires in a few minutes. This message link can be used {state.usesLeft} more time{state.usesLeft === 1 ? "" : "s"}.</p></div>
      ) : null}
      {state.kind !== "closed" ? <Button onClick={open} busy={busy}>{state.kind === "opened" ? "Open again" : "Open document"}</Button> : null}
    </Card>
  );
}
