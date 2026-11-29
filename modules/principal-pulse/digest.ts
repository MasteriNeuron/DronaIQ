import { formatPaise } from "@/lib/pricing/engine";

export interface PulseSnapshot {
  as_of: string;
  fees: { collected_paise: number; target_paise: number | null; aging: Record<string, { invoices: number; balance_paise: number }> };
  attendance: { anomalies: number };
  documents: { expired: number; expiring: number; next: { label: string; days_left: number }[] | null; open_breaches: number };
  admissions: { funnel: Record<string, number>; new_today: number };
}

export interface TransportSummary { total: number; noncompliant: number }

const n = (x: unknown) => Number(x ?? 0);

/** Exactly five crisp lines, exceptions first. Deterministic and side-effect free. */
export function composeDigest(s: PulseSnapshot, transport?: TransportSummary | null): [string, string, string, string, string] {
  const collected = n(s.fees.collected_paise);
  const target = s.fees.target_paise == null ? null : n(s.fees.target_paise);
  const l1 = target && target > 0
    ? `Fees: ${formatPaise(collected)} collected today of ${formatPaise(target)} target (${Math.round((collected * 100) / target)}%).`
    : `Fees: ${formatPaise(collected)} collected today.`;

  const aging = s.fees.aging ?? {};
  const overdue = ["d1_7", "d8_30", "d31_60", "d60_plus"].reduce((a, k) => ({ i: a.i + n(aging[k]?.invoices), p: a.p + n(aging[k]?.balance_paise) }), { i: 0, p: 0 });
  const old = n(aging.d31_60?.balance_paise) + n(aging.d60_plus?.balance_paise);
  const l2 = overdue.i === 0 ? "Overdue: nothing overdue." : `Overdue: ${formatPaise(overdue.p)} across ${overdue.i} invoice${overdue.i === 1 ? "" : "s"}${old > 0 ? `; ${formatPaise(old)} is 30+ days old` : ""}.`;

  const a = n(s.attendance.anomalies);
  const l3 = a === 0 ? "Attendance: no anomalies." : `Attendance: ${a} student${a === 1 ? "" : "s"} absent 3+ of the last 7 days.`;

  const d = s.documents, parts: string[] = [];
  if (n(d.open_breaches) > 0) parts.push(`${d.open_breaches} OPEN BREACH${n(d.open_breaches) === 1 ? "" : "ES"} (72h clock)`);
  if (n(d.expired) > 0) parts.push(`${d.expired} expired document${n(d.expired) === 1 ? "" : "s"}`);
  if (n(d.expiring) > 0) {
    const next = d.next?.find((x) => x.days_left >= 0);
    parts.push(`${d.expiring} expiring within 60 days${next ? ` (next: ${next.label} in ${next.days_left}d)` : ""}`);
  }
  if (transport && n(transport.noncompliant) > 0) parts.push(`${transport.noncompliant} of ${transport.total} school bus${n(transport.total) === 1 ? "" : "es"} not fully compliant`);
  const l4 = parts.length ? `Compliance: ${parts.join("; ")}.` : "Compliance: all documents current.";

  const f = s.admissions.funnel ?? {};
  const l5 = `Admissions: ${n(s.admissions.new_today)} new today. Funnel: ${n(f.new_enquiry)} new, ${n(f.whatsapp_qualified)} qualified, ${n(f.campus_visit)} visit, ${n(f.documents)} docs, ${n(f.enrolled)} enrolled.`;
  return [l1, l2, l3, l4, l5];
}
