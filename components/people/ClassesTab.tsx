"use client";

import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { Card, btnGhost, btnPrimary, inputCls } from "@/components/admin/ui";
import { parseSectionNames } from "@/lib/academics/sectionNames";

/**
 * Classes and their sections, as the school really runs them: 12A to 12H, or named sections (Ganga, Yamuna).
 * Every call goes to /api/v1/academics (academics:manage is checked there for each change).
 */
type ApiFn = <T>(path: string, init?: RequestInit) => Promise<{ ok: true; data: T } | { ok: false; error: string }>;
type Cls = { id: string; name: string; sort_order?: number };
type Sec = { id: string; name: string; class_id: string };

export function ClassesTab({ api, canEdit }: { api: ApiFn; canEdit: boolean }) {
  const [classes, setClasses] = useState<Cls[] | null>(null);
  const [sections, setSections] = useState<Sec[]>([]);
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());

  const load = useCallback(async () => {
    const [c, s] = await Promise.all([api<{ items: Cls[] }>("/api/v1/academics/classes?limit=200"), api<{ items: Sec[] }>("/api/v1/academics/sections?limit=500")]);
    setClasses(c.ok ? [...c.data.items].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0) || a.name.localeCompare(b.name)) : []);
    setSections(s.ok ? s.data.items : []);
    if (!c.ok) setMsg({ ok: false, text: c.error });
  }, [api]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads from the API on mount
  useEffect(() => { void load(); }, [load]);

  const byClass = useMemo(() => {
    const m = new Map<string, Sec[]>();
    for (const s of sections) m.set(s.class_id, [...(m.get(s.class_id) ?? []), s]);
    for (const list of m.values()) list.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
    return m;
  }, [sections]);

  /** Adds the typed sections to each chosen class; names a class already has are skipped, not errors. */
  async function addTo(classIds: string[], text: string): Promise<boolean> {
    const p = parseSectionNames(text);
    if (!p.ok) { setMsg({ ok: false, text: p.message }); return false; }
    setBusy(true);
    let added = 0, skipped = 0, failed = "";
    for (const cid of classIds) {
      const have = new Set((byClass.get(cid) ?? []).map((s) => s.name.toLowerCase()));
      for (const name of p.names) {
        if (have.has(name.toLowerCase())) { skipped++; continue; }
        const r = await api("/api/v1/academics/sections", { method: "POST", body: JSON.stringify({ class_id: cid, name }) });
        if (r.ok) added++; else failed = r.error;
      }
    }
    setBusy(false);
    await load();
    setMsg(failed ? { ok: false, text: `${added} added. Some could not be added: ${failed}` } : { ok: true, text: `${added} section${added === 1 ? "" : "s"} added${skipped ? `, ${skipped} already there` : ""}.` });
    return !failed;
  }

  async function remove(s: Sec, className: string) {
    if (!window.confirm(`Remove section ${className} ${s.name}? Only an empty section can be removed.`)) return;
    const r = await api(`/api/v1/academics/sections/${s.id}`, { method: "DELETE" });
    setMsg(r.ok ? { ok: true, text: `Section ${className} ${s.name} removed.` } : { ok: false, text: `Could not remove ${className} ${s.name}. It may still have students, teachers or a timetable: move them first.` });
    if (r.ok) await load();
  }

  async function rename(s: Sec, className: string) {
    const next = window.prompt(`New name for ${className} ${s.name}`, s.name)?.trim();
    if (!next || next === s.name) return;
    const p = parseSectionNames(next);
    if (!p.ok || p.names.length !== 1) { setMsg({ ok: false, text: p.ok ? "Type one name." : p.message }); return; }
    const r = await api(`/api/v1/academics/sections/${s.id}`, { method: "PATCH", body: JSON.stringify({ name: p.names[0] }) });
    setMsg(r.ok ? { ok: true, text: `Renamed to ${className} ${p.names[0]}.` } : { ok: false, text: r.error });
    if (r.ok) await load();
  }

  if (classes === null) return <Card><p className="text-sm text-adm-mute">Loading classes…</p></Card>;
  if (classes.length === 0) return <Card><p className="text-sm text-adm-mute">No classes yet. Set up classes from the Students tab first.</p></Card>;

  return (
    <div className="space-y-4">
      {canEdit ? (
        <Card title="Add sections to several classes at once">
          <form className="space-y-3" onSubmit={async (e: FormEvent<HTMLFormElement>) => {
            e.preventDefault();
            const f = e.currentTarget;
            const text = String(new FormData(f).get("names") ?? "");
            if (!picked.size) { setMsg({ ok: false, text: "Tick the classes first." }); return; }
            if (await addTo([...picked], text)) { f.reset(); setPicked(new Set()); }
          }}>
            <fieldset>
              <legend className="mb-2 text-sm font-medium text-adm-ink">Classes</legend>
              <div className="flex flex-wrap gap-2">
                {classes.map((c) => (
                  <label key={c.id} className={`inline-flex cursor-pointer items-center gap-2 rounded-full border px-3 py-1.5 text-sm ${picked.has(c.id) ? "border-adm-navy bg-adm-navy text-white" : "border-adm-line bg-white text-adm-ink"}`}>
                    <input type="checkbox" className="sr-only" checked={picked.has(c.id)} onChange={() => setPicked((s) => { const n = new Set(s); if (n.has(c.id)) n.delete(c.id); else n.add(c.id); return n; })} />
                    {c.name}
                  </label>
                ))}
              </div>
            </fieldset>
            <label className="block text-sm font-medium text-adm-ink">Sections
              <input name="names" required maxLength={300} className={`${inputCls} mt-1 block max-w-md`} placeholder="A-H, or Ganga, Yamuna, Kaveri" />
              <span className="mt-1 block text-xs font-normal text-adm-mute">A range like A-H adds A, B, C… H. Separate your own names with commas. Up to 20 characters each.</span>
            </label>
            <button type="submit" className={btnPrimary} disabled={busy}>{busy ? "Adding…" : "Add sections"}</button>
          </form>
        </Card>
      ) : null}

      {msg ? <p role={msg.ok ? "status" : "alert"} className={`rounded-lg px-3 py-2 text-sm ${msg.ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}>{msg.text}</p> : null}

      <Card title={`Classes and sections (${sections.length} sections)`}>
        <ul className="divide-y divide-adm-line">
          {classes.map((c) => {
            const list = byClass.get(c.id) ?? [];
            return (
              <li key={c.id} className="grid gap-2 py-3 sm:grid-cols-[10rem_minmax(0,1fr)] sm:items-start">
                <p className="pt-1 font-semibold text-adm-navy">{c.name}</p>
                <div className="space-y-2">
                  <div className="flex flex-wrap gap-2">
                    {list.length ? list.map((s) => (
                      <span key={s.id} className="inline-flex items-center rounded-full border border-adm-line bg-white text-sm text-adm-ink">
                        {canEdit ? <button type="button" className="rounded-l-full px-3 py-1 hover:bg-adm-canvas" title="Rename" onClick={() => void rename(s, c.name)}>{s.name}</button> : <span className="px-3 py-1">{s.name}</span>}
                        {canEdit ? <button type="button" aria-label={`Remove section ${c.name} ${s.name}`} className="rounded-r-full border-l border-adm-line px-2 py-1 text-adm-mute hover:bg-red-50 hover:text-red-700" onClick={() => void remove(s, c.name)}>×</button> : null}
                      </span>
                    )) : <span className="text-sm text-adm-mute">No sections yet</span>}
                  </div>
                  {canEdit ? (
                    <form className="flex flex-wrap gap-2" onSubmit={async (e: FormEvent<HTMLFormElement>) => { e.preventDefault(); const f = e.currentTarget; if (await addTo([c.id], String(new FormData(f).get("n") ?? ""))) f.reset(); }}>
                      <label className="sr-only" htmlFor={`add-${c.id}`}>Add sections to {c.name}</label>
                      <input id={`add-${c.id}`} name="n" required maxLength={300} className={`${inputCls} max-w-[14rem] py-1.5`} placeholder="Add: C-H or Ganga" />
                      <button type="submit" className={btnGhost} disabled={busy}>Add</button>
                    </form>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      </Card>
    </div>
  );
}
