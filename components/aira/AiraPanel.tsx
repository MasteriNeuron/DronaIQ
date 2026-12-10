"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import type { AiraPublicConfig } from "@/lib/aira/server";
import type { Answer, Block } from "@/lib/aira/engine";
import { LANGUAGES, QUICK_ACTIONS, quickAction } from "@/lib/aira/catalog";
import { TopicArt, UiIcon } from "./icons";

type Screen = "welcome" | "chat" | "explore";
interface Msg { id: string; role: "user" | "assistant"; text: string; at: number; answer?: Answer; serverId?: string; error?: boolean; reported?: boolean }

const t = (lang: string, en: string, hi: string) => (lang === "hi" ? hi : en);
const time = (ms: number) => new Date(ms).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
const telHref = (p: string) => `tel:${p.replace(/[^\d+]/g, "")}`;
const waHref = (p: string, school: string) => `https://wa.me/${p.replace(/\D/g, "")}?text=${encodeURIComponent(`Hello ${school}, I have a question.`)}`;
const safeHttps = (u: string | null | undefined) => (u && /^https:\/\/[^\s"<>]+$/.test(u) ? u : null);

export default function AiraPanel({ config, open, onClose, initialScreen, autoAsk }: { config: AiraPublicConfig; open: boolean; onClose: () => void; initialScreen?: Screen; autoAsk?: string[] }) {
  const store = `aira:chat:${config.tenantSlug}:${config.scope}`;
  const [screen, setScreen] = useState<Screen>(initialScreen ?? "welcome");
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [sessionId, setSessionId] = useState<string | undefined>();
  const [lang, setLang] = useState(config.languages[0] ?? "en");
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [menu, setMenu] = useState(false);
  const [handover, setHandover] = useState<null | { kind: string }>(null);
  const [restricted, setRestricted] = useState<null | { until: string }>(null);
  const [privacy, setPrivacy] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);

  // restore this tab's conversation (sessionStorage: cleared when the tab closes; nothing kept on shared computers)
  useEffect(() => {
    if (config.scope === "demo") return;
    try {
      const raw = sessionStorage.getItem(store);
      if (raw) { const s = JSON.parse(raw) as { msgs: Msg[]; sessionId?: string; lang?: string }; setMsgs(s.msgs.slice(-40)); setSessionId(s.sessionId); if (s.lang) setLang(s.lang); if (s.msgs.length) setScreen("chat"); }
    } catch { /* ignore */ }
  }, [store]);
  useEffect(() => {
    try { sessionStorage.setItem(store, JSON.stringify({ msgs: msgs.slice(-40), sessionId, lang })); } catch { /* ignore */ }
  }, [msgs, sessionId, lang, store]);

  useEffect(() => { if (open) setTimeout(() => inputRef.current?.focus({ preventScroll: true }), 60); }, [open, screen]);
  // previews can start with a few questions already asked
  const asked = useRef(false);
  useEffect(() => {
    if (asked.current || !autoAsk?.length) return;
    asked.current = true;
    void (async () => { for (const q of autoAsk) await sendRef.current?.(q, "typed"); })();
  }, [autoAsk]);
  useEffect(() => { listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: config.motion === "full" ? "smooth" : "auto" }); }, [msgs, busy, handover, config.motion]);

  const onKey = useCallback((e: KeyboardEvent) => {
    if (e.key === "Escape") { if (menu) setMenu(false); else onClose(); }
  }, [menu, onClose]);

  const endpoint = (path: string) => (config.scope === "public" ? `/api/v1/aira/public/${path}` : `/api/v1/aira/${path}`);
  const send = useCallback(async (question: string, source: "typed" | "quick" | "suggestion" | "explore" = "typed") => {
    const q = question.trim();
    if (!q || busyRef.current) return;
    busyRef.current = true;
    setScreen("chat"); setInput(""); setMenu(false);
    const mine: Msg = { id: crypto.randomUUID(), role: "user", text: q, at: Date.now() };
    setMsgs((m) => [...m, mine]);
    setBusy(true);
    try {
      if (config.scope === "demo" && config.demoPack) {
        // preview: the same engine, run in the browser on the school's own pack; nothing is sent or stored
        const { answer, buildIndex } = await import("@/lib/aira/engine");
        await new Promise((r) => setTimeout(r, 380));
        const a = answer(config.demoPack, buildIndex(config.demoPack), q, "public", { lang });
        setMsgs((m) => [...m, { id: crypto.randomUUID(), role: "assistant", text: a.text, answer: a, at: Date.now() }]);
        return;
      }
      const res = await fetch(endpoint("ask"), {
        method: "POST", headers: { "content-type": "application/json" }, credentials: "same-origin",
        body: JSON.stringify({ tenant_slug: config.tenantSlug, question: q, session_id: sessionId, language: lang, source }),
      });
      if (res.status === 429) throw new Error(t(lang, "You're sending messages quickly. Please wait a few seconds and try again.", "आप बहुत जल्दी संदेश भेज रहे हैं। कुछ सेकंड रुककर फिर कोशिश करें।"));
      if (!res.ok) throw new Error(t(lang, "Sorry, I couldn't reach the school right now. Please try again.", "माफ़ कीजिए, अभी जवाब नहीं मिल पाया। फिर से कोशिश करें।"));
      const data = (await res.json()) as { session_id: string; message_id: string; answer: Answer; restricted?: { until: string } };
      setSessionId(data.session_id);
      if (data.restricted) setRestricted({ until: data.restricted.until });
      setMsgs((m) => [...m, { id: crypto.randomUUID(), serverId: data.message_id, role: "assistant", text: data.answer.text, answer: data.answer, at: Date.now() }]);
      if (data.answer.blocks.some((b) => b.type === "handover") && config.handover) { /* the card offers it; the form opens on tap */ }
    } catch (e) {
      setMsgs((m) => [...m, { id: crypto.randomUUID(), role: "assistant", text: (e as Error).message, at: Date.now(), error: true }]);
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config.tenantSlug, config.scope, config.handover, sessionId, lang]);

  const sendRef = useRef<typeof send | null>(null);
  sendRef.current = send;
  const quick = (id: string, source: "quick" | "explore") => {
    if (id === "visit" || id === "callback") { setScreen("chat"); setHandover({ kind: id === "visit" ? "visit" : "callback" }); return; }
    const qa = quickAction(id);
    if (qa?.ask) void send(lang === "hi" ? qa.hi : qa.ask, source);
  };
  const submit = (e: FormEvent) => { e.preventDefault(); void send(input); };

  const header = (
    <div className="aira-head">
      {screen !== "welcome" ? <button type="button" className="aira-icon-btn" onClick={() => { setScreen(screen === "explore" && msgs.length ? "chat" : "welcome"); setHandover(null); }} aria-label={t(lang, "Back", "वापस")}><UiIcon.back /></button> : null}
      <img src={config.avatar} alt="" className="aira-head-avatar" width={40} height={40} />
      <div className="aira-head-name"><strong>{config.name}</strong><span className="aira-online"><i aria-hidden />{t(lang, "Online", "ऑनलाइन")}</span></div>
      <div className="aira-head-actions">
        <button type="button" className="aira-icon-btn" aria-label={t(lang, "More options", "और विकल्प")} aria-expanded={menu} onClick={() => setMenu((v) => !v)}><UiIcon.more /></button>
        <button type="button" className="aira-icon-btn" onClick={onClose} aria-label={t(lang, "Minimise chat", "चैट छोटा करें")}><UiIcon.minimise /></button>
      </div>
      {menu ? (
        <div className="aira-menu" role="menu">
          <button role="menuitem" type="button" onClick={() => { setScreen("explore"); setMenu(false); }}><UiIcon.grid />{t(lang, "Explore topics", "विषय देखें")}</button>
          {config.handover ? <button role="menuitem" type="button" onClick={() => { setScreen("chat"); setHandover({ kind: "callback" }); setMenu(false); }}><UiIcon.headset />{t(lang, "Talk to the school", "स्कूल से बात करें")}</button> : null}
          {config.languages.length > 1 ? <div className="aira-menu-langs" role="group" aria-label="Language"><UiIcon.globe />{config.languages.map((l) => (
            <button key={l} type="button" role="menuitemradio" aria-checked={lang === l} className={lang === l ? "on" : ""} onClick={() => { setLang(l); setMenu(false); }}>{LANGUAGES.find(([c]) => c === l)?.[2] ?? l}</button>
          ))}</div> : null}
          <button role="menuitem" type="button" onClick={() => { setPrivacy(true); setMenu(false); }}><UiIcon.shield />{t(lang, "Privacy & safety", "गोपनीयता और सुरक्षा")}</button>
          {msgs.length ? <button role="menuitem" type="button" onClick={() => { setMsgs([]); setSessionId(undefined); setScreen("welcome"); setMenu(false); }}><UiIcon.close />{t(lang, "Clear this chat", "चैट साफ़ करें")}</button> : null}
        </div>
      ) : null}
    </div>
  );

  const composer = (
    <form className="aira-composer" onSubmit={submit}>
      <span className="aira-composer-spark" aria-hidden><UiIcon.sparkle /></span>
      <label className="sr-only" htmlFor={`aira-q-${config.scope}`}>{t(lang, "Your question", "आपका सवाल")}</label>
      <textarea id={`aira-q-${config.scope}`} ref={inputRef} rows={1} maxLength={1000} value={input} disabled={!!restricted}
        placeholder={restricted ? t(lang, "Chat is paused", "चैट रुकी है") : screen === "chat" ? t(lang, "Ask another question…", "एक और सवाल पूछें…") : t(lang, "Ask me anything…", "कुछ भी पूछें…")}
        onChange={(e) => setInput(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send(input); } }} enterKeyHint="send" autoComplete="off" />
      <button type="submit" className="aira-send" disabled={!input.trim() || busy || !!restricted} aria-label={t(lang, "Send", "भेजें")}><UiIcon.send /></button>
    </form>
  );

  const quickIds = config.quickActions.length ? config.quickActions : ["contact"];
  return (
    <div ref={panelRef} className={`aira-panel${open ? " is-open" : ""}`} role="dialog" aria-label={`${config.name} – ${config.tagline}`} aria-hidden={!open} onKeyDown={onKey} hidden={!open}>
      <div className="aira-bg" aria-hidden><i className="b1" /><i className="b2" /><i className="b3" /></div>

      {screen === "welcome" ? (
        <section className="aira-welcome">
          <div className="aira-welcome-top">
            <button type="button" className="aira-icon-btn" onClick={onClose} aria-label={t(lang, "Minimise chat", "चैट छोटा करें")}><UiIcon.minimise /></button>
            <button type="button" className="aira-icon-btn" onClick={() => { onClose(); }} aria-label={t(lang, "Close chat", "चैट बंद करें")}><UiIcon.close /></button>
          </div>
          <div className="aira-hero">
            <img src={config.avatar} alt="" className="aira-hero-avatar" width={96} height={96} />
            <div><h2 className="aira-hero-name">{config.name}</h2><p className="aira-hero-tag">{config.tagline}</p></div>
          </div>
          {config.urgent[0] ? (
            <button type="button" className="aira-urgent" onClick={() => void send(config.urgent[0]!.title, "quick")}>
              <span className="aira-urgent-pill"><UiIcon.bell />{t(lang, "Urgent", "ज़रूरी")}</span>
              <span className="aira-urgent-title">{config.urgent[0].title}</span><UiIcon.arrow />
            </button>
          ) : null}
          <h3 className="aira-greet">{config.greeting} <span aria-hidden>👋</span></h3>
          <p className="aira-intro">{config.intro}</p>
          <ul className="aira-tiles" aria-label={t(lang, "Quick topics", "मुख्य विषय")}>
            {quickIds.slice(0, 6).map((id, i) => {
              const q = QUICK_ACTIONS.find((x) => x.id === id);
              return q ? <li key={id}><button type="button" className={`aira-tile tone-${(i % 6) + 1}`} onClick={() => quick(id, "quick")}><TopicArt topic={id} /><span>{lang === "hi" ? q.hi : shortLabel(q.label)}</span></button></li> : null;
            })}
          </ul>
          <button type="button" className="aira-explore-link" onClick={() => setScreen("explore")}>{t(lang, "Explore all topics", "सभी विषय देखें")}<UiIcon.arrow /></button>
          <div className="aira-foot">{composer}<SafetyLine lang={lang} onOpen={() => setPrivacy(true)} /></div>
        </section>
      ) : null}

      {screen === "chat" ? (
        <section className="aira-chat">
          {header}
          <div className="aira-list" ref={listRef} aria-live="polite" aria-relevant="additions">
            {msgs.map((m) => m.role === "user"
              ? <div key={m.id} className="aira-row me"><div className="aira-bubble me"><p>{m.text}</p><span className="aira-time">{time(m.at)}<UiIcon.ticks /></span></div></div>
              : <BotMessage key={m.id} m={m} config={config} lang={lang} sessionId={sessionId} onAsk={(q) => void send(q, "suggestion")} onHandover={(kind) => setHandover({ kind })} onReported={() => setMsgs((all) => all.map((x) => (x.id === m.id ? { ...x, reported: true } : x)))} />)}
            {busy ? <div className="aira-row bot"><img src={config.avatar} alt="" className="aira-msg-avatar" width={32} height={32} /><div className="aira-bubble bot aira-typing" role="status" aria-label={t(lang, `${config.name} is typing`, `${config.name} लिख रही है`)}><span className="aira-dots"><i /><i /><i /></span></div></div> : null}
            {handover ? <HandoverForm config={config} lang={lang} kind={handover.kind} sessionId={sessionId} endpoint={endpoint("handover")} onDone={(ok) => { setHandover(null); if (ok) setMsgs((m) => [...m, { id: crypto.randomUUID(), role: "assistant", at: Date.now(), text: t(lang, `Thank you! ${config.schoolName} has your request and will call you back soon.`, `धन्यवाद! ${config.schoolName} आपसे जल्द संपर्क करेगा।`) }]); }} /> : null}
            {restricted ? <AppealCard config={config} lang={lang} until={restricted.until} endpoint={endpoint("appeal")} /> : null}
          </div>
          <div className="aira-foot">{composer}<SafetyLine lang={lang} onOpen={() => setPrivacy(true)} /></div>
        </section>
      ) : null}

      {screen === "explore" ? (
        <section className="aira-explore">
          {header}
          <div className="aira-explore-body">
            <h3 className="aira-explore-title">{t(lang, "How can I help you today?", "आज मैं आपकी कैसे मदद करूँ?")}</h3>
            <p className="aira-explore-sub">{t(lang, "Choose a topic or ask me anything about our school.", "कोई विषय चुनें या स्कूल के बारे में कुछ भी पूछें।")}</p>
            <ul className="aira-tiles aira-tiles--explore">
              {config.explore.map((id, i) => {
                const q = QUICK_ACTIONS.find((x) => x.id === id);
                return q ? <li key={id}><button type="button" className={`aira-tile tone-${(i % 6) + 1}`} onClick={() => quick(id, "explore")}><TopicArt topic={id} /><span>{lang === "hi" ? q.hi : q.label}</span></button></li> : null;
              })}
            </ul>
            {config.handover ? (
              <button type="button" className="aira-campus" onClick={() => { setScreen("chat"); setHandover({ kind: "visit" }); }}>
                <span className="aira-campus-art" aria-hidden><TopicArt topic="campus" /></span>
                <span className="aira-campus-text"><strong>{t(lang, "Visit Our Campus", "हमारा परिसर देखें")}</strong><span>{t(lang, "Book a school visit and experience our learning environment.", "स्कूल विज़िट बुक करें और हमारा वातावरण देखें।")}</span></span>
                <span className="aira-campus-go" aria-hidden><UiIcon.arrow /></span>
              </button>
            ) : null}
          </div>
          <div className="aira-foot">{composer}</div>
        </section>
      ) : null}

      {privacy ? (
        <div className="aira-sheet" role="dialog" aria-label={t(lang, "Privacy and safety", "गोपनीयता और सुरक्षा")}>
          <h4><UiIcon.shield />{t(lang, "Privacy & safety", "गोपनीयता और सुरक्षा")}</h4>
          <p>{config.safetyNotice}</p>
          <p>{t(lang, `${config.name} answers only from information published by ${config.schoolName}. Answers marked "Official notice" come from the school's notices.`, `${config.name} केवल ${config.schoolName} द्वारा दी गई जानकारी से उत्तर देती है।`)}</p>
          <button type="button" className="aira-btn" onClick={() => setPrivacy(false)}>{t(lang, "Got it", "ठीक है")}</button>
        </div>
      ) : null}
    </div>
  );
}

