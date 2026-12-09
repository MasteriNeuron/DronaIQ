"use client";

import { useCallback, useEffect, useState } from "react";
import raw from "./desk.module.css";

const styles = raw as Record<string, string>;
const MAX_PHOTO = 8 * 1024 * 1024;
const TYPES = ["image/jpeg", "image/png", "image/webp"];

export interface DeskClass { id: string; name: string; sections: Array<{ id: string; name: string }> }
export interface DeskTerm { id: string; name: string }
interface Person { id: string; name: string; number: string | null; subtitle: string | null; card: { id: string; code: string; has_photo: boolean } | null }
type Kind = "student" | "staff";

const api = async (url: string, init?: RequestInit) => {
  const res = await fetch(url, { cache: "no-store", ...init, headers: { ...(init?.body ? { "content-type": "application/json" } : {}), ...(init?.headers ?? {}) } });
  const body = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  return { ok: res.ok, status: res.status, body };
};

/** Sends a picture to private storage and returns its key, or a plain-words problem. */
async function uploadPrivate(file: File): Promise<string> {
  const signed = await api("/api/media/upload-url", { method: "POST", body: JSON.stringify({ contentType: file.type, size: file.size, visibility: "private" }) });
  if (!signed.ok || !signed.body) return "Could not start the upload.";
  const { key, url, headers } = signed.body as { key: string; url: string; headers: Record<string, string> };
  try {
    const put = await fetch(url, { method: "PUT", headers, body: file });
    if (!put.ok) return "The upload failed. Try again.";
  } catch { return "The upload failed. Check the network and try again."; }
  return key;
}

