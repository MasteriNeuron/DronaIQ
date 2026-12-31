"use client";

import { useEffect, useState } from "react";

type Session = { id: string; name: string; is_active?: boolean; status?: string };

/** One session list per page load, shared by every picker on the page. */
let cache: Promise<Session[] | null> | null = null;
function loadSessions(): Promise<Session[] | null> {
  if (!cache) {
    cache = fetch("/api/v1/academics/sessions", { credentials: "same-origin" })
      .then(async (r) => {
        if (!r.ok) return null;
        const body = (await r.json()) as { items?: Session[] };
        return Array.isArray(body.items) ? body.items : null;
      })
      .catch(() => null);
  }
  return cache;
}

type Props = {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  className?: string;
  required?: boolean;
  /** Text for the empty choice when a session is optional, e.g. "All sessions". */
  emptyLabel?: string;
  /** When true and nothing is chosen yet, the school's active session is picked for the person. */
  preselectActive?: boolean;
  placeholder?: string;
  disabled?: boolean;
  "aria-label"?: string;
};

/**
 * Academic session picker. Shows sessions by name (the active one first). When the list cannot be
 * read it falls back to a plain text box, so a form that accepted an id before still accepts one.
 */
export function SessionSelect({ id, value, onChange, className, required, emptyLabel, preselectActive, placeholder, disabled, ...rest }: Props) {
  const [sessions, setSessions] = useState<Session[] | null | undefined>(undefined);

  useEffect(() => {
    let live = true;
    void loadSessions().then((s) => {
      if (!live) return;
      setSessions(s);
      if (preselectActive && !value && s && s.length > 0) {
        const pick = s.find((x) => x.is_active) ?? s[0];
        if (pick) onChange(pick.id);
      }
    });
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (sessions === undefined) {
    return (
      <select id={id} className={className} disabled aria-busy="true" aria-label={rest["aria-label"]}>
        <option>Loading sessions…</option>
      </select>
    );
  }

  if (!sessions || sessions.length === 0) {
    return (
      <input
        id={id}
        className={className}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required={required}
        disabled={disabled}
        placeholder={placeholder ?? "Academic session ID"}
        aria-label={rest["aria-label"]}
        autoComplete="off"
      />
    );
  }

  const ordered = [...sessions].sort((a, b) => Number(Boolean(b.is_active)) - Number(Boolean(a.is_active)));
  return (
    <select
      id={id}
      className={className}
      value={value}
      onChange={(e) => onChange(e.target.value)}
      required={required}
      disabled={disabled}
      aria-label={rest["aria-label"]}
    >
      {emptyLabel !== undefined ? <option value="">{emptyLabel}</option> : <option value="">Choose a session</option>}
      {ordered.map((s) => (
        <option key={s.id} value={s.id}>
          {s.name}
          {s.is_active ? " (current)" : ""}
        </option>
      ))}
    </select>
  );
}
