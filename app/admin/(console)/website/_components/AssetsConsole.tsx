"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  Archive,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  Eye,
  FileCheck2,
  Images,
  Link2,
  Play,
  RefreshCw,
  RotateCcw,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UploadCloud,
  XCircle,
} from "lucide-react";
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
import {
  SegmentedTabs,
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

const VISIBILITY_TABS: Array<{ id: "all" | AssetVisibility; label: string }> = [
  { id: "all", label: "All" },
  { id: "private", label: "Private" },
  { id: "pending_publication", label: "Pending review" },
  { id: "approved_public", label: "Published" },
  { id: "rejected", label: "Rejected" },
  { id: "archived", label: "Archived" },
];

const VIS_TONE: Record<AssetVisibility, PillTone> = {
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
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadAssets();
    });
    return () => {
      active = false;
    };
  }, [loadAssets]);

  useEffect(() => {
    if (section !== "cutover") return;
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadCutover();
    });
    return () => {
      active = false;
    };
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
      const step1 = await siteFetch<{ asset_id: string; upload_url: string; headers?: Record<string, string> }>(
        "/api/v1/site/assets",
        {
          method: "POST",
          body: JSON.stringify({
            category: uploadCategory,
            filename: uploadFile.name,
            mime: uploadFile.type,
            size: uploadFile.size,
            contains_students: uploadStudents,
            alt_text: uploadAlt.trim() || undefined,
          }),
        },
      );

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
    <div className="space-y-6">
      <SegmentedTabs<"registry" | "cutover">
        ariaLabel="Asset management sections"
        value={section}
        onChange={(next) => {
          setSection(next);
          setError(null);
          setFlash(null);
        }}
        items={[
          { id: "registry", label: "Verified asset registry", icon: <Images className="h-4 w-4" />, count: items.length },
          { id: "cutover", label: "Legacy public-file cutover", icon: <ShieldAlert className="h-4 w-4" /> },
        ]}
      />

      {flash ? (
        <StudioAlert tone="success" onDismiss={() => setFlash(null)}>
          {flash}
        </StudioAlert>
      ) : null}
      {error ? (
        <StudioAlert tone="error" onDismiss={() => setError(null)}>
          {error}
        </StudioAlert>
      ) : null}

      {section === "registry" ? (
        <div className="space-y-6">
          {/* Private-First Upload */}
          <StudioCard
            title="Upload private asset"
            subtitle="Every file uploads to private storage first for byte-signature and dimension verification, becoming public only after Principal approval."
            icon={<UploadCloud className="h-4 w-4" />}
          >
            <form onSubmit={onUpload} className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-4 lg:items-end">
              <StudioField label="Category">
                <select
                  value={uploadCategory}
                  onChange={(e) => setUploadCategory(e.target.value as AssetCategory)}
                  className={m1Input}
                >
                  {ASSET_CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c.replace(/_/g, " ")}
                    </option>
                  ))}
                </select>
              </StudioField>
              <StudioField label="Alt text (required before publishing images)">
                <input
                  type="text"
                  value={uploadAlt}
                  onChange={(e) => setUploadAlt(e.target.value)}
                  maxLength={300}
                  placeholder="Describe the image for accessibility"
                  className={m1Input}
                />
              </StudioField>
              <StudioField label="File (JPEG, PNG, WebP, AVIF, PDF, MP4)">
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/avif,application/pdf,video/mp4"
                  onChange={(e) => setUploadFile(e.target.files?.[0] ?? null)}
                  className={`${m1Input} file:mr-3 file:rounded-lg file:border-0 file:bg-slate-100 file:px-2.5 file:py-1 file:text-xs file:font-semibold file:text-adm-navy hover:file:bg-slate-200`}
                  required
                />
              </StudioField>
              <div className="flex flex-col gap-2.5">
                <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700">
                  <input
                    type="checkbox"
                    checked={uploadStudents}
                    onChange={(e) => setUploadStudents(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 accent-adm-navy"
                  />
                  Contains identifiable students
                </label>
                <button type="submit" disabled={uploading} className={m1BtnPrimary}>
                  <UploadCloud className="h-4 w-4" />
                  {uploading ? "Uploading & verifying…" : "Upload privately"}
                </button>
              </div>
            </form>
          </StudioCard>

          {/* Registry Table */}
          <StudioCard
            title="Asset registry"
            subtitle="Inspect byte-verified media, check live page references, and manage publication approvals."
            icon={<FileCheck2 className="h-4 w-4" />}
            action={
              <button type="button" onClick={() => void loadAssets()} className={m1BtnGhost} disabled={loading}>
                <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
                Refresh
              </button>
            }
          >
            <div className="mb-4 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-wrap gap-1.5">
                {VISIBILITY_TABS.map((t) => {
                  const active = visibility === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        setVisibility(t.id);
                        setOffset(0);
                      }}
                      className={`rounded-lg px-3 py-1.5 text-xs font-medium transition-all ${
                        active
                          ? "bg-adm-navy text-white shadow-sm"
                          : "border border-slate-200/90 bg-white text-slate-600 hover:border-slate-300 hover:bg-slate-50 hover:text-adm-navy"
                      }`}
                    >
                      {t.label}
                    </button>
                  );
                })}
              </div>
              <div className="relative lg:max-w-xs lg:flex-1">
                <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Filter by filename, category, alt…"
                  className={`${m1Input} pl-10`}
                />
              </div>
            </div>

            {loading ? (
              <StudioSkeleton rows={4} />
            ) : filtered.length === 0 ? (
              <StudioEmpty
                icon={<Images className="h-5 w-5" />}
                title="No assets found for this filter"
                description="Upload a private file above or switch to another visibility tab."
              />
            ) : (
              <>
                <StudioTable head={["Asset", "Category", "Visibility", "Checks & Consent", "Size", "Actions"]}>
                  {filtered.map((a) => (
                    <tr key={a.id} className="transition-colors hover:bg-slate-50/75">
                      <StudioTd>
                        <div className="font-semibold text-adm-navy">{a.safe_filename ?? a.id.slice(0, 8)}</div>
                        <div className="mt-0.5 text-xs text-slate-500">
                          {a.mime_type} {a.width && a.height ? `· ${a.width}×${a.height}` : ""}
                        </div>
                      </StudioTd>
                      <StudioTd className="text-xs capitalize text-slate-600">{a.category.replace(/_/g, " ")}</StudioTd>
                      <StudioTd>
                        <StatusPill tone={VIS_TONE[a.visibility]}>{a.visibility.replace(/_/g, " ")}</StatusPill>
                        {a.visibility === "approved_public" && !a.public_ready ? (
                          <div className="mt-1 text-[11px] font-medium text-amber-700">Copy to public pending</div>
                        ) : null}
                      </StudioTd>
                      <StudioTd className="text-xs text-slate-600">
                        <div>
                          Processing: <span className="font-semibold text-slate-800">{a.processing_status}</span> · Scan:{" "}
                          <span className="font-semibold text-slate-800">{a.scan_status}</span>
                        </div>
                        {a.contains_students ? (
                          <div className="mt-0.5 font-medium text-amber-800">
                            Students shown · Consent: {a.consent_state}
                          </div>
                        ) : null}
                      </StudioTd>
                      <StudioTd className="text-xs tabular-nums text-slate-500">{formatBytes(a.byte_size)}</StudioTd>
                      <StudioTd>
                        <button type="button" onClick={() => void openDetail(a.id)} className={m1BtnGhost}>
                          <Eye className="h-3.5 w-3.5" />
                          Inspect
                        </button>
                      </StudioTd>
                    </tr>
                  ))}
                </StudioTable>

                <div className="mt-4 flex items-center justify-between text-xs text-slate-500">
                  <span className="tabular-nums">
                    Showing {offset + 1}–{offset + filtered.length}
                  </span>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setOffset((o) => Math.max(0, o - PAGE_SIZE))}
                      disabled={offset === 0}
                      className={m1BtnGhost}
                    >
                      <ChevronLeft className="h-4 w-4" />
                      Previous
                    </button>
                    <button
                      type="button"
                      onClick={() => setOffset((o) => o + PAGE_SIZE)}
                      disabled={items.length < PAGE_SIZE}
                      className={m1BtnGhost}
                    >
                      Next
                      <ChevronRight className="h-4 w-4" />
                    </button>
                  </div>
                </div>
              </>
            )}
          </StudioCard>
        </div>
      ) : (
        /* LEGACY CUTOVER TAB */
        <div className="space-y-6">
          {!principal ? (
            <StudioAlert tone="warn">
              Legacy public-file cutover is Principal-only. Contact your school Principal to inspect or run a cutover.
            </StudioAlert>
          ) : cutoverLoading ? (
            <StudioSkeleton rows={3} />
          ) : !cutover ? (
            <StudioEmpty icon={<ShieldAlert className="h-5 w-5" />} title="Cutover status unavailable" />
          ) : (
            <>
              <div className="grid gap-3.5 sm:grid-cols-3">
                <StudioStat
                  label="Ungoverned public files"
                  value={cutover.status.exposed_now}
                  tone={cutover.status.exposed_now > 0 ? "warn" : "ok"}
                  hint={`${cutover.inventory.media.length} gallery · ${cutover.inventory.announcements.length} attachments`}
                  icon={<ShieldAlert className="h-4 w-4" />}
                />
                <StudioStat
                  label="School logo status"
                  value={cutover.inventory.logo_needs_reupload ? "Needs re-upload" : "Governed"}
                  tone={cutover.inventory.logo_needs_reupload ? "warn" : "ok"}
                  icon={<ShieldCheck className="h-4 w-4" />}
                />
                <StudioStat
                  label="Historical runs"
                  value={cutover.status.runs.length}
                  icon={<FileCheck2 className="h-4 w-4" />}
                />
              </div>

              <StudioCard
                title="Cutover runs"
                subtitle="Plan, execute, or roll back migration of legacy public storage files into the governed registry."
                icon={<ShieldCheck className="h-4 w-4" />}
                action={
                  <>
                    <button type="button" onClick={() => void loadCutover()} className={m1BtnGhost} disabled={cutoverBusy}>
                      <RefreshCw className={`h-4 w-4 ${cutoverLoading ? "animate-spin" : ""}`} />
                      Refresh
                    </button>
                    <button
                      type="button"
                      onClick={() => void planCutover()}
                      className={m1BtnPrimary}
                      disabled={cutoverBusy || cutover.status.exposed_now === 0}
                    >
                      Plan cutover
                    </button>
                  </>
                }
              >
                {cutover.status.runs.length === 0 ? (
                  <StudioEmpty
                    icon={<ShieldCheck className="h-5 w-5" />}
                    title="No cutover runs recorded yet"
                    description="When ungoverned public files exist, plan a cutover run to migrate them safely."
                  />
                ) : (
                  <StudioTable head={["Run", "State", "Objects", "Timeline", "Actions"]}>
                    {cutover.status.runs.map((r) => (
                      <tr key={r.id} className="transition-colors hover:bg-slate-50/75">
                        <StudioTd>
                          <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-xs text-slate-700">
                            {r.id.slice(0, 8)}…
                          </code>
                        </StudioTd>
                        <StudioTd>
                          <StatusPill
                            tone={
                              r.state === "verified"
                                ? "ok"
                                : r.state === "executing" || r.state === "planned"
                                  ? "warn"
                                  : "neutral"
                            }
                          >
                            {r.state}
                          </StatusPill>
                          {r.last_error ? <div className="mt-1 text-xs text-rose-700">{r.last_error}</div> : null}
                        </StudioTd>
                        <StudioTd className="font-semibold tabular-nums text-adm-navy">{r.objects}</StudioTd>
                        <StudioTd className="text-xs text-slate-500">
                          <div>Planned: {formatDateTime(r.planned_at)}</div>
                          {r.verified_at ? <div>Verified: {formatDateTime(r.verified_at)}</div> : null}
                        </StudioTd>
                        <StudioTd>
                          <div className="flex flex-wrap gap-1.5">
                            {r.state === "planned" ? (
                              <>
                                <button
                                  type="button"
                                  onClick={() => void runCutoverAction(r.id, "execute")}
                                  disabled={cutoverBusy}
                                  className={m1BtnGold}
                                >
                                  <Play className="h-3.5 w-3.5" />
                                  Execute
                                </button>
                                <button
                                  type="button"
                                  onClick={() => void runCutoverAction(r.id, "cancel")}
                                  disabled={cutoverBusy}
                                  className={m1BtnGhost}
                                >
                                  Cancel
                                </button>
                              </>
                            ) : null}
                            {r.state === "executing" || r.state === "verified" ? (
                              <button
                                type="button"
                                onClick={() => setRollbackRun(r)}
                                disabled={cutoverBusy}
                                className={m1BtnDanger}
                              >
                                <RotateCcw className="h-3.5 w-3.5" />
                                Rollback bytes
                              </button>
                            ) : null}
                          </div>
                        </StudioTd>
                      </tr>
                    ))}
                  </StudioTable>
                )}
              </StudioCard>
            </>
          )}
        </div>
      )}

      {/* ASSET DETAIL DRAWER */}
      {selected ? (
        <StudioDrawer
          title={selected.safe_filename ?? selected.id}
          subtitle={
            <span>
              Token:{" "}
              <code className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[11px] text-slate-700">
                asset:{selected.id}
              </code>
            </span>
          }
          onClose={() => setSelected(null)}
        >
          {detailLoading ? (
            <StudioSkeleton rows={4} />
          ) : (
            <>
              <div className="flex flex-wrap gap-2">
                <StatusPill tone={VIS_TONE[selected.visibility]}>{selected.visibility.replace(/_/g, " ")}</StatusPill>
                <StatusPill tone="neutral" dot={false}>
                  {selected.processing_status}
                </StatusPill>
                <StatusPill tone={selected.scan_status === "infected" ? "bad" : "neutral"}>
                  scan: {selected.scan_status}
                </StatusPill>
                {selected.contains_students ? (
                  <StatusPill tone="warn">students · consent: {selected.consent_state}</StatusPill>
                ) : null}
              </div>

              {selected.contains_students && selected.consent_state !== "verified" ? (
                <StudioAlert tone="warn">
                  Identifiable student media cannot be published until verified parental consent is available (Module 4 consent port).
                </StudioAlert>
              ) : null}

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => void runAssetAction("read-link")}
                  disabled={actionBusy}
                  className={m1BtnGhost}
                >
                  <Eye className="h-4 w-4" />
                  Get private preview link
                </button>
                {selected.contains_students ? (
                  <button
                    type="button"
                    onClick={() => void runAssetAction("refresh-consent", {}, "Consent status refreshed.")}
                    disabled={actionBusy}
                    className={m1BtnGhost}
                  >
                    <RefreshCw className="h-4 w-4" />
                    Refresh consent
                  </button>
                ) : null}
              </div>

              {previewUrl ? (
                <a
                  href={previewUrl}
                  target="_blank"
                  rel="noopener"
                  className="inline-flex items-center gap-1.5 rounded-xl border border-adm-navy/15 bg-adm-navy/5 px-3.5 py-2 text-xs font-semibold text-adm-navy transition-colors hover:bg-adm-navy/10"
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Open short-lived signed file
                </a>
              ) : null}

              {/* Metadata form */}
              <div className="space-y-3 rounded-2xl border border-slate-200/80 bg-slate-50/50 p-4">
                <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
                  Accessibility & metadata
                </div>
                <StudioField label="Alt text">
                  <input
                    type="text"
                    value={editAlt}
                    onChange={(e) => setEditAlt(e.target.value)}
                    maxLength={300}
                    className={m1Input}
                  />
                </StudioField>
                <StudioField label="Caption">
                  <input
                    type="text"
                    value={editCaption}
                    onChange={(e) => setEditCaption(e.target.value)}
                    maxLength={500}
                    className={m1Input}
                  />
                </StudioField>
                <button
                  type="button"
                  disabled={actionBusy}
                  onClick={() =>
                    void runAssetAction(
                      "update",
                      { alt_text: editAlt.trim() || null, caption: editCaption.trim() || null },
                      "Metadata updated.",
                    )
                  }
                  className={m1BtnPrimary}
                >
                  Save metadata
                </button>
              </div>

              {/* Lifecycle actions */}
              <div className="space-y-3.5 rounded-2xl border border-slate-200/80 bg-slate-50/50 p-4">
                <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
                  Lifecycle workflow
                </div>
                <StudioField label="Review note / reason (required for reject or withdraw, min 3 chars)">
                  <input
                    type="text"
                    value={actionNote}
                    onChange={(e) => setActionNote(e.target.value)}
                    maxLength={500}
                    className={m1Input}
                  />
                </StudioField>
                <div className="flex flex-wrap gap-2">
                  {selected.visibility === "private" || selected.visibility === "rejected" ? (
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() => void runAssetAction("submit", {}, "Submitted for Principal review.")}
                      className={m1BtnPrimary}
                    >
                      <Send className="h-4 w-4" />
                      Submit for publication
                    </button>
                  ) : null}
                  {principal && selected.visibility === "pending_publication" ? (
                    <>
                      <button
                        type="button"
                        disabled={actionBusy}
                        onClick={() =>
                          void runAssetAction(
                            "approve",
                            { note: actionNote.trim() || undefined },
                            "Approved; public copy queued.",
                          )
                        }
                        className={m1BtnGold}
                      >
                        <CheckCircle2 className="h-4 w-4" />
                        Approve & publish
                      </button>
                      <button
                        type="button"
                        disabled={actionBusy || actionNote.trim().length < 3}
                        onClick={() => void runAssetAction("reject", { note: actionNote.trim() }, "Asset rejected.")}
                        className={m1BtnDanger}
                      >
                        <XCircle className="h-4 w-4" />
                        Reject
                      </button>
                    </>
                  ) : null}
                  {principal && selected.visibility === "approved_public" ? (
                    <button
                      type="button"
                      disabled={actionBusy || actionNote.trim().length < 3}
                      onClick={() =>
                        void runAssetAction("withdraw", { reason: actionNote.trim() }, "Asset withdrawn from public site.")
                      }
                      className={m1BtnDanger}
                    >
                      Withdraw
                    </button>
                  ) : null}
                  {principal && selected.visibility !== "archived" ? (
                    <button
                      type="button"
                      disabled={actionBusy}
                      onClick={() =>
                        void runAssetAction("archive", { reason: actionNote.trim() || undefined }, "Asset archived.")
                      }
                      className={m1BtnGhost}
                    >
                      <Archive className="h-4 w-4" />
                      Archive
                    </button>
                  ) : null}
                </div>
                {principal ? (
                  <div className="flex flex-col gap-2.5 border-t border-slate-200/70 pt-3.5 sm:flex-row sm:items-end">
                    <div className="flex-1">
                      <StudioField label="Replace with published asset UUID">
                        <input
                          type="text"
                          value={replacementId}
                          onChange={(e) => setReplacementId(e.target.value)}
                          placeholder="Published replacement UUID"
                          className={`${m1Input} font-mono`}
                        />
                      </StudioField>
                    </div>
                    <button
                      type="button"
                      disabled={actionBusy || !replacementId.trim()}
                      onClick={() =>
                        void runAssetAction("replace", { replacement_id: replacementId.trim() }, "Replacement linked.")
                      }
                      className={m1BtnGhost}
                    >
                      <Link2 className="h-4 w-4" />
                      Link replacement
                    </button>
                  </div>
                ) : null}
              </div>

              {/* Usage & Delete */}
              <div className="space-y-2.5 rounded-2xl border border-slate-200/80 bg-slate-50/50 p-4 text-xs">
                <div className="text-[11px] font-semibold uppercase tracking-[0.08em] text-slate-500">
                  Live page references ({usage.length})
                </div>
                {usage.length === 0 ? (
                  <p className="text-slate-500">Not referenced by any published page revision.</p>
                ) : (
                  usage.map((u, idx) => (
                    <div
                      key={idx}
                      className="flex items-center justify-between rounded-xl border border-slate-200/70 bg-white px-3 py-2"
                    >
                      <span className="font-medium text-adm-navy">
                        /{u.page_slug} <span className="font-normal text-slate-500">({u.kind})</span>
                      </span>
                      {u.broken ? <StatusPill tone="bad">Broken</StatusPill> : <StatusPill tone="ok">{u.usage}</StatusPill>}
                    </div>
                  ))
                )}
              </div>

              {deletePreview ? (
                <div className="space-y-2.5 rounded-2xl border border-rose-200/80 bg-rose-50/50 p-4 text-xs">
                  <div className="font-semibold text-rose-900">Delete safety check</div>
                  {deletePreview.can_delete ? (
                    <p className="text-slate-600">No active references or retention blocks. Safe to delete.</p>
                  ) : (
                    <ul className="list-disc space-y-1 pl-4 text-rose-800">
                      {deletePreview.blocked_by.map((r, idx) => (
                        <li key={idx}>{r}</li>
                      ))}
                    </ul>
                  )}
                  {principal ? (
                    <button
                      type="button"
                      disabled={actionBusy || !deletePreview.can_delete}
                      onClick={() => void runAssetAction("delete")}
                      className={m1BtnDangerSolid}
                    >
                      <Trash2 className="h-4 w-4" />
                      Delete asset permanently
                    </button>
                  ) : null}
                </div>
              ) : null}
            </>
          )}
        </StudioDrawer>
      ) : null}

      {/* ROLLBACK MODAL */}
      {rollbackRun ? (
        <StudioModal
          title="Roll back legacy cutover bytes?"
          subtitle="Restores stored bytes to their previous public keys only. Gallery rows stay secured and unregistered attachments remain unserved."
          onClose={() => setRollbackRun(null)}
        >
          <div className="space-y-4">
            <StudioField label="Reason (required, min 3 chars)">
              <input
                type="text"
                value={rollbackReason}
                onChange={(e) => setRollbackReason(e.target.value)}
                className={m1Input}
                required
              />
            </StudioField>
            <label className="flex items-start gap-2.5 rounded-xl border border-amber-200/80 bg-amber-50/60 p-3 text-xs leading-relaxed text-amber-950">
              <input
                type="checkbox"
                checked={rollbackAck}
                onChange={(e) => setRollbackAck(e.target.checked)}
                className="mt-0.5 h-4 w-4 rounded border-amber-400 accent-adm-navy"
              />
              I acknowledge that old public file URLs will become reachable again after rollback.
            </label>
            <div className="flex justify-end gap-2.5 pt-1">
              <button type="button" onClick={() => setRollbackRun(null)} className={m1BtnGhost}>
                Cancel
              </button>
              <button
                type="button"
                disabled={cutoverBusy || rollbackReason.trim().length < 3 || !rollbackAck}
                onClick={() =>
                  void runCutoverAction(rollbackRun.id, "rollback", {
                    reason: rollbackReason.trim(),
                    acknowledge_exposure: true,
                  })
                }
                className={m1BtnDangerSolid}
              >
                <RotateCcw className="h-4 w-4" />
                Confirm rollback
              </button>
            </div>
          </div>
        </StudioModal>
      ) : null}
    </div>
  );
}
