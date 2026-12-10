"use client";

import Link from "next/link";
import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type KeyboardEvent, type ReactNode } from "react";
import { ArrowUp, Check, Copy, LifeBuoy, Minus, Send, Ticket, UserRound, X, CalendarCheck, CreditCard, KeyRound, Layers, Lightbulb, MessageCircle, Settings2, Wrench, BadgeIndianRupee } from "lucide-react";
import { AVATAR_SRC, CATEGORIES, CATEGORY_LABEL, EKLAVYA_NAME, EKLAVYA_TAGLINE, LIMITS, ROLES, ROLE_LABEL, SUPPORT_EMAIL, guessCategory, type EklavyaCategory, type VisitorRole } from "@/lib/eklavya/config";
import { cleanEmail, cleanName, cleanPhone, parseBlocks, type Piece } from "@/lib/eklavya/validate";
import { checkSchoolName } from "@/lib/forms/name";
import type { CountryCode } from "@/lib/forms/phone";
import { EmailField } from "@/components/forms/EmailField";
import { PhoneField } from "@/components/forms/PhoneField";

/** The chat window, loaded only when someone opens Eklavya. Server text is always rendered as React text, never as HTML. */
type Msg = { id: string; role: "user" | "assistant"; text: string; at: number };
type Offer = { category: EklavyaCategory; priority: "normal" | "high" | "urgent"; subject: string };
type Faq = { id: string; q: string };
type Draft = { idem: string; category: EklavyaCategory; subject: string; description: string; priority: Offer["priority"] };
type View = "boot" | "welcome" | "onboard" | "chat" | "down";
type Live = { code: string; whatsapp: string; telegram: string | null };

