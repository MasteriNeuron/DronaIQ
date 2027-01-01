"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { PortalErrorState } from "@/components/portal/PortalErrorState";
import { api } from "./api";
import { initialsFor } from "./FamilyVisuals";
import { SelectField, useResource } from "@/components/inventory-procurement/kit";
import type { Child, Children, FamilyCategory } from "./types";
import { classText } from "@/lib/text/classLabel";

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

/** Names the child on every screen and lets a guardian with several children switch in one tap. Students never see a switcher. */
export function ChildSwitcher({ state }: { state: ChildState }) {
  const { children, child, info } = state;
  if (!child) return null;
  const isStudent = info?.role === "student";

  return (
    <section className="fam-identity-hero" aria-label="Child">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex min-w-0 items-center gap-3.5">
          <div className="fam-avatar" aria-hidden="true">
            {initialsFor(child.full_name)}
          </div>
          <div className="min-w-0">
            <p className="fam-eyebrow">
              {isStudent ? "DronaIQ Student Workspace" : children.length > 1 ? "Selected Child" : "Student Profile"}
            </p>
            <p className="fam-hero-name truncate">{child.full_name}</p>
            <div className="fam-hero-meta">
              <span className="fam-hero-chip">
                {classText(child.class_label)}
                {child.section ? ` · Section ${child.section}` : ""}
              </span>
              <span className="fam-hero-chip">Adm. {child.admission_no}</span>
              {child.campus_name ? <span className="fam-hero-chip">{child.campus_name}</span> : null}
              {!isStudent && child.relationship ? (
                <span className="fam-hero-chip">{child.relationship}</span>
              ) : null}
            </div>
          </div>
        </div>

        {children.length > 4 ? (
          <div className="w-full rounded-xl bg-white/95 p-2 text-[#0A2142] sm:w-64">
            <SelectField
              label="Switch child"
              value={child.student_id}
              onChange={state.choose}
              options={children.map((c) => ({
                value: c.student_id,
                label: `${c.full_name} (${classText(c.class_label)}${c.section ? ` ${c.section}` : ""})`,
              }))}
            />
          </div>
        ) : null}
      </div>

      {children.length > 1 && children.length <= 4 ? (
        <div className="fam-child-pills" role="group" aria-label="Switch child">
          {children.map((c) => {
            const active = c.student_id === child.student_id;
            return (
              <button
                key={c.student_id}
                type="button"
                className="fam-child-pill"
                aria-pressed={active}
                onClick={() => state.choose(c.student_id)}
              >
                <span>{c.full_name}</span>
                <span className="opacity-75">
                  {classText(c.class_label)}
                  {c.section ? ` ${c.section}` : ""}
                </span>
              </button>
            );
          })}
        </div>
      ) : null}
    </section>
  );
}

/** Loads the children once and renders a screen for the chosen one. Handles no children, a paused link and a failed load in plain words. */
export function WithChild({ state, need, children }: { state: ChildState; need?: FamilyCategory; children: (c: Child) => ReactNode }) {
  if (state.error && !state.data) return <PortalErrorState compact message={state.error} onRetry={state.reload} retrying={state.loading} />;
  if (state.loading && !state.data) {
    return (
      <div className="space-y-4" aria-busy="true" aria-label="Loading">
        <div className="fam-skeleton h-28" />
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <div className="fam-skeleton h-24" />
          <div className="fam-skeleton h-24" />
          <div className="fam-skeleton h-24" />
          <div className="fam-skeleton h-24" />
        </div>
        <div className="fam-skeleton h-44" />
      </div>
    );
  }
  const c = state.child;
  if (!c) {
    return (
      <div className="fam-card text-sm text-[#475569]" role="status">
        <p className="text-base font-semibold text-[#0A2142]">No child is linked to this account yet</p>
        <p className="mt-1">
          {(state.info?.paused ?? 0) > 0
            ? "The school has paused access to a child on this account. Please contact the school office."
            : "Ask the school office to link your account to your child. Once they do, your child appears here."}
        </p>
      </div>
    );
  }
  return (
    <div className="space-y-5">
      <ChildSwitcher state={state} />
      {state.info && state.info.paused > 0 ? (
        <p className="rounded-xl border border-[#D2A64A]/40 bg-[#FFFBEB] px-4 py-2.5 text-xs font-medium text-[#854D0E]" role="note">
          Access to another child on this account is paused by the school. Contact the school office for details.
        </p>
      ) : null}
      {need && !c.access[need] ? (
        <div className="fam-card text-sm text-[#475569]" role="status">
          <p className="text-base font-semibold text-[#0A2142]">Not available</p>
          <p className="mt-1">
            The school has not made this information available to you for {c.full_name}. Please contact the school office.
          </p>
        </div>
      ) : (
        <div key={c.student_id} className="space-y-5">
          {children(c)}
        </div>
      )}
    </div>
  );
}
