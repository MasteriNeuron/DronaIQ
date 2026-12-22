"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Badge, Card, Empty, Field, Notice, Stat, Table, Td, btnGhost, btnGold, btnPrimary, inputCls } from "@/components/admin/ui";
import { ASSET_CATEGORIES, ASSET_TYPES, type AssetCategory } from "@/lib/modules/site-assets/policy";
import {
  formatBytes,
  formatDateTime,
  isPrincipal,
  siteFetch,
  type AssetDeletePreview,
  type AssetUsageRef,
  type AssetVisibility,
  type LegacyCutoverResponse,
  type LegacyCutoverRun,
  type SiteAssetItem,
} from "../_lib/api";

const VISIBILITY_TABS: Array<{ id: "all" | AssetVisibility; label: string }> = [
  { id: "all", label: "All" },
  { id: "private", label: "Private" },
  { id: "pending_publication", label: "Pending review" },
  { id: "approved_public", label: "Published" },
  { id: "rejected", label: "Rejected" },
  { id: "archived", label: "Archived" },
];

const VIS_TONE: Record<AssetVisibility, "neutral" | "warn" | "ok" | "bad"> = {
  private: "neutral",
  internal: "neutral",
  pending_publication: "warn",
  approved_public: "ok",
  archived: "neutral",
  rejected: "bad",
};

const PAGE_SIZE = 20;

