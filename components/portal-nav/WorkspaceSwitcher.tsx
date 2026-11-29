"use client";

import { useEffect, useId, useRef, useState } from "react";
import Link from "next/link";
import {
  Building2,
  Check,
  ChevronDown,
  GraduationCap,
  Layers,
  ShieldCheck,
  Users,
} from "lucide-react";
import {
  PORTAL_WORKSPACES,
  resolveAuthorizedWorkspaces,
  type PortalWorkspaceKey,
  type PortalWorkspaceMeta,
} from "./types";

export interface WorkspaceSwitcherProps {
  /** Active portal workspace key (`"principal" | "teacher" | "student" | "parent"`). */
  activeWorkspace: PortalWorkspaceKey;
  /** Verified server-resolved role for the current tenant membership. */
  role?: string | null;
  /** Optional explicit allow-list when a user holds multiple authorised portal entitlements. */
  authorizedWorkspaces?: readonly PortalWorkspaceKey[];
  /** Optional school display name. */
  schoolName?: string | null;
  /** `"dropdown"` renders a compact header trigger + popover; `"panel"` renders inline for sidebars/drawers. */
  variant?: "dropdown" | "panel";
  className?: string;
}

function WorkspaceIcon({ workspaceKey }: { workspaceKey: PortalWorkspaceKey }) {
  switch (workspaceKey) {
    case "principal":
      return <ShieldCheck className="h-4 w-4" aria-hidden="true" />;
    case "teacher":
      return <Building2 className="h-4 w-4" aria-hidden="true" />;
    case "student":
      return <GraduationCap className="h-4 w-4" aria-hidden="true" />;
    case "parent":
      return <Users className="h-4 w-4" aria-hidden="true" />;
  }
}

export function WorkspaceSwitcher({
  activeWorkspace,
  role,
  authorizedWorkspaces,
  schoolName,
  variant = "dropdown",
  className = "",
}: WorkspaceSwitcherProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuId = useId();

  const available = resolveAuthorizedWorkspaces({ role, authorizedWorkspaces });
  const activeMeta: PortalWorkspaceMeta =
    available.find((w) => w.key === activeWorkspace) ??
    PORTAL_WORKSPACES.find((w) => w.key === activeWorkspace)!;

  useEffect(() => {
    if (!open || variant !== "dropdown") return;

    const onPointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setOpen(false);
        triggerRef.current?.focus();
      }
    };

    window.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open, variant]);

  const listContent = (
    <div className="space-y-3">
      {/* Brand & active workspace header */}
      <div className="rounded-xl border border-[#D8E3FB] bg-[#EEF3FF]/75 px-3.5 py-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <p className="font-sans text-xs font-bold tracking-tight text-[#17243D]">
              Drona<span className="text-[#1648C7]">IQ</span>
            </p>
            <p className="truncate text-[11px] text-[#64748B]">
              {schoolName?.trim() || "Institution Operating System"}
            </p>
          </div>
          <span className="shrink-0 rounded-md bg-[#1648C7] px-2 py-0.5 text-[10px] font-semibold text-white">
            {activeMeta.shortLabel}
          </span>
        </div>
      </div>

      {/* Authorised workspaces list */}
      <div>
        <p className="mb-1.5 px-1 text-[10px] font-semibold tracking-wider text-[#64748B] uppercase">
          Available Workspaces
        </p>

        {available.length === 0 ? (
          <p className="rounded-xl border border-dashed border-[#E4E8F1] bg-[#F5F6FA] px-3 py-3 text-xs text-[#64748B]">
            No authorised portal workspaces for your current session.
          </p>
        ) : (
          <nav aria-label="Available role workspaces">
            <ul className="space-y-1">
              {available.map((item) => {
                const isActive = item.key === activeWorkspace;
                return (
                  <li key={item.key}>
                    <Link
                      href={item.href}
                      onClick={() => setOpen(false)}
                      aria-current={isActive ? "page" : undefined}
                      className={`flex items-start justify-between gap-2.5 rounded-xl border px-3 py-2.5 transition ${
                        isActive
                          ? "border-[#2563D9] bg-[#EEF3FF] text-[#17243D]"
                          : "border-transparent bg-white text-[#17243D] hover:border-[#D8E3FB] hover:bg-[#F5F6FA]"
                      }`}
                    >
                      <div className="flex min-w-0 items-start gap-2.5">
                        <span
                          className={`mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${
                            isActive
                              ? "bg-[#1648C7] text-white"
                              : "bg-[#F5F6FA] text-[#1648C7]"
                          }`}
                        >
                          <WorkspaceIcon workspaceKey={item.key} />
                        </span>
                        <div className="min-w-0">
                          <p className="truncate font-sans text-xs font-semibold text-[#17243D]">
                            {item.label}
                          </p>
                          <p className="truncate text-[11px] text-[#64748B]">
                            {item.description}
                          </p>
                        </div>
                      </div>

                      {isActive ? (
                        <span className="mt-0.5 inline-flex shrink-0 items-center gap-1 rounded-md bg-[#E7F6FC] px-1.5 py-0.5 text-[10px] font-semibold text-[#1648C7]">
                          <Check className="h-3 w-3" aria-hidden="true" />
                          <span>Active</span>
                        </span>
                      ) : null}
                    </Link>
                  </li>
                );
              })}
            </ul>
          </nav>
        )}
      </div>
    </div>
  );

  if (variant === "panel") {
    return (
      <section
        aria-label="DronaIQ Workspace Switcher"
        className={`rounded-2xl border border-[#E4E8F1] bg-white p-3.5 shadow-xs ${className}`}
      >
        {listContent}
      </section>
    );
  }

  return (
    <div ref={containerRef} className={`relative inline-block max-w-full ${className}`}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-controls={menuId}
        className="inline-flex max-w-full items-center gap-2 rounded-xl border border-[#E4E8F1] bg-white px-3 py-2 text-left text-xs font-semibold text-[#17243D] shadow-xs transition hover:border-[#2563D9] hover:text-[#1648C7] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1648C7]"
      >
        <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg bg-[#EEF3FF] text-[#1648C7]">
          <Layers className="h-3.5 w-3.5" aria-hidden="true" />
        </span>
        <span className="truncate">{activeMeta.label}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 text-[#64748B] transition-transform ${
            open ? "rotate-180" : ""
          }`}
          aria-hidden="true"
        />
      </button>

      {open ? (
        <div
          id={menuId}
          role="dialog"
          aria-label="Switch portal workspace"
          className="absolute right-0 z-40 mt-2 w-80 max-w-[calc(100vw-2rem)] rounded-2xl border border-[#E4E8F1] bg-white p-3.5 shadow-lg"
        >
          {listContent}
        </div>
      ) : null}
    </div>
  );
}