/** Office screen: see who has a card and a photo, issue the missing cards, add photos, and open the print pages. */
export function CardsDesk({ classes, terms, hasLogo = false }: { classes: DeskClass[]; terms: DeskTerm[]; hasLogo?: boolean }) {
  const [logo, setLogo] = useState(hasLogo);
  const [logoNote, setLogoNote] = useState<string | null>(null);
  const [kind, setKind] = useState<Kind>("student");
  const [classId, setClassId] = useState(classes[0]?.id ?? "");
  const [sectionId, setSectionId] = useState("");
  const [termId, setTermId] = useState(terms[0]?.id ?? "");
  const [people, setPeople] = useState<Person[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; bad?: boolean } | null>(null);
  const [rowNote, setRowNote] = useState<Record<string, string>>({});

  const sections = classes.find((c) => c.id === classId)?.sections ?? [];
  const query = kind === "staff" ? "kind=staff" : `kind=student&class_id=${classId}${sectionId ? `&section_id=${sectionId}` : ""}`;

  const load = useCallback(async () => {
    if (kind === "student" && !classId) { setPeople([]); return; }
    const out = await api(`/api/v1/credentials/roster?${query}`);
    if (!out.ok) { setNote({ text: out.status === 401 || out.status === 403 ? "You do not have access to this screen." : "Could not load the list. Try again.", bad: true }); setPeople([]); return; }
    setPeople((out.body?.items as Person[]) ?? []);
  }, [kind, classId, query]);

  useEffect(() => {
    const t = setTimeout(() => { setPeople(null); setNote(null); void load(); }, 0);
    return () => clearTimeout(t);
  }, [load]);

  const missing = (people ?? []).filter((p) => !p.card);
  const withPhoto = (people ?? []).filter((p) => p.card?.has_photo).length;

  async function issue(type: "student" | "staff" | "exam_seat", ids: string[], label: string) {
    if (!ids.length) return;
    setBusy(true); setNote(null);
    const out = await api("/api/v1/credentials/bulk", { method: "POST", body: JSON.stringify({ subject_type: type, subject_ids: ids.slice(0, 500) }) });
    setBusy(false);
    if (!out.ok) { setNote({ text: "Could not issue the cards. Nothing was changed for the people not listed. Try again.", bad: true }); return; }
    setNote({ text: `${label}: ${out.body?.issued ?? 0} issued, ${out.body?.already_had ?? 0} already had one.` });
    await load();
  }

  async function addPhoto(p: Person, file: File | undefined) {
    if (!file || !p.card) return;
    const say = (t: string) => setRowNote((r) => ({ ...r, [p.id]: t }));
    if (!TYPES.includes(file.type)) return say("Use a JPG, PNG or WebP picture.");
    if (file.size > MAX_PHOTO) return say("The picture is larger than 8 MB.");
    say("Uploading…");
    const up = await uploadPrivate(file);
    if (typeof up !== "string" || !up.startsWith("tenants/")) return say(typeof up === "string" ? up : "The upload failed. Try again.");
    const key = up;
    const saved = await api(`/api/v1/credentials/${p.card.id}/photo`, { method: "PUT", body: JSON.stringify({ photo_storage_key: key }) });
    if (!saved.ok) return say("The picture uploaded but could not be attached. Try again.");
    say("Photo saved.");
    await load();
  }

  async function addLogo(file: File | undefined) {
    if (!file) return;
    if (!TYPES.includes(file.type)) return setLogoNote("Use a JPG, PNG or WebP picture.");
    if (file.size > MAX_PHOTO) return setLogoNote("The picture is larger than 8 MB.");
    setLogoNote("Uploading…");
    const up = await uploadPrivate(file);
    if (!up.startsWith("tenants/")) return setLogoNote(up);
    const saved = await api("/api/v1/credentials/logo", { method: "PUT", body: JSON.stringify({ logo_storage_key: up }) });
    if (!saved.ok) return setLogoNote("The logo uploaded but could not be saved. Try again.");
    setLogo(true); setLogoNote("Logo saved. It prints on every card.");
  }

  const printHref = kind === "staff" ? "/portal/print/cards/staff-all" : `/portal/print/cards/class/${classId}${sectionId ? `?section=${sectionId}` : ""}`;
  const admitHref = `/portal/print/cards/admit/${termId}/${classId}${sectionId ? `?section=${sectionId}` : ""}`;

  return (
    <div className={styles.page}>
      <main className={styles.wrap}>
        <div>
          <h1 className={styles.title}>ID and admit cards</h1>
          <p className={styles.lead}>Issue cards, add photos, then print. Hindi and English print on every card.</p>
        </div>

        <section className={styles.panel} aria-label="School logo">
          <div className={styles.tags}>
            <span className={`${styles.tag} ${logo ? styles.ok : styles.warn}`}>{logo ? "Logo added" : "No logo yet"}</span>
            <label className={styles.file}>
              {logo ? "Change school logo" : "Add school logo"}
              <input type="file" accept="image/jpeg,image/png,image/webp" aria-label="School logo" onChange={(e) => { void addLogo(e.target.files?.[0]); e.target.value = ""; }} />
            </label>
          </div>
          {logoNote ? <p className={styles.meta} role="status">{logoNote}</p> : null}
        </section>

        <section className={styles.panel} aria-label="Choose people">
          <div className={styles.tabs} role="group" aria-label="Who">
            {(["student", "staff"] as const).map((k) => (
              <button key={k} type="button" aria-pressed={kind === k} className={`${styles.tab} ${kind === k ? styles.tabOn : ""}`} onClick={() => setKind(k)}>{k === "student" ? "Students" : "Staff"}</button>
            ))}
          </div>
          {kind === "student" ? (
            <div className={styles.filters}>
              <label className={styles.field}>Class
                <select className={styles.select} value={classId} onChange={(e) => { setClassId(e.target.value); setSectionId(""); }}>
                  {classes.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
              <label className={styles.field}>Section
                <select className={styles.select} value={sectionId} onChange={(e) => setSectionId(e.target.value)}>
                  <option value="">All sections</option>
                  {sections.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
              </label>
            </div>
          ) : null}
        </section>

        <section className={styles.panel} aria-label="Cards">
          {people === null ? <p className={styles.summary}>Loading…</p> : (
            <p className={styles.summary}>{people.length} {kind === "staff" ? "staff" : "students"} · {people.length - missing.length} with a card · {withPhoto} with a photo</p>
          )}
          <div className={styles.actions}>
            <button type="button" className={styles.btn} disabled={busy || !missing.length} onClick={() => void issue(kind, missing.map((m) => m.id), "ID cards")}>
              {missing.length ? `Issue ${missing.length} missing card${missing.length === 1 ? "" : "s"}` : "Everyone has a card"}
            </button>
            <a className={`${styles.btn} ${styles.btnAlt} ${people && people.length - missing.length ? "" : styles.btnOff}`} href={printHref} target="_blank" rel="noopener" aria-disabled={!people || people.length - missing.length === 0}>Print ID cards</a>
          </div>
          {note ? <p className={`${styles.msg} ${note.bad ? styles.msgBad : ""}`} role="status">{note.text}</p> : null}

          {kind === "student" && terms.length ? (
            <div className={styles.filters}>
              <label className={styles.field}>Exam
                <select className={styles.select} value={termId} onChange={(e) => setTermId(e.target.value)}>
                  {terms.map((t) => <option key={t.id} value={t.id}>{t.name}</option>)}
                </select>
              </label>
              <button type="button" className={`${styles.btn} ${styles.btnAlt}`} disabled={busy || !people?.length} onClick={() => void issue("exam_seat", (people ?? []).map((p) => p.id), "Admit cards")}>Issue admit cards</button>
              <a className={`${styles.btn} ${styles.btnAlt}`} href={admitHref} target="_blank" rel="noopener">Print admit cards</a>
            </div>
          ) : null}

          {people && people.length === 0 ? <p className={styles.empty}>No one found here.</p> : null}
          {people?.length ? (
            <ul className={styles.list}>
              {people.map((p) => (
                <li key={p.id} className={styles.row}>
                  <div className={styles.who}>
                    <p className={styles.name}>{p.name}</p>
                    <p className={styles.meta}>{[p.number, p.subtitle].filter(Boolean).join(" · ")}{p.card ? ` · Card ${p.card.code}` : ""}</p>
                    {rowNote[p.id] ? <p className={styles.meta} role="status">{rowNote[p.id]}</p> : null}
                  </div>
                  <div className={styles.tags}>
                    <span className={`${styles.tag} ${p.card ? styles.ok : styles.warn}`}>{p.card ? "Card issued" : "No card"}</span>
                    {p.card ? <span className={`${styles.tag} ${p.card.has_photo ? styles.ok : styles.warn}`}>{p.card.has_photo ? "Photo added" : "No photo"}</span> : null}
                    <label className={`${styles.file} ${p.card ? "" : styles.fileOff}`}>
                      {p.card?.has_photo ? "Change photo" : "Add photo"}
                      <input type="file" accept="image/jpeg,image/png,image/webp" disabled={!p.card} aria-label={`${p.card?.has_photo ? "Change" : "Add"} photo for ${p.name}`} onChange={(e) => { void addPhoto(p, e.target.files?.[0]); e.target.value = ""; }} />
                    </label>
                  </div>
                </li>
              ))}
            </ul>
          ) : null}
        </section>
      </main>
    </div>
  );
}