export function AssetsConsole({ role }: { role: string }) {
  const principal = isPrincipal(role);
  const [section, setSection] = useState<"registry" | "cutover">("registry");
  const [error, setError] = useState<string | null>(null);
  const [flash, setFlash] = useState<string | null>(null);

  // Registry state
  const [visibility, setVisibility] = useState<"all" | AssetVisibility>("all");
  const [offset, setOffset] = useState(0);
  const [items, setItems] = useState<SiteAssetItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");

  // Upload state
  const [uploadCategory, setUploadCategory] = useState<AssetCategory>("gallery");
  const [uploadAlt, setUploadAlt] = useState("");
  const [uploadStudents, setUploadStudents] = useState(false);
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploading, setUploading] = useState(false);

  // Detail drawer state
  const [selected, setSelected] = useState<SiteAssetItem | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [usage, setUsage] = useState<AssetUsageRef[]>([]);
  const [deletePreview, setDeletePreview] = useState<AssetDeletePreview | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [editAlt, setEditAlt] = useState("");
  const [editCaption, setEditCaption] = useState("");
  const [actionNote, setActionNote] = useState("");
  const [replacementId, setReplacementId] = useState("");
  const [actionBusy, setActionBusy] = useState(false);

  // Cutover state
  const [cutover, setCutover] = useState<LegacyCutoverResponse | null>(null);
  const [cutoverLoading, setCutoverLoading] = useState(false);
  const [cutoverBusy, setCutoverBusy] = useState(false);
  const [rollbackRun, setRollbackRun] = useState<LegacyCutoverRun | null>(null);
  const [rollbackReason, setRollbackReason] = useState("");
  const [rollbackAck, setRollbackAck] = useState(false);

  const loadAssets = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams({ limit: String(PAGE_SIZE), offset: String(offset) });
      if (visibility !== "all") params.set("visibility", visibility);
      const res = await siteFetch<{ items: SiteAssetItem[] }>(`/api/v1/site/assets?${params.toString()}`);
      setItems(Array.isArray(res.items) ? res.items : []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load website assets.");
    } finally {
      setLoading(false);
    }
  }, [visibility, offset]);

  const loadCutover = useCallback(async () => {
    if (!principal) return;
    setCutoverLoading(true);
    setError(null);
    try {
      const res = await siteFetch<LegacyCutoverResponse>("/api/v1/site/legacy-cutover");
      setCutover(res);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not load legacy cutover status.");
    } finally {
      setCutoverLoading(false);
    }
  }, [principal]);

  useEffect(() => {
    void loadAssets();
  }, [loadAssets]);

  useEffect(() => {
    if (section === "cutover") void loadCutover();
  }, [section, loadCutover]);

  async function onUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!uploadFile) {
      setError("Select a file to upload.");
      return;
    }
    const rule = (ASSET_TYPES as Record<string, { maxBytes: number }>)[uploadFile.type];
    if (!rule) {
      setError("Unsupported file type. Allowed: JPEG, PNG, WebP, AVIF, PDF, MP4.");
      return;
    }
    if (uploadFile.size <= 0 || uploadFile.size > rule.maxBytes) {
      setError(`File exceeds the maximum size (${formatBytes(rule.maxBytes)}) for ${uploadFile.type}.`);
      return;
    }
    setUploading(true);
    setError(null);
    setFlash(null);
    try {
      const step1 = await siteFetch<{ asset_id: string; upload_url: string; headers?: Record<string, string> }>("/api/v1/site/assets", {
        method: "POST",
        body: JSON.stringify({
          category: uploadCategory,
          filename: uploadFile.name,
          mime: uploadFile.type,
          size: uploadFile.size,
          contains_students: uploadStudents,
          alt_text: uploadAlt.trim() || undefined,
        }),
      });

      const putRes = await fetch(step1.upload_url, {
        method: "PUT",
        headers: { "Content-Type": uploadFile.type, ...(step1.headers ?? {}) },
        body: uploadFile,
      });
      if (!putRes.ok) throw new Error(`Storage upload failed (${putRes.status}).`);

      await siteFetch(`/api/v1/site/assets/${step1.asset_id}/complete`, { method: "POST", body: JSON.stringify({}) });
      setFlash("Uploaded to private storage and verified server-side. Submit for publication when ready.");
      setUploadFile(null);
      setUploadAlt("");
      setUploadStudents(false);
      await loadAssets();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Asset upload failed.");
    } finally {
      setUploading(false);
    }
  }

  async function openDetail(id: string) {
    setDetailLoading(true);
    setPreviewUrl(null);
    setDeletePreview(null);
    setUsage([]);
    setActionNote("");
    setReplacementId("");
    try {
      const [detail, usageRes, delRes] = await Promise.all([
        siteFetch<SiteAssetItem>(`/api/v1/site/assets/${id}`),
        siteFetch<{ references: AssetUsageRef[] }>(`/api/v1/site/assets/${id}/usage`, { method: "POST", body: "{}" }),
        siteFetch<AssetDeletePreview>(`/api/v1/site/assets/${id}/delete-preview`, { method: "POST", body: "{}" }),
      ]);
      setSelected(detail);
      setEditAlt(detail.alt_text ?? "");
      setEditCaption(detail.caption ?? "");
      setUsage(Array.isArray(usageRes.references) ? usageRes.references : []);
      setDeletePreview(delRes);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not inspect asset.");
    } finally {
      setDetailLoading(false);
    }
  }

  async function runAssetAction(action: string, payload: Record<string, unknown> = {}, successMsg?: string) {
    if (!selected) return;
    setActionBusy(true);
    setError(null);
    setFlash(null);
    try {
      const res = await siteFetch<Record<string, unknown>>(`/api/v1/site/assets/${selected.id}/${action}`, {
        method: "POST",
        body: JSON.stringify(payload),
      });
      if (action === "read-link" && typeof res.url === "string") {
        setPreviewUrl(res.url);
      } else if (action === "delete") {
        setFlash(successMsg ?? "Asset deleted and purge queued.");
        setSelected(null);
        await loadAssets();
      } else {
        setFlash(successMsg ?? `Completed "${action}".`);
        await loadAssets();
        await openDetail(selected.id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : `Action "${action}" failed.`);
    } finally {
      setActionBusy(false);
    }
  }

  async function planCutover() {
    setCutoverBusy(true);
    setError(null);
    setFlash(null);
    try {
      const res = await siteFetch<{ run_id: string }>("/api/v1/site/legacy-cutover", { method: "POST" });
      setFlash(`Planned legacy cutover run (${res.run_id.slice(0, 8)}…). Review and execute when ready.`);
      await loadCutover();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not plan cutover.");
    } finally {
      setCutoverBusy(false);
    }
  }

  async function runCutoverAction(id: string, action: "execute" | "cancel" | "rollback", body?: Record<string, unknown>) {
    setCutoverBusy(true);
    setError(null);
    setFlash(null);
    try {
      await siteFetch(`/api/v1/site/legacy-cutover/${id}/${action}`, {
        method: "POST",
        body: JSON.stringify(body ?? {}),
      });
      setFlash(`Cutover ${action} succeeded.`);
      setRollbackRun(null);
      setRollbackReason("");
      setRollbackAck(false);
      await loadCutover();
    } catch (err) {
      setError(err instanceof Error ? err.message : `Cutover ${action} failed.`);
    } finally {
      setCutoverBusy(false);
    }
  }

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return items;
    return items.filter(
      (a) =>
        (a.safe_filename ?? "").toLowerCase().includes(q) ||
        a.category.toLowerCase().includes(q) ||
        (a.alt_text ?? "").toLowerCase().includes(q) ||
        a.id.toLowerCase().includes(q),
    );
  }, [items, search]);

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap gap-2" role="tablist" aria-label="Asset management sections">
        <button
          type="button"
          role="tab"
          aria-selected={section === "registry"}
          onClick={() => setSection("registry")}
          className={`rounded-lg px-4 py-2 text-sm font-medium ${section === "registry" ? "bg-adm-navy text-white" : "border border-adm-line bg-white text-adm-ink hover:bg-adm-canvas"}`}
        >
          Verified asset registry
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={section === "cutover"}
          onClick={() => setSection("cutover")}
          className={`rounded-lg px-4 py-2 text-sm font-medium ${section === "cutover" ? "bg-adm-navy text-white" : "border border-adm-line bg-white text-adm-ink hover:bg-adm-canvas"}`}
        >
          Legacy public-file cutover
        </button>
      </div>

      {flash ? <Notice tone="info">{flash}</Notice> : null}
      {error ? (
        <div role="alert" className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      ) : null}

      {section === "registry" ? (
        <div className="space-y-5">
          {/* Private-First Upload */}
          <Card title="Upload private asset">
            <p className="mb-3 text-xs text-adm-mute">
              Every file uploads to private storage first and undergoes server-side byte-signature and dimension checks. It becomes public only after Principal approval.
            </p>
            <form onSubmit={onUpload} className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 lg:items-end">
              <Field label="Category">
                <select value={uploadCategory} onChange={(e) => setUploadCategory(e.target.value as AssetCategory)} className={inputCls}>
                  {ASSET_CATEGORIES.map((c) => <option key={c} value={c}>{c.replace(/_/g, " ")}</option>)}
                </select>
              </Field>
              <Field label="Alt text (required before publishing images)">
                <input type="text" value={uploadAlt} onChange={(e) => setUploadAlt(e.target.value)} maxLength={300} placeholder="Describe the image for accessibility" className={inputCls} />
              </Field>
              <Field label="File (JPEG, PNG, WebP, AVIF, PDF, MP4)">
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/avif,application/pdf,video/mp4"
                  onChange={(e) => setUploadFile(e.target.files?.[0] ?? null)}
                  className={inputCls}
                  required
                />
              </Field>
              <div className="flex flex-col gap-2">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-adm-ink">
                  <input type="checkbox" checked={uploadStudents} onChange={(e) => setUploadStudents(e.target.checked)} />
                  Contains identifiable students
                </label>
                <button type="submit" disabled={uploading} className={btnPrimary}>
                  {uploading ? "Uploading & verifying…" : "Upload privately"}
                </button>
              </div>
            </form>
          </Card>

          {/* Registry Table */}
          <Card
            title="Asset registry"
            action={<button type="button" onClick={() => void loadAssets()} className={btnGhost} disabled={loading}>Refresh</button>}
          >
            <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-wrap gap-1.5">
                {VISIBILITY_TABS.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      setVisibility(t.id);
                      setOffset(0);
                    }}
                    className={`rounded-lg px-3 py-1.5 text-xs font-medium ${
                      visibility === t.id ? "bg-adm-navy text-white" : "border border-adm-line bg-white text-adm-ink hover:bg-adm-canvas"
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter by filename, category, alt…"
                className={`${inputCls} lg:max-w-xs`}
              />
            </div>

            {loading ? (
              <div className="h-32 animate-pulse rounded-lg bg-slate-100" />
            ) : filtered.length === 0 ? (
              <Empty>No assets found for this filter.</Empty>
            ) : (
              <>
                <Table head={["Asset", "Category", "Visibility", "Checks & Consent", "Size", "Actions"]}>
                  {filtered.map((a) => (
                    <tr key={a.id}>
                      <Td>
                        <div className="font-medium text-adm-navy">{a.safe_filename ?? a.id.slice(0, 8)}</div>
                        <div className="mt-0.5 text-xs text-adm-mute">
                          {a.mime_type} {a.width && a.height ? `· ${a.width}×${a.height}` : ""}
                        </div>
                      </Td>
                      <Td className="text-xs capitalize text-adm-ink">{a.category.replace(/_/g, " ")}</Td>
                      <Td>
                        <Badge tone={VIS_TONE[a.visibility]}>{a.visibility.replace(/_/g, " ")}</Badge>
                        {a.visibility === "approved_public" && !a.public_ready ? (
                          <div className="mt-1 text-[11px] text-amber-700">Copy to public pending</div>
                        ) : null}
                      </Td>
                      <Td className="text-xs">
                        <div>Processing: <span className="font-medium">{a.processing_status}</span> · Scan: <span className="font-medium">{a.scan_status}</span></div>
                        {a.contains_students ? (
                          <div className="mt-0.5 text-amber-800">Students shown · Consent: {a.consent_state}</div>
                        ) : null}
                      </Td>
                      <Td className="tabular-nums text-xs text-adm-mute">{formatBytes(a.byte_size)}</Td>
                      <Td>
                        <button type="button" onClick={() => void openDetail(a.id)} className={btnGhost}>
                          Inspect
                        </button>
                      </Td>
                    </tr>
                  ))}
                </Table>

                <div className="mt-4 flex items-center justify-between text-xs text-adm-mute">
                  <span>Showing {offset + 1}–{offset + filtered.length}</span>
                  <div className="flex gap-2">
                    <button type="button" onClick={() => setOffset((o) => Math.max(0, o - PAGE_SIZE))} disabled={offset === 0} className={btnGhost}>
                      Previous
                    </button>
                    <button type="button" onClick={() => setOffset((o) => o + PAGE_SIZE)} disabled={items.length < PAGE_SIZE} className={btnGhost}>
                      Next
                    </button>
                  </div>
                </div>
              </>
            )}
          </Card>
        </div>
      ) : (
        /* LEGACY CUTOVER TAB */
        <div className="space-y-5">
          {!principal ? (
            <Notice tone="warn">Legacy public-file cutover is Principal-only. Contact your school Principal to inspect or run a cutover.</Notice>
          ) : cutoverLoading ? (
            <div className="h-32 animate-pulse rounded-lg bg-slate-100" />
          ) : !cutover ? (
            <Empty>Cutover status unavailable.</Empty>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-3">
                <Card>
                  <Stat
                    label="Ungoverned public files"
                    value={cutover.status.exposed_now}
                    tone={cutover.status.exposed_now > 0 ? "warn" : "ok"}
                    hint={`${cutover.inventory.media.length} gallery · ${cutover.inventory.announcements.length} attachments`}
                  />
                </Card>
                <Card>
                  <Stat
                    label="School logo status"
                    value={cutover.inventory.logo_needs_reupload ? "Needs re-upload" : "Governed"}
                    tone={cutover.inventory.logo_needs_reupload ? "warn" : "ok"}
                  />
                </Card>
                <Card>
                  <Stat label="Historical runs" value={cutover.status.runs.length} />
                </Card>
              </div>

              <Card
                title="Cutover runs"
                action={
                  <div className="flex gap-2">
                    <button type="button" onClick={() => void loadCutover()} className={btnGhost} disabled={cutoverBusy}>Refresh</button>
                    <button
                      type="button"
                      onClick={() => void planCutover()}
                      className={btnPrimary}
                      disabled={cutoverBusy || cutover.status.exposed_now === 0}
                    >
                      Plan cutover
                    </button>
                  </div>
                }
              >
                {cutover.status.runs.length === 0 ? (
                  <Empty>No cutover runs recorded yet.</Empty>
                ) : (
                  <Table head={["Run", "State", "Objects", "Timeline", "Actions"]}>
                    {cutover.status.runs.map((r) => (
                      <tr key={r.id}>
                        <Td><code className="text-xs">{r.id.slice(0, 8)}…</code></Td>
                        <Td>
                          <Badge tone={r.state === "verified" ? "ok" : r.state === "executing" || r.state === "planned" ? "warn" : "neutral"}>
                            {r.state}
                          </Badge>
                          {r.last_error ? <div className="mt-1 text-xs text-red-700">{r.last_error}</div> : null}
                        </Td>
                        <Td className="tabular-nums">{r.objects}</Td>
                        <Td className="text-xs text-adm-mute">
                          <div>Planned: {formatDateTime(r.planned_at)}</div>
                          {r.verified_at ? <div>Verified: {formatDateTime(r.verified_at)}</div> : null}
                        </Td>
                        <Td>
                          <div className="flex flex-wrap gap-1.5">
                            {r.state === "planned" ? (
                              <>
                                <button type="button" onClick={() => void runCutoverAction(r.id, "execute")} disabled={cutoverBusy} className={btnGold}>Execute</button>
                                <button type="button" onClick={() => void runCutoverAction(r.id, "cancel")} disabled={cutoverBusy} className={btnGhost}>Cancel</button>
                              </>
                            ) : null}
                            {r.state === "executing" || r.state === "verified" ? (
                              <button type="button" onClick={() => setRollbackRun(r)} disabled={cutoverBusy} className="rounded-lg border border-red-200 px-3 py-1.5 text-xs font-medium text-red-700 hover:bg-red-50">
                                Rollback bytes
                              </button>
                            ) : null}
                          </div>
                        </Td>
                      </tr>
                    ))}
                  </Table>
                )}
              </Card>
            </>
          )}
        </div>
      )}

      {/* ASSET DETAIL DRAWER */}
      {selected ? (
        <div className="fixed inset-0 z-50 flex items-center justify-end bg-slate-900/40" role="dialog" aria-modal="true" aria-label="Asset inspector">
          <div className="h-full w-full max-w-xl overflow-y-auto bg-white p-6 shadow-2xl space-y-5">
            <div className="flex items-start justify-between gap-3 border-b border-adm-line pb-4">
              <div>
                <h3 className="text-lg font-semibold text-adm-navy">{selected.safe_filename ?? selected.id}</h3>
                <p className="text-xs text-adm-mute">
                  Token: <code>asset:{selected.id}</code>
                </p>
              </div>
              <button type="button" onClick={() => setSelected(null)} className={btnGhost}>Close</button>
            </div>

            {detailLoading ? (
              <div className="h-32 animate-pulse rounded-lg bg-slate-100" />
            ) : (
              <>
                <div className="flex flex-wrap gap-2">
                  <Badge tone={VIS_TONE[selected.visibility]}>{selected.visibility.replace(/_/g, " ")}</Badge>
                  <Badge tone="neutral">{selected.processing_status}</Badge>
                  <Badge tone={selected.scan_status === "infected" ? "bad" : "neutral"}>scan: {selected.scan_status}</Badge>
                  {selected.contains_students ? <Badge tone="warn">students · consent: {selected.consent_state}</Badge> : null}
                </div>

                {selected.contains_students && selected.consent_state !== "verified" ? (
                  <Notice tone="warn">
                    Identifiable student media cannot be published until verified parental consent is available (Module 4 consent port).
                  </Notice>
                ) : null}

                <div className="flex flex-wrap gap-2">
                  <button type="button" onClick={() => void runAssetAction("read-link")} disabled={actionBusy} className={btnGhost}>
                    Get private preview link
                  </button>
                  {selected.contains_students ? (
                    <button type="button" onClick={() => void runAssetAction("refresh-consent", {}, "Consent status refreshed.")} disabled={actionBusy} className={btnGhost}>
                      Refresh consent
                    </button>
                  ) : null}
                </div>
                {previewUrl ? (
                  <a href={previewUrl} target="_blank" rel="noopener" className="block text-xs font-semibold text-adm-navy underline">
                    Open short-lived signed file ↗
                  </a>
                ) : null}

                {/* Metadata form */}
                <div className="space-y-2.5 rounded-xl border border-adm-line p-3.5">
                  <Field label="Alt text">
                    <input type="text" value={editAlt} onChange={(e) => setEditAlt(e.target.value)} maxLength={300} className={inputCls} />
                  </Field>
                  <Field label="Caption">
                    <input type="text" value={editCaption} onChange={(e) => setEditCaption(e.target.value)} maxLength={500} className={inputCls} />
                  </Field>
                  <button
                    type="button"
                    disabled={actionBusy}
                    onClick={() => void runAssetAction("update", { alt_text: editAlt.trim() || null, caption: editCaption.trim() || null }, "Metadata updated.")}
                    className={btnPrimary}
                  >
                    Save metadata
                  </button>
                </div>

                {/* Lifecycle actions */}
                <div className="space-y-3 rounded-xl border border-adm-line p-3.5">
                  <div className="text-xs font-semibold uppercase tracking-wide text-adm-mute">Lifecycle workflow</div>
                  <Field label="Review note / reason (required for reject or withdraw, min 3 chars)">
                    <input type="text" value={actionNote} onChange={(e) => setActionNote(e.target.value)} maxLength={500} className={inputCls} />
                  </Field>
                  <div className="flex flex-wrap gap-2">
                    {selected.visibility === "private" || selected.visibility === "rejected" ? (
                      <button type="button" disabled={actionBusy} onClick={() => void runAssetAction("submit", {}, "Submitted for Principal review.")} className={btnPrimary}>
                        Submit for publication
                      </button>
                    ) : null}
                    {principal && selected.visibility === "pending_publication" ? (
                      <>
                        <button type="button" disabled={actionBusy} onClick={() => void runAssetAction("approve", { note: actionNote.trim() || undefined }, "Approved; public copy queued.")} className={btnGold}>
                          Approve & publish
                        </button>
                        <button type="button" disabled={actionBusy || actionNote.trim().length < 3} onClick={() => void runAssetAction("reject", { note: actionNote.trim() }, "Asset rejected.")} className={btnGhost}>
                          Reject
                        </button>
                      </>
                    ) : null}
                    {principal && selected.visibility === "approved_public" ? (
                      <button type="button" disabled={actionBusy || actionNote.trim().length < 3} onClick={() => void runAssetAction("withdraw", { reason: actionNote.trim() }, "Asset withdrawn from public site.")} className={btnGhost}>
                        Withdraw
                      </button>
                    ) : null}
                    {principal && selected.visibility !== "archived" ? (
                      <button type="button" disabled={actionBusy} onClick={() => void runAssetAction("archive", { reason: actionNote.trim() || undefined }, "Asset archived.")} className={btnGhost}>
                        Archive
                      </button>
                    ) : null}
                  </div>
                  {principal ? (
                    <div className="flex flex-col gap-2 border-t border-adm-line pt-3 sm:flex-row sm:items-end">
                      <div className="flex-1">
                        <Field label="Replace with published asset UUID">
                          <input type="text" value={replacementId} onChange={(e) => setReplacementId(e.target.value)} placeholder="Published replacement UUID" className={inputCls} />
                        </Field>
                      </div>
                      <button type="button" disabled={actionBusy || !replacementId.trim()} onClick={() => void runAssetAction("replace", { replacement_id: replacementId.trim() }, "Replacement linked.")} className={btnGhost}>
                        Link replacement
                      </button>
                    </div>
                  ) : null}
                </div>

                {/* Usage & Delete */}
                <div className="space-y-2 rounded-xl border border-adm-line p-3.5 text-xs">
                  <div className="font-semibold uppercase tracking-wide text-adm-mute">Live page references ({usage.length})</div>
                  {usage.length === 0 ? (
                    <p className="text-adm-mute">Not referenced by any published page revision.</p>
                  ) : (
                    usage.map((u, idx) => (
                      <div key={idx} className="flex items-center justify-between rounded bg-adm-canvas px-2.5 py-1.5">
                        <span>/{u.page_slug} ({u.kind})</span>
                        {u.broken ? <Badge tone="bad">Broken</Badge> : <Badge tone="ok">{u.usage}</Badge>}
                      </div>
                    ))
                  )}
                </div>

                {deletePreview ? (
                  <div className="rounded-xl border border-red-200 bg-red-50/40 p-3.5 text-xs space-y-2">
                    <div className="font-semibold text-red-900">Delete safety check</div>
                    {deletePreview.can_delete ? (
                      <p className="text-adm-mute">No active references or retention blocks. Safe to delete.</p>
                    ) : (
                      <ul className="list-disc pl-4 text-red-800">
                        {deletePreview.blocked_by.map((r, idx) => <li key={idx}>{r}</li>)}
                      </ul>
                    )}
                    {principal ? (
                      <button
                        type="button"
                        disabled={actionBusy || !deletePreview.can_delete}
                        onClick={() => void runAssetAction("delete")}
                        className="rounded-lg bg-red-700 px-3 py-1.5 text-xs font-medium text-white hover:bg-red-800 disabled:opacity-50"
                      >
                        Delete asset permanently
                      </button>
                    ) : null}
                  </div>
                ) : null}
              </>
            )}
          </div>
        </div>
      ) : null}

      {/* ROLLBACK MODAL */}
      {rollbackRun ? (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 p-4" role="dialog" aria-modal="true" aria-label="Rollback legacy cutover">
          <div className="w-full max-w-md rounded-2xl border border-adm-line bg-white p-5 shadow-xl space-y-4">
            <h3 className="text-lg font-semibold text-adm-navy">Roll back legacy cutover bytes?</h3>
            <p className="text-xs text-adm-mute">
              This restores stored bytes to their previous public keys only. Gallery rows stay secured and unregistered attachments remain unserved.
            </p>
            <Field label="Reason (required, min 3 chars)">
              <input type="text" value={rollbackReason} onChange={(e) => setRollbackReason(e.target.value)} className={inputCls} required />
            </Field>
            <label className="flex items-start gap-2 text-xs text-adm-ink">
              <input type="checkbox" checked={rollbackAck} onChange={(e) => setRollbackAck(e.target.checked)} className="mt-0.5" />
              I acknowledge that old public file URLs will become reachable again after rollback.
            </label>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setRollbackRun(null)} className={btnGhost}>Cancel</button>
              <button
                type="button"
                disabled={cutoverBusy || rollbackReason.trim().length < 3 || !rollbackAck}
                onClick={() => void runCutoverAction(rollbackRun.id, "rollback", { reason: rollbackReason.trim(), acknowledge_exposure: true })}
                className="rounded-lg bg-red-700 px-4 py-2 text-sm font-medium text-white hover:bg-red-800 disabled:opacity-50"
              >
                Confirm rollback
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
