"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import raw from "./gate.module.css";
import { SOUND, VIBRATE, enqueue, extractCode, parseQueue, savedOfflineView, sourceFor, viewFor, type QueuedScan, type ResultView, type ScanReply, type Tone } from "./logic";

const styles = raw as Record<string, string>;
const QUEUE_KEY = "dq-gate-queue";
const SHOW_MS = 6000;
type Source = QueuedScan["source"];
interface Recent { id: number; view: ResultView; at: Date; late?: boolean }
type Detector = { detect(src: CanvasImageSource): Promise<Array<{ rawValue: string }>> };
type DetectorCtor = new (o?: { formats: string[] }) => Detector;

const cameraSupported = () => typeof window !== "undefined" && Boolean((window as unknown as { BarcodeDetector?: unknown }).BarcodeDetector) && Boolean(navigator.mediaDevices?.getUserMedia);
const NO_CAMERA = "This browser cannot read cards with the camera. Use a USB scanner or type the number. · इस ब्राउज़र में कैमरा स्कैन नहीं है।";

const timeOf = (d: Date) => d.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });

/**
 * Full-screen gate screen. A USB scanner types the code into the box and presses Enter; a phone can read the barcode or QR with its camera.
 * The result is never decided here: the server answers VALID, EXPIRED, NOT VALID, REPORTED LOST or NOT FOUND, and this screen only shows it.
 * With no network a scan is saved and shown as "saved offline", never as valid.
 */
