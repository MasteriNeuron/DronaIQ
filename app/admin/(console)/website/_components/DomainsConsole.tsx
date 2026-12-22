"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Clock,
  Copy,
  Globe,
  History,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Star,
  Trash2,
} from "lucide-react";
import {
  formatDateTime,
  isPrincipal,
  siteFetch,
  type DomainStatus,
  type RegisterDomainResponse,
  type SiteDomain,
  type SiteDomainEvent,
} from "../_lib/api";
import {
  StatusPill,
  StudioAlert,
  StudioCard,
  StudioDrawer,
  StudioEmpty,
  StudioField,
  StudioModal,
  StudioSkeleton,
  StudioStat,
  StudioTable,
  StudioTd,
  m1BtnDanger,
  m1BtnDangerSolid,
  m1BtnGhost,
  m1BtnGold,
  m1BtnPrimary,
  m1Input,
  type PillTone,
} from "./StudioUI";

const STATUS_META: Record<DomainStatus, { label: string; tone: PillTone }> = {
  pending_verification: { label: "Pending DNS TXT", tone: "warn" },
  verified: { label: "Ownership verified", tone: "gold" },
  tls_pending: { label: "TLS pending", tone: "warn" },
  active: { label: "Active", tone: "ok" },
  tls_failed: { label: "TLS failed", tone: "bad" },
  suspended: { label: "Suspended", tone: "bad" },
  expired: { label: "Expired", tone: "neutral" },
  removed: { label: "Removed", tone: "neutral" },
};

const ERROR_COPY: Record<string, string> = {
  txt_missing: "Verification TXT record was not found at your DNS provider yet.",
  txt_mismatch: "A TXT record exists, but its token does not match this domain registration.",
  routing_wrong: "DNS CNAME/A routing does not point to the DronaIQ platform target yet.",
  dns_error: "Temporary DNS lookup error. Checks retry automatically.",
  tls_provider_unavailable: "Automatic TLS certificate provider is not configured on this deployment yet.",
  tls_issue_failed: "TLS certificate issuance failed. Verify DNS routing and retry.",
  tls_expired: "TLS certificate expired and requires re-issuance.",
  tls_renewal_failed: "Certificate renewal failed. Check DNS routing before expiry.",
  domain_in_use: "Another school currently holds an active claim on this hostname.",
};

