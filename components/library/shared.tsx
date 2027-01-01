"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { api } from "./api";
import type { Book, CampusChoices, Id, Member } from "./types";
import { Btn, Field, SelectField, SearchBox, inputCls, useResource } from "@/components/inventory-procurement/kit";

/** Adds "Class" only when the label does not already start with it ("8" becomes "Class 8", "Class 8" stays). */
export function classText(label: string): string {
  const t = label.trim();
  return /^class\b/i.test(t) ? t : `Class ${t}`;
}

/** Shared across the screens so a campus is named the same way everywhere. */
export function useCampuses() {
  const r = useResource((signal) => api.campuses({ signal }), []);
  const byId = useMemo(() => new Map((r.data?.items ?? []).map((c) => [c.id, c])), [r.data]);
  const name = (id: Id | null | undefined): string => (id ? byId.get(id)?.name ?? "Another campus" : "Whole school");
  return { ...r, choices: r.data as CampusChoices | null, name };
}
export type Campuses = ReturnType<typeof useCampuses>;

/** A "which campus" filter. Hidden for people who work at one campus; "All my campuses" is the default for the rest. */
export function CampusFilter({ campuses, value, onChange }: { campuses: Campuses; value: string; onChange: (v: string) => void }) {
  const items = campuses.choices?.items ?? [];
  if (items.length < 2) return null;
  return (
    <div className="min-w-[10rem]">
      <SelectField label="Campus" value={value} onChange={onChange} options={items.map((c) => ({ value: c.id, label: c.status === "suspended" ? `${c.name} (suspended)` : c.name }))}
        placeholder={campuses.choices?.mode === "school_wide" ? "All campuses" : "All my campuses"} />
    </div>
  );
}

/** Offset paging for lists the server pages (the loan and reservation lists can be long). */
export function ServerPager({ total, offset, limit, onOffset }: { total: number; offset: number; limit: number; onOffset: (n: number) => void }) {
  if (total <= limit) return total > 0 ? <p className="mt-3 text-xs text-[#64748B]">Showing all {total}</p> : null;
  const from = offset + 1, to = Math.min(total, offset + limit), page = Math.floor(offset / limit) + 1, pages = Math.ceil(total / limit);
  return (
    <nav className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#64748B]" aria-label="Pages">
      <span>Showing {from}–{to} of {total}</span>
      <span className="flex items-center gap-1.5">
        <Btn variant="secondary" small onClick={() => onOffset(Math.max(0, offset - limit))} disabled={offset <= 0} aria-label="Previous page"><ChevronLeft className="h-3.5 w-3.5" />Prev</Btn>
        <span className="px-1">Page {page} of {pages}</span>
        <Btn variant="secondary" small onClick={() => onOffset(offset + limit)} disabled={to >= total} aria-label="Next page">Next<ChevronRight className="h-3.5 w-3.5" /></Btn>
      </span>
    </nav>
  );
}

/** Waits a moment after typing before it tells the screen, so each keystroke is not a request. */
export function useDebounced<T>(value: T, ms = 300): T {
  const [v, setV] = useState(value);
  useEffect(() => { const t = setTimeout(() => setV(value), ms); return () => clearTimeout(t); }, [value, ms]);
  return v;
}