const uid = () => (typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now()}-${Math.random().toString(16).slice(2)}-${Math.random().toString(16).slice(2)}`);

async function api<T>(url: string, init?: RequestInit): Promise<{ ok: boolean; status: number; data: T & { error?: string; field?: string; ended?: boolean; locked?: boolean } }> {
  try {
    const res = await fetch(url, { ...init, headers: { "Content-Type": "application/json", ...(init?.headers ?? {}) }, cache: "no-store" });
    const data = (await res.json().catch(() => ({}))) as T & { error?: string };
    return { ok: res.ok, status: res.status, data };
  } catch {
    return { ok: false, status: 0, data: { error: "You seem to be offline. Please check your connection and try again." } as T & { error?: string } };
  }
}

const time = (at: number) => new Date(at).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
const TILES: { c: EklavyaCategory; icon: ReactNode }[] = [
  { c: "pricing", icon: <BadgeIndianRupee className="h-5 w-5" /> },
  { c: "demo", icon: <CalendarCheck className="h-5 w-5" /> },
  { c: "features", icon: <Layers className="h-5 w-5" /> },
  { c: "setup", icon: <Settings2 className="h-5 w-5" /> },
  { c: "billing", icon: <CreditCard className="h-5 w-5" /> },
  { c: "login", icon: <KeyRound className="h-5 w-5" /> },
  { c: "technical", icon: <Wrench className="h-5 w-5" /> },
  { c: "feedback", icon: <Lightbulb className="h-5 w-5" /> },
];
const field = "block w-full rounded-xl border border-dq-line bg-white px-3.5 py-2.5 text-[15px] text-dq-charcoal placeholder:text-dq-charcoal/40 focus:border-dq-saffron focus:outline-none focus:ring-2 focus:ring-dq-saffron/25";
const label = "mb-1 block text-[13px] font-semibold text-dq-navy";
const fieldStyles = { input: field, label };

function Inline({ pieces, onNav }: { pieces: Piece[]; onNav: () => void }) {
  return (
    <>
      {pieces.map((p, i) =>
        p.t === "bold" ? <strong key={i} className="font-semibold">{p.v}</strong>
        : p.t === "link" ? <Link key={i} href={p.href} onClick={onNav} className="font-medium text-dq-saffron underline decoration-dq-saffron/40 underline-offset-2 hover:decoration-dq-saffron">{p.v}</Link>
        : <span key={i}>{p.v}</span>,
      )}
    </>
  );
}

function RichText({ text, onNav }: { text: string; onNav: () => void }) {
  const blocks = useMemo(() => parseBlocks(text), [text]);
  const out: ReactNode[] = [];
  let list: ReactNode[] = [];
  const flush = (k: number) => { if (list.length) out.push(<ul key={`ul${k}`} className="my-1 list-disc space-y-1 pl-5">{list}</ul>); list = []; };
  blocks.forEach((b, i) => {
    if (b.kind === "li") list.push(<li key={i}><Inline pieces={b.pieces} onNav={onNav} /></li>);
    else { flush(i); out.push(<p key={i} className="my-1 first:mt-0 last:mb-0"><Inline pieces={b.pieces} onNav={onNav} /></p>); }
  });
  flush(blocks.length);
  return <>{out}</>;
}

export default function EklavyaWindow({ open, path, onMinimize, onClose }: { open: boolean; path: string; onMinimize: () => void; onClose: () => void }) {
  const [view, setView] = useState<View>("boot");
  const [visitor, setVisitor] = useState<{ firstName: string; email: string } | null>(null);
  const [msgs, setMsgs] = useState<Msg[]>([]);
  const [faqs, setFaqs] = useState<Faq[]>([]);
  const [offer, setOffer] = useState<Offer | null>(null);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const [topic, setTopic] = useState<EklavyaCategory | null>(null);
  const [form, setForm] = useState({ name: "", email: "", phone: "", phoneCountry: "IN" as CountryCode, school: "", role: "principal" as VisitorRole });
  const [fieldErr, setFieldErr] = useState<Partial<Record<"name" | "email" | "phone" | "school", string>>>({});
  const [starting, setStarting] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [draftErr, setDraftErr] = useState("");
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState<{ number: string; email: string } | null>(null);
  const [locked, setLocked] = useState(false);
  const [live, setLive] = useState<Live | null>(null);
  const [liveOpen, setLiveOpen] = useState(false);
  const [liveBusy, setLiveBusy] = useState(false);
  const [copied, setCopied] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const nameRef = useRef<HTMLInputElement>(null);
  const toMsgs = (a: { role: "user" | "assistant"; text: string; at: number }[]): Msg[] => a.map((m, i) => ({ id: `${m.at}-${i}`, ...m }));

  useEffect(() => {
    let alive = true;
    void api<{ active?: boolean; available?: boolean; visitor?: { firstName: string; email: string }; messages?: Msg[]; faqs?: Faq[]; locked?: boolean }>(`/api/eklavya/session?path=${encodeURIComponent(path)}`).then((r) => {
      if (!alive) return;
      if (r.ok && r.data.active && r.data.visitor) {
        setVisitor(r.data.visitor);
        setMsgs(toMsgs(r.data.messages ?? []));
        setFaqs((r.data.messages?.length ?? 0) <= 1 ? (r.data.faqs ?? []) : []);
        setLocked(Boolean(r.data.locked));
        setView("chat");
      } else setView(r.ok && r.data.available === false ? "down" : "welcome");
    });
    return () => { alive = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- resume once, when the window first opens
  }, []);

  useEffect(() => {
    const el = listRef.current;
    if (!el) return;
    el.scrollTo({ top: view === "chat" ? el.scrollHeight : 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
  }, [msgs, sending, offer, view, done]);
  useEffect(() => { if (view === "onboard") nameRef.current?.focus(); if (view === "chat" && open) inputRef.current?.focus(); }, [view, open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: globalThis.KeyboardEvent) => { if (e.key === "Escape") onMinimize(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onMinimize]);

  const ended = useCallback(() => { setVisitor(null); setMsgs([]); setOffer(null); setDone(null); setLive(null); setView("welcome"); }, []);

  async function start(e: FormEvent) {
    e.preventDefault();
    const n = cleanName(form.name), em = cleanEmail(form.email), ph = cleanPhone(form.phone, form.phoneCountry), sc = checkSchoolName(form.school, { optional: true });
    const errs = { ...(n.ok ? {} : { name: n.error }), ...(em.ok ? {} : { email: em.error }), ...(ph.ok ? {} : { phone: ph.error }), ...(sc.ok ? {} : { school: sc.error }) };
    setFieldErr(errs);
    if (Object.keys(errs).length) return;
    setStarting(true);
    setError("");
    const r = await api<{ visitor: { firstName: string; email: string }; messages: Msg[]; faqs: Faq[] }>("/api/eklavya/session", { method: "POST", body: JSON.stringify({ ...form, topic, path }) });
    setStarting(false);
    if (!r.ok) { if (r.data.field) setFieldErr({ [r.data.field]: r.data.error }); else setError(r.data.error ?? "Please try again."); return; }
    setVisitor(r.data.visitor);
    setMsgs(toMsgs(r.data.messages));
    setFaqs(r.data.faqs ?? []);
    setView("chat");
  }

  async function send(opts: { text?: string; faq?: Faq }) {
    if (sending || locked) return;
    const text = opts.faq ? opts.faq.q : (opts.text ?? "").trim();
    if (!text) return;
    setError("");
    setOffer(null);
    setFaqs([]);
    setMsgs((m) => [...m, { id: uid(), role: "user", text, at: Date.now() }]);
    if (!opts.faq) setInput("");
    setSending(true);
    const r = await api<{ reply: string; at: number; offer: Offer | null; locked?: boolean }>("/api/eklavya/chat", { method: "POST", body: JSON.stringify(opts.faq ? { faqId: opts.faq.id, path } : { message: text, path }) });
    setSending(false);
    if (r.data.ended) return ended();
    if (!r.ok) { setError(r.data.error ?? "Please try again."); if (r.data.locked) setLocked(true); return; }
    setMsgs((m) => [...m, { id: uid(), role: "assistant", text: r.data.reply, at: r.data.at }]);
    if (r.data.locked) setLocked(true);
    setOffer(r.data.offer ?? null);
  }

  const onKey = (e: KeyboardEvent<HTMLTextAreaElement>) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); void send({ text: input }); } };

  function openTicket(o?: Offer | null) {
    const lastUser = [...msgs].reverse().find((m) => m.role === "user")?.text ?? "";
    const category = o?.category ?? (lastUser ? guessCategory(lastUser) : "general");
    setDraft({ idem: uid(), category, subject: o?.subject ?? lastUser.slice(0, 80), description: msgs.filter((m) => m.role === "user").slice(-3).map((m) => m.text).join("\n\n"), priority: o?.priority ?? "normal" });
    setDraftErr("");
    setDone(null);
  }

  async function saveTicket(e: FormEvent) {
    e.preventDefault();
    if (!draft || saving) return;
    setSaving(true);
    setDraftErr("");
    const r = await api<{ number: string; email: string }>("/api/eklavya/ticket", { method: "POST", body: JSON.stringify({ confirm: true, idemKey: draft.idem, category: draft.category, priority: draft.priority, subject: draft.subject, description: draft.description, path }) });
    setSaving(false);
    if (r.data.ended) return ended();
    if (!r.ok) { setDraftErr(r.data.error ?? "Please try again."); return; }
    setDone({ number: r.data.number, email: r.data.email });
    setDraft(null);
    setOffer(null);
    setMsgs((m) => [...m, { id: uid(), role: "assistant", text: `Your ticket **${r.data.number}** has been created. Our team will reply on **${r.data.email}**.`, at: Date.now() }]);
  }

  async function askLive() {
    setLiveOpen(true);
    if (live || liveBusy) return;
    setLiveBusy(true);
    const r = await api<Live>("/api/eklavya/live", { method: "POST", body: JSON.stringify({ path }) });
    setLiveBusy(false);
    if (r.data.ended) return ended();
    if (!r.ok) { setError(r.data.error ?? "Please try again."); setLiveOpen(false); return; }
    setLive({ code: r.data.code, whatsapp: r.data.whatsapp, telegram: r.data.telegram });
  }

  async function endChat() {
    await api("/api/eklavya/session", { method: "DELETE", body: "{}" });
    ended();
    onClose();
  }

  const nav = () => { if (window.matchMedia("(max-width: 640px)").matches) onMinimize(); };

  return (
    <section
      role="dialog"
      aria-modal="false"
      aria-label={`${EKLAVYA_NAME}, DronaIQ support chat`}
      hidden={!open}
      className="fixed inset-0 z-[60] flex flex-col overflow-hidden bg-dq-ivory shadow-2xl sm:inset-auto sm:bottom-5 sm:right-5 sm:h-[min(660px,calc(100dvh-2.5rem))] sm:w-[400px] sm:rounded-3xl sm:border sm:border-dq-line"
    >
      {/* header */}
      <header className="relative bg-gradient-to-br from-dq-navy-2 via-dq-navy to-dq-indigo px-4 pb-3 pt-3.5 text-white">
        <div className="flex items-center gap-3">
          <span className="relative shrink-0">
            <Image src={AVATAR_SRC} alt="" width={44} height={44} className="h-11 w-11 rounded-full bg-white ring-2 ring-white/70" />
            <span className="absolute bottom-0 right-0 h-3 w-3 rounded-full border-2 border-dq-navy bg-emerald-400" aria-hidden />
          </span>
          <div className="min-w-0 flex-1">
            <p className="font-brand text-[17px] font-extrabold leading-tight">{EKLAVYA_NAME}</p>
            <p className="truncate text-xs text-white/75">{EKLAVYA_TAGLINE} · by Drona<span className="text-dq-gold-soft">IQ</span></p>
          </div>
          <button type="button" onClick={onMinimize} aria-label="Minimise chat" className="grid h-9 w-9 place-items-center rounded-full text-white/80 hover:bg-white/10 hover:text-white"><Minus className="h-5 w-5" /></button>
          <button type="button" onClick={visitor ? endChat : onClose} aria-label={visitor ? "End chat" : "Close chat"} className="grid h-9 w-9 place-items-center rounded-full text-white/80 hover:bg-white/10 hover:text-white"><X className="h-5 w-5" /></button>
        </div>
      </header>
      <div className="dq-tricolor" aria-hidden />

      {/* body */}
      <div ref={listRef} className="min-h-0 flex-1 overflow-y-auto px-4 py-4" aria-live="polite">
        {view === "boot" && <p className="mt-10 text-center text-sm text-dq-charcoal/70">Connecting…</p>}

        {view === "down" && (
          <div className="mt-6 space-y-3 text-center text-[15px] text-dq-charcoal">
            <LifeBuoy className="mx-auto h-9 w-9 text-dq-saffron" />
            <p className="font-semibold text-dq-navy">Chat is resting for a moment.</p>
            <p>Please write to <a className="font-medium text-dq-saffron underline" href={`mailto:${SUPPORT_EMAIL}`}>{SUPPORT_EMAIL}</a>, or use the <Link className="font-medium text-dq-saffron underline" href="/company/contact" onClick={nav}>contact page</Link>.</p>
          </div>
        )}

        {view === "welcome" && (
          <div>
            <p className="font-brand text-xl font-extrabold text-dq-navy">Namaste! 🙏</p>
            <p className="mt-1 text-[15px] leading-relaxed text-dq-charcoal/80">I&apos;m {EKLAVYA_NAME}. I can explain DronaIQ, help you choose modules and a plan, guide you through set-up, or connect you with our team. What would you like help with?</p>
            <div className="mt-4 grid grid-cols-2 gap-2.5">
              {TILES.map((t) => (
                <button key={t.c} type="button" onClick={() => { setTopic(t.c); setView("onboard"); }}
                  className="flex items-center gap-2.5 rounded-2xl border border-dq-line bg-white px-3 py-3 text-left text-[13.5px] font-semibold text-dq-navy shadow-sm transition hover:-translate-y-px hover:border-dq-saffron/50 hover:shadow">
                  <span className="grid h-8 w-8 shrink-0 place-items-center rounded-xl bg-dq-saffron/10 text-dq-saffron">{t.icon}</span>{CATEGORY_LABEL[t.c]}
                </button>
              ))}
            </div>
            <button type="button" onClick={() => { setTopic("general"); setView("onboard"); }} className="dq-btn-saffron mt-4 flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-3 text-[15px] font-semibold">
              <MessageCircle className="h-4 w-4" />Ask me anything
            </button>
            <p className="mt-3 text-center text-xs text-dq-charcoal/70">Prefer to read? <Link href="/faq" onClick={nav} className="font-medium text-dq-saffron underline">See all FAQs</Link></p>
          </div>
        )}

        {view === "onboard" && (
          <form onSubmit={start} className="space-y-3.5" noValidate>
            <div>
              <p className="font-brand text-lg font-extrabold text-dq-navy">A few details first</p>
              <p className="text-[13.5px] text-dq-charcoal/70">So our team can follow up if you need them. {topic && topic !== "general" ? <>Topic: <strong className="text-dq-navy">{CATEGORY_LABEL[topic]}</strong>.</> : null}</p>
            </div>
            <div><label className={label} htmlFor="ek-name">Your name</label><input id="ek-name" ref={nameRef} className={field} autoComplete="name" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} aria-invalid={Boolean(fieldErr.name)} />{fieldErr.name && <p className="mt-1 text-xs text-red-700">{fieldErr.name}</p>}</div>
            <EmailField styles={fieldStyles} value={form.email} onChange={(email) => { setForm((f) => ({ ...f, email })); setFieldErr((x) => ({ ...x, email: undefined })); }} error={fieldErr.email} />
            <PhoneField styles={fieldStyles} value={form.phone} country={form.phoneCountry} onChange={(v) => { setForm((f) => ({ ...f, phone: v.phone, phoneCountry: v.country })); setFieldErr((x) => ({ ...x, phone: undefined })); }} error={fieldErr.phone} />
            <div className="grid grid-cols-2 gap-3">
              <div><label className={label} htmlFor="ek-role">I am a</label><select id="ek-role" className={field} value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as VisitorRole })}>{ROLES.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select></div>
              <div><label className={label} htmlFor="ek-school">School <span className="font-normal text-dq-charcoal/70">(optional)</span></label><input id="ek-school" className={field} autoComplete="organization" value={form.school} onChange={(e) => setForm({ ...form, school: e.target.value })} aria-invalid={Boolean(fieldErr.school)} />{fieldErr.school && <p className="mt-1 text-xs text-red-700">{fieldErr.school}</p>}</div>
            </div>
            {error && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
            <button type="submit" disabled={starting} className="dq-btn-saffron flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-3 text-[15px] font-semibold disabled:opacity-60">{starting ? "Starting…" : "Start chat"}</button>
            <p className="text-center text-[11.5px] leading-snug text-dq-charcoal/70">We use these details only to help you. Please never share passwords or OTPs in chat.</p>
            <button type="button" onClick={() => setView("welcome")} className="mx-auto block text-xs font-medium text-dq-navy/70 underline">Back</button>
          </form>
        )}

        {view === "chat" && (
          <ol className="space-y-3">
            {msgs.map((m) => (
              <li key={m.id} className={`flex items-end gap-2 ${m.role === "user" ? "justify-end" : ""}`}>
                {m.role === "assistant" && <Image src={AVATAR_SRC} alt="" width={28} height={28} className="h-7 w-7 shrink-0 rounded-full bg-white ring-1 ring-dq-line" />}
                <div className={`max-w-[82%] rounded-2xl px-3.5 py-2.5 text-[14.5px] leading-relaxed shadow-sm ${m.role === "user" ? "rounded-br-md bg-dq-saffron text-white" : "rounded-bl-md border border-dq-line bg-white text-dq-charcoal"}`}>
                  {m.role === "assistant" ? <RichText text={m.text} onNav={nav} /> : <p className="whitespace-pre-wrap break-words">{m.text}</p>}
                  <p className={`mt-1 text-right text-[10.5px] ${m.role === "user" ? "text-white/70" : "text-dq-charcoal/45"}`}>{time(m.at)}</p>
                </div>
              </li>
            ))}
            {faqs.length > 0 && (
              <li className="flex flex-wrap gap-2 pl-9" aria-label="Suggested questions">
                {faqs.map((f) => <button key={f.id} type="button" onClick={() => void send({ faq: f })} className="rounded-full border border-dq-saffron/40 bg-white px-3 py-1.5 text-left text-[13px] font-medium text-dq-navy hover:bg-dq-saffron/5">{f.q}</button>)}
              </li>
            )}
            {sending && (
              <li className="flex items-end gap-2" aria-label="Eklavya is typing">
                <Image src={AVATAR_SRC} alt="" width={28} height={28} className="h-7 w-7 rounded-full bg-white ring-1 ring-dq-line" />
                <span className="flex gap-1 rounded-2xl rounded-bl-md border border-dq-line bg-white px-3.5 py-3">{["[animation-delay:-0.3s]", "[animation-delay:-0.15s]", ""].map((d, i) => <span key={i} className={`h-2 w-2 animate-bounce rounded-full bg-dq-navy/40 motion-reduce:animate-none ${d}`} />)}</span>
              </li>
            )}
            {offer && !draft && (
              <li className="ml-9 rounded-2xl border border-dq-gold/50 bg-dq-gold/10 p-3 text-[13.5px] text-dq-charcoal">
                <p>Want our team to take this up? I can create a ticket: <strong className="text-dq-navy">{offer.subject}</strong></p>
                <div className="mt-2 flex gap-2">
                  <button type="button" onClick={() => openTicket(offer)} className="dq-btn-saffron rounded-xl px-3 py-1.5 text-[13px] font-semibold">Review ticket</button>
                  <button type="button" onClick={() => setOffer(null)} className="rounded-xl px-3 py-1.5 text-[13px] font-medium text-dq-navy/70 hover:bg-dq-navy/5">Not now</button>
                </div>
              </li>
            )}
          </ol>
        )}
      </div>

      {/* ticket sheet */}
      {draft && (
        <form onSubmit={saveTicket} className="space-y-3 border-t border-dq-line bg-white px-4 py-4" aria-label="Create a support ticket">
          <div className="flex items-center justify-between"><p className="font-brand text-[15px] font-extrabold text-dq-navy">Create a support ticket</p><button type="button" aria-label="Cancel ticket" onClick={() => setDraft(null)} className="grid h-8 w-8 place-items-center rounded-full text-dq-navy/60 hover:bg-dq-navy/5"><X className="h-4 w-4" /></button></div>
          <div><label className={label} htmlFor="ek-cat">About</label><select id="ek-cat" className={field} value={draft.category} onChange={(e) => setDraft({ ...draft, category: e.target.value as EklavyaCategory })}>{CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABEL[c]}</option>)}</select></div>
          <div><label className={label} htmlFor="ek-sub">Subject</label><input id="ek-sub" className={field} maxLength={LIMITS.subject} value={draft.subject} onChange={(e) => setDraft({ ...draft, subject: e.target.value })} required /></div>
          <div><label className={label} htmlFor="ek-desc">Details</label><textarea id="ek-desc" rows={4} className={`${field} resize-none`} maxLength={LIMITS.description} value={draft.description} onChange={(e) => setDraft({ ...draft, description: e.target.value })} required /></div>
          {draftErr && <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-700">{draftErr}</p>}
          <button type="submit" disabled={saving} className="dq-btn-saffron flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-2.5 text-[15px] font-semibold disabled:opacity-60"><Ticket className="h-4 w-4" />{saving ? "Sending…" : "Confirm and send"}</button>
        </form>
      )}

      {/* live hand-off sheet */}
      {liveOpen && !draft && (
        <div className="space-y-3 border-t border-dq-line bg-white px-4 py-4" role="region" aria-label="Talk to a person">
          <div className="flex items-center justify-between"><p className="font-brand text-[15px] font-extrabold text-dq-navy">Talk to a person</p><button type="button" aria-label="Close" onClick={() => setLiveOpen(false)} className="grid h-8 w-8 place-items-center rounded-full text-dq-navy/60 hover:bg-dq-navy/5"><X className="h-4 w-4" /></button></div>
          {!live ? <p className="text-sm text-dq-charcoal/70">Getting your reference…</p> : (
            <>
              <p className="text-[13.5px] text-dq-charcoal/80">Our team has been told you&apos;re coming. Continue on WhatsApp or Telegram and share this reference:</p>
              <div className="flex items-center justify-between rounded-xl border border-dashed border-dq-saffron/60 bg-dq-saffron/5 px-3 py-2">
                <code className="font-mono text-lg font-bold tracking-wider text-dq-navy">{live.code}</code>
                <button type="button" onClick={() => { void navigator.clipboard?.writeText(live.code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }); }} className="inline-flex items-center gap-1 rounded-lg px-2 py-1 text-xs font-semibold text-dq-navy hover:bg-dq-navy/5">{copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}{copied ? "Copied" : "Copy"}</button>
              </div>
              <div className="grid gap-2 sm:grid-cols-2">
                <a href={live.whatsapp} target="_blank" rel="noopener noreferrer" className="flex items-center justify-center gap-2 rounded-xl bg-[#1f8f4e] px-3 py-2.5 text-sm font-semibold text-white hover:brightness-110"><MessageCircle className="h-4 w-4" />WhatsApp</a>
                {live.telegram && <a href={live.telegram} target="_blank" rel="noopener noreferrer" className="flex items-center justify-center gap-2 rounded-xl bg-[#2a7fc1] px-3 py-2.5 text-sm font-semibold text-white hover:brightness-110"><Send className="h-4 w-4" />Telegram</a>}
              </div>
            </>
          )}
        </div>
      )}

      {/* composer */}
      {view === "chat" && !draft && (
        <div className="border-t border-dq-line bg-white px-3 pb-3 pt-2.5">
          {error && <p role="alert" className="mb-2 rounded-xl bg-red-50 px-3 py-2 text-[13px] text-red-700">{error}</p>}
          {locked ? <p className="rounded-xl bg-dq-navy/5 px-3 py-2 text-center text-[13px] text-dq-charcoal/70">This chat is closed.</p> : (
            <form onSubmit={(e) => { e.preventDefault(); void send({ text: input }); }} className="flex items-end gap-2">
              <label htmlFor="ek-input" className="sr-only">Message Eklavya</label>
              <textarea id="ek-input" ref={inputRef} rows={1} value={input} maxLength={LIMITS.message} onChange={(e) => setInput(e.target.value)} onKeyDown={onKey} placeholder="Ask about DronaIQ…" className="max-h-28 min-h-[44px] flex-1 resize-none rounded-2xl border border-dq-line bg-dq-ivory px-3.5 py-2.5 text-[14.5px] text-dq-charcoal placeholder:text-dq-charcoal/40 focus:border-dq-saffron focus:outline-none focus:ring-2 focus:ring-dq-saffron/25" />
              <button type="submit" disabled={sending || !input.trim()} aria-label="Send message" className="dq-btn-saffron grid h-11 w-11 shrink-0 place-items-center rounded-full disabled:opacity-50"><ArrowUp className="h-5 w-5" /></button>
            </form>
          )}
          {!locked && (
            <div className="mt-2 flex items-center justify-center gap-1 text-[12.5px] font-semibold text-dq-navy/75">
              <button type="button" onClick={() => void askLive()} className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 hover:bg-dq-navy/5"><UserRound className="h-3.5 w-3.5" />Talk to a person</button>
              <span className="text-dq-line" aria-hidden>|</span>
              <button type="button" onClick={() => openTicket(offer)} className="inline-flex items-center gap-1.5 rounded-full px-2.5 py-1.5 hover:bg-dq-navy/5"><Ticket className="h-3.5 w-3.5" />Create a ticket</button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
