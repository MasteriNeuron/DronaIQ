"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { ResultsDirectory } from "../_lib/directory";
import {
  buildResultsCsv,
  downloadCsv,
  formatResultStatusLabel,
  resultsApi,
  type ReportCardVersion,
} from "../_lib/api";
import {
  EmptyState,
  InlineBanner,
  ModalDialog,
  ResultCard,
  StatusBadge,
} from "../_components/ResultsUI";
import { PrintableReportCard } from "../_components/PrintableReportCard";

export function ReportCardsConsole({ directory }: { directory: ResultsDirectory }) {
  const [termFilter, setTermFilter] = useState("");
  const [sectionFilter, setSectionFilter] = useState("");
  const [studentFilter, setStudentFilter] = useState("");
  const [cards, setCards] = useState<ReportCardVersion[]>([]);
  const [selectedCardId, setSelectedCardId] = useState("");
  const [busyAction, setBusyAction] = useState<string | null>(null);
  const [banner, setBanner] = useState<{
    tone: "error" | "success" | "info" | "warning";
    message: string;
  } | null>(null);

  // Revoke Modal
  const [revokeTarget, setRevokeTarget] = useState<ReportCardVersion | null>(null);
  const [revokeReason, setRevokeReason] = useState("");

  const studentMap = useMemo(
    () => new Map(directory.students.map((s) => [s.id, s])),
    [directory.students],
  );
  const subjectMap = useMemo(
    () => new Map(directory.subjects.map((s) => [s.id, s.name])),
    [directory.subjects],
  );

  const loadCards = useCallback(async () => {
    try {
      const res = await resultsApi.listUnifiedReportCards({
        exam_term_id: termFilter || undefined,
        section_id: sectionFilter || undefined,
        student_id: studentFilter || undefined,
      });
      const items = res.items ?? [];
      setCards(items);
      setSelectedCardId((prev) =>
        prev && items.some((c) => c.id === prev) ? prev : (items[0]?.id ?? ""),
      );
    } catch (err: unknown) {
      setBanner({
        tone: "error",
        message: err instanceof Error ? err.message : "Failed to load report cards.",
      });
    }
  }, [termFilter, sectionFilter, studentFilter]);

  useEffect(() => {
    let active = true;
    resultsApi
      .listUnifiedReportCards({
        exam_term_id: termFilter || undefined,
        section_id: sectionFilter || undefined,
        student_id: studentFilter || undefined,
      })
      .then((res) => {
        if (!active) return;
        const items = res.items ?? [];
        setCards(items);
        setSelectedCardId((prev) =>
          prev && items.some((c) => c.id === prev) ? prev : (items[0]?.id ?? ""),
        );
      })
      .catch((err: unknown) => {
        if (!active) return;
        setBanner({
          tone: "error",
          message: err instanceof Error ? err.message : "Failed to load report cards.",
        });
      });
    return () => {
      active = false;
    };
  }, [termFilter, sectionFilter, studentFilter]);

  const selectedCard = useMemo(
    () => cards.find((c) => c.id === selectedCardId) ?? null,
    [cards, selectedCardId],
  );

  const handleM25Handoff = async (card: ReportCardVersion) => {
    setBusyAction("m25");
    setBanner(null);
    try {
      const res = await resultsApi.requestDocumentHandoff(card.id);
      setBanner({
        tone: res.handoff.enabled ? "success" : "info",
        message: `M25 Vault (${res.handoff.contract}): ${res.handoff.reason}`,
      });
      await loadCards();
    } catch (err: unknown) {
      setBanner({
        tone: "error",
        message: err instanceof Error ? err.message : "M25 document handoff request failed.",
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleRevoke = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!revokeTarget) return;
    if (revokeReason.trim().length < 5) {
      setBanner({ tone: "warning", message: "Enter a revocation reason (minimum 5 characters)." });
      return;
    }
    setBusyAction("revoke");
    setBanner(null);
    try {
      await resultsApi.revokeReportCard(revokeTarget.id, revokeReason.trim());
      setRevokeTarget(null);
      setRevokeReason("");
      setBanner({
        tone: "success",
        message: "Report card version revoked and marked withdrawn in the registry.",
      });
      await loadCards();
    } catch (err: unknown) {
      setBanner({
        tone: "error",
        message: err instanceof Error ? err.message : "Failed to revoke report card version.",
      });
    } finally {
      setBusyAction(null);
    }
  };

  const handleExportRegistryCsv = () => {
    if (cards.length === 0) return;
    const csv = buildResultsCsv(
      [
        "Student",
        "Admission No.",
        "Term",
        "Version",
        "Authority",
        "Overall %",
        "Grade",
        "Status",
        "Verification Code",
      ],
      cards.map((c) => {
        const stu = studentMap.get(c.student_id);
        return [
          stu?.full_name ?? c.student_id,
          stu?.admission_number ?? "",
          c.academic_snapshot_json?.term_name ?? c.exam_term_id,
          `v${c.version_number ?? 1}`,
          c.authority_source ?? "m10_canonical",
          c.result_snapshot_json?.overall_pct ?? "",
          c.result_snapshot_json?.overall_grade ?? "",
          c.status,
          c.verification_code ?? "",
        ];
      }),
    );
    downloadCsv("report-cards-registry.csv", csv);
  };

  return (
    <div className="space-y-6">
      {banner ? (
        <div className="res-no-print">
          <InlineBanner
            tone={banner.tone}
            message={banner.message}
            onDismiss={() => setBanner(null)}
          />
        </div>
      ) : null}

      {/* Filter & Export Controls */}
      <ResultCard className="res-no-print p-5">
        <div className="flex flex-wrap items-end justify-between gap-4">
          <div className="grid flex-1 grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label htmlFor="rc-term" className="mb-1 block text-xs font-semibold text-slate-600">
                Examination Term
              </label>
              <select
                id="rc-term"
                className="res-select"
                value={termFilter}
                onChange={(e) => setTermFilter(e.target.value)}
              >
                <option value="">All Terms</option>
                {directory.terms.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name} ({t.term_code})
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="rc-section" className="mb-1 block text-xs font-semibold text-slate-600">
                Class & Section
              </label>
              <select
                id="rc-section"
                className="res-select"
                value={sectionFilter}
                onChange={(e) => setSectionFilter(e.target.value)}
              >
                <option value="">All Sections</option>
                {directory.sections.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.display_label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="rc-student" className="mb-1 block text-xs font-semibold text-slate-600">
                Student
              </label>
              <select
                id="rc-student"
                className="res-select"
                value={studentFilter}
                onChange={(e) => setStudentFilter(e.target.value)}
              >
                <option value="">All Students</option>
                {directory.students.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.full_name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={handleExportRegistryCsv}
              disabled={cards.length === 0}
              className="res-btn-ghost"
            >
              Export Registry CSV
            </button>
            <button
              type="button"
              onClick={() => window.print()}
              disabled={!selectedCard}
              className="res-btn-gold"
            >
              Print / Save PDF
            </button>
          </div>
        </div>
      </ResultCard>

      {/* Split Registry + Printable Report Card Studio */}
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-12">
        <ResultCard className="res-no-print p-5 xl:col-span-5">
          <div className="mb-3 flex items-center justify-between">
            <h2 className="text-base font-bold text-[#0f1e3c]">
              Unified Report Card Registry ({cards.length})
            </h2>
            <StatusBadge tone="navy">M10 + Legacy Bridge</StatusBadge>
          </div>

          {cards.length === 0 ? (
            <EmptyState
              title="No published report cards found"
              description="Publish an approved result batch to generate immutable versioned report cards."
            />
          ) : (
            <div className="max-h-[640px] space-y-2 overflow-y-auto pr-1">
              {cards.map((c) => {
                const stu = studentMap.get(c.student_id);
                const isSelected = c.id === selectedCardId;
                const st = formatResultStatusLabel(c.result_snapshot_json?.result_status ?? c.status);
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setSelectedCardId(c.id)}
                    className={`w-full rounded-xl border p-3 text-left transition ${
                      isSelected
                        ? "border-[#c8a24a] bg-[#c8a24a]/10 shadow-sm"
                        : "border-slate-200/80 bg-white/80 hover:bg-slate-50"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <div className="text-sm font-bold text-[#0f1e3c]">
                          {stu?.full_name ?? `Student ${c.student_id.slice(0, 8)}`}
                        </div>
                        <div className="text-[11px] text-slate-600">
                          {c.academic_snapshot_json?.term_name ?? "Exam Term"} · v
                          {c.version_number ?? 1}
                          {c.authority_source === "legacy_026" ? " (Legacy)" : ""}
                        </div>
                      </div>
                      <StatusBadge tone={c.status === "revoked" ? "rose" : st.tone}>
                        {c.status === "revoked" ? "Revoked" : st.label}
                      </StatusBadge>
                    </div>
                    <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500">
                      <span>
                        Score:{" "}
                        <strong className="text-[#0f1e3c]">
                          {c.result_snapshot_json?.overall_pct != null
                            ? `${c.result_snapshot_json.overall_pct}%`
                            : "—"}
                        </strong>{" "}
                        ({c.result_snapshot_json?.overall_grade ?? "—"})
                      </span>
                      <span className="font-mono">{c.verification_code ?? "—"}</span>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </ResultCard>

        <div className="space-y-4 xl:col-span-7">
          {selectedCard ? (
            <>
              <div className="res-no-print flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white/85 px-4 py-3">
                <div className="text-xs text-slate-600">
                  Selected Version:{" "}
                  <strong className="font-mono text-[#0f1e3c]">
                    {selectedCard.verification_code ?? selectedCard.id.slice(0, 12)}
                  </strong>
                </div>
                <div className="flex flex-wrap gap-2">
                  {selectedCard.authority_source !== "legacy_026" && directory.canProcess ? (
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => handleM25Handoff(selectedCard)}
                      className="res-btn-ghost !py-1.5 text-xs"
                    >
                      {busyAction === "m25" ? "Checking M25..." : "Send to M25 Vault"}
                    </button>
                  ) : null}
                  {selectedCard.authority_source !== "legacy_026" &&
                  selectedCard.status !== "revoked" &&
                  directory.canApprovePublish ? (
                    <button
                      type="button"
                      disabled={busyAction !== null}
                      onClick={() => setRevokeTarget(selectedCard)}
                      className="res-btn-ghost !py-1.5 text-xs text-rose-700"
                    >
                      Revoke / Withdraw
                    </button>
                  ) : null}
                </div>
              </div>

              <PrintableReportCard
                card={selectedCard}
                studentName={
                  studentMap.get(selectedCard.student_id)?.full_name ??
                  `Student ${selectedCard.student_id.slice(0, 8)}`
                }
                admissionNumber={studentMap.get(selectedCard.student_id)?.admission_number}
                rollNumber={studentMap.get(selectedCard.student_id)?.roll_number}
                fallbackSchoolName={directory.tenantName}
                subjectNameMap={subjectMap}
              />
            </>
          ) : (
            <EmptyState
              title="Select a report card to preview"
              description="Choose any student report card from the registry to inspect its official A4 printable sheet, M25 vault status, or revocation controls."
            />
          )}
        </div>
      </div>

      {/* Revoke Report Card Modal */}
      <ModalDialog
        open={revokeTarget !== null}
        title="Revoke / Withdraw Published Report Card"
        subtitle="Marks this report card version as revoked while preserving full audit history."
        onClose={() => {
          setRevokeTarget(null);
          setRevokeReason("");
        }}
      >
        <form onSubmit={handleRevoke} className="space-y-4">
          <div>
            <label htmlFor="rev-reason" className="mb-1 block text-xs font-semibold text-slate-600">
              Mandatory Revocation Reason
            </label>
            <textarea
              id="rev-reason"
              rows={3}
              className="res-textarea"
              placeholder="e.g. Post-re-evaluation mark revision approved by Principal"
              value={revokeReason}
              onChange={(e) => setRevokeReason(e.target.value)}
            />
          </div>
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setRevokeTarget(null);
                setRevokeReason("");
              }}
              className="res-btn-ghost"
            >
              Cancel
            </button>
            <button type="submit" disabled={busyAction !== null} className="res-btn-primary">
              Confirm Revocation
            </button>
          </div>
        </form>
      </ModalDialog>
    </div>
  );
}
