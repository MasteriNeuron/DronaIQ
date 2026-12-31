"use client";

import { useEffect, useId, useRef, useState } from "react";

type Kind = "student" | "staff";
type Person = { id: string; user_id?: string | null; full_name: string; admission_no?: string; class_label?: string; section?: string; employee_code?: string };

type Props = {
  kind: Kind;
  /** The stored id: the student's id, or for staff the staff profile id (default) or the sign-in user id. */
  value: string;
  onChange: (value: string) => void;
  /** Staff only. "user" stores the staff member's sign-in id (for forms that grant a duty or task to a login). */
  idField?: "id" | "user";
  id?: string;
  className?: string;
  required?: boolean;
  disabled?: boolean;
  placeholder?: string;
  "aria-label"?: string;
};

const labelOf = (p: Person, kind: Kind) =>
  kind === "student"
    ? `${p.full_name}${p.admission_no ? ` (${p.admission_no})` : ""}${p.class_label ? ` · ${p.class_label}${p.section ? `-${p.section}` : ""}` : ""}`
    : `${p.full_name}${p.employee_code ? ` (${p.employee_code})` : ""}`;

/**
 * Pick a student or a staff member by name, admission number or employee code instead of pasting an id. Search runs on the server,
 * so a school of any size works. If the list cannot be read (the signed-in role may not read it, or the add-on is off) it becomes a
 * plain text box that still accepts an id, exactly like the form it replaces.
 */
export function PersonSelect({ kind, value, onChange, idField = "id", id, className, required, disabled, placeholder, ...rest }: Props) {
  const autoId = useId();
  const listId = `${id ?? autoId}-list`;
  const [q, setQ] = useState("");
  const [items, setItems] = useState<Person[]>([]);
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [chosen, setChosen] = useState<string>("");
  const seq = useRef(0);

  useEffect(() => {
    if (failed || !open) return;
    const mine = ++seq.current;
    const t = setTimeout(() => {
      const url = `/api/v1/${kind === "student" ? "students" : "staff"}?limit=15${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ""}${kind === "staff" ? "&status=active" : ""}`;
      fetch(url, { credentials: "same-origin" })
        .then(async (r) => {
          if (!r.ok) throw new Error(String(r.status));
          const body = (await r.json()) as { items?: Person[] };
          if (mine === seq.current) setItems(Array.isArray(body.items) ? body.items : []);
        })
        .catch(() => { if (mine === seq.current) setFailed(true); });
    }, 250);
    return () => clearTimeout(t);
  }, [q, open, kind, failed]);

  if (failed) {
    return (
      <input id={id} className={className} value={value} onChange={(e) => onChange(e.target.value)} required={required} disabled={disabled}
        placeholder={placeholder ?? (kind === "student" ? "Student ID" : "Staff ID")} aria-label={rest["aria-label"]} autoComplete="off" />
    );
  }

  if (value) {
    return (
      <span className="inline-flex w-full items-center justify-between gap-2">
        <span className={className} aria-live="polite">{chosen || `Selected (${value.slice(0, 8)}…)`}</span>
        <button type="button" className="shrink-0 rounded-md px-2 py-1 text-xs font-medium underline" disabled={disabled}
          onClick={() => { onChange(""); setChosen(""); setQ(""); }}>
          Change
        </button>
      </span>
    );
  }

  return (
    <span className="relative block w-full">
      <input
        id={id}
        role="combobox"
        aria-expanded={open}
        aria-controls={listId}
        aria-autocomplete="list"
        aria-label={rest["aria-label"] ?? (kind === "student" ? "Search students" : "Search staff")}
        className={className}
        value={q}
        required={required && !value}
        disabled={disabled}
        placeholder={placeholder ?? (kind === "student" ? "Type a name or admission number" : "Type a name or employee code")}
        autoComplete="off"
        onFocus={() => setOpen(true)}
        onChange={(e) => { setQ(e.target.value); setOpen(true); if (value) onChange(""); }}
        onBlur={() => setTimeout(() => setOpen(false), 150)}
      />
      {open ? (
        <ul id={listId} role="listbox" className="absolute z-30 mt-1 max-h-60 w-full overflow-auto rounded-lg border border-slate-200 bg-white py-1 text-sm shadow-lg">
          {items.length === 0 ? <li className="px-3 py-2 text-slate-500">{q.trim() ? "No match" : "Start typing to search"}</li> : null}
          {items.map((p) => {
            const stored = kind === "staff" && idField === "user" ? p.user_id ?? "" : p.id;
            return (
              <li key={p.id} role="option" aria-selected={false} aria-disabled={!stored}
                className={`px-3 py-2 ${stored ? "cursor-pointer hover:bg-slate-50" : "cursor-not-allowed text-slate-400"}`}
                onMouseDown={(e) => {
                  e.preventDefault();
                  if (!stored) return;
                  onChange(stored); setChosen(labelOf(p, kind)); setOpen(false);
                }}>
                {labelOf(p, kind)}{!stored ? " (has no sign-in yet)" : ""}
              </li>
            );
          })}
        </ul>
      ) : null}
    </span>
  );
}