const HOSTNAME_RE = /^([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export function DomainsConsole({ tenantSlug, role }: { tenantSlug: string; role: string }) {
  const canManage = isPrincipal(role);
  const [items, setItems] = useState<SiteDomain[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<string>("all");

  const [hostname, setHostname] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [newlyRegistered, setNewlyRegistered] = useState<RegisterDomainResponse | null>(null);

  const [busyId, setBusyId] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  const [historyDomain, setHistoryDomain] = useState<SiteDomain | null>(null);
  const [historyItems, setHistoryItems] = useState<SiteDomainEvent[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);

  const [removeTarget, setRemoveTarget] = useState<SiteDomain | null>(null);
  const [removeReason, setRemoveReason] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await siteFetch<{ items: SiteDomain[] }>("/api/v1/site/domains");
      setItems(Array.isArray(res.items) ? res.items : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load custom domains.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void load();
    });
    return () => {
      active = false;
    };
  }, [load]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((d) => {
      if (statusFilter !== "all" && d.status !== statusFilter) return false;
      if (q && !d.hostname.toLowerCase().includes(q) && !(d.last_error ?? "").toLowerCase().includes(q)) return false;
      return true;
    });
  }, [items, search, statusFilter]);

  const counts = useMemo(() => {
    let active = 0;
    let pending = 0;
    let renewals = 0;
    let issues = 0;
    for (const d of items) {
      if (d.status === "active") active++;
      if (d.status === "pending_verification" || d.status === "verified" || d.status === "tls_pending") pending++;
      if (d.status === "active" && d.renewal_due) renewals++;
      if (d.status === "tls_failed" || d.status === "suspended") issues++;
    }
    return { total: items.length, active, pending, renewals, issues };
  }, [items]);

  async function copyText(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 2000);
    } catch {
      setError("Could not copy to clipboard.");
    }
  }

  async function onRegister(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    setFlash(null);
    const clean = hostname.trim().toLowerCase().replace(/^https?:\/\//, "").replace(/\/.*$/, "");
    if (!HOSTNAME_RE.test(clean)) {
      setError("Enter a valid domain name such as www.myschool.edu.in (no http:// or path).");
      return;
    }
    setSubmitting(true);
    try {
      const res = await siteFetch<RegisterDomainResponse>("/api/v1/site/domains", {
        method: "POST",
        body: JSON.stringify({ hostname: clean }),
      });
      setNewlyRegistered(res);
      setHostname("");
      setFlash(`Registered ${res.hostname}. Publish the DNS TXT record below to prove ownership.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not register domain.");
    } finally {
      setSubmitting(false);
    }
  }

  async function onRetry(d: SiteDomain) {
    setBusyId(d.id);
    setError(null);
    setFlash(null);
    try {
      const res = await siteFetch<{ status: string }>(`/api/v1/site/domains/${d.id}/retry`, { method: "POST" });
      setFlash(`Queued verification retry for ${d.hostname} (status: ${res.status}).`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Retry failed.");
    } finally {
      setBusyId(null);
    }
  }

  async function onSetPrimary(d: SiteDomain) {
    setBusyId(d.id);
    setError(null);
    setFlash(null);
    try {
      await siteFetch<{ ok: true }>(`/api/v1/site/domains/${d.id}/primary`, { method: "POST" });
      setFlash(`${d.hostname} is now the primary website address. Active secondary domains redirect to it with HTTP 308.`);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not set primary domain.");
    } finally {
      setBusyId(null);
    }
  }

  async function onRemoveConfirm(e: React.FormEvent) {
    e.preventDefault();
    if (!removeTarget) return;
    setBusyId(removeTarget.id);
    setError(null);
    setFlash(null);
    try {
      await siteFetch<{ ok: true }>(`/api/v1/site/domains/${removeTarget.id}`, {
        method: "DELETE",
        body: JSON.stringify(removeReason.trim() ? { reason: removeReason.trim() } : {}),
      });
      setFlash(`Removed ${removeTarget.hostname}. If it was primary, the school returns to /s/${tenantSlug}.`);
      setRemoveTarget(null);
      setRemoveReason("");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not remove domain.");
    } finally {
      setBusyId(null);
    }
  }

  async function openHistory(d: SiteDomain) {
    setHistoryDomain(d);
    setHistoryItems([]);
    setHistoryLoading(true);
    try {
      const res = await siteFetch<{ items: SiteDomainEvent[] }>(`/api/v1/site/domains/${d.id}/history`);
      setHistoryItems(Array.isArray(res.items) ? res.items : []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load domain history.");
    } finally {
      setHistoryLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      {!canManage ? (
        <StudioAlert tone="info">
          You have view access to custom domains. Registering, retrying, changing the primary address, or removing domains requires the Principal role.
        </StudioAlert>
      ) : null}

      {flash ? <StudioAlert tone="success" onDismiss={() => setFlash(null)}>{flash}</StudioAlert> : null}
      {error ? <StudioAlert tone="error" onDismiss={() => setError(null)}>{error}</StudioAlert> : null}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StudioStat label="Registered domains" value={counts.total} hint="Up to 5 domains per school" icon={<Globe className="h-4 w-4" />} />
        <StudioStat
          label="Active & serving"
          value={counts.active}
          tone={counts.active > 0 ? "ok" : "default"}
          hint={`Fallback: /s/${tenantSlug}`}
          icon={<CheckCircle2 className="h-4 w-4" />}
        />
        <StudioStat
          label="In setup / pending"
          value={counts.pending}
          tone={counts.pending > 0 ? "warn" : "default"}
          hint="DNS TXT, routing or TLS"
          icon={<Clock className="h-4 w-4" />}
        />
        <StudioStat
          label="Attention needed"
          value={counts.issues + counts.renewals}
          tone={counts.issues > 0 ? "bad" : counts.renewals > 0 ? "warn" : "ok"}
          hint={`${counts.renewals} renewal due · ${counts.issues} failed/suspended`}
          icon={<AlertTriangle className="h-4 w-4" />}
        />
      </div>

      {canManage ? (
        <StudioCard
          title="Register a custom domain"
          subtitle="Prove DNS ownership with a TXT record. Unverified claims lapse automatically after 14 days."
          icon={<Plus className="h-4 w-4" />}
        >
          <form onSubmit={onRegister} className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1">
              <StudioField label="Domain hostname" hint="Example: www.stxavierslucknow.edu.in (no http:// or trailing slash)">
                <input
                  type="text"
                  value={hostname}
                  onChange={(e) => setHostname(e.target.value)}
                  placeholder="www.yourschool.edu.in"
                  className={m1Input}
                  disabled={submitting || counts.total >= 5}
                  required
                />
              </StudioField>
            </div>
            <button type="submit" className={m1BtnPrimary} disabled={submitting || counts.total >= 5}>
              <Plus className="h-4 w-4" />
              <span>{submitting ? "Registering…" : counts.total >= 5 ? "Limit reached (5)" : "Register domain"}</span>
            </button>
          </form>

          {newlyRegistered ? (
            <div className="mt-5 rounded-2xl border border-amber-200/90 bg-amber-50/75 p-4 text-sm">
              <div className="flex items-center gap-2 font-semibold text-adm-navy">
                <ShieldCheck className="h-4 w-4 text-amber-700" />
                <span>DNS ownership record for {newlyRegistered.hostname}</span>
              </div>
              <p className="mt-1 text-xs text-slate-600">
                Publish this TXT record at your registrar before {formatDateTime(newlyRegistered.expires_at)}. DronaIQ checks DNS propagation automatically every 5 minutes.
              </p>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <div className="rounded-xl border border-amber-200/80 bg-white/95 p-3">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                    <span>TXT Host / Name</span>
                    <button
                      type="button"
                      onClick={() => copyText("new-name", newlyRegistered.txt_name)}
                      className="inline-flex items-center gap-1 font-semibold text-adm-navy hover:underline"
                    >
                      {copiedKey === "new-name" ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copiedKey === "new-name" ? "Copied" : "Copy"}</span>
                    </button>
                  </div>
                  <code className="mt-1.5 block break-all text-xs text-slate-900">{newlyRegistered.txt_name}</code>
                </div>
                <div className="rounded-xl border border-amber-200/80 bg-white/95 p-3">
                  <div className="flex items-center justify-between text-xs font-medium text-slate-500">
                    <span>TXT Value</span>
                    <button
                      type="button"
                      onClick={() => copyText("new-val", newlyRegistered.txt_value)}
                      className="inline-flex items-center gap-1 font-semibold text-adm-navy hover:underline"
                    >
                      {copiedKey === "new-val" ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                      <span>{copiedKey === "new-val" ? "Copied" : "Copy"}</span>
                    </button>
                  </div>
                  <code className="mt-1.5 block break-all text-xs text-slate-900">{newlyRegistered.txt_value}</code>
                </div>
              </div>
            </div>
          ) : null}
        </StudioCard>
      ) : null}

      <StudioCard
        title="School domains"
        subtitle="Active secondary domains redirect automatically (HTTP 308) to your primary address."
        icon={<Globe className="h-4 w-4" />}
        action={
          <button type="button" onClick={() => void load()} className={m1BtnGhost} disabled={loading}>
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? "animate-spin" : ""}`} />
            <span>{loading ? "Refreshing…" : "Refresh"}</span>
          </button>
        }
      >
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="relative flex-1 sm:max-w-xs">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Filter by hostname or diagnostic…"
              className={`${m1Input} pl-9`}
              aria-label="Filter domains"
            />
          </div>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className={`${m1Input} sm:w-52`}
            aria-label="Filter by status"
          >
            <option value="all">All statuses</option>
            <option value="active">Active</option>
            <option value="pending_verification">Pending DNS TXT</option>
            <option value="verified">Ownership verified</option>
            <option value="tls_pending">TLS pending</option>
            <option value="tls_failed">TLS failed</option>
            <option value="suspended">Suspended</option>
            <option value="expired">Expired</option>
          </select>
        </div>

        {loading ? (
          <StudioSkeleton rows={3} />
        ) : filtered.length === 0 ? (
          <StudioEmpty
            icon={<Globe className="h-5 w-5" />}
            title={items.length === 0 ? "No custom domains yet" : "No matching domains"}
            description={
              items.length === 0
                ? "Your public website is currently served on your DronaIQ platform address. Register a custom domain above when ready."
                : "Try clearing the search query or switching the status filter."
            }
          />
        ) : (
          <StudioTable head={["Hostname", "Lifecycle status", "TLS & checks", "DNS / diagnostics", "Actions"]}>
            {filtered.map((d) => {
              const meta = STATUS_META[d.status] ?? { label: d.status, tone: "neutral" as const };
              const busy = busyId === d.id;
              const canRetry = ["tls_failed", "suspended", "expired", "pending_verification", "verified", "tls_pending"].includes(d.status);
              return (
                <tr key={d.id} className="transition-colors hover:bg-slate-50/70">
                  <StudioTd>
                    <div className="font-semibold text-adm-navy">{d.hostname}</div>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {d.is_primary ? <StatusPill tone="navy" dot={false}>Primary</StatusPill> : null}
                      {d.renewal_due ? <StatusPill tone="warn">Renewal due</StatusPill> : null}
                    </div>
                  </StudioTd>
                  <StudioTd>
                    <StatusPill tone={meta.tone}>{meta.label}</StatusPill>
                    {d.expires_at && d.status === "pending_verification" ? (
                      <div className="mt-1.5 text-xs text-slate-500">Expires {formatDateTime(d.expires_at)}</div>
                    ) : null}
                  </StudioTd>
                  <StudioTd>
                    <div className="text-xs font-medium text-slate-700">TLS expiry: {formatDateTime(d.tls_expires_at)}</div>
                    <div className="mt-0.5 text-xs text-slate-500">Checked: {formatDateTime(d.last_checked_at)}</div>
                  </StudioTd>
                  <StudioTd className="max-w-xs">
                    {d.txt_name && d.txt_value ? (
                      <div className="space-y-1.5 text-xs">
                        <div className="flex items-center gap-2">
                          <code className="truncate rounded-md bg-slate-100 px-2 py-0.5 text-[11px] text-slate-800">{d.txt_name}</code>
                          <button type="button" onClick={() => copyText(`${d.id}-n`, d.txt_name!)} className="shrink-0 font-medium text-adm-navy hover:underline">
                            {copiedKey === `${d.id}-n` ? "Copied" : "Copy"}
                          </button>
                        </div>
                        <div className="flex items-center gap-2">
                          <code className="truncate rounded-md bg-slate-100 px-2 py-0.5 text-[11px] text-slate-800">{d.txt_value}</code>
                          <button type="button" onClick={() => copyText(`${d.id}-v`, d.txt_value!)} className="shrink-0 font-medium text-adm-navy hover:underline">
                            {copiedKey === `${d.id}-v` ? "Copied" : "Copy"}
                          </button>
                        </div>
                      </div>
                    ) : null}
                    {d.last_error ? (
                      <p className="mt-1 text-xs leading-relaxed text-rose-700" title={d.last_error}>
                        {ERROR_COPY[d.last_error] ?? d.last_error}
                      </p>
                    ) : !d.txt_name ? (
                      <span className="text-xs text-emerald-700">Healthy</span>
                    ) : null}
                  </StudioTd>
                  <StudioTd>
                    <div className="flex flex-wrap gap-1.5">
                      <button type="button" onClick={() => void openHistory(d)} className={m1BtnGhost}>
                        <History className="h-3.5 w-3.5" />
                        <span>History</span>
                      </button>
                      {canManage && d.status === "active" && !d.is_primary ? (
                        <button type="button" onClick={() => void onSetPrimary(d)} disabled={busy} className={m1BtnGold}>
                          <Star className="h-3.5 w-3.5" />
                          <span>Make primary</span>
                        </button>
                      ) : null}
                      {canManage && canRetry ? (
                        <button type="button" onClick={() => void onRetry(d)} disabled={busy} className={m1BtnGhost}>
                          <RefreshCw className={`h-3.5 w-3.5 ${busy ? "animate-spin" : ""}`} />
                          <span>{busy ? "Working…" : "Retry"}</span>
                        </button>
                      ) : null}
                      {canManage ? (
                        <button
                          type="button"
                          onClick={() => {
                            setRemoveTarget(d);
                            setRemoveReason("");
                          }}
                          disabled={busy}
                          className={m1BtnDanger}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          <span>Remove</span>
                        </button>
                      ) : null}
                    </div>
                  </StudioTd>
                </tr>
              );
            })}
          </StudioTable>
        )}
      </StudioCard>

      {removeTarget ? (
        <StudioModal
          title={`Remove ${removeTarget.hostname}?`}
          subtitle="The hostname will stop serving your website immediately. If it is primary, visitors fall back to your DronaIQ platform address."
          onClose={() => setRemoveTarget(null)}
        >
          <form onSubmit={onRemoveConfirm} className="space-y-4">
            <StudioField label="Reason (optional)">
              <input
                type="text"
                value={removeReason}
                onChange={(e) => setRemoveReason(e.target.value)}
                placeholder="e.g. Migrating to a new .edu.in domain"
                maxLength={200}
                className={m1Input}
              />
            </StudioField>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRemoveTarget(null)} className={m1BtnGhost}>Cancel</button>
              <button type="submit" disabled={busyId === removeTarget.id} className={m1BtnDangerSolid}>
                {busyId === removeTarget.id ? "Removing…" : "Confirm remove"}
              </button>
            </div>
          </form>
        </StudioModal>
      ) : null}

      {historyDomain ? (
        <StudioDrawer
          title={historyDomain.hostname}
          subtitle="Append-only domain verification & TLS lifecycle history"
          onClose={() => setHistoryDomain(null)}
        >
          {historyLoading ? (
            <StudioSkeleton rows={4} />
          ) : historyItems.length === 0 ? (
            <StudioEmpty icon={<History className="h-5 w-5" />} title="No lifecycle events yet" />
          ) : (
            <ol className="relative space-y-3 border-l border-slate-200 pl-4">
              {historyItems.map((ev) => (
                <li key={ev.seq} className="relative rounded-xl border border-slate-100 bg-slate-50/70 p-3.5 text-sm">
                  <span className="absolute -left-[21px] top-4 h-2.5 w-2.5 rounded-full border-2 border-white bg-adm-navy" />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-adm-navy">
                      #{ev.seq}: {ev.from ? `${ev.from} → ` : ""}
                      {ev.to}
                    </span>
                    <span className="text-xs text-slate-500">{formatDateTime(ev.at)}</span>
                  </div>
                  {ev.reason ? <p className="mt-1 text-xs text-slate-600">{ev.reason}</p> : null}
                </li>
              ))}
            </ol>
          )}
        </StudioDrawer>
      ) : null}
    </div>
  );
}
