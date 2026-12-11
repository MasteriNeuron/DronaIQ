"use client";
import Image from "next/image";
import { useActionState, useState } from "react";
import type { Field } from "@/lib/site/editor/fields";
import type { FormState } from "@/components/admin/ActionForm";

type Json = unknown;
type Obj = Record<string, Json>;
export interface LibraryPhoto { key: string; url: string | null; label: string }

const inp = "mt-1 w-full rounded-lg border border-adm-line bg-white px-2.5 py-1.5 text-sm";
const lab = "block text-xs font-semibold text-adm-navy";

/** Localized text is a plain string or { en, hi }. The form always edits both; empty Hindi is dropped on save. */
const locOf = (v: Json): { en: string; hi: string } => (typeof v === "string" ? { en: v, hi: "" } : v && typeof v === "object" ? { en: String((v as Obj).en ?? ""), hi: String((v as Obj).hi ?? "") } : { en: "", hi: "" });

/** Turns the form state back into block content: empty optional values are removed, single-object groups unwrapped. */
export function cleanContent(fields: Field[], v: Obj, single: Set<string>, prefix: string): Obj {
  const out: Obj = {};
  for (const f of fields) {
    const x = v[f.k];
    if (f.t === "items") {
      const arr = (Array.isArray(x) ? x : []).map((it) => cleanContent(f.of, (it ?? {}) as Obj, single, `${prefix}.${f.k}`)).filter((o) => Object.keys(o).length);
      if (single.has(`${prefix}.${f.k}`)) { if (arr[0]) out[f.k] = arr[0]; } else out[f.k] = arr;
    } else if (f.t === "loc" || f.t === "loclong") {
      const l = locOf(x);
      if (l.en.trim()) out[f.k] = l.hi.trim() ? { en: l.en.trim(), hi: l.hi.trim() } : l.en.trim();
    } else if (f.t === "list") {
      out[f.k] = (Array.isArray(x) ? x : []).map((s) => String(s).trim()).filter(Boolean);
    } else if (f.t === "loclist") {
      out[f.k] = (Array.isArray(x) ? x : []).map(locOf).filter((l) => l.en.trim()).map((l) => (l.hi.trim() ? { en: l.en.trim(), hi: l.hi.trim() } : l.en.trim()));
    } else if (f.t === "bool") {
      if (typeof x === "boolean") out[f.k] = x;
    } else if (typeof x === "string" && x.trim()) out[f.k] = x.trim();
  }
  return out;
}

/** The other way round, for loading saved content into the form. */
export function wrapSingles(fields: Field[], v: Obj, single: Set<string>, prefix: string): Obj {
  const out: Obj = { ...v };
  for (const f of fields) if (f.t === "items") {
    const path = `${prefix}.${f.k}`;
    const raw = single.has(path) ? (v[f.k] ? [v[f.k]] : []) : Array.isArray(v[f.k]) ? (v[f.k] as Json[]) : [];
    out[f.k] = raw.map((it) => wrapSingles(f.of, (it ?? {}) as Obj, single, path));
  }
  return out;
}

