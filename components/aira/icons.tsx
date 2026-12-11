/**
 * Aira's icons. Topic icons are small "3D-style" illustrations (soft gradients, a highlight and a contact shadow),
 * drawn inline so they cost no requests. UI icons are plain strokes in currentColor.
 * Gradient ids include a per-use suffix so several copies can share a page.
 */
import { useId, type ReactNode } from "react";

function Art({ children, label }: { children: (id: string) => ReactNode; label?: string }) {
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  return (
    <svg viewBox="0 0 48 48" className="aira-art" aria-hidden={label ? undefined : true} role={label ? "img" : undefined} aria-label={label}>
      <ellipse cx="24" cy="44" rx="14" ry="2.6" fill="#1E1B4B" opacity=".12" />
      {children(id)}
    </svg>
  );
}
const G = ({ id, a, b, x2 = "0", y2 = "1" }: { id: string; a: string; b: string; x2?: string; y2?: string }) => (
  <linearGradient id={id} x1="0" y1="0" x2={x2} y2={y2}><stop offset="0" stopColor={a} /><stop offset="1" stopColor={b} /></linearGradient>
);

export const TOPIC_ART: Record<string, () => ReactNode> = {
  cap: () => <Art>{(i) => <><defs><G id={`${i}a`} a="#5B7CFF" b="#2C3FBF" /><G id={`${i}b`} a="#3A4FD8" b="#1E2A8A" /></defs>
    <path d="M24 8 44 17 24 26 4 17z" fill={`url(#${i}a)`} /><path d="M12 21v9c0 4 6 7 12 7s12-3 12-7v-9l-12 5z" fill={`url(#${i}b)`} />
    <path d="M24 8 44 17 24 26" fill="#fff" opacity=".18" /><path d="M40 19v12" stroke="#F5B731" strokeWidth="2" /><circle cx="40" cy="33" r="2.6" fill="#F5B731" /></>}</Art>,
  book: () => <Art>{(i) => <><defs><G id={`${i}a`} a="#FFB86B" b="#F07B3F" /><G id={`${i}b`} a="#FFFFFF" b="#FFE9D6" /></defs>
    <path d="M6 12c6-3 12-2 18 2 6-4 12-5 18-2v26c-6-2-12-1-18 3-6-4-12-5-18-3z" fill={`url(#${i}a)`} />
    <path d="M9 13c5-2 10-1 14 2v22c-4-3-9-4-14-2zM39 13c-5-2-10-1-14 2v22c4-3 9-4 14-2z" fill={`url(#${i}b)`} />
    <path d="M13 19h7M13 23h7M28 19h7M28 23h5" stroke="#F0A36B" strokeWidth="1.6" strokeLinecap="round" /><path d="M32 6v10l3-2 3 2V6z" fill="#E8453C" /></>}</Art>,
  calendar: () => <Art>{(i) => <><defs><G id={`${i}a`} a="#FF6B6B" b="#E03131" /></defs>
    <rect x="7" y="10" width="34" height="30" rx="6" fill="#fff" /><path d="M7 16a6 6 0 0 1 6-6h22a6 6 0 0 1 6 6v4H7z" fill={`url(#${i}a)`} />
    <rect x="14" y="6" width="4" height="8" rx="2" fill="#9AA3B5" /><rect x="30" y="6" width="4" height="8" rx="2" fill="#9AA3B5" />
    <g fill="#F87171"><rect x="13" y="25" width="5" height="4" rx="1" /><rect x="21.5" y="25" width="5" height="4" rx="1" /><rect x="30" y="25" width="5" height="4" rx="1" /><rect x="13" y="32" width="5" height="4" rx="1" /><rect x="21.5" y="32" width="5" height="4" rx="1" fill="#6366F1" /></g></>}</Art>,
  rupee: () => <Art>{(i) => <><defs><G id={`${i}a`} a="#FFD56B" b="#F59E0B" /></defs>
    <circle cx="24" cy="23" r="17" fill={`url(#${i}a)`} /><circle cx="24" cy="23" r="13" fill="none" stroke="#fff" strokeOpacity=".5" strokeWidth="1.5" />
    <path d="M17 15h14M17 20h14M19 15c8 0 8 10 0 10h-2l11 10" stroke="#9A5B00" strokeWidth="2.6" fill="none" strokeLinecap="round" strokeLinejoin="round" /></>}</Art>,
  school: () => <Art>{(i) => <><defs><G id={`${i}a`} a="#FFC95C" b="#F59E0B" /><G id={`${i}b`} a="#6EA8FF" b="#3B6FE0" /></defs>
    <path d="M4 22 24 12l20 10v18H4z" fill={`url(#${i}a)`} /><rect x="16" y="16" width="16" height="24" fill="#FFF3D6" /><path d="M14 18 24 10l10 8" fill="none" stroke="#E8453C" strokeWidth="3" strokeLinejoin="round" />
    <rect x="20" y="30" width="8" height="10" rx="1.5" fill={`url(#${i}b)`} /><circle cx="24" cy="22" r="3" fill={`url(#${i}b)`} /><path d="M24 10V3l6 2-6 2" fill="#E8453C" stroke="#E8453C" strokeWidth="1" />
    <g fill="#6EA8FF"><rect x="7" y="26" width="5" height="5" rx="1" /><rect x="36" y="26" width="5" height="5" rx="1" /></g></>}</Art>,
  pin: () => <Art>{(i) => <><defs><G id={`${i}a`} a="#FF7A8A" b="#E11D48" /></defs>
    <ellipse cx="24" cy="40" rx="9" ry="3" fill="#FDA4AF" opacity=".6" /><path d="M24 4c-8 0-14 6-14 14 0 10 14 22 14 22s14-12 14-22c0-8-6-14-14-14z" fill={`url(#${i}a)`} />
    <circle cx="24" cy="18" r="5.5" fill="#fff" /><path d="M16 11c2-3 5-4 8-4" stroke="#fff" strokeOpacity=".55" strokeWidth="2" strokeLinecap="round" fill="none" /></>}</Art>,
  phone: () => <Art>{(i) => <><defs><G id={`${i}a`} a="#4ADE80" b="#16A34A" /></defs>
    <path d="M14 6c2-1 4 0 5 2l3 6c1 2 0 4-1 5l-3 2c2 5 6 9 11 11l2-3c1-2 3-2 5-1l6 3c2 1 3 3 2 5l-2 4c-1 2-3 3-5 3C21 42 6 27 6 9c0-2 1-4 3-5z" fill={`url(#${i}a)`} />
    <path d="M12 9c1-1 2-1 3 0" stroke="#fff" strokeOpacity=".6" strokeWidth="2" strokeLinecap="round" fill="none" /></>}</Art>,
  people: () => <Art>{(i) => <><defs><G id={`${i}a`} a="#A78BFA" b="#7C3AED" /><G id={`${i}b`} a="#FDBA74" b="#F97316" /></defs>
    <circle cx="15" cy="16" r="6" fill={`url(#${i}a)`} /><circle cx="33" cy="16" r="6" fill={`url(#${i}b)`} /><path d="M4 36c0-7 5-12 11-12s11 5 11 12z" fill={`url(#${i}a)`} />
    <path d="M22 36c0-7 5-12 11-12s11 5 11 12z" fill={`url(#${i}b)`} /><circle cx="24" cy="21" r="6.5" fill="#F472B6" /><path d="M13 40c0-7 5-12 11-12s11 5 11 12z" fill="#EC4899" /></>}</Art>,
  bus: () => <Art>{(i) => <><defs><G id={`${i}a`} a="#FFD24D" b="#F5A300" /></defs>
    <rect x="7" y="8" width="34" height="28" rx="6" fill={`url(#${i}a)`} /><rect x="11" y="12" width="26" height="11" rx="2.5" fill="#BDE3FF" />
    <path d="M11 12h26v4H11z" fill="#fff" opacity=".4" /><circle cx="14" cy="29" r="2" fill="#fff" /><circle cx="34" cy="29" r="2" fill="#fff" />
    <rect x="11" y="35" width="7" height="5" rx="2" fill="#374151" /><rect x="30" y="35" width="7" height="5" rx="2" fill="#374151" /></>}</Art>,
  exam: () => <Art>{(i) => <><defs><G id={`${i}a`} a="#7DD3FC" b="#0284C7" /></defs>
    <rect x="9" y="6" width="28" height="35" rx="4" fill="#fff" /><rect x="17" y="3" width="12" height="7" rx="2" fill={`url(#${i}a)`} />
    <path d="m14 18 2 2 4-4M14 27l2 2 4-4" stroke="#22C55E" strokeWidth="2" fill="none" strokeLinecap="round" /><path d="M24 18h8M24 27h8M14 35h18" stroke="#94A3B8" strokeWidth="2" strokeLinecap="round" />
    <path d="m36 22 6-6 3 3-6 6-4 1z" fill="#F59E0B" /></>}</Art>,
  sun: () => <Art>{(i) => <><defs><G id={`${i}a`} a="#FFE066" b="#FFA41B" /></defs>
    <g stroke="#FFB020" strokeWidth="3" strokeLinecap="round"><path d="M24 3v5M24 37v5M5 22h5M38 22h5M10 9l3 3M35 32l3 3M10 35l3-3M35 12l3-3" /></g>
    <circle cx="24" cy="22" r="10" fill={`url(#${i}a)`} /><path d="M19 17c2-2 5-2 7-1" stroke="#fff" strokeOpacity=".7" strokeWidth="2" strokeLinecap="round" fill="none" /></>}</Art>,
  campus: () => <Art>{(i) => <><defs><G id={`${i}a`} a="#86EFAC" b="#22C55E" /></defs>
    <rect x="5" y="16" width="38" height="24" rx="3" fill="#FDE7C7" /><path d="M5 16h38l-4-6H9z" fill="#E8453C" />
    <g fill="#60A5FA"><rect x="10" y="21" width="5" height="6" rx="1" /><rect x="19" y="21" width="5" height="6" rx="1" /><rect x="33" y="21" width="5" height="6" rx="1" /></g>
    <rect x="25" y="28" width="6" height="12" rx="1" fill="#8B5E3C" /><circle cx="9" cy="36" r="5" fill={`url(#${i}a)`} /><circle cx="40" cy="35" r="5" fill={`url(#${i}a)`} /></>}</Art>,
  visit: () => <Art>{(i) => <><defs><G id={`${i}a`} a="#C4B5FD" b="#8B5CF6" /></defs>
    <rect x="6" y="9" width="30" height="30" rx="6" fill="#fff" /><path d="M6 15a6 6 0 0 1 6-6h18a6 6 0 0 1 6 6v3H6z" fill={`url(#${i}a)`} />
    <circle cx="35" cy="33" r="9" fill="#22C55E" /><path d="m31 33 3 3 5-6" stroke="#fff" strokeWidth="2.4" fill="none" strokeLinecap="round" /></>}</Art>,
};

