"use client";

import { useEffect, useState } from "react";

type Campus = { id: string; code: string; name: string; status?: string };

/** One campus list per page load, shared by every picker on the page. */
let cache: Promise<Campus[] | null> | null = null;
function loadCampuses(): Promise<Campus[] | null> {
  if (!cache) {
    cache = fetch("/api/v1/multicampus/campuses", { credentials: "same-origin" })
      .then(async (r) => {
        if (!r.ok) return null;
        const body = (await r.json()) as { items?: Campus[] };
        return Array.isArray(body.items) ? body.items.filter((c) => c.status !== "closed") : null;
      })
      .catch(() => null);
  }
  return cache;
}

type Props = {
  id?: string;
  value: string;
  onChange: (value: string) => void;
  /** Same class the surrounding form already uses for its text inputs, so the picker matches. */
  className?: string;
  required?: boolean;
  /** Text for the empty choice, e.g. "School-wide". Leave out when a campus is required. */
  emptyLabel?: string;
  placeholder?: string;
  disabled?: boolean;
  "aria-label"?: string;
};

/**
 * Campus picker. Shows the school's campuses by name. When the school has no campus list
 * (the multi-campus add-on is off, or the signed-in role may not read it) it falls back to
 * a plain text box, so a form that accepted an id before still accepts one.
 */
export function CampusSelect({ id, value, onChange, className, required, emptyLabel, placeholder, disabled, ...rest }: Props) {
  const [campuses, setCampuses] = useState<Campus[] | null | undefined>(undefined);

  useEffect(() => {
    let live = true;
    void loadCampuses().then((c) => {
      if (live) setCampuses(c);
    });
    return () => {
      live = false;
    };
  }, []);

  if (campuses === undefined) {
    return (
      <select id={id} className={className} disabled aria-busy="true" aria-label={rest["aria-label"]}>
        <option>Loading campuses…</option>
      </select>
    );
  }

  if (!campuses || campuses.length === 0) {
    return (
      <input
        id={id}
        className={className}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required={required}
        disabled={disabled}
        placeholder={placeholder ?? (emptyLabel ? `${emptyLabel} (leave blank)` : "Campus ID")}
        aria-label={rest["aria-label"]}
        autoComplete="off"
      />
    );
  }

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
      {emptyLabel !== undefined || !required ? <option value="">{emptyLabel ?? "School-wide"}</option> : <option value="">Choose a campus</option>}
      {campuses.map((c) => (
        <option key={c.id} value={c.id}>
          {c.name} ({c.code})
        </option>
      ))}
    </select>
  );
}
