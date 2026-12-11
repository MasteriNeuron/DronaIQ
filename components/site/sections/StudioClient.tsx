"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import type { StudioDesign } from "@/lib/site/sections/catalog";

/** The interactive parts of the section studios. No inline style attributes: positions are set through the CSSOM. */

/** Saves dates as an .ics file the phone's calendar opens. Made in the browser; nothing is sent anywhere. */
export function CalendarDownload({ school, events, label }: { school: string; events: { date: string; title: string }[]; label: string }) {
  const save = () => {
    const esc = (s: string) => s.replace(/[\\;,]/g, (m) => `\\${m}`).replace(/\n/g, " ");
    const out = ["BEGIN:VCALENDAR", "VERSION:2.0", `PRODID:-//${esc(school)}//Events//EN`];
    for (const e of events) { const d = e.date.replace(/-/g, ""); out.push("BEGIN:VEVENT", `UID:${d}-${encodeURIComponent(e.title).slice(0, 40)}@school`, `DTSTAMP:${d}T000000Z`, `DTSTART;VALUE=DATE:${d}`, `SUMMARY:${esc(e.title)}`, "END:VEVENT"); }
    out.push("END:VCALENDAR");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([out.join("\r\n")], { type: "text/calendar" }));
    a.download = "school-events.ics"; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  };
  return <button type="button" className="btn" onClick={save}>{label}</button>;
}

// ------------------------------------------------------------------------------------------------ FAQ (60 designs)
const FAQ_CLASS = ["diary", "desk", "chat", "reader", "folder", "flip", "pin", "time", "cols", "big"];
export function FaqStudio({ items, design, title, hi }: { items: { q: string; a: string }[]; design: StudioDesign; title: string; hi: boolean }) {
  const [q, setQ] = useState(""), [cur, setCur] = useState(0), [open, setOpen] = useState<number[]>([]), [log, setLog] = useState<number[]>([]);
  const list = useMemo(() => items.filter((i) => `${i.q} ${i.a}`.toLowerCase().includes(q.trim().toLowerCase())), [items, q]);
  const v = design.layout, at = Math.min(cur, Math.max(0, list.length - 1));
  const acc = (cls: string) => <div className={cls}>{list.map((d) => <details key={d.q} name="faq"><summary>{d.q}</summary><p>{d.a}</p></details>)}</div>;
  let body;
  if (!list.length) body = <p className="none">{hi ? "कोई मेल नहीं मिला। कोई और शब्द आज़माएँ या विद्यालय को फ़ोन करें।" : "No match. Try another word, or call the school office."}</p>;
  else if (v === 2) body = (
    <div className="chat">
      <div className="asks">{list.map((d) => <button type="button" key={d.q} onClick={() => setLog((l) => [...l, items.indexOf(d)])}>{d.q}</button>)}</div>
      <div className="phone" role="log" aria-live="polite"><div className="m">{hi ? "नमस्ते! कोई प्रश्न चुनें।" : "Hello! Tap a question to see the school's answer."}</div>
        {log.map((k, i) => <div key={i}><div className="m me">{items[k]!.q}</div><div className="m">{items[k]!.a}</div></div>)}</div>
    </div>);
  else if (v === 3) body = (
    <div className="reader"><nav>{list.map((d, i) => <button type="button" key={d.q} aria-current={i === at} onClick={() => setCur(i)}>{d.q}</button>)}</nav><article aria-live="polite">{list[at]!.a}</article></div>);
  else if (v === 4) body = acc("file");
  else if (v === 5) body = (
    <div className="flip">{list.map((d, i) => { const on = open.includes(i); return <button type="button" key={d.q} className={on ? "on" : undefined} aria-pressed={on} onClick={() => setOpen((o) => on ? o.filter((x) => x !== i) : [...o, i])}>{on ? d.a : d.q}</button>; })}</div>);
  else body = acc(FAQ_CLASS[v]!);
  return (
    <section id="faq" className="dq-faq" data-f={design.finish} aria-labelledby="faq-h">
      <div className="mx">
        <h2 id="faq-h">{title}</h2>
        <div className="tools"><input className="q" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder={hi ? "फ़ीस, आयु, बस खोजें" : "Search fees, age, transport"} aria-label={hi ? "प्रश्न खोजें" : "Search questions"} /></div>
        <div className="out">{body}</div>
      </div>
    </section>
  );
}

// ------------------------------------------------------------------------------------------- campus tour (60 designs)
const XY = [[14, 88], [28, 62], [22, 24], [52, 12], [74, 28], [68, 66], [48, 46], [80, 88], [36, 80], [60, 36]];
export function TourStudio({ stops, design, hi }: { stops: { src: string; name: string; text: string }[]; design: StudioDesign; hi: boolean }) {
  const [cur, setCur] = useState(0), [playing, setPlaying] = useState(false);
  const list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => setCur((c) => (c + 1) % stops.length), 3000);
    return () => clearInterval(id);
  }, [playing, stops.length]);
  // the campus-map layout pins each stop on the drawing
  useEffect(() => {
    list.current?.querySelectorAll<HTMLButtonElement>("button").forEach((b, i) => {
      if (design.layout === 3) { b.style.setProperty("left", `${XY[i % XY.length]![0]}%`); b.style.setProperty("top", `${XY[i % XY.length]![1]}%`); }
      else { b.style.removeProperty("left"); b.style.removeProperty("top"); }
    });
  }, [design.layout, stops.length]);
  const s = stops[cur]!;
  return (
    <section id="tour" className="dq-tour" data-l={design.layout} data-f={design.finish} aria-labelledby="tour-h">
      <div className="mx">
        <div className="head"><div><h2 id="tour-h">{hi ? "विद्यालय की सैर" : "Take a walk through campus"}</h2><p>{hi ? "कोई स्थान चुनें, या पूरी सैर देखें।" : "Choose a stop, or let the guided tour show you around."}</p></div>
          <button type="button" className="go" onClick={() => setPlaying((p) => !p)}>{playing ? (hi ? "सैर रोकें" : "Pause tour") : (hi ? "सैर शुरू करें" : "Start guided tour")}</button></div>
        <div className="tour">
          <div className="screen">
            {/* eslint-disable-next-line @next/next/no-img-element -- the school's own photo, any host it uses */}
            <img className="scene" src={s.src} alt={s.text || s.name} />
            <div className="cap"><h3>{s.name}</h3>{s.text && s.text !== s.name ? <p>{s.text}</p> : null}</div>
          </div>
          <div className="list" ref={list}>{stops.map((t, i) => <button type="button" key={t.src} aria-current={i === cur} onClick={() => { setPlaying(false); setCur(i); }}>{t.name}</button>)}</div>
        </div>
      </div>
    </section>
  );
}