const shortLabel = (l: string) => l.replace("Classes & Programmes", "Programs").replace("Fee Information", "Fees").replace("School Facilities", "Facilities").replace("Location & Map", "Location").replace("Contact School", "Contact").replace("Events & Activities", "Events");

function SafetyLine({ lang, onOpen }: { lang: string; onOpen: () => void }) {
  return <p className="aira-safety">{t(lang, "Please don't share passwords or payment details.", "पासवर्ड या भुगतान की जानकारी साझा न करें।")} <button type="button" onClick={onOpen}>{t(lang, "Privacy", "गोपनीयता")}</button></p>;
}

function BotMessage({ m, config, lang, sessionId, onAsk, onHandover, onReported }: { m: Msg; config: AiraPublicConfig; lang: string; sessionId?: string; onAsk: (q: string) => void; onHandover: (kind: string) => void; onReported: () => void }) {
  const [reporting, setReporting] = useState(false);
  const a = m.answer;
  const report = async (reason: string) => {
    setReporting(false);
    if (!m.serverId || !sessionId) return;
    try {
      await fetch(config.scope === "public" ? "/api/v1/aira/public/report" : "/api/v1/aira/report", { method: "POST", headers: { "content-type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ tenant_slug: config.tenantSlug, session_id: sessionId, message_id: m.serverId, reason }) });
    } finally { onReported(); }
  };
  return (
    <div className="aira-row bot">
      <img src={config.avatar} alt="" className="aira-msg-avatar" width={32} height={32} />
      <div className="aira-bot-stack">
        <div className={`aira-bubble bot${m.error ? " is-error" : ""}`}>
          {a?.official ? <span className="aira-official"><UiIcon.check />{t(lang, "Official school information", "स्कूल की आधिकारिक जानकारी")}</span> : null}
          <p>{m.text}</p>
          {a?.blocks.map((b, i) => <BlockView key={i} b={b} config={config} lang={lang} onHandover={onHandover} />)}
          {a?.sources.length ? <p className="aira-source">{a.sources.map((s) => s.label).join(" · ")}</p> : null}
        </div>
        <div className="aira-meta">
          <span className="aira-time">{time(m.at)}</span>
          {m.serverId && !m.reported ? <button type="button" className="aira-report" onClick={() => setReporting((v) => !v)} aria-expanded={reporting}><UiIcon.flag />{t(lang, "Report", "रिपोर्ट")}</button> : null}
          {m.reported ? <span className="aira-reported">{t(lang, "Thanks, reported", "रिपोर्ट हो गया")}</span> : null}
        </div>
        {reporting ? (
          <div className="aira-report-opts" role="group" aria-label={t(lang, "Why are you reporting this?", "रिपोर्ट का कारण")}>
            <button type="button" onClick={() => void report("wrong_answer")}>{t(lang, "Wrong or outdated", "गलत या पुरानी जानकारी")}</button>
            <button type="button" onClick={() => void report("abuse")}>{t(lang, "Inappropriate", "अनुचित")}</button>
            <button type="button" onClick={() => void report("other")}>{t(lang, "Something else", "कुछ और")}</button>
          </div>
        ) : null}
        {a?.suggestions.length ? (
          <div className="aira-suggest">
            <span>{t(lang, "You may also ask:", "आप यह भी पूछ सकते हैं:")}</span>
            <div>{a.suggestions.map((s) => <button key={s} type="button" className="aira-chip" onClick={() => onAsk(s)}><SuggestIcon s={s} />{s}</button>)}</div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

function SuggestIcon({ s }: { s: string }) {
  const topic = /fee/i.test(s) ? "fees" : /age|calendar|exam|date|timing/i.test(s) ? "calendar" : /document/i.test(s) ? "exams" : /transport|bus/i.test(s) ? "transport" : /visit|campus/i.test(s) ? "visit" : /contact|location/i.test(s) ? "location" : /admission/i.test(s) ? "admissions" : "programmes";
  return <span className="aira-chip-icon"><TopicArt topic={topic} /></span>;
}

function BlockView({ b, config, lang, onHandover }: { b: Block; config: AiraPublicConfig; lang: string; onHandover: (k: string) => void }) {
  switch (b.type) {
    case "steps": return (
      <ol className="aira-steps">{b.items.map((s, i) => <li key={i}><span className={`aira-step-n n${(i % 6) + 1}`}>{i + 1}</span><span>{s}</span></li>)}</ol>
    );
    case "notice": return (
      <article className={`aira-notice p-${b.priority}`}>
        <div className="aira-notice-head"><span className="aira-notice-badge">{b.priority === "urgent" ? t(lang, "Urgent notice", "ज़रूरी सूचना") : t(lang, "Official notice", "आधिकारिक सूचना")}</span><span className="aira-notice-cat">{b.categoryLabel}</span></div>
        <h4>{b.title}</h4><p>{b.body}</p>
        <div className="aira-notice-foot"><span>{t(lang, "Published", "प्रकाशित")} {b.date}{b.until ? ` · ${t(lang, "valid until", "तक मान्य")} ${b.until}` : ""}</span>{safeHttps(b.link) ? <a href={safeHttps(b.link)!} target="_blank" rel="noopener noreferrer"><UiIcon.link />{t(lang, "Open", "खोलें")}</a> : null}</div>
      </article>
    );
    case "contact": return (
      <div className="aira-contact">
        {b.address ? <p className="aira-contact-addr"><UiIcon.map />{b.address}</p> : null}
        {b.hours ? <p className="aira-contact-hours">{b.hours}</p> : null}
        <div className="aira-contact-btns">
          {b.phone ? <a className="aira-cbtn" href={telHref(b.phone)}><UiIcon.phone />{t(lang, "Call", "कॉल")}</a> : null}
          {b.whatsapp ? <a className="aira-cbtn wa" href={waHref(b.whatsapp, config.schoolName)} target="_blank" rel="noopener noreferrer"><UiIcon.whatsapp />WhatsApp</a> : null}
          {b.email ? <a className="aira-cbtn" href={`mailto:${b.email}`}><UiIcon.mail />{t(lang, "Email", "ईमेल")}</a> : null}
          {safeHttps(b.mapUrl) ? <a className="aira-cbtn" href={safeHttps(b.mapUrl)!} target="_blank" rel="noopener noreferrer"><UiIcon.map />{t(lang, "Directions", "रास्ता")}</a> : null}
        </div>
      </div>
    );
    case "dates": return <ul className="aira-dates" aria-label={b.title}>{b.items.map((d, i) => <li key={i}><strong>{d.label}</strong><span>{d.date}</span></li>)}</ul>;
    case "link": return safeHttps(b.href) ? <a className="aira-link" href={safeHttps(b.href)!} target="_blank" rel="noopener noreferrer"><UiIcon.link />{b.label}</a> : null;
    case "handover": return config.handover ? (
      <button type="button" className="aira-handover-cta" onClick={() => onHandover("callback")}><UiIcon.headset />{t(lang, "Ask the school to call me", "स्कूल मुझे कॉल करे")}</button>
    ) : null;
  }
}

const KINDS = [["callback", "Call me back", "कॉल बैक"], ["visit", "Campus visit", "कैंपस विज़िट"], ["admission", "Admission enquiry", "प्रवेश जानकारी"], ["fees", "Fees", "फ़ीस"], ["complaint", "Complaint", "शिकायत"]] as const;

function HandoverForm({ config, lang, kind: initial, sessionId, endpoint, onDone }: { config: AiraPublicConfig; lang: string; kind: string; sessionId?: string; endpoint: string; onDone: (ok: boolean) => void }) {
  const [kind, setKind] = useState(initial);
  const [err, setErr] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const needsChild = kind === "admission" || kind === "visit";
  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const get = (k: string) => String(f.get(k) ?? "").trim() || undefined;
    if (!f.get("consent")) { setErr(t(lang, "Please tick the consent box so the school may call you.", "कृपया सहमति बॉक्स चुनें।")); return; }
    setSending(true); setErr(null);
    try {
      const res = await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json" }, credentials: "same-origin", body: JSON.stringify({
        tenant_slug: config.tenantSlug, session_id: sessionId, kind, name: get("name"), phone: get("phone"), email: get("email"),
        child_name: get("child_name"), child_class: get("child_class"), preferred_time: get("preferred_time"), message: get("message"), consent: true,
      }) });
      if (res.status === 429) throw new Error(t(lang, "You've already sent a few requests. The school will be in touch.", "आपने पहले ही अनुरोध भेजा है।"));
      if (!res.ok) { const j = (await res.json().catch(() => ({}))) as { message?: string; issues?: { message: string }[] }; throw new Error(j.issues?.[0]?.message ?? j.message ?? t(lang, "Please check your details and try again.", "कृपया जानकारी जाँचें।")); }
      onDone(true);
    } catch (e2) { setErr((e2 as Error).message); } finally { setSending(false); }
  };
  return (
    <form className="aira-form" onSubmit={submit} aria-label={t(lang, "Talk to the school", "स्कूल से बात करें")}>
      <h4><UiIcon.headset />{t(lang, `Talk to ${config.schoolName}`, `${config.schoolName} से बात करें`)}</h4>
      <div className="aira-kinds" role="radiogroup" aria-label={t(lang, "What is it about?", "विषय")}>
        {KINDS.map(([k, en, hi]) => <button key={k} type="button" role="radio" aria-checked={kind === k} className={kind === k ? "on" : ""} onClick={() => setKind(k)}>{t(lang, en, hi)}</button>)}
      </div>
      <label>{t(lang, "Your name", "आपका नाम")}<input name="name" required minLength={2} maxLength={80} autoComplete="name" /></label>
      <label>{t(lang, "Mobile number", "मोबाइल नंबर")}<input name="phone" required inputMode="tel" autoComplete="tel" pattern="(\+?91)?[\s-]?[6-9][0-9\s-]{9,12}" placeholder="98765 43210" /></label>
      {needsChild ? <div className="aira-form-2">
        <label>{t(lang, "Child's name", "बच्चे का नाम")}<input name="child_name" maxLength={80} /></label>
        <label>{t(lang, "Class", "कक्षा")}<input name="child_class" maxLength={40} placeholder="Nursery" /></label>
      </div> : null}
      <label>{t(lang, "Best time to call (optional)", "कॉल का सही समय (वैकल्पिक)")}<input name="preferred_time" maxLength={80} placeholder={t(lang, "Weekdays after 4 pm", "शाम 4 बजे के बाद")} /></label>
      <label>{t(lang, "Message (optional)", "संदेश (वैकल्पिक)")}<textarea name="message" rows={2} maxLength={1000} /></label>
      <label className="aira-consent"><input type="checkbox" name="consent" value="1" /><span>{config.consentText}</span></label>
      {err ? <p className="aira-form-err" role="alert">{err}</p> : null}
      <div className="aira-form-actions">
        <button type="button" className="aira-btn ghost" onClick={() => onDone(false)}>{t(lang, "Cancel", "रद्द करें")}</button>
        <button type="submit" className="aira-btn" disabled={sending}>{sending ? t(lang, "Sending…", "भेज रहे हैं…") : t(lang, "Send request", "अनुरोध भेजें")}</button>
      </div>
    </form>
  );
}

function AppealCard({ config, lang, until, endpoint }: { config: AiraPublicConfig; lang: string; until: string; endpoint: string }) {
  const [text, setText] = useState("");
  const [state, setState] = useState<"idle" | "sent" | "error">("idle");
  const when = useMemo(() => new Date(until).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" }), [until]);
  return (
    <div className="aira-form">
      <h4><UiIcon.shield />{t(lang, "Chat paused", "चैट रुकी है")}</h4>
      <p className="aira-muted">{t(lang, `Until ${when}. If this is a mistake, tell the school and a staff member will review it.`, `${when} तक। अगर यह गलती है तो स्कूल को बताएँ।`)}</p>
      {state === "sent" ? <p className="aira-ok">{t(lang, "Thank you. The school will review it.", "धन्यवाद। स्कूल इसकी समीक्षा करेगा।")}</p> : <>
        <label>{t(lang, "Your message to the school", "स्कूल के लिए संदेश")}<textarea rows={3} minLength={10} maxLength={1000} value={text} onChange={(e) => setText(e.target.value)} /></label>
        {state === "error" ? <p className="aira-form-err" role="alert">{t(lang, "Please write at least 10 characters.", "कम से कम 10 अक्षर लिखें।")}</p> : null}
        <button type="button" className="aira-btn" onClick={async () => {
          const res = await fetch(endpoint, { method: "POST", headers: { "content-type": "application/json" }, credentials: "same-origin", body: JSON.stringify({ tenant_slug: config.tenantSlug, text }) }).catch(() => null);
          setState(res?.ok ? "sent" : "error");
        }}>{t(lang, "Ask for a review", "समीक्षा का अनुरोध")}</button>
      </>}
    </div>
  );
}
