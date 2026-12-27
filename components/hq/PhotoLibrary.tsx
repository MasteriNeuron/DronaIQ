"use client";
import Image from "next/image";
import { useActionState, useState } from "react";
import type { FormState } from "@/components/admin/ActionForm";

export interface LibraryItem { id: string; key: string; url: string | null; album: string; caption: string; alt: string; containsStudents: boolean; consent: boolean; isPublic: boolean; sort: number; /** opens a private file the viewer uploaded */ viewHref?: string }
type Act = (s: FormState, f: FormData) => Promise<FormState>;
const inp = "mt-1 w-full rounded-lg border border-adm-line bg-white px-2.5 py-1.5 text-sm";
const TYPES = ["image/jpeg", "image/png", "image/webp", "image/avif"];

function Fields({ d }: { d?: Partial<LibraryItem> }) {
  return (
    <div className="grid gap-2 sm:grid-cols-3">
      <label className="text-xs font-semibold text-adm-navy">Album<input name="album" className={inp} defaultValue={d?.album} maxLength={40} placeholder="Campus, Events, Sports…" /></label>
      <label className="text-xs font-semibold text-adm-navy">Caption<input name="caption" className={inp} defaultValue={d?.caption} maxLength={120} /></label>
      <label className="text-xs font-semibold text-adm-navy">Describe the photo<input name="alt" className={inp} defaultValue={d?.alt} maxLength={200} required /></label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="containsStudents" defaultChecked={d?.containsStudents ?? true} />Shows students</label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="consent" defaultChecked={d?.consent ?? false} />Parents have given written consent</label>
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" name="isPublic" defaultChecked={d?.isPublic ?? true} />Show on the website</label>
    </div>
  );
}

function Status({ s }: { s: FormState }) {
  return s.message ? <p role="status" className={`text-sm ${s.ok ? "text-green-700" : "text-red-700"}`}>{s.message}</p> : null;
}

function Row({ tenantId, item, update, remove }: { tenantId: string; item: LibraryItem; update: Act; remove: Act }) {
  const [su, runU, pu] = useActionState(update, {});
  const [sd, runD, pd] = useActionState(remove, {});
  return (
    <li className="flex flex-col gap-3 rounded-xl border border-adm-line bg-white p-3 sm:flex-row">
      {item.url ? <Image src={item.url} alt="" width={144} height={96} sizes="144px" className="h-24 w-36 flex-none rounded-lg object-cover" /> : <div className="h-24 w-36 flex-none rounded-lg bg-adm-canvas" />}
      <form action={runU} className="flex-1 space-y-2">
        <input type="hidden" name="tenantId" value={tenantId} /><input type="hidden" name="id" value={item.id} /><input type="hidden" name="sort" value={item.sort} />
        <Fields d={item} />
        <div className="flex flex-wrap items-center gap-3">{item.viewHref ? <a href={item.viewHref} target="_blank" rel="noopener noreferrer" className="text-sm text-adm-navy underline">View private file</a> : null}<button disabled={pu} className="rounded-lg bg-adm-navy px-3 py-1.5 text-sm font-semibold text-white">Save</button>
          <button formAction={runD} disabled={pd} className="text-sm text-red-700 underline">Remove</button><Status s={su.message ? su : sd} /></div>
      </form>
    </li>
  );
}

/**
 * The school's photo library: the gallery strip, album chips and the photo pickers of every section use these photos.
 * Files go straight from the browser to storage with a five-minute signed link; a photo showing students is public only
 * with recorded parental consent (enforced again in the database).
 */
export function PhotoLibrary({ tenantId, items, add, update, remove, uploadUrl = "/api/v1/hq/media/upload-url" }: { tenantId: string; items: LibraryItem[]; add: Act; update: Act; remove: Act; /** where to ask for a short-lived upload link */ uploadUrl?: string }) {
  const [key, setKey] = useState("");
  const [busy, setBusy] = useState("");
  const [sa, runA, pa] = useActionState(add, {});
  async function upload(file: File | undefined) {
    setKey("");
    if (!file) return;
    if (!TYPES.includes(file.type)) { setBusy("Use a JPG, PNG, WebP or AVIF photo."); return; }
    if (file.size > 8 * 1024 * 1024) { setBusy("The photo must be under 8 MB."); return; }
    setBusy("Uploading…");
    try {
      const r = await fetch(uploadUrl, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ tenantId, contentType: file.type, size: file.size }) });
      if (r.status === 403 && ((await r.clone().json().catch(() => null)) as { error?: string } | null)?.error === "mfa_required") { setBusy("Confirm your second sign-in step, then choose the photo again."); return; }
      if (!r.ok) throw new Error();
      const s = (await r.json()) as { key: string; url: string; headers: Record<string, string> };
      const put = await fetch(s.url, { method: "PUT", headers: s.headers, body: file });
      if (!put.ok) throw new Error();
      setKey(s.key); setBusy("Uploaded. Fill in the details and add it.");
    } catch { setBusy("Upload failed. Choose the photo again to retry."); }
  }
  return (
    <section className="space-y-4">
      <form action={runA} className="space-y-3 rounded-2xl border border-adm-line bg-white p-4">
        <input type="hidden" name="tenantId" value={tenantId} /><input type="hidden" name="key" value={key} />
        <label className="block text-sm font-semibold text-adm-navy">New photo<input type="file" accept={TYPES.join(",")} className="mt-1 block text-sm" onChange={(e) => { void upload(e.target.files?.[0]); e.target.value = ""; }} /></label>
        {busy ? <p className="text-sm text-adm-mute">{busy}</p> : null}
        <Fields />
        <div className="flex items-center gap-3"><button disabled={!key || pa} className="rounded-lg bg-adm-navy px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Add to the library</button><Status s={sa} /></div>
      </form>
      <ul className="space-y-3">{items.map((i) => <Row key={i.id} tenantId={tenantId} item={i} update={update} remove={remove} />)}</ul>
    </section>
  );
}
