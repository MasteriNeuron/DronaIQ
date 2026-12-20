"use client";

import { useCallback, useEffect, useState } from "react";
import type { DocumentsApi, Report } from "./api";
import { ApiFailure } from "./api";
import { Badge, Button, Card, Empty, ErrorBanner, Skeleton, Stat } from "./kit";
import { CATEGORY_LABELS, expiryBadge, formatBytes, friendlyError, todayInIndia } from "./ui-logic";

type Missing = { total: number; items: { id: string; name: string; admission_no: string | null; class_label: string | null }[] };

export function OverviewTab({ api, canSetRequirements, today = todayInIndia() }: { api: DocumentsApi; canSetRequirements: boolean; today?: string }) {
  const [r, setR] = useState<Report | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [missing, setMissing] = useState<{ label: string; data: Missing } | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try { setR(await api.report()); } catch (e) { setError(e instanceof ApiFailure ? friendlyError(e.code) : "Could not load the report."); }
  }, [api]);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- loads from the API on mount and when the filters change
  useEffect(() => { void load(); }, [load]);

  const check = async (kind: "student" | "staff", category: string, label: string) => {
    setBusy(true);
    try { setMissing({ label, data: await api.missing(kind, category) }); } catch (e) { setError(e instanceof ApiFailure ? friendlyError(e.code) : "Could not run the check."); } finally { setBusy(false); }
  };
  const addRequirement = async () => {
    setBusy(true);
    try { await api.setRequirement({ subject_kind: "student", category: "identity", label: "Birth certificate", required: true }); await load(); } catch (e) { setError(e instanceof ApiFailure ? friendlyError(e.code) : "Could not save."); } finally { setBusy(false); }
  };

  if (error && !r) return <ErrorBanner message={error} onRetry={load} />;
  if (!r) return <Skeleton rows={5} />;
  const cats = Object.entries(r.by_category).sort((a, b) => b[1] - a[1]);
  return (
    <div className="space-y-4">
      {error ? <ErrorBanner message={error} onRetry={load} /> : null}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Active documents" value={r.totals.active} />
        <Stat label="Expiring in 30 days" value={r.expiring_30} tone={r.expiring_30 ? "warn" : "neutral"} />
        <Stat label="Expired" value={r.expired} tone={r.expired ? "bad" : "neutral"} />
        <Stat label="Storage used" value={formatBytes(Number(r.storage_bytes))} />
        <Stat label="Opened in 7 days" value={r.downloads_7d} />
        <Stat label="Refused in 7 days" value={r.denied_7d} tone={r.denied_7d ? "warn" : "neutral"} />
        <Stat label="Shared with people" value={r.active_shares} />
        <Stat label="Unfinished uploads" value={r.pending_uploads} tone={r.pending_uploads ? "warn" : "neutral"} />
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Expiring and expired" description="Renew by uploading a new version with a new expiry date. Reminders go to the principal at 30, 7 and 1 days, and on the day.">
          {r.expiring.length === 0 ? <Empty title="Nothing expiring soon" message="Documents with an expiry date appear here 60 days ahead." /> : (
            <ul className="divide-y divide-[#EEF2F6] text-xs">{r.expiring.map((d) => { const b = expiryBadge(d.expires_on, today); return (
              <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 py-2"><span><strong>{d.title}</strong> <span className="text-[#64748B]">· {CATEGORY_LABELS[d.category] ?? d.category}</span></span>{b ? <Badge tone={b.tone}>{b.label}</Badge> : null}</li>); })}</ul>
          )}
        </Card>
        <Card title="By category">
          {cats.length === 0 ? <Empty title="No documents yet" message="Add documents from the Library tab." /> : (
            <ul className="space-y-2 text-xs">{cats.map(([c, n]) => <li key={c} className="flex items-center justify-between"><span>{CATEGORY_LABELS[c] ?? c}</span><span className="font-semibold">{n}</span></li>)}</ul>
          )}
        </Card>
      </div>

      <Card title="Required documents" description="Find students or staff who have no active document in a required category."
        action={canSetRequirements && r.requirements.length === 0 ? <Button variant="ghost" onClick={addRequirement} busy={busy}>Require a birth certificate</Button> : undefined}>
        <div className="flex flex-wrap gap-2">
          {r.requirements.map((q) => <Button key={`${q.subject_kind}${q.category}`} variant="ghost" busy={busy} onClick={() => check(q.subject_kind as "student" | "staff", q.category, q.label)}>Who is missing: {q.label}</Button>)}
          {r.requirements.length === 0 ? <p className="text-xs text-[#64748B]">No requirements set yet.</p> : null}
        </div>
        {missing ? (
          <div className="mt-4"><p className="mb-2 text-xs font-semibold">{missing.data.total} missing: {missing.label}</p>
            <ul className="max-h-64 divide-y divide-[#EEF2F6] overflow-y-auto text-xs">{missing.data.items.map((p) => <li key={p.id} className="py-1.5">{p.name} <span className="text-[#64748B]">{[p.admission_no, p.class_label].filter(Boolean).join(" · ")}</span></li>)}</ul>
            {missing.data.total === 0 ? <p className="text-xs text-[#0F746C]">Everyone has this document.</p> : null}</div>
        ) : null}
      </Card>
    </div>
  );
}
