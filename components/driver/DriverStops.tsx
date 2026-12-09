"use client";

import { useRef, useState } from "react";
import raw from "./driver.module.css";

const s = raw as Record<string, string>;

export interface DriverStop { id: string; name: string; order: number; waiting: number }
export interface DriverTrip { id: string; routeCode: string; direction: "pickup" | "drop"; stops: DriverStop[]; lastStopId: string | null }

const HOLD_MS = 500;

/** The driver's one-thumb screen. Press and hold the big button to say "reached this stop"; a quick tap does nothing, so a bump cannot message parents. */
export function DriverStops({ trip, initialNight = false }: { trip: DriverTrip; initialNight?: boolean }) {
  const [last, setLast] = useState(trip.lastStopId);
  const [night, setNight] = useState(initialNight);
  const [holding, setHolding] = useState(false);
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; text: string } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const lastOrder = trip.stops.find((x) => x.id === last)?.order ?? 0;
  const next = trip.stops.find((x) => x.order > lastOrder) ?? null;
  const after = next ? trip.stops.find((x) => x.order > next.order) ?? null : null;
  const willNotify = next ? next.waiting + (after?.waiting ?? 0) : 0;

  async function send(stopId: string) {
    setBusy(true); setResult(null);
    try {
      const r = await fetch(`/api/v1/transport/trips/${trip.id}/stop-reached`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ stop_id: stopId }) });
      if (!r.ok) throw new Error(String(r.status));
      const j = (await r.json()) as { notified?: number };
      setLast(stopId);
      setResult({ ok: true, text: `Sent to ${j.notified ?? 0} parent${(j.notified ?? 0) === 1 ? "" : "s"} / ${j.notified ?? 0} अभिभावकों को भेजा गया` });
    } catch {
      setResult({ ok: false, text: "Not sent. Check the network and hold the button again. / भेजा नहीं गया। फिर से दबाए रखें।" });
    }
    setBusy(false);
  }
  function start() {
    if (!next || busy || timer.current) return;
    setHolding(true);
    const id = next.id;
    timer.current = setTimeout(() => { timer.current = null; setHolding(false); void send(id); }, HOLD_MS);
  }
  function cancel() {
    if (timer.current) { clearTimeout(timer.current); timer.current = null; }
    setHolding(false);
  }

  return (
    <main className={s.page} data-night={night ? "1" : "0"}>
      <div className={s.top}>
        <div>
          <h1 className={s.h1}>Route {trip.routeCode}</h1>
          <p className={s.sub}>{trip.direction === "pickup" ? "Morning pickup / सुबह" : "Afternoon drop / दोपहर"}</p>
        </div>
        <button className={s.toggle} aria-pressed={night} onClick={() => setNight((n) => !n)}>{night ? "Day" : "Night"}</button>
      </div>
      {next ? (
        <section className={s.next} aria-label="Next stop">
          <p className={s.nextLabel}>Next stop / अगला स्टॉप</p>
          <p className={s.nextName}>{next.name}</p>
          <p className={s.notify}>Will notify {willNotify} {willNotify === 1 ? "child's family" : "children's families"} / {willNotify} परिवारों को सूचना जाएगी</p>
          <button
            className={`${s.hold} ${holding ? s.holding : ""}`}
            disabled={busy}
            onPointerDown={(e) => { e.preventDefault(); start(); }}
            onPointerUp={cancel} onPointerLeave={cancel} onPointerCancel={cancel}
            onKeyDown={(e) => { if ((e.key === "Enter" || e.key === " ") && !e.repeat) { e.preventDefault(); start(); } }}
            onKeyUp={(e) => { if (e.key === "Enter" || e.key === " ") cancel(); }}
            onBlur={cancel}
            onContextMenu={(e) => e.preventDefault()}
          >
            <span className={s.fill} aria-hidden="true" />
            <span className={s.label}>{busy ? "Sending… / भेज रहे हैं…" : "Hold: reached stop / दबाए रखें: स्टॉप पहुँचे"}</span>
          </button>
        </section>
      ) : <p className={s.empty}>All stops done. You can finish the trip. / सभी स्टॉप पूरे हुए।</p>}
      {result ? <p role={result.ok ? "status" : "alert"} className={result.ok ? s.done : s.err}>{result.text}</p> : null}
      <ol className={s.list} aria-label="Stops">
        {trip.stops.map((x) => (
          <li key={x.id} className={`${s.stop} ${x.order <= lastOrder ? s.past : ""}`}>
            <span>{x.order <= lastOrder ? "✓ " : ""}{x.name}</span><span>{x.waiting}</span>
          </li>
        ))}
      </ol>
    </main>
  );
}
