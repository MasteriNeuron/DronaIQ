"use client";

import React, { useEffect } from "react";
import {
  type HostelRecord,
  type OccupancySummary,
  occupancyPct,
  statusTone,
} from "../_lib/api";

export function PageHero({
  eyebrow,
  title,
  subtitle,
  actions,
}: {
  eyebrow: string;
  title: string;
  subtitle: string;
  actions?: React.ReactNode;
}) {
  return (
    <header className="hst-hero">
      <div className="hst-hero-body">
        <div className="hst-eyebrow">{eyebrow}</div>
        <h1>{title}</h1>
        <p>{subtitle}</p>
      </div>
      {actions ? <div className="hst-hero-actions">{actions}</div> : null}
    </header>
  );
}

export function KpiTile({
  label,
  value,
  sub,
  tone = "default",
}: {
  label: string;
  value: string | number;
  sub?: string;
  tone?: "default" | "gold" | "ok" | "warn" | "danger";
}) {
  return (
    <div className="hst-kpi" data-tone={tone}>
      <span className="hst-kpi-label">{label}</span>
      <span className="hst-kpi-val">{value}</span>
      {sub ? <span className="hst-kpi-sub">{sub}</span> : null}
    </div>
  );
}

export function StatusBadge({
  value,
  label,
  tone,
}: {
  value: string;
  label?: string;
  tone?: "ok" | "warn" | "danger" | "info" | "gold" | "neutral";
}) {
  const display = label ?? value.replace(/_/g, " ");
  return (
    <span className="hst-badge" data-tone={tone ?? statusTone(value)}>
      {display}
    </span>
  );
}

export function OccupancyBar({ occupancy }: { occupancy?: OccupancySummary | null }) {
  if (!occupancy || occupancy.beds_total <= 0) {
    return (
      <div>
        <div className="hst-occ-bar" />
        <div className="hst-hint hst-u-9">
          No active beds configured
        </div>
      </div>
    );
  }
  const occW = Math.min(100, (occupancy.occupied / occupancy.beds_total) * 100);
  const resW = Math.min(100 - occW, (occupancy.reserved / occupancy.beds_total) * 100);
  return (
    <div>
      <div className="hst-occ-bar" aria-label={`Occupancy ${occupancyPct(occupancy)}%`}>
        <svg viewBox="0 0 100 10" preserveAspectRatio="none" className="block h-full w-full" aria-hidden="true">
          <rect x={0} y={0} width={occW} height={10} className="fill-[var(--hst-navy,#10243d)]" />
          <rect x={occW} y={0} width={resW} height={10} className="fill-[var(--hst-gold,#d2a64a)]" />
        </svg>
      </div>
      <div
        className="hst-hint hst-num hst-u-30"

>
        <span>
          {occupancy.occupied} occupied · {occupancy.reserved} reserved · {occupancy.vacant} vacant
        </span>
        <span>{occupancyPct(occupancy)}%</span>
      </div>
    </div>
  );
}

export function HostelPicker({
  hostels,
  value,
  onChange,
  includeAll = false,
  allLabel = "All accessible hostels",
}: {
  hostels: HostelRecord[];
  value: string;
  onChange: (id: string) => void;
  includeAll?: boolean;
  allLabel?: string;
}) {
  return (
    <select
      aria-label="Select hostel"
      className="hst-select hst-u-31"

      value={value}
      onChange={(e) => onChange(e.target.value)}
>
      {includeAll ? <option value="">{allLabel}</option> : null}
      {hostels.map((h) => (
        <option key={h.id} value={h.id}>
          {h.code} — {h.name} ({h.kind})
        </option>
      ))}
    </select>
  );
}

export function FeedbackBanner({
  tone,
  message,
  onDismiss,
}: {
  tone: "ok" | "warn" | "danger" | "info";
  message: string;
  onDismiss?: () => void;
}) {
  return (
    <div className="hst-banner" data-tone={tone} role={tone === "danger" ? "alert" : "status"}>
      <span>{message}</span>
      {onDismiss ? (
        <button
          type="button"
          className="hst-btn hst-btn-sm hst-btn-ghost"
          onClick={onDismiss}
          aria-label="Dismiss notice"
        >
          Dismiss
        </button>
      ) : null}
    </div>
  );
}

export function EmptyState({
  title,
  detail,
  action,
}: {
  title: string;
  detail: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="hst-empty">
      <strong>{title}</strong>
      <div>{detail}</div>
      {action ? <div className="hst-u-32">{action}</div> : null}
    </div>
  );
}

export function LoadingBlock({ label = "Loading hostel records..." }: { label?: string }) {
  return <div className="hst-empty">{label}</div>;
}

export function Modal({
  open,
  title,
  onClose,
  children,
  footer,
}: {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="hst-backdrop" role="dialog" aria-modal="true" aria-label={title}>
      <div className="hst-modal">
        <div className="hst-modal-head">
          <h2 className="hst-card-title">{title}</h2>
          <button type="button" className="hst-btn hst-btn-sm hst-btn-ghost" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="hst-modal-body">{children}</div>
        {footer ? <div className="hst-modal-foot">{footer}</div> : null}
      </div>
    </div>
  );
}

export function Drawer({
  open,
  title,
  subtitle,
  onClose,
  children,
}: {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="hst-drawer-wrap" role="dialog" aria-modal="true" aria-label={title}>
      <div className="hst-drawer">
        <div className="hst-drawer-head">
          <div>
            <h2 className="hst-card-title">{title}</h2>
            {subtitle ? <div className="hst-card-sub">{subtitle}</div> : null}
          </div>
          <button type="button" className="hst-btn hst-btn-sm hst-btn-ghost" onClick={onClose}>
            Close
          </button>
        </div>
        <div className="hst-drawer-body">{children}</div>
      </div>
    </div>
  );
}