function FieldInput({ f, value, onChange, library }: { f: Field; value: Json; onChange: (v: Json) => void; library: LibraryPhoto[] }) {
  if (f.t === "items") {
    const arr = (Array.isArray(value) ? value : []) as Obj[];
    const max = f.max ?? 50;
    const set = (i: number, o: Obj) => onChange(arr.map((x, j) => (j === i ? o : x)));
    const move = (i: number, d: number) => { const a = [...arr]; const j = i + d; if (j < 0 || j >= a.length) return; [a[i], a[j]] = [a[j]!, a[i]!]; onChange(a); };
    return (
      <fieldset className="rounded-xl border border-adm-line bg-adm-canvas/60 p-3">
        <legend className="px-1 text-xs font-semibold text-adm-navy">{f.label} <span className="font-normal text-adm-mute">({arr.length}/{max})</span></legend>
        {f.hint ? <p className="text-xs text-adm-mute">{f.hint}</p> : null}
        <ol className="space-y-3">
          {arr.map((it, i) => (
            <li key={i} className="rounded-lg border border-adm-line bg-white p-3">
              <div className="mb-2 flex items-center gap-2 text-xs text-adm-mute"><b className="text-adm-navy">{f.item ?? "Item"} {i + 1}</b>
                <button type="button" className="ml-auto underline" onClick={() => move(i, -1)} disabled={i === 0}>Up</button>
                <button type="button" className="underline" onClick={() => move(i, 1)} disabled={i === arr.length - 1}>Down</button>
                <button type="button" className="text-red-700 underline" onClick={() => onChange(arr.filter((_, j) => j !== i))}>Remove</button></div>
              <div className="grid gap-3 sm:grid-cols-2">{f.of.map((g) => <div key={g.k} className={g.t === "loclong" || g.t === "long" || g.t === "items" || g.t === "list" || g.t === "loclist" ? "sm:col-span-2" : ""}><FieldInput f={g} value={it[g.k]} onChange={(v) => set(i, { ...it, [g.k]: v })} library={library} /></div>)}</div>
            </li>
          ))}
        </ol>
        {arr.length < max ? <button type="button" className="mt-2 rounded-lg border border-adm-line bg-white px-3 py-1 text-sm font-medium text-adm-navy" onClick={() => onChange([...arr, {}])}>Add {(f.item ?? "item").toLowerCase()}</button> : null}
      </fieldset>
    );
  }
  const head = <span className={lab}>{f.label}{f.hint ? <span className="ml-1 font-normal text-adm-mute">{f.hint}</span> : null}</span>;
  switch (f.t) {
    case "bool":
      return <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={typeof value === "boolean" ? value : (f.def ?? false)} onChange={(e) => onChange(e.target.checked)} />{f.label}</label>;
    case "loc": case "loclong": {
      const l = locOf(value), Tag = f.t === "loclong" ? "textarea" : "input";
      return <div>{head}<div className="grid gap-2 sm:grid-cols-2">
        <Tag className={inp} aria-label={`${f.label} (English)`} placeholder="English" value={l.en} rows={3} onChange={(e) => onChange({ en: e.target.value, hi: l.hi })} />
        <Tag className={inp} aria-label={`${f.label} (Hindi)`} placeholder="हिन्दी (optional)" lang="hi" value={l.hi} rows={3} onChange={(e) => onChange({ en: l.en, hi: e.target.value })} /></div></div>;
    }
    case "list":
      return <label className="block">{head}<textarea className={inp} rows={3} value={(Array.isArray(value) ? value : []).join("\n")} onChange={(e) => onChange(e.target.value.split("\n"))} /></label>;
    case "loclist": {
      const arr = (Array.isArray(value) ? value : []).map(locOf);
      return <div>{head}<p className="text-xs text-adm-mute">One per line. Hindi lines match the English lines.</p><div className="grid gap-2 sm:grid-cols-2">
        <textarea className={inp} rows={4} aria-label={`${f.label} (English)`} placeholder="English" value={arr.map((l) => l.en).join("\n")} onChange={(e) => { const en = e.target.value.split("\n"); onChange(en.map((x, i) => ({ en: x, hi: arr[i]?.hi ?? "" }))); }} />
        <textarea className={inp} rows={4} lang="hi" aria-label={`${f.label} (Hindi)`} placeholder="हिन्दी (optional)" value={arr.map((l) => l.hi).join("\n")} onChange={(e) => { const hi = e.target.value.split("\n"); onChange(arr.map((l, i) => ({ en: l.en, hi: hi[i] ?? "" }))); }} /></div></div>;
    }
    case "image": {
      const cur = typeof value === "string" ? value : "";
      const pic = library.find((p) => p.key === cur);
      return <label className="block">{head}<select className={inp} value={cur} onChange={(e) => onChange(e.target.value)}>
        <option value="">No photo</option>{cur && !pic ? <option value={cur}>{cur.split("/").pop()}</option> : null}{library.map((p) => <option key={p.key} value={p.key}>{p.label}</option>)}</select>
        {pic?.url ? <Image src={pic.url} alt="" width={128} height={80} sizes="128px" className="mt-2 h-20 w-32 rounded-md object-cover" /> : null}</label>;
    }
    case "date":
      return <label className="block">{head}<input type="date" className={inp} value={typeof value === "string" ? value : ""} onChange={(e) => onChange(e.target.value)} /></label>;
    case "long":
      return <label className="block">{head}<textarea className={inp} rows={3} value={typeof value === "string" ? value : ""} onChange={(e) => onChange(e.target.value)} /></label>;
    default:
      return <label className="block">{head}<input className={inp} value={typeof value === "string" ? value : ""} onChange={(e) => onChange(e.target.value)} /></label>;
  }
}

/** One section of a school's site: its fields, an on/off switch and a save button. Saving checks the content on the server. */
export function SectionEditor({ tenantId, blockType, title, fields, initial, enabled, exists, single, library, action }: {
  tenantId: string; blockType: string; title: string; fields: Field[]; initial: Obj; enabled: boolean; exists: boolean; single: string[];
  library: LibraryPhoto[]; action: (s: FormState, f: FormData) => Promise<FormState>;
}) {
  const singles = new Set(single);
  const [v, setV] = useState<Obj>(() => wrapSingles(fields, initial, singles, blockType));
  const [on, setOn] = useState(enabled);
  const [state, run, pending] = useActionState(action, { ok: false, message: "" } as FormState);
  return (
    <details className="rounded-2xl border border-adm-line bg-white" open={false}>
      <summary className="flex cursor-pointer items-center gap-3 px-4 py-3"><b className="text-adm-navy">{title}</b>
        <span className="text-xs text-adm-mute">{exists ? (on ? "Shown" : "Hidden") : "Not on the site yet: saving adds it"}</span></summary>
      <form action={run} className="space-y-4 border-t border-adm-line p-4">
        <input type="hidden" name="tenantId" value={tenantId} /><input type="hidden" name="blockType" value={blockType} />
        <input type="hidden" name="content" value={JSON.stringify(cleanContent(fields, v, singles, blockType))} />
        <input type="hidden" name="enabled" value={String(on)} />
        <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" checked={on} onChange={(e) => setOn(e.target.checked)} />Show this section on the website</label>
        {fields.map((f) => <FieldInput key={f.k} f={f} value={v[f.k]} onChange={(x) => setV((p) => ({ ...p, [f.k]: x }))} library={library} />)}
        <div className="flex items-center gap-3"><button disabled={pending} className="rounded-lg bg-adm-navy px-4 py-2 text-sm font-semibold text-white">{pending ? "Saving…" : `Save ${title.toLowerCase()}`}</button>
          {state.message ? <p role="status" className={`text-sm ${state.ok ? "text-green-700" : "text-red-700"}`}>{state.message}</p> : null}</div>
      </form>
    </details>
  );
}
