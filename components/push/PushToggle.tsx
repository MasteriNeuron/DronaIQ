"use client";

import { useEffect, useState } from "react";

type State = "checking" | "unsupported" | "off" | "on" | "blocked" | "busy" | "error";

const b64 = (s: string) => { const p = "=".repeat((4 - (s.length % 4)) % 4); const r = atob((s + p).replace(/-/g, "+").replace(/_/g, "/")); return Uint8Array.from(r, (c) => c.charCodeAt(0)); };
const toB64 = (buf: ArrayBuffer | null) => (buf ? btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "") : "");

/** One switch that lets a parent get bus and school alerts on this phone for free. Asks the browser only after a tap. */
export function PushToggle({ className }: { className?: string }) {
  const [state, setState] = useState<State>("checking");

  useEffect(() => {
    let live = true;
    const t = setTimeout(async () => {
      if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) { if (live) setState("unsupported"); return; }
      if (Notification.permission === "denied") { if (live) setState("blocked"); return; }
      try {
        const reg = await navigator.serviceWorker.getRegistration("/sw.js");
        const sub = await reg?.pushManager.getSubscription();
        if (live) setState(sub ? "on" : "off");
      } catch { if (live) setState("off"); }
    }, 0);
    return () => { live = false; clearTimeout(t); };
  }, []);

  async function turnOn() {
    setState("busy");
    try {
      const k = await fetch("/api/v1/push/key", { cache: "no-store" });
      if (!k.ok) return setState("unsupported");
      const { publicKey } = (await k.json()) as { publicKey: string };
      if ((await Notification.requestPermission()) !== "granted") return setState("blocked");
      const reg = await navigator.serviceWorker.register("/sw.js");
      await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64(publicKey) });
      const res = await fetch("/api/v1/push/subscriptions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint, keys: { p256dh: toB64(sub.getKey("p256dh")), auth: toB64(sub.getKey("auth")) } }) });
      if (!res.ok) { await sub.unsubscribe(); return setState("error"); }
      setState("on");
    } catch { setState("error"); }
  }
  async function turnOff() {
    setState("busy");
    try {
      const reg = await navigator.serviceWorker.getRegistration("/sw.js");
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await fetch("/api/v1/push/subscriptions", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ endpoint: sub.endpoint }) });
        await sub.unsubscribe();
      }
      setState("off");
    } catch { setState("error"); }
  }

  if (state === "checking" || state === "unsupported") return null;
  return (
    <div className={className} role="group" aria-label="Phone alerts">
      {state === "on" ? <button type="button" onClick={() => void turnOff()}>Phone alerts are on. Turn off / फ़ोन अलर्ट बंद करें</button>
        : state === "blocked" ? <p role="status">Alerts are blocked in this browser. Allow them in the browser settings. / इस ब्राउज़र में अलर्ट बंद हैं।</p>
        : <button type="button" disabled={state === "busy"} onClick={() => void turnOn()}>Get alerts on this phone / इस फ़ोन पर अलर्ट पाएँ</button>}
      {state === "error" ? <p role="alert">Could not turn alerts on. Please try again. / अलर्ट चालू नहीं हो सके, फिर कोशिश करें।</p> : null}
    </div>
  );
}
