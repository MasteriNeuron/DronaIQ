"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { PortalErrorState } from "@/components/portal/PortalErrorState";
import { api } from "./api";
import { SelectField, useResource } from "@/components/inventory-procurement/kit";
import type { Child, Children, FamilyCategory } from "./types";

const KEY = "dq_family_child";

/** The remembered choice is only a preference: it is used only if the server's own list of this person's children contains it. */
export function pickChild(children: readonly Child[], wanted: string | null | undefined): Child | null {
  return children.find((c) => c.student_id === wanted) ?? children[0] ?? null;
}

export function useChildren() {
  const r = useResource((signal) => api.children({ signal }), []);
  const [wanted, setWanted] = useState<string | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read the remembered child once the page is in the browser
    try { setWanted(new URLSearchParams(window.location.search).get("child") ?? window.sessionStorage.getItem(KEY)); } catch { /* no storage: first child */ }
  }, []);
  const children = useMemo(() => r.data?.children ?? [], [r.data]);
  const child = pickChild(children, wanted);
  const choose = useCallback((id: string) => {
    setWanted(id);
    try {
      window.sessionStorage.setItem(KEY, id);
      const u = new URL(window.location.href); u.searchParams.set("child", id); window.history.replaceState(null, "", u);
    } catch { /* ignore */ }
  }, []);
  return { ...r, info: r.data as Children | null, children, child, choose };
}
export type ChildState = ReturnType<typeof useChildren>;

/** Names the child on every screen and lets a guardian with several children switch. Students never see a switcher. */
export function ChildSwitcher({ state }: { state: ChildState }) {
  const { children, child, info } = state;
  if (!child) return null;
  return (
    <div className="flex flex-wrap items-end gap-3 rounded-xl border border-[#E2E8F0] bg-white p-3 sm:p-4" aria-label="Child">
      <div className="min-w-0 flex-1">
        <p className="text-xs font-semibold uppercase tracking-wide text-[#167C80]">{info?.role === "student" ? "You" : "Child"}</p>
        <p className="truncate text-base font-semibold text-[#14283F]">{child.full_name}</p>
        <p className="text-xs text-[#64748B]">Class {child.class_label}{child.section ? ` ${child.section}` : ""} · Adm. {child.admission_no}{child.campus_name ? ` · ${child.campus_name}` : ""}</p>
      </div>
      {children.length > 1 ? (
        <div className="w-full sm:w-64">
          <SelectField label="Switch child" value={child.student_id} onChange={state.choose} options={children.map((c) => ({ value: c.student_id, label: `${c.full_name} (Class ${c.class_label}${c.section ? ` ${c.section}` : ""})` }))} />
        </div>
      ) : null}
    </div>
  );
}

/** Loads the children once and renders a screen for the chosen one. Handles no children, a paused link and a failed load in plain words. */
export function WithChild({ state, need, children }: { state: ChildState; need?: FamilyCategory; children: (c: Child) => ReactNode }) {
  if (state.error && !state.data) return <PortalErrorState compact message={state.error} onRetry={state.reload} retrying={state.loading} />;
  if (state.loading && !state.data) return <div className="space-y-2" aria-busy="true" aria-label="Loading"><div className="h-20 animate-pulse rounded-xl bg-slate-100" /><div className="h-40 animate-pulse rounded-xl bg-slate-100" /></div>;
  const c = state.child;
  if (!c) {
    return (
      <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 text-sm text-[#475569]" role="status">
        <p className="font-semibold text-[#14283F]">No child is linked to this account yet</p>
        <p className="mt-1">{(state.info?.paused ?? 0) > 0 ? "The school has paused access to a child on this account. Please contact the school office." : "Ask the school office to link your account to your child. Once they do, your child appears here."}</p>
      </div>
    );
  }
  return (
    <div className="space-y-5">
      <ChildSwitcher state={state} />
      {state.info && state.info.paused > 0 ? <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800" role="note">Access to another child on this account is paused by the school. Contact the school office for details.</p> : null}
      {need && !c.access[need] ? (
        <div className="rounded-xl border border-[#E2E8F0] bg-white p-5 text-sm text-[#475569]" role="status"><p className="font-semibold text-[#14283F]">Not available</p><p className="mt-1">The school has not made this information available to you for {c.full_name}. Please contact the school office.</p></div>
      ) : <div key={c.student_id} className="space-y-5">{children(c)}</div>}
    </div>
  );
}