export function GateScanner({ schoolName }: { schoolName: string }) {
  const input = useRef<HTMLInputElement>(null);
  const firstKeyAt = useRef<number | null>(null);
  const lastSeen = useRef(new Map<string, number>());
  const clear = useRef<ReturnType<typeof setTimeout> | null>(null);
  const audio = useRef<AudioContext | null>(null);
  const seq = useRef(0);
  const flushing = useRef(false);
  const [shown, setShown] = useState<ResultView | null>(null);
  const [recent, setRecent] = useState<Recent[]>([]);
  const [queue, setQueue] = useState<QueuedScan[]>([]);
  // "online" means the last request got through. The browser's own online flag is only a hint: it can say online behind a dead network, or stay offline when it is not.
  const [online, setOnline] = useState(true);
  const [value, setValue] = useState("");
  const [cameraOn, setCameraOn] = useState(false);
  const [cameraNote, setCameraNote] = useState<string | null>(null);
  const [signedOut, setSignedOut] = useState(false);
  const video = useRef<HTMLVideoElement>(null);

  const saveQueue = useCallback((q: QueuedScan[]) => {
    setQueue(q);
    try { localStorage.setItem(QUEUE_KEY, JSON.stringify(q)); } catch { /* storage is a convenience only */ }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => { try { setQueue(parseQueue(localStorage.getItem(QUEUE_KEY))); } catch { /* ignore */ } }, 0);
    const down = () => setOnline(false);
    window.addEventListener("offline", down);
    return () => { clearTimeout(t); window.removeEventListener("offline", down); };
  }, []);

  const alert = useCallback((tone: Tone) => {
    try {
      navigator.vibrate?.(VIBRATE[tone]);
      const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      const ctx = (audio.current ??= new Ctx());
      let at = ctx.currentTime;
      for (const hz of SOUND[tone]) {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.value = hz; g.gain.value = 0.12; o.connect(g); g.connect(ctx.destination);
        o.start(at); o.stop(at + 0.16); at += 0.22;
      }
    } catch { /* sound is optional */ }
  }, []);

  const show = useCallback((view: ResultView, late = false) => {
    setShown(view);
    alert(view.tone);
    setRecent((r) => [{ id: ++seq.current, view, at: new Date(), late }, ...r].slice(0, 5));
    if (clear.current) clearTimeout(clear.current);
    clear.current = setTimeout(() => setShown(null), SHOW_MS);
  }, [alert]);

  const post = useCallback(async (code: string, source: Source, at?: string): Promise<{ ok: true; reply: ScanReply } | { ok: false; retry: boolean; auth?: boolean }> => {
    try {
      const res = await fetch("/api/v1/credentials/scan", {
        method: "POST", headers: { "content-type": "application/json" }, cache: "no-store",
        body: JSON.stringify({ code, source, device_label: "gate screen", ...(at ? { client_time: at } : {}) }),
      });
      setOnline(true);
      if (res.status === 401 || res.status === 403) return { ok: false, retry: false, auth: true };
      if (res.status === 429 || res.status >= 500) return { ok: false, retry: true };
      if (!res.ok) return { ok: true, reply: { verdict: "unknown", duplicate: false, direction: null, subject: null } };
      return { ok: true, reply: (await res.json()) as ScanReply };
    } catch { setOnline(false); return { ok: false, retry: true }; }
  }, []);

  const flush = useCallback(async () => {
    if (flushing.current) return;
    flushing.current = true;
    try {
      let q = parseQueue(localStorage.getItem(QUEUE_KEY));
      while (q.length) {
        const first = q[0]!;
        const out = await post(first.code, first.source, first.at);
        if (!out.ok) { if (out.auth) setSignedOut(true); break; }
        q = q.slice(1);
        saveQueue(q);
        show(viewFor(out.reply), true);
      }
    } catch { /* try again on the next tick */ } finally { flushing.current = false; }
  }, [post, saveQueue, show]);

  useEffect(() => {
    const soon = setTimeout(() => void flush(), 0);
    const t = setInterval(() => void flush(), 15000);
    return () => { clearTimeout(soon); clearInterval(t); };
  }, [queue.length, flush]);

  const submit = useCallback(async (rawCode: string, source: Source) => {
    const code = extractCode(rawCode);
    if (code.length < 4) return;
    const now = Date.now();
    const before = lastSeen.current.get(code);
    lastSeen.current.set(code, now);
    const out = await post(code, source);
    if (out.ok) { setSignedOut(false); show(viewFor(out.reply, before ? Math.round((now - before) / 1000) : null)); return; }
    if (out.auth) { setSignedOut(true); return; }
    saveQueue(enqueue(parseQueue(localStorage.getItem(QUEUE_KEY)), { code, source, at: new Date(now).toISOString() }));
    show(savedOfflineView());
  }, [post, saveQueue, show]);

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const typingMs = firstKeyAt.current === null ? 9999 : performance.now() - firstKeyAt.current;
    const v = value;
    setValue(""); firstKeyAt.current = null;
    void submit(v, sourceFor(extractCode(v).length, typingMs));
    input.current?.focus();
  };

  // keep the box focused so a USB scanner always has somewhere to type
  const refocus = () => { setTimeout(() => { if (!cameraOn && document.activeElement?.tagName !== "BUTTON") input.current?.focus(); }, 0); };
  useEffect(() => { input.current?.focus(); }, []);

  // phone camera (native BarcodeDetector where the browser has it)
  useEffect(() => {
    if (!cameraOn) return;
    const Ctor = (window as unknown as { BarcodeDetector?: DetectorCtor }).BarcodeDetector;
    if (!Ctor || !navigator.mediaDevices?.getUserMedia) return;
    let stop = false, stream: MediaStream | null = null, timer: ReturnType<typeof setTimeout> | undefined;
    const detector = new Ctor({ formats: ["code_128", "qr_code"] });
    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: "environment" }, audio: false });
        if (stop) { stream.getTracks().forEach((t) => t.stop()); return; }
        const v = video.current;
        if (!v) return;
        v.srcObject = stream; await v.play();
        const tick = async () => {
          if (stop) return;
          let wait = 300;
          try {
            const found = await detector.detect(v);
            if (found[0]?.rawValue) { await submit(found[0].rawValue, "phone_camera"); wait = 2500; }
          } catch { /* a frame without a code is normal */ }
          timer = setTimeout(tick, wait);
        };
        void tick();
      } catch { setCameraNote("The camera could not be opened. Allow camera access for this page. · कैमरे की अनुमति दें।"); setCameraOn(false); }
    })();
    return () => { stop = true; if (timer) clearTimeout(timer); stream?.getTracks().forEach((t) => t.stop()); };
  }, [cameraOn, submit]);

  const tone = shown?.tone ?? "ready";
  return (
    <div className={styles.page} onClick={refocus}>
      <header className={styles.bar}>
        <h1 className={styles.school}>{schoolName} · Gate · द्वार</h1>
        <div className={styles.chips}>
          <span className={`${styles.chip} ${online ? styles.chipOk : styles.chipWarn}`}>{online ? "Online · ऑनलाइन" : "Offline · ऑफ़लाइन"}</span>
          {queue.length ? <span className={`${styles.chip} ${styles.chipWarn}`}>{queue.length} saved · {queue.length} सहेजे</span> : null}
        </div>
      </header>

      <main className={styles.stage}>
        <section className={`${styles.result} ${styles[tone]}`} role="status" aria-live="assertive" aria-atomic="true">
          {shown ? (
            <>
              <div className={styles.icon} aria-hidden="true">{shown.icon}</div>
              <p className={styles.word}>{shown.en}</p>
              <p className={styles.wordHi}>{shown.hi}</p>
              {shown.name ? <p className={styles.name}>{shown.name}</p> : null}
              {shown.detail ? <p className={styles.detail}>{shown.detail}</p> : null}
              {shown.direction ? <p className={styles.dir}>{shown.direction.en} · {shown.direction.hi}</p> : null}
            </>
          ) : (
            <>
              <p className={styles.readyText}>{signedOut ? "Signed out. Please sign in again." : "Ready — scan a card"}</p>
              <p className={styles.readyHi}>{signedOut ? "आप साइन-आउट हो गए हैं। कृपया फिर से साइन-इन करें।" : "तैयार — कार्ड स्कैन करें"}</p>
            </>
          )}
        </section>

        <form className={styles.entry} onSubmit={onSubmit}>
          <label className={styles.label} htmlFor="gate-code">Scan a card, or type the card number · कार्ड स्कैन करें या नंबर लिखें</label>
          <div className={styles.row}>
            <input
              id="gate-code" ref={input} className={styles.input} value={value} autoFocus autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false} inputMode="text" maxLength={80}
              onChange={(e) => { if (!value && e.target.value) firstKeyAt.current = performance.now(); setValue(e.target.value); }}
              onBlur={refocus}
            />
            <button type="submit" className={styles.btn}>Check · जाँचें</button>
          </div>
        </form>

        <div className={styles.camera}>
          <button type="button" className={`${styles.btn} ${styles.btnGhost}`} aria-pressed={cameraOn} onClick={() => { if (!cameraOn && !cameraSupported()) { setCameraNote(NO_CAMERA); return; } setCameraNote(null); setCameraOn((c) => !c); }}>
            {cameraOn ? "Stop camera · कैमरा बंद करें" : "Use phone camera · कैमरा खोलें"}
          </button>
          {cameraOn ? <video ref={video} className={styles.video} muted playsInline aria-label="Camera view for scanning a card" /> : null}
          {cameraNote ? <p className={styles.note} role="status">{cameraNote}</p> : null}
        </div>

        {recent.length ? (
          <section aria-label="Last scans">
            <h2 className={styles.recentTitle}>Last scans · पिछले स्कैन</h2>
            <ul className={styles.recent}>
              {recent.map((r) => (
                <li key={r.id} className={`${styles.item} ${styles[r.view.tone]}`}>
                  <span className={styles.itemIcon} aria-hidden="true">{r.view.icon}</span>
                  <span className={styles.itemName}>{r.view.name ?? r.view.en}</span>
                  <span>{r.view.name ? r.view.en : ""}{r.view.direction ? ` · ${r.view.direction.en}` : ""}</span>
                  <span className={styles.itemTime}>{timeOf(r.at)}{r.late ? " ↻" : ""}</span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </main>
    </div>
  );
}
