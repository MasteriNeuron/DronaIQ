"use client";

import { useEffect, useId, useRef, useState } from "react";

type Asset = { id: string; asset_tag?: string; name?: string; type_label?: string | null; type?: string };

type Props = {
  value: string;
  onChange: (value: string) => void;
  id?: string;
  className?: string;
  required?: boolean;
  disabled?: boolean;
  placeholder?: string;
  "aria-label"?: string;
};

const labelOf = (a: Asset) => `${a.asset_tag ?? "Device"}${a.name ? ` · ${a.name}` : ""}`;

/**
 * Pick a school device by tag or name instead of pasting its id. Same behaviour as PersonSelect: server search, and a plain text
 * box (still accepting an id) when the list cannot be read, for example for a person who holds no IT duty.
 */
export function AssetSelect({ value, onChange, id, className, required, disabled, placeholder, ...rest }: Props) {
  const autoId = useId();
  const listId = `${id ?? autoId}-list`;
  const [q, setQ] = useState("");
  const [items, setItems] = useState<Asset[]>([]);
  const [open, setOpen] = useState(false);
  const [failed, setFailed] = useState(false);
  const [chosen, setChosen] = useState("");
  const seq = useRef(0);

  useEffect(() => {
    if (failed || !open) return;
    const mine = ++seq.current;
    const t = setTimeout(() => {
      fetch(`/api/v1/it-assets/assets?limit=15${q.trim() ? `&q=${encodeURIComponent(q.trim())}` : ""}`, { credentials: "same-origin" })
        .then(async (r) => {
          if (!r.ok) throw new Error(String(r.status));
          const body = (await r.json()) as unknown;
          const list = Array.isArray(body) ? body : (body as { items?: unknown })?.items;
          if (mine === seq.current) setItems(Array.isArray(list) ? (list as Asset[]) : []);
        })
        .catch(() => { if (mine === seq.current) setFailed(true); });
    }, 250);
    return () => clearTimeout(t);
  }, [q, open, failed]);

  if (failed) {
    return <input id={id} className={className} value={value} onChange={(e) => onChange(e.target.value)} required={required} disabled={disabled} placeholder={placeholder ?? "Device ID"} aria-label={rest["aria-label"]} autoComplete="off" />;
  }
  if (value) {
    return (
      <span className="inline-flex w-full items-center justify-between gap-2">
        <span className={className} aria-live="polite">{chosen || `Selected (${value.slice(0, 8)}…)`}</span>
        <button type="button" className="shrink-0 rounded-md px-2 py-1 text-xs font-medium underline" disabled={disabled} onClick={() => { onChange(""); setChosen(""); setQ(""); }}>Change</button>
      </span>
    );
  }
  return (
    <span className="relative block w-full">
      <input id={id} role="combobox" aria-expanded={open} aria-controls={listId} aria-autocomplete="list" aria-label={rest["aria-label"] ?? "Search devices"} className={className}
        value={q} required={required && !value} disabled={disabled} placeholder={placeholder ?? "Type a device tag or name"} autoComplete="off"
        onFocus={() => setOpen(true)} onChange={(e) => { setQ(e.target.value); setOpen(true); }} onBlur={() => setTimeout(() => setOpen(false), 150)} />
      {open ? (
        <ul id={listId} role="listbox" className="absolute z-30 mt-1 max-h-60 w-full overflow-auto rounded-lg border border-slate-200 bg-white py-1 text-sm text-slate-900 shadow-lg">
          {items.length === 0 ? <li className="px-3 py-2 text-slate-500">{q.trim() ? "No match" : "Start typing to search"}</li> : null}
          {items.map((a) => (
            <li key={a.id} role="option" aria-selected={false} className="cursor-pointer px-3 py-2 hover:bg-slate-50"
              onMouseDown={(e) => { e.preventDefault(); onChange(a.id); setChosen(labelOf(a)); setOpen(false); }}>
              {labelOf(a)}
            </li>
          ))}
        </ul>
      ) : null}
    </span>
  );
}
