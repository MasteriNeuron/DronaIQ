"use client";

import { useEffect, useState } from "react";

type Row = Record<string, unknown>;

/**
 * Where each kind of record is listed, and how a row reads. Add a kind here, never an ad-hoc fetch in a form.
 * `query` is the exact query string the list route accepts (several of these routes reject unknown keys such as `limit`).
 */
export const RECORD_SOURCES = {
  vendor: { url: "/api/v1/facilities/vendors", query: "", label: (r: Row) => `${r.name}${r.vendor_code ? ` (${r.vendor_code})` : ""}` },
  facilityAsset: { url: "/api/v1/facilities/assets", query: "limit=200", label: (r: Row) => `${r.name}${r.asset_tag ? ` (${r.asset_tag})` : ""}` },
  location: { url: "/api/v1/facilities/locations", query: "limit=200", label: (r: Row) => `${r.name ?? r.label ?? r.code}${r.code && r.name ? ` (${r.code})` : ""}` },
  inventoryItem: { url: "/api/v1/inventory/items", query: "limit=200", label: (r: Row) => `${r.name}${r.item_code ? ` (${r.item_code})` : ""}` },
  feeStructure: { url: "/api/v1/fees/structures", query: "limit=100", label: (r: Row) => `${r.name}` },
  examTerm: { url: "/api/v1/exams/terms", query: "limit=100", label: (r: Row) => `${r.name}${r.term_code ? ` (${r.term_code})` : ""}` },
  hostel: { url: "/api/v1/hostel/hostels", query: "", label: (r: Row) => `${r.name}${r.code ? ` (${r.code})` : ""}` },
} as const;

export type RecordKind = keyof typeof RECORD_SOURCES;

type Props = {
  kind: RecordKind;
  value: string;
  onChange: (value: string) => void;
  id?: string;
  className?: string;
  required?: boolean;
  disabled?: boolean;
  /** Text of the empty choice, for optional fields. */
  emptyLabel?: string;
  /** Same as emptyLabel: the hint a plain input would have shown. */
  placeholder?: string;
};

/**
 * Choose a record by its name instead of pasting an id. If the list cannot be read, or has nothing in it, this is a plain text box that
 * still takes an id, exactly like the field it replaces, so a form never gets stuck.
 */
export function RecordSelect({ kind, value, onChange, id, className, required, disabled, emptyLabel, placeholder }: Props) {
  const src = RECORD_SOURCES[kind];
  const [rows, setRows] = useState<{ id: string; text: string }[] | null>(null);

  useEffect(() => {
    let live = true;
    fetch(`${src.url}${src.query ? `?${src.query}` : ""}`, { credentials: "same-origin" })
      .then(async (r) => {
        if (!r.ok) throw new Error(String(r.status));
        const body = (await r.json()) as unknown;
        const list: Row[] = Array.isArray(body) ? (body as Row[]) : Array.isArray((body as { items?: unknown })?.items) ? ((body as { items: Row[] }).items) : [];
        if (live) setRows(list.filter((x) => typeof x.id === "string").map((x) => ({ id: x.id as string, text: src.label(x) })));
      })
      .catch(() => { if (live) setRows([]); });
    return () => { live = false; };
  }, [src]);

  if (rows === null || rows.length === 0) {
    return (
      <input
        id={id}
        className={className}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        required={required}
        disabled={disabled}
        placeholder={rows === null ? "Loading…" : placeholder ?? "Paste the record id"}
        autoComplete="off"
      />
    );
  }
  const known = rows.some((r) => r.id === value);
  return (
    <select id={id} className={className} value={value} onChange={(e) => onChange(e.target.value)} required={required} disabled={disabled}>
      <option value="">{emptyLabel ?? placeholder ?? (required ? "Select…" : "None")}</option>
      {value && !known ? <option value={value}>{value}</option> : null}
      {rows.map((r) => (
        <option key={r.id} value={r.id}>{r.text}</option>
      ))}
    </select>
  );
}