const ICON_OF: Record<string, keyof typeof TOPIC_ART> = {
  admissions: "cap", programmes: "book", fees: "rupee", facilities: "school", events: "calendar", location: "pin", contact: "phone",
  support: "people", transport: "bus", calendar: "calendar", exams: "exam", holidays: "sun", campus: "campus", visit: "visit", callback: "phone",
};
export function TopicArt({ topic }: { topic: string }) {
  const Fn = TOPIC_ART[ICON_OF[topic] ?? topic] ?? TOPIC_ART.school!;
  return <>{Fn()}</>;
}

/** Small line icons for the interface. */
const P = { fill: "none", stroke: "currentColor", strokeWidth: 2, strokeLinecap: "round" as const, strokeLinejoin: "round" as const };
export const UiIcon = {
  send: () => <svg viewBox="0 0 24 24" aria-hidden><path d="M21 3 10.5 13.5M21 3l-6.5 18-4-7.5L3 9.5z" {...P} /></svg>,
  back: () => <svg viewBox="0 0 24 24" aria-hidden><path d="M19 12H5m6-6-6 6 6 6" {...P} /></svg>,
  close: () => <svg viewBox="0 0 24 24" aria-hidden><path d="M6 6l12 12M18 6 6 18" {...P} /></svg>,
  plus: () => <svg viewBox="0 0 24 24" aria-hidden><path d="M12 5v14M5 12h14" {...P} /></svg>,
  minimise: () => <svg viewBox="0 0 24 24" aria-hidden><path d="M6 12h12" {...P} /></svg>,
  more: () => <svg viewBox="0 0 24 24" aria-hidden><circle cx="12" cy="5" r="1.6" fill="currentColor" /><circle cx="12" cy="12" r="1.6" fill="currentColor" /><circle cx="12" cy="19" r="1.6" fill="currentColor" /></svg>,
  sparkle: () => <svg viewBox="0 0 24 24" aria-hidden><path d="M10 3c.6 3.6 2.4 5.4 6 6-3.6.6-5.4 2.4-6 6-.6-3.6-2.4-5.4-6-6 3.6-.6 5.4-2.4 6-6zM18 13c.3 1.8 1.2 2.7 3 3-1.8.3-2.7 1.2-3 3-.3-1.8-1.2-2.7-3-3 1.8-.3 2.7-1.2 3-3z" fill="currentColor" /></svg>,
  ticks: () => <svg viewBox="0 0 24 24" aria-hidden><path d="m2 13 4 4 8-9M10 17l1 0 8-9" {...P} /></svg>,
  check: () => <svg viewBox="0 0 24 24" aria-hidden><path d="m5 12 4 4 10-10" {...P} /></svg>,
  flag: () => <svg viewBox="0 0 24 24" aria-hidden><path d="M5 21V4m0 0h11l-2 4 2 4H5" {...P} /></svg>,
  phone: () => <svg viewBox="0 0 24 24" aria-hidden><path d="M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a2 2 0 0 1-2 2A16 16 0 0 1 3 6a2 2 0 0 1 2-2" {...P} /></svg>,
  whatsapp: () => <svg viewBox="0 0 24 24" aria-hidden><path d="M3 21l1.6-4.7A8.5 8.5 0 1 1 8 19.6z" {...P} /><path d="M9 9c0 3 3 6 6 6l1-1.5-2-1-1 1c-1-.5-2-1.5-2.5-2.5l1-1-1-2z" fill="currentColor" /></svg>,
  mail: () => <svg viewBox="0 0 24 24" aria-hidden><rect x="3" y="5" width="18" height="14" rx="2" {...P} /><path d="m3 7 9 6 9-6" {...P} /></svg>,
  map: () => <svg viewBox="0 0 24 24" aria-hidden><path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2zM9 4v14M15 6v14" {...P} /></svg>,
  link: () => <svg viewBox="0 0 24 24" aria-hidden><path d="M10 14a4 4 0 0 0 6 0l3-3a4 4 0 0 0-6-6l-1 1M14 10a4 4 0 0 0-6 0l-3 3a4 4 0 0 0 6 6l1-1" {...P} /></svg>,
  grid: () => <svg viewBox="0 0 24 24" aria-hidden><rect x="4" y="4" width="7" height="7" rx="2" {...P} /><rect x="13" y="4" width="7" height="7" rx="2" {...P} /><rect x="4" y="13" width="7" height="7" rx="2" {...P} /><rect x="13" y="13" width="7" height="7" rx="2" {...P} /></svg>,
  shield: () => <svg viewBox="0 0 24 24" aria-hidden><path d="M12 3 5 6v6c0 4 3 7.5 7 9 4-1.5 7-5 7-9V6z" {...P} /></svg>,
  globe: () => <svg viewBox="0 0 24 24" aria-hidden><circle cx="12" cy="12" r="9" {...P} /><path d="M3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18" {...P} /></svg>,
  headset: () => <svg viewBox="0 0 24 24" aria-hidden><path d="M4 14v-2a8 8 0 0 1 16 0v2" {...P} /><rect x="3" y="13" width="4" height="6" rx="1.5" {...P} /><rect x="17" y="13" width="4" height="6" rx="1.5" {...P} /><path d="M19 19c0 1.5-2 2.5-5 2.5" {...P} /></svg>,
  bell: () => <svg viewBox="0 0 24 24" aria-hidden><path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 20a2 2 0 0 0 4 0" {...P} /></svg>,
  arrow: () => <svg viewBox="0 0 24 24" aria-hidden><path d="M5 12h14m-6-6 6 6-6 6" {...P} /></svg>,
};
