"use client";
import { useActionState, useState } from "react";
import type { FormState } from "@/components/admin/ActionForm";

const TYPES = ["image/png", "image/webp", "image/jpeg", "image/avif"];

/**
 * The school uploads its logo: the file goes straight to the school's public folder with a short-lived link
 * (/api/admin/site-media), then `save` records it. A square PNG with a transparent background looks best.
 */
export function LogoUpload({ current, save }: { current: string | null; save: (s: FormState, f: FormData) => Promise<FormState> }) {
  const [st, run, pending] = useActionState(save, {});
  const [busy, setBusy] = useState("");
  const [preview, setPreview] = useState<string | null>(current);
  const [key, setKey] = useState("");

  async function upload(file: File | undefined) {
    setKey("");
    if (!file) return;
    if (!TYPES.includes(file.type)) { setBusy("Use a PNG, WebP, JPG or AVIF file."); return; }
    if (file.size > 2 * 1024 * 1024) { setBusy("The logo must be under 2 MB."); return; }
    setBusy("Uploading…");
    try {
      const r = await fetch("/api/admin/site-media", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ contentType: file.type, size: file.size }) });
      if (!r.ok) throw new Error();
      const s = (await r.json()) as { key: string; url: string; headers: Record<string, string> };
      const put = await fetch(s.url, { method: "PUT", headers: s.headers, body: file });
      if (!put.ok) throw new Error();
      setKey(s.key); setPreview(URL.createObjectURL(file)); setBusy("Uploaded. Press Save logo.");
    } catch { setBusy("Upload failed. Please try again."); }
  }

  return (
    <div className="flex flex-wrap items-center gap-5">
      <div className="grid h-20 w-20 shrink-0 place-items-center overflow-hidden rounded-2xl border border-adm-line bg-white">
        {/* eslint-disable-next-line @next/next/no-img-element -- a local preview or the school's own stored logo */}
        {preview ? <img src={preview} alt="Your school logo" className="h-full w-full object-contain p-1.5" /> : <span className="text-xs text-adm-mute">No logo</span>}
      </div>
      <div className="min-w-0 flex-1 space-y-2">
        <label className="block text-sm font-medium text-adm-ink">Upload a logo
          <input type="file" accept={TYPES.join(",")} className="mt-1 block text-sm" onChange={(e) => void upload(e.target.files?.[0])} />
        </label>
        <p className="text-xs text-adm-mute">A square image works best, ideally a PNG with a transparent background, at least 256 × 256 pixels.</p>
        {busy ? <p className="text-sm text-adm-mute" role="status">{busy}</p> : null}
        <div className="flex flex-wrap items-center gap-2">
          <form action={run}><input type="hidden" name="key" value={key} /><button disabled={!key || pending} className="rounded-lg bg-adm-navy px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Save logo</button></form>
          {current ? <form action={run}><input type="hidden" name="key" value="" /><button disabled={pending} className="rounded-lg border border-adm-line bg-white px-3 py-2 text-sm font-medium text-adm-ink">Remove logo</button></form> : null}
          {st.message ? <p role="status" className={`text-sm ${st.ok ? "text-emerald-700" : "text-red-700"}`}>{st.message}</p> : null}
        </div>
      </div>
    </div>
  );
}