/** Search the catalogue and pick one book. Shows what is available so a person does not pick a book with no free copy by mistake. */
export function BookPicker({ value, onChange, campusId, label = "Book", required }: { value: Book | null; onChange: (b: Book | null) => void; campusId?: string; label?: string; required?: boolean }) {
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const r = useResource((signal) => (dq.trim().length >= 2 ? api.books({ q: dq.trim(), campus_id: campusId, limit: 8 }, { signal }) : Promise.resolve({ items: [] as Book[] })), [dq, campusId ?? ""]);
  if (value) {
    return (
      <Field label={label} required={required}>
        {() => (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-[#CBD5E1] bg-slate-50 px-3 py-2 text-sm">
            <span className="min-w-0 truncate"><span className="font-medium text-[#14283F]">{value.title}</span> <span className="text-[#64748B]">· {value.author}</span></span>
            <Btn variant="ghost" small onClick={() => { onChange(null); setQ(""); }}>Change</Btn>
          </div>
        )}
      </Field>
    );
  }
  return (
    <div>
      <SearchBox value={q} onChange={setQ} placeholder={`${label}: type a title, author or ISBN`} />
      <ResultList empty={dq.trim().length < 2 ? "Type at least two letters." : r.loading ? "Searching…" : "No book matches."}>
        {r.data?.items.map((b) => (
          <li key={b.id}><button type="button" onClick={() => onChange(b)} className="flex w-full items-baseline justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-slate-50">
            <span className="min-w-0 truncate"><span className="font-medium text-[#14283F]">{b.title}</span> <span className="text-[#64748B]">· {b.author}</span></span>
            <span className="shrink-0 text-xs text-[#64748B]">{b.availability_status === "reference_only" ? "Reference only" : `${b.available_copies}/${b.total_copies} in`}</span>
          </button></li>
        ))}
      </ResultList>
    </div>
  );
}

function ResultList({ children, empty }: { children: ReactNode; empty: string }) {
  const items = Array.isArray(children) ? children : children ? [children] : [];
  return items.length ? <ul className="mt-1 max-h-56 divide-y divide-[#EEF2F6] overflow-y-auto rounded-lg border border-[#E2E8F0] bg-white">{children}</ul> : <p className="mt-1 text-xs text-[#64748B]" role="status">{empty}</p>;
}

/** Search students (or staff) of this person's campuses and pick one borrower. */
export function BorrowerPicker({ value, onChange, label = "Borrower", campusId }: { value: { type: "student" | "staff"; id: Id; name: string } | null; onChange: (v: { type: "student" | "staff"; id: Id; name: string } | null) => void; label?: string; campusId?: string }) {
  const [type, setType] = useState<"student" | "staff">("student");
  const [q, setQ] = useState("");
  const dq = useDebounced(q);
  const r = useResource((signal) => (dq.trim().length >= 2 ? api.members({ type, q: dq.trim(), campus_id: campusId, limit: 8 }, { signal }) : Promise.resolve({ total: 0, items: [] as Member[] })), [type, dq, campusId ?? ""]);
  if (value) {
    return (
      <Field label={label} required>
        {() => (
          <div className="flex items-center justify-between gap-2 rounded-lg border border-[#CBD5E1] bg-slate-50 px-3 py-2 text-sm">
            <span className="min-w-0 truncate font-medium text-[#14283F]">{value.name} <span className="font-normal text-[#64748B]">· {value.type}</span></span>
            <Btn variant="ghost" small onClick={() => { onChange(null); setQ(""); }}>Change</Btn>
          </div>
        )}
      </Field>
    );
  }
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-end gap-2">
        <div className="w-32">
          <label className="mb-1 block text-xs font-semibold text-[#334155]" htmlFor="borrower-type">{label}</label>
          <select id="borrower-type" className={inputCls} value={type} onChange={(e) => { setType(e.target.value as "student" | "staff"); setQ(""); }}>
            <option value="student">Student</option><option value="staff">Staff</option>
          </select>
        </div>
        <SearchBox value={q} onChange={setQ} placeholder={type === "student" ? "Name or admission number" : "Staff name"} />
      </div>
      <ResultList empty={dq.trim().length < 2 ? "Type at least two letters." : r.loading ? "Searching…" : "No one matches among the campuses you work at."}>
        {r.data?.items.map((m) => (
          <li key={m.id}><button type="button" onClick={() => onChange({ type, id: m.id, name: m.full_name })} className="flex w-full items-baseline justify-between gap-3 px-3 py-2 text-left text-sm hover:bg-slate-50">
            <span className="min-w-0 truncate"><span className="font-medium text-[#14283F]">{m.full_name}</span> <span className="text-[#64748B]">{m.admission_no ? `· ${m.admission_no}` : ""}{m.class_label ? ` · ${classText(m.class_label)}` : ""}</span></span>
            <span className="shrink-0 text-xs text-[#64748B]">{m.active_loans}/{m.loan_limit} out{m.overdue_loans ? ` · ${m.overdue_loans} overdue` : ""}</span>
          </button></li>
        ))}
      </ResultList>
    </div>
  );
}

export const Stat = ({ label, value, hint, tone = "neutral" }: { label: string; value: ReactNode; hint?: string; tone?: "neutral" | "warn" | "bad" | "good" }) => (
  <div className="rounded-xl border border-[#E2E8F0] bg-white p-4">
    <p className="text-xs font-medium text-[#64748B]">{label}</p>
    <p className={`mt-1 text-2xl font-semibold tabular-nums ${tone === "bad" ? "text-[#DC2626]" : tone === "warn" ? "text-[#92600A]" : tone === "good" ? "text-[#15803D]" : "text-[#14283F]"}`}>{value}</p>
    {hint ? <p className="mt-0.5 text-xs text-[#64748B]">{hint}</p> : null}
  </div>
);
