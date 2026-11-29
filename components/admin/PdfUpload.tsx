"use client";
import { useState } from "react";

/** Uploads a PDF straight to Backblaze B2 with a short-lived presigned URL, then exposes the object key as a hidden form field. */
export function PdfUpload({ name = "documentKey" }: { name?: string }) {
  const [key, setKey] = useState(""); const [msg, setMsg] = useState(""); const [busy, setBusy] = useState(false);
  async function onPick(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]; if (!file) return;
    setMsg(""); setKey("");
    if (file.type !== "application/pdf") { setMsg("Please choose a PDF file."); return; }
    if (file.size > 15 * 1024 * 1024) { setMsg("The PDF must be under 15 MB."); return; }
    setBusy(true);
    try {
      const r = await fetch("/api/admin/upload-url", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ size: file.size }) });
      if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error ?? "Upload is not available.");
      const signed = (await r.json()) as { key: string; url: string; headers: Record<string, string> };
      const put = await fetch(signed.url, { method: "PUT", headers: signed.headers, body: file });
      if (!put.ok) throw new Error("The upload did not complete. Please try again.");
      setKey(signed.key); setMsg("Uploaded. Save the row to attach it.");
    } catch (err) { setMsg(err instanceof Error ? err.message : "Upload failed."); }
    finally { setBusy(false); }
  }
  return (
    <div className="text-sm">
      <input type="file" accept="application/pdf" onChange={onPick} aria-label="Upload self-attested PDF" className="block w-full text-xs file:mr-3 file:rounded-md file:border-0 file:bg-adm-navy file:px-3 file:py-1.5 file:text-white" />
      <input type="hidden" name={name} value={key} />
      {busy ? <span className="text-xs text-adm-mute">Uploading…</span> : msg ? <span role="status" className="text-xs text-adm-mute">{msg}</span> : null}
    </div>
  );
}
