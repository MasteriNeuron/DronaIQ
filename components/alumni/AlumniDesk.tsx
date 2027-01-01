"use client";

import { useCallback, useEffect, useState } from "react";
import raw from "./desk.module.css";
import { classText } from "@/lib/text/classLabel";

const s = raw as Record<string, string>;

interface Row {
  id: string; full_name: string; passing_year: number; last_class: string | null; email: string | null; phone: string | null;
  city: string | null; country: string | null; organisation: string | null; designation: string | null; institution: string | null; field_or_course: string | null;
  linkedin_url: string | null; instagram_url: string | null; scholar_url: string | null; website_url: string | null;
  directory_consent: boolean; willing_to_mentor: boolean; status: "pending" | "verified" | "rejected";
}
const TABS: [Row["status"], string][] = [["pending", "To confirm"], ["verified", "Confirmed"], ["rejected", "Rejected"]];

/** Office list for alumni sign-ups: confirm or reject each one. Phone and email are shown here only, never on the public page. */
export function AlumniDesk() {
  const [tab, setTab] = useState<Row["status"]>("pending");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [q, setQ] = useState("");
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(async (status: Row["status"], query: string) => {
    try {
      const res = await fetch(`/api/v1/alumni?status=${status}&limit=100${query ? `&q=${encodeURIComponent(query)}` : ""}`);
      if (!res.ok) throw new Error("load");
      setRows(((await res.json()) as { items: Row[] }).items);
    } catch { setRows([]); setMsg("Could not load the list. Check the network and try again."); }
  }, []);

  useEffect(() => { const t = setTimeout(() => { void load(tab, q); }, q ? 300 : 0); return () => clearTimeout(t); }, [tab, q, load]);

  async function review(id: string, status: "verified" | "rejected") {
    setBusy(id); setMsg(null);
    try {
      const res = await fetch(`/api/v1/alumni/${id}/review`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ status }) });
      if (!res.ok) throw new Error("review");
      setRows((r) => (r ?? []).filter((x) => x.id !== id));
      setMsg(status === "verified" ? "Confirmed." : "Rejected.");
    } catch { setMsg("That did not save. Please try again."); }
    setBusy(null);
  }

  return (
    <main className={s.wrap}>
      <h1 className={s.h1}>Alumni</h1>
      <div className={s.tabs} role="tablist" aria-label="Alumni status">
        {TABS.map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? s.tabOn : s.tab} onClick={() => { setRows(null); setMsg(null); setTab(k); }}>{l}</button>)}
      </div>
      <label className={s.search}><span className={s.srOnly}>Search by name</span>
        <input className={s.input} type="search" placeholder="Search by name" value={q} onChange={(e) => { setQ(e.target.value); }} />
      </label>
      {msg ? <p role="status" className={s.msg}>{msg}</p> : null}
      {rows === null ? <p className={s.empty}>Loading…</p> : rows.length === 0 ? <p className={s.empty}>Nobody here.</p> : (
        <ul className={s.list}>
          {rows.map((r) => {
            const links: [string, string | null][] = [["LinkedIn", r.linkedin_url], ["Instagram", r.instagram_url], ["Scholar", r.scholar_url], ["Website", r.website_url]];
            return (
              <li key={r.id} className={s.card}>
                <h2 className={s.name}>{r.full_name} <span className={s.yr}>· {r.passing_year}{r.last_class ? ` · ${classText(r.last_class)}` : ""}</span></h2>
                <p className={s.meta}>{[r.phone, r.email, [r.city, r.country].filter(Boolean).join(", ")].filter(Boolean).join(" · ")}</p>
                <p className={s.meta}>{[[r.designation, r.organisation].filter(Boolean).join(", "), [r.field_or_course, r.institution].filter(Boolean).join(", ")].filter(Boolean).join(" · ")}</p>
                <p className={s.meta}>{r.directory_consent ? "Agreed to be listed" : "Does not want to be listed"}{r.willing_to_mentor ? " · Can mentor students" : ""}</p>
                <ul className={s.links}>{links.filter(([, u]) => u).map(([l, u]) => <li key={l}><a href={u as string} target="_blank" rel="noopener noreferrer nofollow">{l}</a></li>)}</ul>
                {tab !== "verified" ? <button className={s.ok} disabled={busy === r.id} onClick={() => void review(r.id, "verified")}>Confirm</button> : null}
                {tab === "pending" ? <button className={s.no} disabled={busy === r.id} onClick={() => void review(r.id, "rejected")}>Reject</button> : null}
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}
