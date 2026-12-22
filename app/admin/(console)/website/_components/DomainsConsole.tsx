"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Badge, Card, Empty, Field, Notice, Stat, Table, Td, btnGhost, btnGold, btnPrimary, inputCls } from "@/components/admin/ui";
import {
  formatDateTime,
  isPrincipal,
  siteFetch,
  type DomainStatus,
  type RegisterDomainResponse,
  type SiteDomain,
  type SiteDomainEvent,
} from "../_lib/api";

const STATUS_META: Record<DomainStatus, { label: string; tone: "ok" | "warn" | "bad" | "neutral" | "gold" | "navy" }> = {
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
    void load();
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
    <div className="space-y-5">
      {!canManage ? (
        <Notice tone="info">
          You have view access to custom domains. Registering, retrying, changing the primary address, or removing domains requires the Principal role.
        </Notice>
      ) : null}

      {flash ? <Notice tone="info">{flash}</Notice> : null}
      {error ? (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      ) : null}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Card>
          <Stat label="Registered domains" value={counts.total} hint="Up to 5 domains per school" />
        </Card>
        <Card>
          <Stat label="Active & serving" value={counts.active} tone={counts.active > 0 ? "ok" : undefined} hint={`Fallback: /s/${tenantSlug}`} />
        </Card>
        <Card>
          <Stat label="In setup / pending" value={counts.pending} tone={counts.pending > 0 ? "warn" : undefined} hint="DNS TXT, routing or TLS" />
        </Card>
        <Card>
          <Stat
            label="Attention needed"
            value={counts.issues + counts.renewals}
            tone={counts.issues > 0 ? "bad" : counts.renewals > 0 ? "warn" : "ok"}
            hint={`${counts.renewals} renewal due · ${counts.issues} failed/suspended`}
          />
        </Card>
      </div>

      {canManage ? (
        <Card title="Register a custom domain">
          <form onSubmit={onRegister} className="flex flex-col gap-3 sm:flex-row sm:items-end">
            <div className="flex-1">
              <Field
                label="Domain hostname"
                hint="Example: www.stxavierslucknow.edu.in. Unproven claims expire after 14 days."
              >
                <input
                  type="text"
                  value={hostname}
                  onChange={(e) => setHostname(e.target.value)}
                  placeholder="www.yourschool.edu.in"
                  className={inputCls}
                  disabled={submitting || counts.total >= 5}
                  required
                />
              </Field>
            </div>
            <button type="submit" className={btnPrimary} disabled={submitting || counts.total >= 5}>
              {submitting ? "Registering…" : counts.total >= 5 ? "Limit reached (5)" : "Register domain"}
            </button>
          </form>

          {newlyRegistered ? (
            <div className="mt-4 rounded-xl border border-amber-200 bg-amber-50/70 p-4 text-sm">
              <div className="font-semibold text-adm-navy">DNS ownership record for {newlyRegistered.hostname}</div>
              <p className="mt-1 text-xs text-adm-mute">
                Add this TXT record at your domain registrar before {formatDateTime(newlyRegistered.expires_at)}. Once DNS propagates, DronaIQ verifies automatically every 5 minutes.
              </p>
              <div className="mt-3 grid gap-2 sm:grid-cols-2">
                <div className="rounded-lg border border-adm-line bg-white p-2.5">
                  <div className="flex items-center justify-between text-xs text-adm-mute">
                    <span>TXT Host / Name</span>
                    <button type="button" onClick={() => copyText("new-name", newlyRegistered.txt_name)} className="font-medium text-adm-navy underline">
                      {copiedKey === "new-name" ? "Copied" : "Copy"}
                    </button>
                  </div>
                  <code className="mt-1 block break-all text-xs text-adm-ink">{newlyRegistered.txt_name}</code>
                </div>
                <div className="rounded-lg border border-adm-line bg-white p-2.5">
                  <div className="flex items-center justify-between text-xs text-adm-mute">
                    <span>TXT Value</span>
                    <button type="button" onClick={() => copyText("new-val", newlyRegistered.txt_value)} className="font-medium text-adm-navy underline">
                      {copiedKey === "new-val" ? "Copied" : "Copy"}
                    </button>
                  </div>
                  <code className="mt-1 block break-all text-xs text-adm-ink">{newlyRegistered.txt_value}</code>
                </div>
              </div>
            </div>
          ) : null}
        </Card>
      ) : null}

      <Card
        title="School domains"
        action={
          <button type="button" onClick={() => void load()} className={btnGhost} disabled={loading}>
            {loading ? "Refreshing…" : "Refresh"}
          </button>
        }
      >
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Filter by hostname or error…"
            className={`${inputCls} sm:max-w-xs`}
            aria-label="Filter domains"
          />
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className={`${inputCls} sm:w-52`}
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
          <div className="space-y-2 py-4">
            <div className="h-12 animate-pulse rounded-lg bg-slate-100" />
            <div className="h-12 animate-pulse rounded-lg bg-slate-100" />
          </div>
        ) : filtered.length === 0 ? (
          <Empty>
            {items.length === 0
              ? "No custom domains registered yet. Your website is currently served on your DronaIQ platform address."
              : "No domains match the current search or status filter."}
          </Empty>
        ) : (
          <Table head={["Hostname", "Status", "TLS & Checks", "DNS / Diagnostics", "Actions"]}>
            {filtered.map((d) => {
              const meta = STATUS_META[d.status] ?? { label: d.status, tone: "neutral" as const };
              const busy = busyId === d.id;
              const canRetry = ["tls_failed", "suspended", "expired", "pending_verification", "verified", "tls_pending"].includes(d.status);
              return (
                <tr key={d.id}>
                  <Td>
                    <div className="font-medium text-adm-navy">{d.hostname}</div>
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {d.is_primary ? <Badge tone="navy">Primary</Badge> : null}
                      {d.renewal_due ? <Badge tone="warn">Renewal due</Badge> : null}
                    </div>
                  </Td>
                  <Td>
                    <Badge tone={meta.tone}>{meta.label}</Badge>
                    {d.expires_at && d.status === "pending_verification" ? (
                      <div className="mt-1 text-xs text-adm-mute">Claim expires {formatDateTime(d.expires_at)}</div>
                    ) : null}
                  </Td>
                  <Td>
                    <div className="text-xs text-adm-ink">TLS expiry: {formatDateTime(d.tls_expires_at)}</div>
                    <div className="mt-0.5 text-xs text-adm-mute">Last check: {formatDateTime(d.last_checked_at)}</div>
                  </Td>
                  <Td className="max-w-xs">
                    {d.txt_name && d.txt_value ? (
                      <div className="space-y-1 text-xs">
                        <div className="flex items-center gap-2">
                          <code className="truncate rounded bg-slate-100 px-1.5 py-0.5 text-[11px]">{d.txt_name}</code>
                          <button type="button" onClick={() => copyText(`${d.id}-n`, d.txt_name!)} className="shrink-0 text-adm-navy underline">
                            {copiedKey === `${d.id}-n` ? "Copied" : "Copy"}
                          </button>
                        </div>
                        <div className="flex items-center gap-2">
                          <code className="truncate rounded bg-slate-100 px-1.5 py-0.5 text-[11px]">{d.txt_value}</code>
                          <button type="button" onClick={() => copyText(`${d.id}-v`, d.txt_value!)} className="shrink-0 text-adm-navy underline">
                            {copiedKey === `${d.id}-v` ? "Copied" : "Copy"}
                          </button>
                        </div>
                      </div>
                    ) : null}
                    {d.last_error ? (
                      <p className="mt-1 text-xs text-red-700" title={d.last_error}>
                        {ERROR_COPY[d.last_error] ?? d.last_error}
                      </p>
                    ) : !d.txt_name ? (
                      <span className="text-xs text-adm-mute">Healthy</span>
                    ) : null}
                  </Td>
                  <Td>
                    <div className="flex flex-wrap gap-1.5">
                      <button type="button" onClick={() => void openHistory(d)} className={btnGhost}>
                        History
                      </button>
                      {canManage && d.status === "active" && !d.is_primary ? (
                        <button type="button" onClick={() => void onSetPrimary(d)} disabled={busy} className={btnGold}>
                          Make primary
                        </button>
                      ) : null}
                      {canManage && canRetry ? (
                        <button type="button" onClick={() => void onRetry(d)} disabled={busy} className={btnGhost}>
                          {busy ? "Working…" : "Retry"}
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
                          className="inline-flex items-center justify-center rounded-lg border border-red-200 bg-white px-3 py-1.5 text-sm font-medium text-red-700 hover:bg-red-50 disabled:opacity-60"
                        >
                          Remove
                        </button>
                      ) : null}
                    </div>
                  </Td>
                </tr>
              );
            })}
          </Table>
        )}
      </Card>

      {removeTarget ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" role="dialog" aria-modal="true" aria-label="Remove domain">
          <div className="w-full max-w-md rounded-2xl border border-adm-line bg-white p-5 shadow-xl">
            <h3 className="text-lg font-semibold text-adm-navy">Remove {removeTarget.hostname}?</h3>
            <p className="mt-1 text-sm text-adm-mute">
              The hostname will stop serving your school website immediately. If it is your primary domain, visitors will fall back to your platform address.
            </p>
            <form onSubmit={onRemoveConfirm} className="mt-4 space-y-3">
              <Field label="Reason (optional)">
                <input
                  type="text"
                  value={removeReason}
                  onChange={(e) => setRemoveReason(e.target.value)}
                  placeholder="e.g. Migrating to a new .edu.in domain"
                  maxLength={200}
                  className={inputCls}
                />
              </Field>
              <div className="flex justify-end gap-2">
                <button type="button" onClick={() => setRemoveTarget(null)} className={btnGhost}>
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={busyId === removeTarget.id}
                  className="inline-flex items-center justify-center rounded-lg bg-red-700 px-4 py-2 text-sm font-medium text-white hover:bg-red-800 disabled:opacity-60"
                >
                  {busyId === removeTarget.id ? "Removing…" : "Confirm remove"}
                </button>
              </div>
            </form>
          </div>
        </div>
      ) : null}

      {historyDomain ? (
        <div className="fixed inset-0 z-50 flex items-center justify-end bg-slate-900/40" role="dialog" aria-modal="true" aria-label="Domain audit history">
          <div className="h-full w-full max-w-lg overflow-y-auto bg-white p-6 shadow-2xl">
            <div className="flex items-start justify-between gap-3 border-b border-adm-line pb-4">
              <div>
                <h3 className="text-lg font-semibold text-adm-navy">{historyDomain.hostname}</h3>
                <p className="text-xs text-adm-mute">Append-only domain lifecycle history</p>
              </div>
              <button type="button" onClick={() => setHistoryDomain(null)} className={btnGhost}>
                Close
              </button>
            </div>
            <div className="mt-4 space-y-3">
              {historyLoading ? (
                <div className="h-24 animate-pulse rounded-lg bg-slate-100" />
              ) : historyItems.length === 0 ? (
                <Empty>No lifecycle events recorded yet.</Empty>
              ) : (
                historyItems.map((ev) => (
                  <div key={ev.seq} className="rounded-lg border border-adm-line p-3 text-sm">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium text-adm-navy">
                        #{ev.seq}: {ev.from ? `${ev.from} → ` : ""}
                        {ev.to}
                      </span>
                      <span className="text-xs text-adm-mute">{formatDateTime(ev.at)}</span>
                    </div>
                    {ev.reason ? <p className="mt-1 text-xs text-adm-mute">{ev.reason}</p> : null}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
