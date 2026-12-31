"use client";

import { useEffect, useState } from "react";
import { api } from "./api";
import { SelectField, useResource } from "./kit";

/**
 * The campus a new indent, purchase order or stock location is for. Module 28 decides which campuses a person may use:
 *  - people who work at one campus get it filled in and cannot change it;
 *  - people who work at several must choose one;
 *  - people who see the whole school may leave it empty (the record then belongs to the school, not to a campus).
 * The server checks the choice again, so this only saves a round trip.
 */
export function useCampusChoice() {
  const r = useResource((signal) => api.inventory.campuses({ signal }), []);
  const [value, setValue] = useState("");
  const d = r.data;
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- preselect the person's only campus once the list has loaded
    if (d?.default_campus_id) setValue(d.default_campus_id);
  }, [d?.default_campus_id]);
  const must = d?.mode === "scoped" && (d?.items.length ?? 0) > 1;
  const missing = must && !value;
  return { choices: d, loading: r.loading, value, setValue, must, missing, payload: value ? { campus_id: value } : {} };
}
export type CampusChoice = ReturnType<typeof useCampusChoice>;

export function CampusField({ choice, error, disabled }: { choice: CampusChoice; error?: string; disabled?: boolean }) {
  const d = choice.choices;
  if (!d || d.items.length === 0) return null;
  if (d.mode === "scoped" && d.items.length === 1) {
    return <p className="text-sm text-[#475569]">Campus: <span className="font-medium text-[#14283F]">{d.items[0]!.name}</span></p>;
  }
  return (
    <SelectField label="Campus" value={choice.value} onChange={choice.setValue} disabled={disabled} required={choice.must} error={error}
      options={d.items.map((c) => ({ value: c.id, label: c.status === "suspended" ? `${c.name} (suspended)` : c.name }))}
      placeholder={choice.must ? "Choose a campus" : "Whole school (no campus)"}
      hint={choice.must ? "You work at more than one campus; say which one this is for." : "Leave empty for the whole school."} />
  );
}
